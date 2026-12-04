import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
};

function compareSemver(a: string, b: string): number {
  const pa = a.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i += 1) {
    const va = pa[i] ?? 0;
    const vb = pb[i] ?? 0;
    if (va < vb) return -1;
    if (va > vb) return 1;
  }
  return 0;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'GET') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  try {
    const url = new URL(req.url);
    const platformParam = (url.searchParams.get('platform') || 'web').toLowerCase();
    const platform =
      platformParam === 'ios' || platformParam === 'android' || platformParam === 'web'
        ? platformParam
        : 'web';
    const currentVersion = url.searchParams.get('version') || '1.0.0';
    const tenantSlug = url.searchParams.get('tenant') || null;

    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const supabase = createClient(supabaseUrl, serviceKey);

    const { data, error } = await supabase.rpc('get_app_runtime_config', {
      p_platform: platform,
      p_tenant_slug: tenantSlug,
    });

    if (error) {
      throw error;
    }

    const cfg = (data ?? {}) as {
      tenantId?: string | null;
      tenantSlug?: string | null;
      maintenanceMode?: boolean;
      maintenanceMessage?: string | null;
      maintenanceUntil?: string | null;
      minVersion?: string;
      latestVersion?: string;
      forceUpdate?: boolean;
      updateUrl?: string | null;
    };

    const minVersion = cfg.minVersion || '1.0.0';
    const latestVersion = cfg.latestVersion || minVersion;
    const belowMin = compareSemver(currentVersion, minVersion) < 0;
    const belowLatest = compareSemver(currentVersion, latestVersion) < 0;

    return new Response(
      JSON.stringify({
        platform,
        currentVersion,
        minVersion,
        latestVersion,
        forceUpdate: Boolean(cfg.forceUpdate && belowMin) || belowMin,
        updateAvailable: belowLatest,
        updateUrl: cfg.updateUrl ?? null,
        maintenanceMode: Boolean(cfg.maintenanceMode),
        maintenanceMessage: cfg.maintenanceMessage ?? null,
        maintenanceUntil: cfg.maintenanceUntil ?? null,
        tenantId: cfg.tenantId ?? null,
        tenantSlug: cfg.tenantSlug ?? null,
      }),
      {
        status: 200,
        headers: {
          ...corsHeaders,
          'Content-Type': 'application/json',
          'Cache-Control': 'public, max-age=30',
        },
      }
    );
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : typeof err === 'object' && err !== null && 'message' in err
          ? String((err as { message: unknown }).message)
          : String(err);
    return new Response(
      JSON.stringify({ error: message }),
      {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    );
  }
});
