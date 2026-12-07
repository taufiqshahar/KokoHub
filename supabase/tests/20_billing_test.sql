-- Billing & subscription tests. Run with: npm run test:db
\set ON_ERROR_STOP on
\set QUIET on
\pset tuples_only on
\pset format unaligned

\set dina  '''44444444-4444-4444-4444-444444444444'''
\set eko   '''55555555-5555-5555-5555-555555555555'''
\set ops   '''66666666-6666-6666-6666-666666666666'''
\set guru  '''77777777-7777-7777-7777-777777777777'''

set role authenticated;

-- Setup: two schools, plus a teacher (non-admin) in school C ----------------
select t_login(:dina, 'dina@sekolah-c.edu.my');
select create_school('smk bayar', 'menengah', 2026::smallint, 'Dina Admin') as sc \gset
insert into teachers (school_id, name, email) values (:'sc', 'GURU BIASA', 'guru@sekolah-c.edu.my');
select t_login(:guru, 'guru@sekolah-c.edu.my');
select accept_invites();
select t_login(:eko, 'eko@sekolah-d.edu.my');
select create_school('sk lain bayar', 'rendah', 2026::smallint, 'Eko Admin') as sd \gset

-- 1. Plan columns are no longer client-writable -----------------------------
select t_login(:dina, 'dina@sekolah-c.edu.my');
select t_assert((select plan = 'trial' and plan_expires_at > now() + interval '29 days' from schools where id = :'sc'), 'new school starts on a 30-day trial');
select t_expect_fail(format($q$update schools set plan_expires_at = '2099-01-01' where id = '%s'$q$, :'sc'), 'admin cannot extend own subscription');
select t_expect_fail(format($q$update schools set plan = 'pro' where id = '%s'$q$, :'sc'), 'admin cannot change own plan');
select t_expect_fail(format($q$update schools set current_year = 2030 where id = '%s'$q$, :'sc'), 'current_year only via promote_year');
update schools set system_name = 'KokoHub SMK Bayar' where id = :'sc';
select t_assert((select system_name = 'KokoHub SMK Bayar' from schools where id = :'sc'), 'admin can still edit profile columns');

-- 2. Invoices ----------------------------------------------------------------
select t_assert((select count(*) = 4 from billing_plans), 'active plans visible (Asas + Pro)');
select t_login(:guru, 'guru@sekolah-c.edu.my');
select t_expect_fail(format($q$select billing_create_invoice('%s', 'sekolah-1y', 'online', '{"name":"SMK Bayar","email":"a@b.my"}')$q$, :'sc'), 'teacher cannot issue invoice');

select t_login(:dina, 'dina@sekolah-c.edu.my');
select t_expect_fail(format($q$select billing_create_invoice('%s', 'percuma-selamanya', 'online', '{"name":"SMK Bayar","email":"a@b.my"}')$q$, :'sc'), 'unknown plan rejected');
select t_expect_fail(format($q$select billing_create_invoice('%s', 'sekolah-1y', 'online', '{"name":"SMK Bayar","email":"bukan-emel"}')$q$, :'sc'), 'invalid bill-to email rejected');
select t_expect_fail(format($q$insert into billing_invoices (number, school_id, plan_code, tier, period_months, description, subtotal_cents, total_cents, method, bill_to_name, bill_to_email, due_at) values ('X', '%s', 'sekolah-1y', 'basic', 12, 'x', 1, 1, 'online', 'abc', 'a@b.my', now())$q$, :'sc'), 'invoice cannot be inserted directly (price is server-side)');

select (billing_create_invoice(:'sc', 'sekolah-1y', 'online', '{"name":"SMK Bayar","email":"Dina@Sekolah-C.edu.my"}')).id as inv1 \gset
select t_assert((select total_cents = 24900 and status = 'open' and number ~ '^KH-\d{4}-\d{6}$' and bill_to_email = 'dina@sekolah-c.edu.my' from billing_invoices where id = :'inv1'), 'online invoice priced from catalogue, numbered, normalised');
select t_assert((billing_checkout_context(:'inv1') ->> 'total_cents')::int = 24900, 'admin gets checkout context');

