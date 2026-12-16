-- 1. Requests can be marked 'Rejected' (for example a payment report with the
--    wrong amount), not only Open / In Progress / Resolved.
-- 2. get_resident_room_from_owner() also returns the owner's name, phone and
--    payment details (UPI ID, bank account) so residents see where to pay rent.
--    Before, the resident's "Pay to" details were never filled in.
-- Idempotent.

do $$
declare c text;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.service_requests'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%status%'
  loop
    execute format('alter table public.service_requests drop constraint %I', c);
  end loop;
end $$;

alter table public.service_requests
  add constraint service_requests_status_check
  check (status in ('Open', 'In Progress', 'Resolved', 'Rejected'));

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
    -- Only what a resident needs to contact and pay the owner.
    'ownerContact', jsonb_build_object(
      'name', coalesce(nullif(c.owner_profile ->> 'fullName', ''), c.owner_profile ->> 'propertyName'),
      'phone', c.owner_profile ->> 'phone',
      'email', c.owner_profile ->> 'email',
      'bankName', c.owner_profile ->> 'bankName',
      'accountHolder', c.owner_profile ->> 'accountHolder',
      'accountNumber', c.owner_profile ->> 'accountNumber',
      'ifscCode', c.owner_profile ->> 'ifscCode',
      'upiId', c.owner_profile ->> 'upiId'),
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
      w.profile as owner_profile,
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
