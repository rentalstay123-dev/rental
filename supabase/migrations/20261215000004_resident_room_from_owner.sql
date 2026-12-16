-- Residents keep their own copy of their room in customer_workspaces, so
-- changes the owner makes (furnishings, uploaded agreement PDF) never reached
-- them. These functions let a signed-in resident read ONLY their own room's
-- entry from the owner's workspace, and download ONLY that room's agreement.
-- Rooms are matched by room number ("Room A101" = "A101" = "a-101").
-- Idempotent.

create or replace function private.normalize_room_number(p text)
returns text
language sql
immutable
set search_path = ''
as $$
  select regexp_replace(
    regexp_replace(lower(coalesce(p, '')), '^\s*room\s*', ''),
    '[^a-z0-9]', '', 'g'
  )
$$;

-- The owner's workspace settings/rooms and the resident's room number,
-- for the signed-in resident only.
create or replace function private.resident_owner_context()
returns table (owner_settings jsonb, owner_rooms jsonb, room_key text)
language sql
security definer
set search_path = ''
stable
as $$
  select
    w.settings,
    w.rooms,
    private.normalize_room_number(cw.workspace_data -> 'room' ->> 'roomNumber')
  from public.customer_workspaces cw
  join public.tenants t on t.id = cw.tenant_id
  join public.workspaces w on w.user_id = t.owner_user_id
  where cw.user_id = (select auth.uid()::text)
  limit 1
$$;
revoke all on function private.resident_owner_context() from public, anon, authenticated;
grant execute on function private.resident_owner_context() to authenticated;

-- Furnishings and the agreement record for the resident's own room.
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
      limit 1
    ), 'null'::jsonb),
    'agreement', coalesce((
      select jsonb_build_object(
        'fileName', a ->> 'fileName',
        'fileSize', a ->> 'fileSize',
        'uploadedAt', a ->> 'uploadedAt',
        'storagePath', a ->> 'storagePath'
      )
      from jsonb_array_elements(coalesce(c.owner_settings -> 'roomAgreements', '[]'::jsonb)) a
      where private.normalize_room_number(a ->> 'roomNumber') = c.room_key
        and a ->> 'storagePath' is not null
      limit 1
    ), 'null'::jsonb)
  )
  from private.resident_owner_context() c
  where c.room_key <> ''
$$;
revoke all on function public.get_resident_room_from_owner() from public, anon, authenticated;
grant execute on function public.get_resident_room_from_owner() to authenticated;

-- May the signed-in resident read this agreement file?
create or replace function private.resident_can_read_document(p_name text)
returns boolean
language sql
security definer
set search_path = ''
stable
as $$
  select exists (
    select 1
    from private.resident_owner_context() c,
      jsonb_array_elements(coalesce(c.owner_settings -> 'roomAgreements', '[]'::jsonb)) a
    where c.room_key <> ''
      and private.normalize_room_number(a ->> 'roomNumber') = c.room_key
      and a ->> 'storagePath' = p_name
  )
$$;
revoke all on function private.resident_can_read_document(text) from public, anon, authenticated;
grant execute on function private.resident_can_read_document(text) to authenticated;

drop policy if exists "Residents read own room agreement" on storage.objects;
create policy "Residents read own room agreement" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'tenant-documents'
    and (select private.resident_can_read_document(name))
  );