select t_login(:eko, 'eko@sekolah-d.edu.my');
select t_assert((select count(*) = 0 from billing_invoices), 'other school cannot see invoices');
select t_expect_fail(format($q$select billing_void_invoice('%s')$q$, :'inv1'), 'other school cannot void invoice');
select t_expect_fail(format($q$select billing_checkout_context('%s')$q$, :'inv1'), 'other school cannot start checkout');

-- 3. Gateway functions are service-role only ---------------------------------
select t_expect_fail(format($q$select billing_attach_bill('%s', 'billplz', 'fake', 'https://x')$q$, :'inv1'), 'client cannot attach gateway bill');
select t_expect_fail($q$select billing_record_gateway_payment('billplz', 'fake', 'e', true, 24900, now(), '{}')$q$, 'client cannot report a payment');
select t_expect_fail(format($q$select platform_mark_paid('%s', 'TRX123')$q$, :'inv1'), 'non-operator cannot mark paid');

-- 4. Online payment via webhook ----------------------------------------------
reset role;
select plan_expires_at as trial_end from schools where id = :'sc' \gset
set role service_role;
select billing_attach_bill(:'inv1', 'billplz', 'bill_abc', 'https://www.billplz-sandbox.com/bills/bill_abc');
select t_assert((billing_record_gateway_payment('billplz', 'bill_abc', 'bill_abc:1', true, 100, now(), '{}') ->> 'outcome') = 'amount_mismatch', 'wrong amount does not activate');
select t_assert((billing_record_gateway_payment('billplz', 'bill_nope', 'bill_nope:1', true, 24900, now(), '{}') ->> 'outcome') = 'unknown_bill', 'unknown bill ignored');
select t_assert((billing_record_gateway_payment('billplz', 'bill_abc', 'bill_abc:2', false, 24900, now(), '{}') ->> 'outcome') = 'not_paid', 'unpaid callback ignored');
select t_assert((billing_record_gateway_payment('billplz', 'bill_abc', 'bill_abc:3', true, 24900, now(), '{"x":1}') ->> 'outcome') = 'applied', 'correct payment applied');
select t_assert((billing_record_gateway_payment('billplz', 'bill_abc', 'bill_abc:3', true, 24900, now(), '{}') ->> 'outcome') = 'duplicate', 'retried callback is idempotent');
select t_assert((billing_record_gateway_payment('billplz', 'bill_abc', 'bill_abc:4', true, 24900, now(), '{}') ->> 'outcome') = 'already_paid', 'second notification does not extend twice');
reset role;
select t_assert((select plan = 'basic' and plan_expires_at = :'trial_end'::timestamptz + interval '12 months' from schools where id = :'sc'), 'paying during trial keeps remaining trial days');
select t_assert((select count(*) = 1 from audit_log where action = 'PAYMENT' and school_id = :'sc'), 'payment audited');
select t_assert((select count(*) = 5 from billing_events), 'every gateway event logged');

-- 5. Manual (LO / bank transfer) payment by operator ---------------------------
set role authenticated;
select t_login(:dina, 'dina@sekolah-c.edu.my');
select (billing_create_invoice(:'sc', 'sekolah-3y', 'manual', '{"name":"SMK Bayar","email":"dina@sekolah-c.edu.my","address":"Jalan Ilmu","reference":"LO-0001"}')).id as inv2 \gset
select t_expect_fail(format($q$select billing_checkout_context('%s')$q$, :'inv2'), 'manual invoice cannot go to online checkout');
select billing_set_reference(:'inv2', 'PT/2026/123');
select t_assert((select buyer_reference = 'PT/2026/123' from billing_invoices where id = :'inv2'), 'admin records LO number');

