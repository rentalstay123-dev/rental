-- Owner and resident data are separate JSON copies (workspaces vs
-- customer_workspaces), so requests and deposits never crossed between them.
--
-- 1. service_requests: ONE shared row per request, visible to the property's
--    owner/staff and to the resident(s) of that room. Replaces the per-side
--    JSON copies for new requests.
-- 2. get_resident_room_from_owner() now also returns the owner's deposit
--    record for the resident's room, so both sides show the same deposit.
--
-- Needs private.normalize_room_number, private.resident_owner_context and
-- private.can_manage_owner_files (20261215000002 / 20261215000004).
-- Idempotent.

create table if not exists public.service_requests (
  id text primary key default gen_random_uuid()::text,
  owner_user_id text not null,
  tenant_id uuid references public.tenants(id) on delete cascade,
  room_number text not null,
  room_key text generated always as (private.normalize_room_number(room_number)) stored,
  direction text not null check (direction in ('to_owner', 'to_resident')),
  created_by text not null default (auth.uid()::text),
  sender_name text,
  phone text,
  category text not null default 'Request',
  title text,
  message text not null,
  priority text not null default 'Normal' check (priority in ('Normal', 'Urgent')),
  status text not null default 'Open' check (status in ('Open', 'In Progress', 'Resolved')),
  assigned_staff text,
  owner_note text,
  amount numeric,
  payment_mode text,
  owner_read boolean not null default false,
  owner_dismissed boolean not null default false,
  resident_read boolean not null default false,
  created_at bigint not null default ((extract(epoch from now()) * 1000)::bigint),
  updated_at timestamptz not null default now()
);

create index if not exists service_requests_owner_idx
  on public.service_requests (owner_user_id, created_at desc);
create index if not exists service_requests_room_idx
  on public.service_requests (owner_user_id, room_key);

alter table public.service_requests enable row level security;

-- Is the signed-in user a resident of this owner's property who may see
-- requests for this room ('allrooms' = a notice to every room)?
create or replace function private.resident_sees_request(p_owner_id text, p_room_key text)
returns boolean
language sql
security definer
set search_path = ''
stable
as $$
  select exists (
    select 1
    from public.customer_workspaces cw
    join public.tenants t on t.id = cw.tenant_id
    where cw.user_id = (select auth.uid()::text)
      and t.owner_user_id = p_owner_id
      and (
        p_room_key = 'allrooms'
        or p_room_key = private.normalize_room_number(cw.workspace_data -> 'room' ->> 'roomNumber')
      )
  )
$$;
revoke all on function private.resident_sees_request(text, text) from public, anon, authenticated;
grant execute on function private.resident_sees_request(text, text) to authenticated;

-- Fill in ownership server-side so clients cannot spoof the property, room or author.
create or replace function private.service_requests_before_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner text;
  v_tenant uuid;
  v_room text;
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce((select auth.uid()::text), new.created_by);
    if new.direction = 'to_owner' then
      select t.owner_user_id, t.id, cw.workspace_data -> 'room' ->> 'roomNumber'
        into v_owner, v_tenant, v_room
      from public.customer_workspaces cw
      join public.tenants t on t.id = cw.tenant_id
      where cw.user_id = (select auth.uid()::text)
      limit 1;
      if v_owner is null then
        raise exception 'No property is linked to this resident account';
      end if;
      new.owner_user_id := v_owner;
      new.tenant_id := v_tenant;
      new.room_number := coalesce(nullif(v_room, ''), new.room_number);
    else
      select t.id into v_tenant
      from public.tenants t
      where t.owner_user_id = new.owner_user_id
      limit 1;
      new.tenant_id := v_tenant;
    end if;
  else
    -- Ownership and authorship never change after creation.
    new.owner_user_id := old.owner_user_id;
    new.tenant_id := old.tenant_id;
    new.room_number := old.room_number;
    new.direction := old.direction;
    new.created_by := old.created_by;
    new.created_at := old.created_at;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists service_requests_before_write on public.service_requests;
create trigger service_requests_before_write
  before insert or update on public.service_requests
  for each row execute function private.service_requests_before_write();

