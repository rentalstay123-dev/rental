-- Staff (tenant_operator) may update the owner's workspace for rent, rooms,
-- deposits and requests, but must not change the owner's profile (bank and
-- UPI details residents pay to) or the staff list and salaries.
-- Instead of rejecting the whole save, keep the stored values for those columns,
-- so a staff save that carries an older copy of them still goes through.

create or replace function private.keep_owner_only_workspace_columns()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null
     and auth.uid()::text is distinct from old.user_id::text
     and (select private.current_user_role()) in ('tenant_operator', 'support', 'billing') then
    new.profile := old.profile;
    new.staff := old.staff;
  end if;
  return new;
end;
$$;

revoke all on function private.keep_owner_only_workspace_columns() from public, anon, authenticated;

drop trigger if exists workspaces_keep_owner_only_columns on public.workspaces;
create trigger workspaces_keep_owner_only_columns
  before update on public.workspaces
  for each row execute function private.keep_owner_only_workspace_columns();
