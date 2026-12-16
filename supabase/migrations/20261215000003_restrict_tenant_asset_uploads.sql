-- The live database still had the loose "Authenticated upload tenant assets"
-- policy from 20261130000002, letting any owner upload into another
-- property's folder. Replace it with the folder-scoped policy that
-- 20261201000001 intended. Idempotent.
drop policy if exists "Authenticated upload tenant assets" on storage.objects;
drop policy if exists "Tenant users upload own tenant assets" on storage.objects;
create policy "Tenant users upload own tenant assets" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'tenant-assets'
    and (
      (select private.is_platform_admin())
      or (
        (storage.foldername(name))[1] = (select private.current_tenant_id())::text
        and (select private.current_user_role()) in ('tenant_admin', 'owner')
      )
    )
  );