drop policy if exists "Service requests visible to property and room" on public.service_requests;
drop policy if exists "Residents and managers create service requests" on public.service_requests;
drop policy if exists "Residents and managers update service requests" on public.service_requests;
drop policy if exists "Authors and managers delete service requests" on public.service_requests;

create policy "Service requests visible to property and room" on public.service_requests
  for select to authenticated
  using (
    (select private.is_platform_admin())
    or (select private.can_manage_owner_files(owner_user_id))
    or (select private.resident_sees_request(owner_user_id, room_key))
  );

create policy "Residents and managers create service requests" on public.service_requests
  for insert to authenticated
  with check (
    (
      direction = 'to_owner'
      and created_by = (select auth.uid()::text)
      and (select private.resident_sees_request(owner_user_id, room_key))
    )
    or (
      direction = 'to_resident'
      and (
        (select private.is_platform_admin())
        or (select private.can_manage_owner_files(owner_user_id))
      )
    )
  );

create policy "Residents and managers update service requests" on public.service_requests
  for update to authenticated
  using (
    (select private.is_platform_admin())
    or (select private.can_manage_owner_files(owner_user_id))
    or (room_key <> 'allrooms' and (select private.resident_sees_request(owner_user_id, room_key)))
  )
  with check (
    (select private.is_platform_admin())
    or (select private.can_manage_owner_files(owner_user_id))
    or (room_key <> 'allrooms' and (select private.resident_sees_request(owner_user_id, room_key)))
  );

create policy "Authors and managers delete service requests" on public.service_requests
  for delete to authenticated
  using (
    (select private.is_platform_admin())
    or (select private.can_manage_owner_files(owner_user_id))
    or created_by = (select auth.uid()::text)
  );

grant select, insert, update, delete on public.service_requests to authenticated;

-- Live updates for both sides (Realtime applies the RLS policies above).
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'service_requests'
  ) then
    alter publication supabase_realtime add table public.service_requests;
  end if;
end $$;

-- Resident view of their room from the owner's workspace, now with deposit.
create or replace function public.get_resident_room_from_owner()
returns jsonb
language sql
security definer
set search_path = ''
stable
as $$
  select jsonb_build_object(
    'furnishings', coalesce((
      select r -> 'furnishings'
      from jsonb_array_elements(coalesce(c.owner_rooms, '[]'::jsonb)) r
      where private.normalize_room_number(r ->> 'roomNumber') = c.room_key
      limit 1), 'null'::jsonb),
    'depositAmount', coalesce((
      select r -> 'depositAmount'
      from jsonb_array_elements(coalesce(c.owner_rooms, '[]'::jsonb)) r
      where private.normalize_room_number(r ->> 'roomNumber') = c.room_key
      limit 1), 'null'::jsonb),
    'deposit', coalesce((
      select d.value
      from jsonb_each(coalesce(c.owner_deposits, '{}'::jsonb)) d
      where private.normalize_room_number(coalesce(d.value ->> 'roomNumber', d.key)) = c.room_key
      limit 1), 'null'::jsonb),
    'agreement', coalesce((
      select jsonb_build_object('fileName', a ->> 'fileName', 'fileSize', a ->> 'fileSize',
        'uploadedAt', a ->> 'uploadedAt', 'storagePath', a ->> 'storagePath')
      from jsonb_array_elements(coalesce(c.owner_settings -> 'roomAgreements', '[]'::jsonb)) a
      where private.normalize_room_number(a ->> 'roomNumber') = c.room_key
        and a ->> 'storagePath' is not null
      limit 1), 'null'::jsonb))
  from (
    select ctx.owner_settings, ctx.owner_rooms, ctx.room_key, w.deposits as owner_deposits
    from private.resident_owner_context() ctx
    join public.customer_workspaces cw on cw.user_id = (select auth.uid()::text)
    join public.tenants t on t.id = cw.tenant_id
    join public.workspaces w on w.user_id = t.owner_user_id
    limit 1
  ) c
  where c.room_key <> ''
$$;
revoke all on function public.get_resident_room_from_owner() from public, anon, authenticated;
grant execute on function public.get_resident_room_from_owner() to authenticated;
