-- Adds the owner's grace period so residents see Overdue at the same time as the owner.
-- Resident rent status came from the resident's own JSON copy, so payments the
-- resident made never reached the owner and the owner's records never reached
-- the resident. get_resident_room_from_owner() now also returns the owner's
-- room entry, its rent record and the rent cycle day, so the resident sees the
-- owner's rent status. Resident payments are filed as 'Rent payment' requests
-- in service_requests until the owner records them.
-- Idempotent.

create or replace function public.get_resident_room_from_owner()
returns jsonb
language sql
security definer
set search_path = ''
stable
as $$
  select jsonb_build_object(
    'furnishings', coalesce(c.owner_room -> 'furnishings', 'null'::jsonb),
    'depositAmount', coalesce(c.owner_room -> 'depositAmount', 'null'::jsonb),
    'ownerRoom', coalesce(c.owner_room, 'null'::jsonb),
    'rentMeta', coalesce(c.owner_rent_records -> (c.owner_room ->> 'id'), 'null'::jsonb),
    'rentCycleDay', coalesce(c.owner_settings -> 'rentCycleDay', 'null'::jsonb),
    'gracePeriod', coalesce(c.owner_settings -> 'gracePeriod', 'null'::jsonb),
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
    select
      ctx.owner_settings,
      ctx.room_key,
      w.deposits as owner_deposits,
      w.rent_records as owner_rent_records,
      (
        select r
        from jsonb_array_elements(coalesce(ctx.owner_rooms, '[]'::jsonb)) r
        where private.normalize_room_number(r ->> 'roomNumber') = ctx.room_key
        limit 1
      ) as owner_room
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
