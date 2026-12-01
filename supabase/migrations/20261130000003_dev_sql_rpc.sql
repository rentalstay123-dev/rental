-- Migration 3: Sandboxed read-only SQL console and RLS tester RPCs (service_role only).
-- Idempotent.

create or replace function private.dev_exec_readonly_sql(p_sql text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_clean text;
  v_rows jsonb;
begin
  if p_sql is null or length(trim(p_sql)) = 0 then
    raise exception 'SQL query is empty';
  end if;

  v_clean := regexp_replace(trim(p_sql), ';+\s*$', '');

  -- Reject multiple statements
  if position(';' in v_clean) > 0 then
    raise exception 'Multiple SQL statements are not allowed';
  end if;

  -- Must start with SELECT or WITH (CTE) or EXPLAIN
  if v_clean !~* '^(select|with|explain)\b' then
    raise exception 'Only read-only SELECT/WITH/EXPLAIN queries are permitted';
  end if;

  -- Reject DDL/DML keywords anywhere outside string literals (defense in depth alongside READ ONLY)
  if v_clean ~* '\m(insert|update|delete|drop|alter|create|truncate|grant|revoke|copy|vacuum|analyze|comment|do|call|execute)\M' then
    raise exception 'DDL/DML statements are forbidden in read-only console';
  end if;

  -- Enforce 30s timeout and read-only mode in this transaction/subtransaction
  perform set_config('statement_timeout', '30000', true);
  set local transaction read only;

  execute format(
    'select coalesce(jsonb_agg(row_to_json(t)), ''[]''::jsonb) from (select * from (%s) _q limit 1000) t',
    v_clean
  ) into v_rows;

  return coalesce(v_rows, '[]'::jsonb);
end $$;

revoke all on function private.dev_exec_readonly_sql(text) from public, anon, authenticated;
grant execute on function private.dev_exec_readonly_sql(text) to service_role;

create or replace function private.dev_test_rls_as_user(p_user_id text, p_sql text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_clean text;
  v_rows jsonb;
begin
  if p_user_id is null or length(trim(p_user_id)) = 0 then
    raise exception 'Target user_id is required';
  end if;
  if p_sql is null or length(trim(p_sql)) = 0 then
    raise exception 'SQL query is empty';
  end if;

  v_clean := regexp_replace(trim(p_sql), ';+\s*$', '');
  if position(';' in v_clean) > 0 then
    raise exception 'Multiple SQL statements are not allowed';
  end if;
  if v_clean !~* '^(select|with)\b' then
    raise exception 'Only SELECT/WITH queries are allowed in RLS tester';
  end if;
  if v_clean ~* '\m(insert|update|delete|drop|alter|create|truncate|grant|revoke|copy|do|call|execute)\M' then
    raise exception 'DDL/DML statements are forbidden in RLS tester';
  end if;

  perform set_config('statement_timeout', '15000', true);
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', trim(p_user_id), true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);

  execute format(
    'select coalesce(jsonb_agg(row_to_json(t)), ''[]''::jsonb) from (select * from (%s) _rls_q limit 200) t',
    v_clean
  ) into v_rows;

  return coalesce(v_rows, '[]'::jsonb);
end $$;

revoke all on function private.dev_test_rls_as_user(text, text) from public, anon, authenticated;
grant execute on function private.dev_test_rls_as_user(text, text) to service_role;

-- Public wrappers in public schema restricted strictly to service_role so PostgREST / Edge Functions can call .rpc()
create or replace function public.dev_exec_readonly_sql(p_sql text)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select private.dev_exec_readonly_sql(p_sql);
$$;
revoke all on function public.dev_exec_readonly_sql(text) from public, anon, authenticated;
grant execute on function public.dev_exec_readonly_sql(text) to service_role;

create or replace function public.dev_test_rls_as_user(p_user_id text, p_sql text)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select private.dev_test_rls_as_user(p_user_id, p_sql);
$$;
revoke all on function public.dev_test_rls_as_user(text, text) from public, anon, authenticated;
grant execute on function public.dev_test_rls_as_user(text, text) to service_role;
