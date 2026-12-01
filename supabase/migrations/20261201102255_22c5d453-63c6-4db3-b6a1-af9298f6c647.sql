DROP POLICY IF EXISTS "Signed-in users read recorder state" ON public.ob_recorder_state;
REVOKE SELECT ON public.ob_recorder_state FROM anon, authenticated;
ALTER FUNCTION public.ob_retention_stats() SECURITY DEFINER;
REVOKE EXECUTE ON FUNCTION public.ob_retention_stats() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.ob_retention_stats() TO authenticated, service_role;