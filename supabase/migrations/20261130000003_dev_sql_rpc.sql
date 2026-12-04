-- Migration 3: Sandboxed read-only SQL console and RLS tester RPCs (service_role only).
-- Idempotent.

do $$
begin
  if not exists (select 1 from pg_catalog.pg_roles where rolname = 'luvora_dev_readonly') then
    create role luvora_dev_readonly nologin nosuperuser nocreatedb nocreaterole noinherit noreplication bypassrls;
  else
    alter role luvora_dev_readonly nologin nosuperuser nocreatedb nocreaterole noinherit noreplication bypassrls;
  end if;
end $$;

grant luvora_dev_readonly to service_role;
revoke all on schema private from luvora_dev_readonly;
grant usage on schema public to luvora_dev_readonly;
grant select on all tables in schema public to luvora_dev_readonly;
alter default privileges in schema public grant select on tables to luvora_dev_readonly;
revoke all on all functions in schema public from luvora_dev_readonly;

create or replace function private.dev_exec_readonly_sql(p_sql text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_clean text;
  v_rows jsonb;
  v_read_only_role boolean;
  v_original_role text := current_setting('role');
  v_error text;
begin
  if p_sql is null or length(trim(p_sql)) = 0 then
    raise exception 'SQL query is empty';
  end if;

  v_clean := regexp_replace(trim(p_sql), ';+\s*$', '');

  -- Reject multiple statements
  if position(';' in v_clean) > 0 then
    raise exception 'Multiple SQL statements are not allowed';
  end if;

  if v_clean !~* '^select[[:space:]]+(\*|[a-z_][a-z0-9_]*([[:space:]]*,[[:space:]]*[a-z_][a-z0-9_]*)*)[[:space:]]+from[[:space:]]+(public\.)?[a-z_][a-z0-9_]*([[:space:]]+where[[:space:]]+[a-z_][a-z0-9_]*[[:space:]]*(=|<>|<=|>=|<|>)[[:space:]]*('[^']*'|[0-9]+|true|false|null))?([[:space:]]+order[[:space:]]+by[[:space:]]+[a-z_][a-z0-9_]*([[:space:]]+(asc|desc))?)?([[:space:]]+limit[[:space:]]+[0-9]+)?$' then
    raise exception 'Only simple read-only SELECT queries are permitted';
  end if;

  select rolsuper or rolcreatedb or rolcreaterole or rolreplication or not rolbypassrls
  into v_read_only_role
  from pg_catalog.pg_roles
  where rolname = 'luvora_dev_readonly';
  if v_read_only_role is null or v_read_only_role then
    raise exception 'Read-only SQL role is unavailable or misconfigured';
  end if;

  perform set_config('statement_timeout', '30000', true);
  perform set_config('role', 'luvora_dev_readonly', true);

  begin
    execute format(
      'select coalesce(jsonb_agg(row_to_json(t)), ''[]''::jsonb) from (select * from (%s) _q limit 1000) t',
      v_clean
    ) into v_rows;
  exception when others then
    get stacked diagnostics v_error = message_text;
    perform set_config('role', v_original_role, true);
    raise exception '%', v_error;
  end;

  perform set_config('role', v_original_role, true);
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
  if v_clean !~* '^select[[:space:]]+(\*|[a-z_][a-z0-9_]*([[:space:]]*,[[:space:]]*[a-z_][a-z0-9_]*)*)[[:space:]]+from[[:space:]]+(public\.)?[a-z_][a-z0-9_]*([[:space:]]+where[[:space:]]+[a-z_][a-z0-9_]*[[:space:]]*(=|<>|<=|>=|<|>)[[:space:]]*('[^']*'|[0-9]+|true|false|null))?([[:space:]]+order[[:space:]]+by[[:space:]]+[a-z_][a-z0-9_]*([[:space:]]+(asc|desc))?)?([[:space:]]+limit[[:space:]]+[0-9]+)?$' then
    raise exception 'Only simple read-only SELECT queries are permitted in RLS tester';
  end if;

  perform set_config('statement_timeout', '15000', true);
  perform set_config('role', 'authenticated', true);
  perform set_config('row_security', 'on', true);
  perform set_config('request.jwt.claim.sub', trim(p_user_id), true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', trim(p_user_id), 'role', 'authenticated')::text,
    true
  );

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
