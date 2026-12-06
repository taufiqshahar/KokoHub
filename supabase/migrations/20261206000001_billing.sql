-- KokoHub — Billing & subscriptions.
--
-- Design:
--   * Prices live in the database (billing_plans); the client never sends an amount.
--   * An invoice is an immutable snapshot (plan, price, bill-to) issued by a school admin.
--   * Two ways to pay:
--       online : Billplz (FPX / DuitNow / card) — an Edge Function creates the bill,
--                a signed webhook marks the invoice paid (service_role only).
--       manual : quotation/invoice for a Pesanan Tempatan (LO) or bank transfer —
--                a platform operator marks it paid after the money arrives.
--   * Paying extends schools.plan_expires_at from max(now, current expiry), so paying
--     early never loses remaining trial/paid days.
--   * After expiry there is a 14-day grace period; then the school becomes read-only for
--     NEW reports and OPRs. Data stays readable and exportable — we never hold a
--     school's records hostage.

-- ---------------------------------------------------------------------------
-- Platform operators (the SaaS owner). Rows are added with SQL by the owner only.
-- ---------------------------------------------------------------------------
create table public.platform_admins (
  user_id    uuid primary key,
  note       text,
  created_at timestamptz not null default now()
);

create function app.is_platform_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.platform_admins p where p.user_id = (select auth.uid()));
$$;

-- Seller details printed on quotations / invoices (single row).
create table public.platform_settings (
  id                boolean primary key default true check (id),
  seller_name       text not null default 'KokoHub',
  seller_reg_no     text,
  seller_address    text,
  seller_email      text,
  seller_phone      text,
  bank_name         text,
  bank_account_name text,
  bank_account_no   text,
  invoice_note      text,
  updated_at        timestamptz not null default now()
);
insert into public.platform_settings (id) values (true);

-- ---------------------------------------------------------------------------
-- Catalogue
-- ---------------------------------------------------------------------------
create table public.billing_plans (
  code          text primary key check (code ~ '^[a-z0-9-]{2,30}$'),
  tier          text not null check (tier in ('basic', 'pro', 'ppd')),   -- becomes schools.plan
  name          text not null check (char_length(name) <= 80),
  description   text check (char_length(description) <= 300),
  period_months smallint not null check (period_months between 1 and 36),
  price_cents   integer not null check (price_cents >= 0),
  tax_rate      numeric(5, 4) not null default 0 check (tax_rate between 0 and 1),
  active        boolean not null default true,
  sort          smallint not null default 0
);
insert into public.billing_plans (code, tier, name, description, period_months, price_cents, sort) values
  ('sekolah-1y', 'basic', 'Sekolah · 1 tahun', 'Semua modul teras untuk seluruh sekolah, pengguna tanpa had.', 12, 24900, 1),
  ('sekolah-3y', 'basic', 'Sekolah · 3 tahun', 'Bayar sekali untuk 3 tahun — jimat RM148 berbanding bayaran tahunan.', 36, 59900, 2);

-- ---------------------------------------------------------------------------
-- Invoices
-- ---------------------------------------------------------------------------
create type public.invoice_status as enum ('open', 'paid', 'void');
create type public.payment_method as enum ('online', 'manual');

create sequence public.billing_invoice_seq;

