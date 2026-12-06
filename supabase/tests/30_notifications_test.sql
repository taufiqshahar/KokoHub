-- Billing e-mail outbox tests. Run with: npm run test:db
\set ON_ERROR_STOP on
\set QUIET on
\pset tuples_only on
\pset format unaligned

\set fay   '''88888888-8888-8888-8888-888888888888'''
\set pk    '''99999999-9999-9999-9999-999999999999'''
\set gus   '''aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'''
\set ops2  '''bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'''

-- Setup: school E (admin + PK with e-mails), school F (admin without e-mail) ----
set role authenticated;
select t_login(:fay, 'Fay@Sekolah-E.edu.my');
select create_school('smk emel', 'menengah', 2026::smallint, 'Fay Admin') as se \gset
insert into teachers (school_id, name, email) values (:'se', 'PK KOKO', 'pk@sekolah-e.edu.my');
select t_login(:pk, 'pk@sekolah-e.edu.my');
select accept_invites();
select t_login(:fay, 'fay@sekolah-e.edu.my');
update school_members set role = 'pk' where school_id = :'se' and user_id = :pk;
select t_login(:gus, 'gus@sekolah-f.edu.my');
select create_school('sk tanpa emel', 'rendah', 2026::smallint, 'Gus Admin') as sf \gset

reset role;
update teachers set email = null where school_id = :'sf';
-- Fixed clock: expiry at 12:00 Malaysia time (04:00 UTC)
update schools set plan_expires_at = '2027-01-31 04:00:00+00' where id in (:'se', :'sf');
create temp table n_now (label text primary key, at timestamptz);
insert into n_now values
  ('d-20', '2027-01-11 04:00+00'), ('d-13', '2027-01-18 04:00+00'), ('night', '2027-01-25 19:00+00'),
  ('d-5', '2027-01-26 04:00+00'), ('d-0.5', '2027-01-31 01:00+00'), ('d+2', '2027-02-02 04:00+00'),
  ('d+10', '2027-02-10 04:00+00'), ('d+15', '2027-02-15 04:00+00'), ('d+60', '2027-04-01 04:00+00');
grant select on n_now to service_role, authenticated;
create function pg_temp.kinds(p_school uuid) returns text language sql as $$
  select coalesce(string_agg(kind, ',' order by created_at, kind), '') from public.billing_notifications where school_id = p_school
$$;

-- 1. Enqueue ladder --------------------------------------------------------
set role service_role;
select billing_enqueue_reminders((select at from n_now where label = 'd-20'));
select t_assert(pg_temp.kinds(:'se') = '', 'no reminder 20 days before expiry');
select billing_enqueue_reminders((select at from n_now where label = 'd-13'));
select t_assert(pg_temp.kinds(:'se') = 'expiry_14', '14-day reminder enqueued');
select t_assert((select recipients = array['fay@sekolah-e.edu.my', 'pk@sekolah-e.edu.my'] and (payload ->> 'days_left')::int = 13
                   and payload ->> 'school_name' = 'SMK EMEL' and payload ? 'meetings'
                 from billing_notifications where school_id = :'se'), 'admin + PK as recipients (normalised), payload carries days & stats');
select billing_enqueue_reminders((select at from n_now where label = 'd-13'));
select t_assert((select count(*) = 1 from billing_notifications where school_id = :'se'), 'second run does not duplicate');
select t_assert(billing_enqueue_reminders((select at from n_now where label = 'night')) = 0, 'nothing enqueued at night (Malaysia time)');
select billing_enqueue_reminders((select at from n_now where label = 'd-5'));
select billing_enqueue_reminders((select at from n_now where label = 'd-0.5'));
select billing_enqueue_reminders((select at from n_now where label = 'd+2'));
select billing_enqueue_reminders((select at from n_now where label = 'd+10'));
select billing_enqueue_reminders((select at from n_now where label = 'd+15'));
select billing_enqueue_reminders((select at from n_now where label = 'd+60'));
select t_assert(pg_temp.kinds(:'se') = 'expiry_14,expiry_7,expiry_1,expired,lock_7,locked', 'full ladder, each step once: ' || pg_temp.kinds(:'se'));
select t_assert((select status = 'skipped' and last_error like 'Tiada e-mel%' from billing_notifications where school_id = :'sf' and kind = 'expiry_14'),
  'school without contact e-mail is recorded as skipped (visible to operator)');

