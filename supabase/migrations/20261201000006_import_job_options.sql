-- Import job options (e.g. default login password for member/staff provisioning)
alter table public.import_jobs
  add column if not exists options jsonb not null default '{}'::jsonb;