create table public.billing_invoices (
  id               uuid primary key default gen_random_uuid(),
  number           text not null unique,
  -- Financial records must outlive tenants (retention law): never cascade.
  school_id        uuid not null references public.schools (id) on delete restrict,
  plan_code        text not null references public.billing_plans (code),
  tier             text not null,
  period_months    smallint not null,
  description      text not null,
  subtotal_cents   integer not null check (subtotal_cents >= 0),
  tax_cents        integer not null default 0 check (tax_cents >= 0),
  total_cents      integer not null check (total_cents = subtotal_cents + tax_cents),
  currency         char(3) not null default 'MYR',
  method           public.payment_method not null,
  status           public.invoice_status not null default 'open',
  bill_to_name     text not null check (char_length(btrim(bill_to_name)) between 3 and 150),
  bill_to_address  text check (char_length(bill_to_address) <= 300),
  bill_to_email    text not null check (bill_to_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  buyer_reference  text check (char_length(buyer_reference) <= 60),   -- No. Pesanan Tempatan / LO
  issued_at        timestamptz not null default now(),
  due_at           timestamptz not null,
  provider         text check (provider in ('billplz')),
  provider_bill_id text,
  provider_url     text,
  paid_at          timestamptz,
  payment_reference text check (char_length(payment_reference) <= 120),
  coverage_start   timestamptz,
  coverage_end     timestamptz,
  voided_at        timestamptz,
  created_by       uuid,
  constraint billing_invoices_paid_consistent check ((status = 'paid') = (paid_at is not null))
);
create unique index billing_invoices_provider_bill_key
  on public.billing_invoices (provider, provider_bill_id) where provider_bill_id is not null;
create index billing_invoices_school_idx on public.billing_invoices (school_id, issued_at desc);
create index billing_invoices_open_idx on public.billing_invoices (status, method) where status = 'open';

-- Every verified gateway notification, for reconciliation and support.
create table public.billing_events (
  id          bigint generated always as identity primary key,
  provider    text not null,
  event_key   text not null,
  invoice_id  uuid references public.billing_invoices (id),
  payload     jsonb not null,
  outcome     text not null,
  received_at timestamptz not null default now(),
  unique (provider, event_key)
);

-- ---------------------------------------------------------------------------
-- Subscription state (single source of truth; mirrored in src/domain/subscription.ts)
--   trial / active : before plan_expires_at (null expiry = never expires)
--   grace          : up to 14 days after expiry — everything still works, loud banner
--   expired        : new reports and OPRs are blocked; reading/exporting still allowed
-- ---------------------------------------------------------------------------
create function app.subscription_state(p_school uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when s.plan_expires_at is null then 'active'
    when now() <= s.plan_expires_at then case when s.plan = 'trial' then 'trial' else 'active' end
    when now() <= s.plan_expires_at + interval '14 days' then 'grace'
    else 'expired'
  end
  from public.schools s where s.id = p_school;
$$;

create function app.require_subscription() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if app.subscription_state(new.school_id) = 'expired' then
    raise exception 'Langganan sekolah telah tamat. Rekod sedia ada masih boleh dilihat dan dieksport; sila perbaharui langganan untuk menghantar laporan baharu.'
      using errcode = 'KH402';
  end if;
  return new;
end $$;
create trigger meetings_require_subscription before insert on public.meetings
  for each row execute function app.require_subscription();
create trigger programs_require_subscription before insert on public.programs
  for each row execute function app.require_subscription();

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table public.platform_admins   enable row level security;
alter table public.platform_settings enable row level security;
alter table public.billing_plans     enable row level security;
alter table public.billing_invoices  enable row level security;
alter table public.billing_events    enable row level security;

create policy platform_admins_self on public.platform_admins for select to authenticated
  using (user_id = (select auth.uid()));
create policy platform_settings_read on public.platform_settings for select to authenticated
  using (true);
create policy billing_plans_read on public.billing_plans for select to authenticated
  using (active or app.is_platform_admin());
create policy billing_invoices_read on public.billing_invoices for select to authenticated
  using (app.is_staff(school_id) or app.is_platform_admin());
-- Operators see the schools they bill (profile row only — no student data).
create policy schools_platform_read on public.schools for select to authenticated
  using (app.is_platform_admin());

-- All billing writes go through the functions below. Supabase's default
-- privileges grant everything on new tables, so take it back explicitly.
revoke all on public.platform_admins, public.platform_settings, public.billing_plans,
  public.billing_invoices, public.billing_events from anon, authenticated;
grant select on public.platform_admins, public.platform_settings, public.billing_plans,
  public.billing_invoices to authenticated;
revoke all on sequence public.billing_invoice_seq from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Internal: apply a confirmed payment (idempotent). Not callable by clients.
-- ---------------------------------------------------------------------------
create function app.apply_invoice_payment(
  p_invoice   uuid,
  p_reference text,
  p_paid_at   timestamptz,
  p_actor     uuid
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  inv      public.billing_invoices;
  v_start  timestamptz;
  v_end    timestamptz;
begin
  select * into inv from public.billing_invoices where id = p_invoice for update;
  if not found then
    raise exception 'Invois tidak dijumpai.' using errcode = 'P0002';
  end if;
  if inv.status = 'paid' then
    return jsonb_build_object('invoice_id', inv.id, 'already_paid', true, 'coverage_end', inv.coverage_end);
  end if;
  -- A voided invoice that is nevertheless paid (e.g. an old checkout tab) is still
  -- honoured: money received must always turn into service.

  -- Lock the school row so two simultaneous payments extend sequentially.
  select greatest(coalesce(s.plan_expires_at, now()), now()) into v_start
  from public.schools s where s.id = inv.school_id for update;
  v_end := v_start + make_interval(months => inv.period_months);

  update public.billing_invoices
     set status = 'paid', paid_at = coalesce(p_paid_at, now()), payment_reference = p_reference,
         coverage_start = v_start, coverage_end = v_end, voided_at = null
   where id = inv.id;

  update public.schools set plan = inv.tier, plan_expires_at = v_end where id = inv.school_id;

  insert into public.audit_log (school_id, actor, action, entity, entity_id)
  values (inv.school_id, p_actor, 'PAYMENT', 'billing_invoices', inv.id);

  return jsonb_build_object('invoice_id', inv.id, 'already_paid', false, 'coverage_end', v_end);
end $$;

-- ---------------------------------------------------------------------------
-- School admin: issue an invoice / quotation
-- p_bill_to: {"name","email","address","reference"}
-- ---------------------------------------------------------------------------
create function public.billing_create_invoice(
  p_school  uuid,
  p_plan    text,
  p_method  public.payment_method,
  p_bill_to jsonb
) returns public.billing_invoices
language plpgsql security definer set search_path = '' as $$
declare
  pl  public.billing_plans;
  inv public.billing_invoices;
  v_tax integer;
begin
  if not app.has_role(p_school, array['admin']::public.member_role[]) then
    raise exception 'Hanya pentadbir sekolah boleh mengeluarkan invois.' using errcode = '42501';
  end if;
  select * into pl from public.billing_plans where code = p_plan and active;
  if not found then
    raise exception 'Pelan tidak sah.' using errcode = '22023';
  end if;
  -- Abuse guard: abandoned checkouts are fine, a flood of them is not.
  if (select count(*) from public.billing_invoices i where i.school_id = p_school and i.status = 'open') >= 5 then
    raise exception 'Terdapat terlalu banyak invois belum dibayar. Batalkan invois lama dahulu.' using errcode = 'check_violation';
  end if;

  v_tax := round(pl.price_cents * pl.tax_rate);
  insert into public.billing_invoices (
    number, school_id, plan_code, tier, period_months, description,
    subtotal_cents, tax_cents, total_cents, method,
    bill_to_name, bill_to_email, bill_to_address, buyer_reference, due_at, created_by)
  values (
    'KH-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.billing_invoice_seq')::text, 6, '0'),
    p_school, pl.code, pl.tier, pl.period_months,
    'Langganan KokoHub — ' || pl.name,
    pl.price_cents, v_tax, pl.price_cents + v_tax, p_method,
    upper(btrim(p_bill_to ->> 'name')),
    lower(btrim(p_bill_to ->> 'email')),
    nullif(btrim(p_bill_to ->> 'address'), ''),
    nullif(btrim(p_bill_to ->> 'reference'), ''),
    now() + case when p_method = 'manual' then interval '30 days' else interval '7 days' end,
    (select auth.uid()))
  returning * into inv;
  return inv;
end $$;

-- Admin: record the LO / Pesanan Tempatan number on an open invoice.
create function public.billing_set_reference(p_invoice uuid, p_reference text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.billing_invoices i
     set buyer_reference = nullif(btrim(p_reference), '')
   where i.id = p_invoice and i.status = 'open'
     and app.has_role(i.school_id, array['admin']::public.member_role[]);
  if not found then
    raise exception 'Invois tidak dijumpai atau tidak boleh diubah.' using errcode = 'P0002';
  end if;
end $$;

-- Admin: cancel an unpaid invoice.
create function public.billing_void_invoice(p_invoice uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.billing_invoices i
     set status = 'void', voided_at = now()
   where i.id = p_invoice and i.status = 'open'
     and app.has_role(i.school_id, array['admin']::public.member_role[]);
  if not found then
    raise exception 'Invois tidak dijumpai atau sudah dibayar.' using errcode = 'P0002';
  end if;
end $$;

-- Called by the billing-checkout Edge Function WITH THE USER'S JWT: authorises the
-- caller and returns only what the gateway needs.
create function public.billing_checkout_context(p_invoice uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  inv public.billing_invoices;
begin
  select * into inv from public.billing_invoices where id = p_invoice;
  if not found or not app.has_role(inv.school_id, array['admin']::public.member_role[]) then
    raise exception 'Invois tidak dijumpai.' using errcode = 'P0002';
  end if;
  if inv.status <> 'open' then
    raise exception 'Invois ini tidak lagi terbuka untuk bayaran.' using errcode = '22023';
  end if;
  if inv.method <> 'online' then
    raise exception 'Invois ini untuk bayaran manual (LO / pindahan bank).' using errcode = '22023';
  end if;
  return jsonb_build_object(
    'id', inv.id, 'number', inv.number, 'description', inv.description,
    'total_cents', inv.total_cents, 'name', inv.bill_to_name, 'email', inv.bill_to_email,
    'provider_bill_id', inv.provider_bill_id, 'provider_url', inv.provider_url);
end $$;

-- ---------------------------------------------------------------------------
-- Service role only (Edge Functions holding the secret key)
-- ---------------------------------------------------------------------------
create function public.billing_attach_bill(p_invoice uuid, p_provider text, p_bill_id text, p_url text)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.billing_invoices
     set provider = p_provider, provider_bill_id = p_bill_id, provider_url = p_url
   where id = p_invoice and status = 'open';
  if not found then
    raise exception 'Invois tidak dijumpai atau tidak terbuka.' using errcode = 'P0002';
  end if;
end $$;

-- Gateway notification, already signature-verified by the Edge Function.
-- Re-checks the amount against our own record: a valid signature on the wrong
-- amount must never activate a subscription.
create function public.billing_record_gateway_payment(
  p_provider     text,
  p_bill_id      text,
  p_event_key    text,
  p_paid         boolean,
  p_amount_cents integer,
  p_paid_at      timestamptz,
  p_payload      jsonb
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  inv       public.billing_invoices;
  v_outcome text;
  v_result  jsonb := '{}'::jsonb;
begin
  -- Idempotency: the gateway retries callbacks; the same event is processed once.
  if exists (select 1 from public.billing_events e where e.provider = p_provider and e.event_key = p_event_key) then
    return jsonb_build_object('outcome', 'duplicate');
  end if;

  select * into inv from public.billing_invoices
   where provider = p_provider and provider_bill_id = p_bill_id;

  if not found then
    v_outcome := 'unknown_bill';
  elsif not p_paid then
    v_outcome := 'not_paid';
  elsif p_amount_cents is distinct from inv.total_cents then
    v_outcome := 'amount_mismatch';
  else
    v_result := app.apply_invoice_payment(inv.id, p_provider || ':' || p_bill_id, p_paid_at, null);
    v_outcome := case when (v_result ->> 'already_paid')::boolean then 'already_paid' else 'applied' end;
  end if;

  insert into public.billing_events (provider, event_key, invoice_id, payload, outcome)
  values (p_provider, p_event_key, inv.id, p_payload, v_outcome);

  return v_result || jsonb_build_object('outcome', v_outcome);
end $$;

-- ---------------------------------------------------------------------------
-- Platform operator: confirm a manual (LO / bank transfer) payment.
-- ---------------------------------------------------------------------------
create function public.platform_mark_paid(p_invoice uuid, p_reference text, p_paid_at date default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_platform_admin() then
    raise exception 'Hanya operator platform.' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(p_reference, ''))) < 3 then
    raise exception 'Rujukan bayaran (cth. no. transaksi bank) diperlukan.' using errcode = '22023';
  end if;
  return app.apply_invoice_payment(p_invoice, btrim(p_reference),
    coalesce(p_paid_at::timestamptz, now()), (select auth.uid()));
end $$;

-- ---------------------------------------------------------------------------
-- Function privileges. Supabase grants EXECUTE on new functions to anon and
-- authenticated by default — so every grant below is explicit.
-- ---------------------------------------------------------------------------
revoke all on function app.is_platform_admin, app.subscription_state, app.require_subscription,
  app.apply_invoice_payment from public, anon, authenticated;
grant execute on function app.is_platform_admin, app.subscription_state to authenticated;

revoke all on function public.billing_create_invoice, public.billing_set_reference,
  public.billing_void_invoice, public.billing_checkout_context, public.billing_attach_bill,
  public.billing_record_gateway_payment, public.platform_mark_paid from public, anon, authenticated;
grant execute on function public.billing_create_invoice, public.billing_set_reference,
  public.billing_void_invoice, public.billing_checkout_context, public.platform_mark_paid to authenticated;
grant execute on function public.billing_attach_bill, public.billing_record_gateway_payment to service_role;
