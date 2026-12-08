-- Monthly PAJSK digest to each guru penasihat (Pro): due flag, input, enqueue rules, opt-out.
\set ON_ERROR_STOP on
\set QUIET on
\pset tuples_only on
\pset format unaligned

\set pia   '''41414141-4141-4141-4141-414141414141'''
\set qas   '''42424242-4141-4141-4141-414141414141'''

-- Setup: school P (trial = Pro) — admin Pia; advisors Ali (Bola Tampar, SP) and Bob (Rumah Merah, RS only);
-- Cik (no e-mail), Dan (inactive). School Q (basic) — admin Qas, advisor Eve.
set role authenticated;
select t_login(:pia, 'pia@sekolah-p.edu.my');
select create_school('smk penasihat', 'menengah', 2027::smallint, 'Pia Admin') as sp \gset
select import_students(:'sp', 2027::smallint, '[
  {"name":"Murid Tampar","grade":4,"class_name":"4 Cekal","gender":"L","units":{"SP":"Bola Tampar"}}
]'::jsonb) \g /dev/null
select t_login(:qas, 'qas@sekolah-q.edu.my');
select create_school('smk asas', 'menengah', 2027::smallint, 'Qas Admin') as sq \gset
select import_students(:'sq', 2027::smallint, '[
  {"name":"Murid Asas","grade":4,"class_name":"4 Cekal","gender":"L","units":{"SP":"Bola Tampar"}}
]'::jsonb) \g /dev/null

reset role;
update schools set plan = 'trial', plan_expires_at = '2027-12-31 04:00+00' where id = :'sp';
update schools set plan = 'basic', plan_expires_at = '2027-12-31 04:00+00' where id = :'sq';
select id as u_bt from units where school_id = :'sp' and name = 'BOLA TAMPAR' \gset
select id as u_bt_q from units where school_id = :'sq' and name = 'BOLA TAMPAR' \gset
insert into units (school_id, component, name) values (:'sp', 'RS', 'RUMAH MERAH') returning id as u_rs \gset
insert into teachers (school_id, name, email) values (:'sp', 'ALI', 'Ali@Sekolah-P.edu.my') returning id as t_ali \gset
insert into teachers (school_id, name, email) values (:'sp', 'BOB', 'bob@sekolah-p.edu.my') returning id as t_bob \gset
insert into teachers (school_id, name) values (:'sp', 'CIK') returning id as t_cik \gset
insert into teachers (school_id, name, email, active) values (:'sp', 'DAN', 'dan@sekolah-p.edu.my', false) returning id as t_dan \gset
insert into teachers (school_id, name, email) values (:'sq', 'EVE', 'eve@sekolah-q.edu.my') returning id as t_eve \gset
insert into unit_advisors (school_id, unit_id, teacher_id, year) values
  (:'sp', :'u_bt', :'t_ali', 2027), (:'sp', :'u_rs', :'t_bob', 2027), (:'sp', :'u_bt', :'t_cik', 2027),
  (:'sp', :'u_bt', :'t_dan', 2027), (:'sp', :'u_bt', :'t_ali', 2026), (:'sq', :'u_bt_q', :'t_eve', 2027);

create temp table a_now (at timestamptz);
insert into a_now values ('2027-03-02 02:00+00');   -- 10:00 MYT
grant select on a_now to service_role;
create function pg_temp.adv(p_school uuid) returns boolean language sql as $$
  select d.advisors from public.pajsk_digest_due((select at from a_now), 100) d where d.school_id = p_school
$$;
create function pg_temp.rows(p_school uuid) returns text language sql as $$
  select coalesce(string_agg(kind || ':' || status || ':' || array_to_string(recipients, ','), ' | ' order by kind, recipients), '')
  from public.billing_notifications where school_id = p_school
$$;

-- 1. Due flag -----------------------------------------------------------------------
set role service_role;
select t_assert(pg_temp.adv(:'sp'), 'Pro school: advisor digests are made');
select t_assert(pg_temp.adv(:'sq') is false, 'basic school: due for the PK digest, without advisor digests');
reset role;
update schools set pajsk_digest = false where id = :'sq';
set role service_role;
select t_assert(pg_temp.adv(:'sq') is false, 'basic school with the PK digest off: still due (snapshot), no advisor digests');
reset role;
update schools set pajsk_digest = false where id = :'sp';
set role service_role;
select t_assert(pg_temp.adv(:'sp'), 'Pro school with only the advisor digest on: still due');

