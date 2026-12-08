-- RLS performance guard: catches the patterns that made a 1,000-student school take
-- 11 s to load (see supabase/bench). Behaviour is covered by the suites before this.
\set ON_ERROR_STOP on
\set QUIET on
\pset tuples_only on
\pset format unaligned

-- 1. Structure -------------------------------------------------------------------
select t_assert(not exists (select 1 from pg_policies where schemaname = 'public' and cmd = 'ALL'),
  'no "for all" policy (it would also apply to SELECT and run per row)');

select t_assert(not exists (
  select 1 from pg_policies where schemaname = 'public' and cmd = 'SELECT'
    and qual ~ 'app\.(is_member|is_staff|has_role|can_manage_\w+)\('),
  'no SELECT policy calls a per-row membership function');

select t_assert(not exists (
  select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r'
    and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'school_id' and not a.attisdropped)
    and not exists (select 1 from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
                    where i.indrelid = c.oid and a.attname = 'school_id')),
  'every table with school_id has an index starting with school_id');

select t_assert((select count(*) = 13 * 3 from pg_policies where schemaname = 'public'
                 and policyname ~ '^(.*_write|identities_staff)_(insert|update|delete)$'),
  'each former "for all" policy became insert + update + delete');

-- 2. Behaviour the split must keep -------------------------------------------------
\set ana   '''67676767-0000-0000-0000-000000000001'''
\set tia   '''67676767-0000-0000-0000-000000000002'''
\set ola   '''67676767-0000-0000-0000-000000000003'''

set role authenticated;
select t_login(:ana, 'ana@sekolah-p.edu.my');
select create_school('smk prestasi', 'menengah', 2027::smallint, 'Ana Admin') as sp \gset
reset role;
insert into school_members (school_id, user_id, role) values (:'sp', :tia, 'teacher');
insert into students (school_id, name, grade, class_name) values (:'sp', 'MURID SATU', 1, '1 A');
set role authenticated;

select t_login(:tia, 'tia@sekolah-p.edu.my');
select t_assert((select count(*) = 1 from students where school_id = :'sp'), 'teacher still reads the school''s students');
select t_expect_fail(format('insert into students (school_id, name, grade, class_name) values (%L, %L, 1, %L)', :'sp', 'MURID DUA', '1 A'),
  'teacher still cannot add students');
update students set name = 'DIUBAH' where school_id = :'sp';
select t_assert((select count(*) = 0 from students where name = 'DIUBAH'), 'teacher update touches no row');
delete from students where school_id = :'sp';
select t_assert((select count(*) = 1 from students where school_id = :'sp'), 'teacher delete touches no row');
select t_assert((select count(*) = 0 from student_identities), 'teacher cannot read No. KP');

select t_login(:ola, 'ola@sekolah-lain.edu.my');
select t_assert((select count(*) = 0 from students where school_id = :'sp'), 'another school''s user reads nothing');
select t_assert((select count(*) = 0 from schools where id = :'sp'), '... not even the school row');

select t_login(:ana, 'ana@sekolah-p.edu.my');
insert into students (school_id, name, grade, class_name) values (:'sp', 'MURID DUA', 1, '1 A');
update students set class_name = '1 B' where school_id = :'sp' and name = 'MURID DUA';
select t_assert((select class_name = '1 B' from students where name = 'MURID DUA' and school_id = :'sp'), 'admin still adds and edits students');
insert into student_identities (school_id, student_id, ic_no)
select :'sp', id, '100101111111' from students where name = 'MURID DUA' and school_id = :'sp';
select t_assert((select count(*) = 1 from student_identities where school_id = :'sp'), 'admin still reads No. KP');
delete from students where name = 'MURID DUA' and school_id = :'sp';
select t_assert((select count(*) = 1 from students where school_id = :'sp'), 'admin still deletes students');
reset role;