-- 2. Claim / complete / retry ------------------------------------------------
select count(*) from billing_claim_notifications(200, (select at from n_now where label = 'd+15')) \gset c1_
select t_assert((select count(*) = 6 from billing_notifications where school_id = :'se' and status = 'sending' and attempts = 1), 'claim takes pending rows and counts the attempt');
select t_assert((select count(*) = 0 from billing_claim_notifications(200, (select at from n_now where label = 'd+15'))), 'claimed rows are not handed out twice');
select billing_complete_notification(id, true, null, 'resend_123') from billing_notifications where school_id = :'se' and kind = 'expiry_14';
select billing_complete_notification(id, false, 'Resend 500') from billing_notifications where school_id = :'se' and kind <> 'expiry_14';
select t_assert((select status = 'sent' and provider_id = 'resend_123' and sent_at is not null from billing_notifications where school_id = :'se' and kind = 'expiry_14'), 'success recorded with provider id');
select t_assert((select count(*) = 0 from billing_claim_notifications(200, (select at from n_now where label = 'd+15') + interval '5 minutes')), 'failed rows wait for back-off');
select t_assert((select count(*) = 5 from billing_claim_notifications(200, (select at from n_now where label = 'd+15') + interval '16 minutes') c where c.school_id = :'se'), 'failed rows retried after back-off');
-- exhaust attempts on one row
update billing_notifications set attempts = 5, status = 'failed' where school_id = :'se' and kind = 'locked';
select t_assert((select count(*) = 0 from billing_claim_notifications(200, '2030-01-01') c where c.kind = 'locked' and c.school_id = :'se'), 'gives up after 5 attempts');
reset role;

-- 3. Renewal: stale reminders skipped, receipt enqueued -------------------------
update billing_notifications set status = 'pending', attempts = 0 where school_id = :'se' and kind in ('expired', 'lock_7');
set role authenticated;
select t_login(:fay, 'fay@sekolah-e.edu.my');
select (billing_create_invoice(:'se', 'sekolah-1y', 'online', '{"name":"SMK Emel","email":"Bendahari@Sekolah-E.edu.my"}')).id as inv \gset
reset role;
set role service_role;
select billing_attach_bill(:'inv', 'billplz', 'bill_mail', 'https://x');
select billing_record_gateway_payment('billplz', 'bill_mail', 'bill_mail:1', true, 24900, now(), '{}');
select count(*) from billing_claim_notifications(200) \gset c2_
reset role;
select t_assert((select bool_and(status = 'skipped') from billing_notifications where school_id = :'se' and kind in ('expired', 'lock_7')),
  'reminders about the old expiry are skipped after renewal');
select t_assert((select recipients = array['bendahari@sekolah-e.edu.my', 'fay@sekolah-e.edu.my', 'pk@sekolah-e.edu.my']
                    and payload ->> 'invoice_number' like 'KH-%' and (payload ->> 'total_cents')::int = 24900
                    and status = 'sending'
                 from billing_notifications where school_id = :'se' and kind = 'payment_receipt'),
  'receipt enqueued with payer + admins, claimed immediately');
select t_assert((select count(*) = 1 from billing_notifications where kind = 'payment_receipt' and school_id = :'se'), 'one receipt per invoice');

-- 4. Access control ------------------------------------------------------------
set role authenticated;
select t_login(:fay, 'fay@sekolah-e.edu.my');
select t_expect_fail($q$select billing_enqueue_reminders()$q$, 'client cannot enqueue');
select t_expect_fail($q$select * from billing_claim_notifications()$q$, 'client cannot claim');
select t_expect_fail(format($q$select billing_complete_notification('%s', true)$q$, gen_random_uuid()), 'client cannot complete');
select t_assert((select count(*) = 0 from billing_notifications), 'school admin cannot read the outbox (contains other e-mails)');
reset role;
insert into platform_admins (user_id) values (:ops2);
set role authenticated;
select t_login(:ops2, 'ops2@kokohub.my');
select t_assert((select count(*) > 0 from billing_notifications), 'operator can read the outbox');

reset role;
\echo 'ALL NOTIFICATION TESTS PASSED'