reset role;
insert into platform_admins (user_id, note) values (:ops, 'operator');
select plan_expires_at as before_manual from schools where id = :'sc' \gset
set role authenticated;
select t_login(:ops, 'ops@kokohub.my');
select t_assert((select count(*) = 2 from billing_invoices), 'operator sees every school''s invoices');
select t_assert((select count(*) = 0 from students) and (select count(*) = 0 from teachers), 'operator sees no student or teacher data');
select t_expect_fail(format($q$select platform_mark_paid('%s', '')$q$, :'inv2'), 'payment reference required');
select platform_mark_paid(:'inv2', 'MBB TRX 889900');
select platform_mark_paid(:'inv2', 'MBB TRX 889900');
select t_assert((select plan_expires_at = :'before_manual'::timestamptz + interval '36 months' from schools where id = :'sc'), '3-year manual payment extends once (idempotent)');

-- 6. Expiry, grace and write lock ---------------------------------------------
reset role;
update schools set plan_expires_at = now() - interval '10 days' where id = :'sd';
set role authenticated;
select t_login(:eko, 'eko@sekolah-d.edu.my');
select save_program(jsonb_build_object('school_id', :'sd', 'year', 2026, 'type', 'program', 'name', 'Hari Sukan', 'level', 'sekolah', 'start_date', '2026-01-01', 'venue', 'Padang', 'prepared_by_name', 'Eko'));
select t_assert(true, 'grace period: school can still file OPR');

reset role;
update schools set plan_expires_at = now() - interval '20 days' where id = :'sd';
set role authenticated;
select t_login(:eko, 'eko@sekolah-d.edu.my');
select t_expect_fail(format($q$select save_program(jsonb_build_object('school_id','%s','year',2026,'type','program','name','Kem Motivasi','level','sekolah','start_date','2026-02-01','venue','Dewan','prepared_by_name','Eko'))$q$, :'sd'), 'expired: new OPR blocked');
select t_assert((select count(*) = 1 from programs where school_id = :'sd'), 'expired: existing records still readable');

-- Abandoned checkout that is voided but later paid is still honoured
select (billing_create_invoice(:'sd', 'sekolah-1y', 'online', '{"name":"SK Lain","email":"eko@sekolah-d.edu.my"}')).id as inv3 \gset
select billing_void_invoice(:'inv3');
reset role;
-- the gateway bill was created while the invoice was still open
update billing_invoices set provider = 'billplz', provider_bill_id = 'bill_late' where id = :'inv3';
set role service_role;
select t_assert((billing_record_gateway_payment('billplz', 'bill_late', 'bill_late:1', true, 24900, now(), '{}') ->> 'outcome') = 'applied', 'paid-after-void is honoured');
reset role;
select t_assert((select plan_expires_at > now() + interval '364 days' from schools where id = :'sd'), 'expired school renewed from today, not from old expiry');

set role authenticated;
select t_login(:eko, 'eko@sekolah-d.edu.my');
select save_program(jsonb_build_object('school_id', :'sd', 'year', 2026, 'type', 'program', 'name', 'Kem Motivasi', 'level', 'sekolah', 'start_date', '2026-02-01', 'venue', 'Dewan', 'prepared_by_name', 'Eko'));
select t_assert((select count(*) = 2 from programs where school_id = :'sd'), 'after renewal: writing unlocked');

-- Open-invoice flood guard
select count(*) from (select billing_create_invoice(:'sd', 'sekolah-1y', 'online', '{"name":"SK Lain","email":"eko@sekolah-d.edu.my"}') from generate_series(1, 5)) x;
select t_expect_fail(format($q$select billing_create_invoice('%s', 'sekolah-1y', 'online', '{"name":"SK Lain","email":"eko@sekolah-d.edu.my"}')$q$, :'sd'), 'max 5 open invoices');

reset role;
\echo 'ALL BILLING TESTS PASSED'
