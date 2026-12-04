-- The subscription migration revoked EXECUTE on get_app_runtime_config from
-- PUBLIC and only re-granted it to anon/authenticated, which stripped the
-- Edge Functions' service_role. Restore it. Idempotent.

grant execute on function public.get_app_runtime_config(text, text) to service_role;
