-- What a restore must reproduce, as one line of JSON: exact row counts per table and
-- a fingerprint of every definition (functions, RLS policies, grants, constraints,
-- indexes, columns, triggers, enums). Runs inside the backup's read-only snapshot, so counts
-- use query_to_xml rather than a helper function.
with s as (select n.oid, n.nspname from pg_namespace n where n.nspname = any(:schemas)),
defs as (
  select 'functions' as kind, s.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ') ' || pg_get_functiondef(p.oid) as d
    from pg_proc p join s on s.oid = p.pronamespace where p.prokind in ('f', 'p')
  union all
  select 'policies', schemaname || '.' || tablename || '.' || policyname || ' ' || cmd || ' ' || permissive || ' ' || roles::text
         || ' using ' || coalesce(qual, '-') || ' check ' || coalesce(with_check, '-')
    from pg_policies where schemaname = any(:schemas)
  union all
  select 'constraints', c.conrelid::regclass::text || '.' || c.conname || ' ' || pg_get_constraintdef(c.oid)
    from pg_constraint c join s on s.oid = c.connamespace
  union all
  select 'indexes', pg_get_indexdef(i.indexrelid)
    from pg_index i join pg_class c on c.oid = i.indexrelid join s on s.oid = c.relnamespace
  union all
  select 'columns', a.attrelid::regclass::text || '.' || a.attname || ' ' || format_type(a.atttypid, a.atttypmod)
         || case when a.attnotnull then ' not null' else '' end || ' ' || coalesce(pg_get_expr(d.adbin, d.adrelid), '')
    from pg_attribute a join pg_class c on c.oid = a.attrelid join s on s.oid = c.relnamespace
    left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
    where c.relkind in ('r', 'v', 'm', 'p') and a.attnum > 0 and not a.attisdropped
  union all
  select 'triggers', pg_get_triggerdef(t.oid)
    from pg_trigger t join pg_class c on c.oid = t.tgrelid join s on s.oid = c.relnamespace where not t.tgisinternal
  union all
  select 'enums', t.typname || ' ' || string_agg(e.enumlabel, ',' order by e.enumsortorder)
    from pg_enum e join pg_type t on t.oid = e.enumtypid join s on s.oid = t.typnamespace group by t.typname
  union all
  -- Grants other than the owner's own, so a restore under another owner still compares equal.
  select 'grants', o.obj || ' ' || coalesce(r.rolname, 'PUBLIC') || ' ' || a.privilege_type || case when a.is_grantable then ' +grant' else '' end
    from (
      select c.oid::regclass::text as obj, coalesce(c.relacl, acldefault(case when c.relkind = 'S' then 's' else 'r' end::"char", c.relowner)) as acl, c.relowner as owner
        from pg_class c join s on s.oid = c.relnamespace where c.relkind in ('r', 'v', 'm', 'p', 'S')
      union all
      select s.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')', coalesce(p.proacl, acldefault('f', p.proowner)), p.proowner
        from pg_proc p join s on s.oid = p.pronamespace
      union all
      select 'schema ' || n.nspname, coalesce(n.nspacl, acldefault('n', n.nspowner)), n.nspowner
        from pg_namespace n join s on s.oid = n.oid
    ) o, aclexplode(o.acl) a left join pg_roles r on r.oid = a.grantee
    where a.grantee <> o.owner
  union all
  select 'rls', c.oid::regclass::text || ' ' || c.relrowsecurity || ' ' || c.relforcerowsecurity
    from pg_class c join s on s.oid = c.relnamespace where c.relkind = 'r'
)
select json_build_object(
  'created_at', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
  'server_version', current_setting('server_version'),
  'counts', (select coalesce(json_object_agg(t.k, t.n order by t.k), '{}') from (
     select table_schema || '.' || table_name as k,
            (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', table_schema, table_name), false, true, '')))[1]::text::bigint as n
     from information_schema.tables
     where table_schema = any(:schemas) and table_type = 'BASE TABLE') t),
  'policies', (select count(*) from pg_policies where schemaname = any(:schemas)),
  'schema', (select json_object_agg(kind, json_build_object('n', n, 'md5', h) order by kind) from (
     select kind, count(*) as n, md5(string_agg(d, E'\n' order by d)) as h from defs group by kind) k)
);