-- 2. Input: advisors of PAJSK units this year, active, with an e-mail ------------------------
select t_assert((select jsonb_agg(a ->> 'name') = '["ALI"]'::jsonb and bool_and(a ->> 'unitId' = :'u_bt')
                 from jsonb_array_elements(pajsk_digest_input(:'sp', 2027::smallint) -> 'advisors') a),
  'only Ali qualifies (Bob: RS only, Cik: no e-mail, Dan: inactive, 2026 row ignored)');

-- 3. Enqueue -------------------------------------------------------------------------------
select pajsk_digest_enqueue(:'sp', '2027-03', '{"near":1}', null, jsonb_build_array(
  jsonb_build_object('teacherId', :'t_ali', 'payload', '{"near":1}'::jsonb),
  jsonb_build_object('teacherId', :'t_bob', 'payload', '{"near":1}'::jsonb),
  jsonb_build_object('teacherId', :'t_dan', 'payload', '{"near":1}'::jsonb),
  jsonb_build_object('teacherId', :'t_eve', 'payload', '{"near":1}'::jsonb),
  jsonb_build_object('teacherId', :'t_ali', 'payload', '"not an object"'::jsonb))) as r \gset
select t_assert(:'r'::jsonb = '{"recorded": true, "pending": 1}', 'one advisor e-mail pending: ' || :'r');
select t_assert(pg_temp.rows(:'sp') = 'pajsk_digest:skipped:pia@sekolah-p.edu.my | pajsk_digest_advisor:pending:ali@sekolah-p.edu.my',
  'PK digest off → marker skipped; Ali gets his (address from teachers, normalised); RS-only, inactive and other-school teachers do not: ' || pg_temp.rows(:'sp'));
select t_assert((select last_error = 'Laporan kepada PK dimatikan' from billing_notifications where school_id = :'sp' and kind = 'pajsk_digest'),
  'reason recorded for the operator');
select t_assert((pajsk_digest_enqueue(:'sp', '2027-03', '{}', null, jsonb_build_array(
                   jsonb_build_object('teacherId', :'t_ali', 'payload', '{}'::jsonb))) ->> 'recorded') = 'false',
  'month already recorded: nothing more is enqueued');
select t_assert((select count(*) = 1 from billing_notifications where school_id = :'sp' and kind = 'pajsk_digest_advisor'), '... and no duplicate');
select t_expect_fail(format('select pajsk_digest_enqueue(%L, %L, %L, null, %L)', :'sp', '2027-04', '{}', '{}'), 'advisors must be an array');

select t_assert((pajsk_digest_enqueue(:'sq', '2027-03', '{"near":1}', null, jsonb_build_array(
                   jsonb_build_object('teacherId', :'t_eve', 'payload', '{}'::jsonb))) ->> 'pending') = '0',
  'basic school: advisor list ignored even if sent');
select t_assert(pg_temp.rows(:'sq') = 'pajsk_digest:skipped:qas@sekolah-q.edu.my', 'basic: only the (switched-off) PK marker');

-- 4. Opt-out: admin only; pending advisor e-mails are dropped once switched off -------------------
set role authenticated;
select t_login(:qas, 'qas@sekolah-q.edu.my');
update schools set pajsk_digest_advisors = false where id = :'sp';
select t_login(:pia, 'pia@sekolah-p.edu.my');
reset role;
select t_assert((select pajsk_digest_advisors from schools where id = :'sp'), 'another school''s admin cannot switch it off');
set role authenticated;
select t_login(:pia, 'pia@sekolah-p.edu.my');
update schools set pajsk_digest_advisors = false where id = :'sp';
reset role;
select t_assert(not (select pajsk_digest_advisors from schools where id = :'sp'), 'admin switches advisor digests off');
update billing_notifications set created_at = (select at from a_now) - interval '1 hour' where school_id = :'sp';
set role service_role;
select t_assert((select count(*) = 0 from billing_claim_notifications(200, (select at from a_now)) c where c.school_id = :'sp'),
  'switched off: the pending advisor e-mail is not claimed');
select t_assert((select status = 'skipped' from billing_notifications where school_id = :'sp' and kind = 'pajsk_digest_advisor'),
  '... and is recorded as skipped');
reset role;
