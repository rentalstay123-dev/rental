import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import Papa from 'npm:papaparse@5.4.1';
import * as XLSX from 'npm:xlsx@0.18.5';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const RATE_WINDOW_MS = 60_000;
const RATE_MAX_CALLS = 60;
const rateBuckets = new Map<string, number[]>();

function checkRateLimit(userId: string): boolean {
  const now = Date.now();
  const recent = (rateBuckets.get(userId) ?? []).filter((ts) => now - ts < RATE_WINDOW_MS);
  if (recent.length >= RATE_MAX_CALLS) return false;
  recent.push(now);
  rateBuckets.set(userId, recent);
  return true;
}

function jsonResp(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return jsonResp({ error: 'Method not allowed' }, 405);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const authHeader = req.headers.get('Authorization');

  if (!authHeader) {
    return jsonResp({ error: 'Missing Authorization header' }, 401);
  }

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
  });
  const adminClient = createClient(supabaseUrl, serviceKey);

  try {
    const { data: userData, error: authErr } = await userClient.auth.getUser();
    if (authErr || !userData?.user) {
      return jsonResp({ error: 'Invalid or expired session' }, 401);
    }

    const callerId = userData.user.id;
    if (!checkRateLimit(callerId)) {
      return jsonResp({ error: 'Rate limit exceeded. Please wait a minute.' }, 429);
    }

    const { data: roleRow } = await adminClient
      .from('user_roles')
      .select('role')
      .eq('user_id', callerId)
      .maybeSingle();

    const callerRole = roleRow?.role;
    const allowedPortalRoles = ['platform_admin', 'tenant_admin', 'tenant_operator', 'support', 'billing'];
    if (!callerRole || !allowedPortalRoles.includes(callerRole)) {
      return jsonResp({ error: 'Access denied: elevated portal role required' }, 403);
    }

    const { data: memberRow } = await adminClient
      .from('tenant_members')
      .select('tenant_id, role')
      .eq('user_id', callerId)
      .eq('status', 'active')
      .eq('role', callerRole)
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle();

    const isPlatformAdmin = callerRole === 'platform_admin';
    const derivedTenantId: string | null = memberRow?.tenant_id ?? null;

    const payload = await req.json();
    const action = String(payload?.action ?? '');
    const requestId = String(payload?.requestId ?? crypto.randomUUID());

    // Never trust client-supplied tenantId unless caller is platform_admin
    const targetTenantId: string | null = isPlatformAdmin
      ? (payload?.tenantId ?? derivedTenantId)
      : derivedTenantId;

    if (action === 'create_tenant') {
      if (!isPlatformAdmin) return jsonResp({ error: 'Forbidden: platform_admin only' }, 403);
      const { name, plan = 'starter', ownerEmail, password, logoUrl, brandColor = '#4B0082' } = payload;
      if (!name || !ownerEmail) {
        return jsonResp({ error: 'name and ownerEmail are required' }, 400);
      }
      const providedPassword = typeof password === 'string' ? password.trim() : '';
      if (providedPassword.length < 6) {
        return jsonResp({ error: 'A password of at least 6 characters is required' }, 400);
      }

      const baseSlug =
        String(name)
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 48) || 'property';
      let slug = baseSlug;
      for (let attempt = 2; ; attempt += 1) {
        const { data: clash } = await adminClient
          .from('tenants')
          .select('id')
          .eq('slug', slug)
          .maybeSingle();
        if (!clash) break;
        slug = `${baseSlug}-${attempt}`;
      }

      // Look up or invite/create owner user
      let ownerUserId: string | null = null;
      let ownerTempPassword: string | null = null;
      let ownerCreated = false;
      const { data: existingUsers } = await adminClient.auth.admin.listUsers({ perPage: 200 });
      const existing = existingUsers?.users?.find(
        (u: { email?: string; id: string }) =>
          (u.email || '').toLowerCase() === String(ownerEmail).trim().toLowerCase()
      );
      if (existing) {
        // Never take over an existing account: resetting its password and overwriting
        // its workspace profile would lock out (and wipe bank details of) a real owner.
        return jsonResp(
          {
            error:
              'This email already has an account. Use a new email for a new property, or ask the platform team to link the existing owner.',
          },
          409
        );
      } else {
        const { data: createdUser, error: createErr } = await adminClient.auth.admin.createUser({
          email: String(ownerEmail).trim(),
          password: providedPassword,
          email_confirm: true,
          user_metadata: { role: 'owner', propertyName: name },
        });
        if (createErr) throw createErr;
        ownerUserId = createdUser.user?.id ?? null;
        ownerTempPassword = providedPassword;
        ownerCreated = true;
      }

      const { data: tenant, error: tenantErr } = await adminClient
        .from('tenants')
        .insert({
          name: String(name).trim(),
          slug: String(slug).trim().toLowerCase(),
          plan,
          status: 'active',
          owner_user_id: ownerUserId,
          logo_url: logoUrl ?? null,
          brand_color: brandColor,
          subscription_active: true,
          subscription_expires_at: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString(),
        })
        .select('*')
        .single();

      if (tenantErr) throw tenantErr;

      if (ownerUserId) {
        await adminClient.from('user_roles').upsert({ user_id: ownerUserId, role: 'tenant_admin' });
        await adminClient.from('tenant_members').upsert({
          tenant_id: tenant.id,
          user_id: ownerUserId,
          role: 'tenant_admin',
          status: 'active',
        });

        const welcomeNotice = {
          id: `sys-welcome-${Date.now()}`,
          type: 'system',
          title: `Welcome to ${tenant.name}`,
          senderName: 'Luvora Platform',
          tag: 'System',
          message: `Your property workspace (${tenant.slug}) has been provisioned.`,
          time: 'Just now',
          createdAt: Date.now(),
          isRead: false,
        };

        await adminClient.from('workspaces').upsert({
          user_id: ownerUserId,
          tenant_id: tenant.id,
          role: 'owner',
          profile: {
            fullName: '',
            email: String(ownerEmail).trim(),
            phone: '',
            propertyName: tenant.name,
            bankName: '',
            accountHolder: '',
            accountNumber: '',
            ifscCode: '',
            biometricEnabled: false,
            alertsEnabled: true,
          },
          notifications: [welcomeNotice],
          initialized: true,
          updated_at: new Date().toISOString(),
        });
      }

      await adminClient.from('audit_log').insert({
        tenant_id: tenant.id,
        actor_user_id: callerId,
        actor_role: callerRole,
        action: 'create_tenant',
        entity_type: 'tenants',
        entity_id: tenant.id,
        after_data: tenant,
        request_id: requestId,
      });

      return jsonResp({
        ok: true,
        tenant,
        owner: ownerUserId
          ? {
              email: String(ownerEmail).trim().toLowerCase(),
              userId: ownerUserId,
              role: 'tenant_admin',
              created: ownerCreated,
              tempPassword: ownerTempPassword,
            }
          : null,
      });
    }

    if (action === 'bulk_tenant_status') {
      if (!isPlatformAdmin) return jsonResp({ error: 'Forbidden: platform_admin only' }, 403);
      const { tenantIds, status, reason } = payload;
      if (!Array.isArray(tenantIds) || tenantIds.length === 0 || !reason) {
        return jsonResp({ error: 'tenantIds and reason are required' }, 400);
      }
      const { error } = await adminClient
        .from('tenants')
        .update({ status, updated_at: new Date().toISOString() })
        .in('id', tenantIds);
      if (error) throw error;

      for (const tid of tenantIds) {
        await adminClient.from('audit_log').insert({
          tenant_id: tid,
          actor_user_id: callerId,
          actor_role: callerRole,
          action: `bulk_tenant_${status}`,
          entity_type: 'tenants',
          entity_id: tid,
          reason,
          after_data: { status },
          request_id: requestId,
        });
      }
      return jsonResp({ ok: true, updated: tenantIds.length });
    }

    if (action === 'assign_role') {
      if (!isPlatformAdmin && callerRole !== 'tenant_admin') {
        return jsonResp({ error: 'Forbidden' }, 403);
      }
      const { targetUserId, newRole, reason = 'Role updated via Developer Portal' } = payload;
      const assignableRoles = ['owner', 'customer', 'tenant_operator', 'support', 'billing'];
      const platformAssignableRoles = [...assignableRoles, 'tenant_admin'];
      if (!targetUserId || !newRole) return jsonResp({ error: 'targetUserId and newRole are required' }, 400);
      if (!(isPlatformAdmin ? platformAssignableRoles : assignableRoles).includes(newRole)) {
        return jsonResp({ error: 'Role cannot be assigned by this caller' }, 403);
      }
      if (!targetTenantId && !isPlatformAdmin) {
        return jsonResp({ error: 'No tenant context' }, 400);
      }
      if (!isPlatformAdmin) {
        const { data: otherMemberships } = await adminClient
          .from('tenant_members')
          .select('tenant_id')
          .eq('user_id', targetUserId)
          .eq('status', 'active')
          .neq('tenant_id', targetTenantId);
        if (otherMemberships?.length) {
          return jsonResp({ error: 'Target user belongs to another tenant; platform admin required' }, 403);
        }
      }

      const { data: beforeRole } = await adminClient
        .from('user_roles')
        .select('*')
        .eq('user_id', targetUserId)
        .maybeSingle();

      await adminClient.from('user_roles').upsert({
        user_id: targetUserId,
        role: newRole,
        updated_at: new Date().toISOString(),
      });

      if (targetTenantId) {
        await adminClient.from('tenant_members').upsert(
          {
            tenant_id: targetTenantId,
            user_id: targetUserId,
            role: newRole,
            status: 'active',
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'tenant_id,user_id' }
        );
      }

      await adminClient.from('audit_log').insert({
        tenant_id: targetTenantId,
        actor_user_id: callerId,
        actor_role: callerRole,
        action: 'assign_role',
        entity_type: 'user_roles',
        entity_id: targetUserId,
        reason,
        before_data: beforeRole,
        after_data: { user_id: targetUserId, role: newRole },
        request_id: requestId,
      });

      return jsonResp({ ok: true });
    }

    if (action === 'create_credentials') {
      if (!isPlatformAdmin && callerRole !== 'tenant_admin') {
        return jsonResp({ error: 'Forbidden' }, 403);
      }
      const {
        email: rawEmail,
        role,
        password: rawPassword,
        fullName = '',
        reason = 'Credentials created via Developer Portal',
      } = payload;
      const assignableRoles = ['owner', 'customer', 'tenant_operator', 'support', 'billing'];
      const platformAssignableRoles = [...assignableRoles, 'tenant_admin'];
      const email = String(rawEmail ?? '').trim().toLowerCase();
      if (!email || !role) return jsonResp({ error: 'email and role are required' }, 400);
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
        return jsonResp({ error: 'Please enter a valid email address' }, 400);
      }
      const password = typeof rawPassword === 'string' ? rawPassword.trim() : '';
      if (password.length < 6) {
        return jsonResp({ error: 'A password of at least 6 characters is required' }, 400);
      }
      if (!(isPlatformAdmin ? platformAssignableRoles : assignableRoles).includes(role)) {
        return jsonResp({ error: 'Role cannot be assigned by this caller' }, 403);
      }
      if (!targetTenantId) return jsonResp({ error: 'No tenant context' }, 400);

      let userId: string | null = null;
      let tempPassword: string | null = null;
      let created = false;

      const { data: existingUsers } = await adminClient.auth.admin.listUsers({ perPage: 1000 });
      const existing = existingUsers?.users?.find(
        (u: { email?: string; id: string }) => (u.email || '').toLowerCase() === email
      );
      if (existing) {
        // Only reset the password of someone already in this property. Otherwise any
        // property admin could take over another owner's (or a platform admin's) account.
        const { data: sameTenant } = await adminClient
          .from('tenant_members')
          .select('user_id')
          .eq('tenant_id', targetTenantId)
          .eq('user_id', existing.id)
          .maybeSingle();
        const { data: existingRole } = await adminClient
          .from('user_roles')
          .select('role')
          .eq('user_id', existing.id)
          .maybeSingle();
        const { data: ownsOtherTenant } = await adminClient
          .from('tenants')
          .select('id')
          .eq('owner_user_id', existing.id)
          .neq('id', targetTenantId)
          .limit(1)
          .maybeSingle();
        if (!sameTenant || existingRole?.role === 'platform_admin' || ownsOtherTenant) {
          return jsonResp(
            { error: 'This email already has an account elsewhere. Use a different email.' },
            409
          );
        }
        userId = existing.id;
        const { error: updErr } = await adminClient.auth.admin.updateUserById(userId, {
          password,
        });
        if (updErr) throw updErr;
        tempPassword = password;
      } else {
        const { data: createdUser, error: createErr } = await adminClient.auth.admin.createUser({
          email,
          password,
          email_confirm: true,
          user_metadata: { role, fullName, tenantId: targetTenantId },
        });
        if (createErr) throw createErr;
        userId = createdUser.user?.id ?? null;
        tempPassword = password;
        created = true;
      }
      if (!userId) return jsonResp({ error: 'Could not resolve user account' }, 500);

      const { data: beforeRole } = await adminClient
        .from('user_roles')
        .select('*')
        .eq('user_id', userId)
        .maybeSingle();

      await adminClient.from('user_roles').upsert({
        user_id: userId,
        role,
        updated_at: new Date().toISOString(),
      });

      await adminClient.from('tenant_members').upsert(
        {
          tenant_id: targetTenantId,
          user_id: userId,
          role,
          status: 'active',
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'tenant_id,user_id' }
      );

      if (role === 'customer') {
        const { data: existingCw } = await adminClient
          .from('customer_workspaces')
          .select('user_id')
          .eq('user_id', userId)
          .maybeSingle();
        if (!existingCw) {
          await adminClient.from('customer_workspaces').upsert({
            user_id: userId,
            tenant_id: targetTenantId,
            workspace_data: {
              profile: { fullName, email, phone: '', roomNumber: 'Unassigned' },
            },
            initialized: true,
            updated_at: new Date().toISOString(),
          });
        }
      }

      await adminClient.from('audit_log').insert({
        tenant_id: targetTenantId,
        actor_user_id: callerId,
        actor_role: callerRole,
        action: 'create_credentials',
        entity_type: 'user_roles',
        entity_id: userId,
        reason,
        before_data: beforeRole,
        after_data: { email, role, created, fullName },
        request_id: requestId,
      });

      return jsonResp({ ok: true, userId, email, role, created, tempPassword });
    }

    if (action === 'tenant_summary') {
      if (!targetTenantId) return jsonResp({ error: 'tenantId is required' }, 400);

      const { data: memberRows, error: memErr } = await adminClient
        .from('tenant_members')
        .select('id, user_id, role, status, created_at')
        .eq('tenant_id', targetTenantId)
        .order('created_at', { ascending: true });
      if (memErr) throw memErr;

      const memberUserIds = new Set(
        (memberRows ?? []).map((m: { user_id: string }) => m.user_id)
      );
      const { data: userList } = await adminClient.auth.admin.listUsers({ perPage: 1000 });
      const userMap = new Map<string, { email: string | null; fullName: string | null }>();
      for (const u of userList?.users ?? []) {
        if (!memberUserIds.has(u.id)) continue;
        const meta = (u.user_metadata ?? {}) as Record<string, unknown>;
        const fullName =
          (typeof meta.fullName === 'string' && meta.fullName) ||
          (typeof meta.displayName === 'string' && meta.displayName) ||
          (typeof meta.name === 'string' && meta.name) ||
          null;
        userMap.set(u.id, { email: u.email ?? null, fullName });
      }

      const members = (memberRows ?? []).map(
        (m: { id: string; user_id: string; role: string; status: string; created_at: string }) => {
          const info = userMap.get(m.user_id);
          return {
            id: m.id,
            user_id: m.user_id,
            role: m.role,
            status: m.status,
            email: info?.email ?? null,
            full_name: info?.fullName ?? null,
            created_at: m.created_at,
          };
        }
      );

      const { count: ownerWorkspaces } = await adminClient
        .from('workspaces')
        .select('user_id', { count: 'exact', head: true })
        .eq('tenant_id', targetTenantId);
      const { count: customerWorkspaces } = await adminClient
        .from('customer_workspaces')
        .select('user_id', { count: 'exact', head: true })
        .eq('tenant_id', targetTenantId);

      return jsonResp({
        ok: true,
        members,
        counts: {
          members: members.length,
          residents: members.filter((m) => m.role === 'customer').length,
          ownerWorkspaces: ownerWorkspaces ?? 0,
          customerWorkspaces: customerWorkspaces ?? 0,
        },
      });
    }

    if (action === 'list_owner_workspaces') {
      let query = adminClient
        .from('workspaces')
        .select('*')
        .order('updated_at', { ascending: false });
      if (targetTenantId) {
        query = query.eq('tenant_id', targetTenantId);
      } else if (!isPlatformAdmin) {
        return jsonResp({ error: 'tenantId is required' }, 400);
      }
      const { data, error } = await query;
      if (error) throw error;
      return jsonResp({ ok: true, workspaces: data ?? [] });
    }

    if (action === 'list_customer_workspaces') {
      let query = adminClient
        .from('customer_workspaces')
        .select('*')
        .order('updated_at', { ascending: false });
      if (targetTenantId) {
        query = query.eq('tenant_id', targetTenantId);
      } else if (!isPlatformAdmin) {
        return jsonResp({ error: 'tenantId is required' }, 400);
      }
      const { data, error } = await query;
      if (error) throw error;
      return jsonResp({ ok: true, workspaces: data ?? [] });
    }

    if (action === 'update_owner_workspace') {
      const { ownerUserId, column, value, reason } = payload;
      const allowedColumns = [
        'rooms',
        'staff',
        'transactions',
        'deposits',
        'notifications',
        'settings',
        'profile',
        'rent_records',
      ];
      if (!ownerUserId || !allowedColumns.includes(String(column))) {
        return jsonResp({ error: 'ownerUserId and a valid column are required' }, 400);
      }
      if (!targetTenantId && !isPlatformAdmin) {
        return jsonResp({ error: 'tenantId is required' }, 400);
      }
      const { data: ws } = await adminClient
        .from('workspaces')
        .select('user_id, tenant_id')
        .eq('user_id', ownerUserId)
        .maybeSingle();
      if (!ws) return jsonResp({ error: 'Workspace not found' }, 404);
      if (targetTenantId && ws.tenant_id !== targetTenantId) {
        return jsonResp({ error: 'Workspace does not belong to this property' }, 403);
      }
      const updatePayload: Record<string, unknown> = {
        [String(column)]: value,
        updated_at: new Date().toISOString(),
      };
      const { error } = await adminClient
        .from('workspaces')
        .update(updatePayload)
        .eq('user_id', ownerUserId);
      if (error) throw error;

      await adminClient.from('audit_log').insert({
        tenant_id: targetTenantId ?? ws.tenant_id ?? null,
        actor_user_id: callerId,
        actor_role: callerRole,
        action: String(payload?.actionName ?? `update_${column}`),
        entity_type: 'workspaces',
        entity_id: ownerUserId,
        reason: reason ?? null,
        after_data: { column, value },
        request_id: requestId,
      });

      return jsonResp({ ok: true });
    }

    if (action === 'upsert_customer_workspace') {
      const { userId, workspaceData } = payload;
      if (!userId || !workspaceData) {
        return jsonResp({ error: 'userId and workspaceData are required' }, 400);
      }
      if (!targetTenantId) {
        return jsonResp({ error: 'tenantId is required' }, 400);
      }
      const { error } = await adminClient.from('customer_workspaces').upsert({
        user_id: String(userId),
        tenant_id: targetTenantId,
        workspace_data: workspaceData,
        initialized: true,
        updated_at: new Date().toISOString(),
      });
      if (error) throw error;

      await adminClient.from('audit_log').insert({
        tenant_id: targetTenantId,
        actor_user_id: callerId,
        actor_role: callerRole,
        action: String(payload?.actionName ?? 'upsert_customer_workspace'),
        entity_type: 'customer_workspaces',
        entity_id: String(userId),
        request_id: requestId,
      });

      return jsonResp({ ok: true });
    }

    if (action === 'reset_workspace') {
      if (!isPlatformAdmin && callerRole !== 'tenant_admin') {
        return jsonResp({ error: 'Forbidden' }, 403);
      }
      const { ownerUserId, reason, confirmation } = payload;
      if (!ownerUserId || !reason || confirmation !== 'RESET') {
        return jsonResp({ error: 'ownerUserId, reason, and confirmation="RESET" are required' }, 400);
      }
      const { data: ws } = await adminClient
        .from('workspaces')
        .select('*')
        .eq('user_id', ownerUserId)
        .maybeSingle();

      if (!ws) return jsonResp({ error: 'Workspace not found' }, 404);
      if (!isPlatformAdmin && ws.tenant_id !== derivedTenantId) {
        return jsonResp({ error: 'Cross-tenant access denied' }, 403);
      }

      const nextState = {
        rooms: [],
        rent_records: {},
        deposits: {},
        transactions: [],
        notifications: [],
        staff: [],
        updated_at: new Date().toISOString(),
      };
      await adminClient.from('workspaces').update(nextState).eq('user_id', ownerUserId);

      await adminClient.from('audit_log').insert({
        tenant_id: ws.tenant_id,
        actor_user_id: callerId,
        actor_role: callerRole,
        action: 'reset_workspace',
        entity_type: 'workspaces',
        entity_id: ownerUserId,
        reason,
        before_data: ws,
        after_data: nextState,
        request_id: requestId,
      });

      return jsonResp({ ok: true });
    }

    if (action === 'start_impersonation') {
      if (!isPlatformAdmin && callerRole !== 'support' && callerRole !== 'tenant_admin') {
        return jsonResp({ error: 'Forbidden' }, 403);
      }
      const { targetUserId, reason } = payload;
      if (!targetUserId || !reason || !targetTenantId) {
        return jsonResp({ error: 'targetUserId, reason, and tenant context are required' }, 400);
      }

      const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
      const { data: sessionRow, error: impErr } = await adminClient
        .from('impersonation_sessions')
        .insert({
          tenant_id: targetTenantId,
          actor_user_id: callerId,
          target_user_id: targetUserId,
          reason,
          status: 'active',
          expires_at: expiresAt,
        })
        .select('*')
        .single();
      if (impErr) throw impErr;

      const { data: targetRole } = await adminClient
        .from('user_roles')
        .select('role')
        .eq('user_id', targetUserId)
        .maybeSingle();

      await adminClient.from('audit_log').insert({
        tenant_id: targetTenantId,
        actor_user_id: callerId,
        actor_role: callerRole,
        action: 'start_impersonation',
        entity_type: 'impersonation_sessions',
        entity_id: sessionRow.id,
        reason,
        after_data: { targetUserId, expiresAt },
        request_id: requestId,
      });

      return jsonResp({
        ok: true,
        session: sessionRow,
        targetRole: targetRole?.role ?? 'owner',
      });
    }

    if (action === 'exec_sql') {
      if (!isPlatformAdmin) return jsonResp({ error: 'Forbidden: platform_admin only' }, 403);
      const { sql } = payload;
      const started = Date.now();
      const { data, error } = await adminClient.rpc('dev_exec_readonly_sql', { p_sql: sql });
      if (error) return jsonResp({ error: error.message }, 400);
      const latencyMs = Date.now() - started;

      await adminClient.from('audit_log').insert({
        tenant_id: targetTenantId,
        actor_user_id: callerId,
        actor_role: callerRole,
        action: 'exec_readonly_sql',
        entity_type: 'sql_console',
        after_data: { sql, rowCount: Array.isArray(data) ? data.length : 0, latencyMs },
        request_id: requestId,
      });

      return jsonResp({ ok: true, rows: data ?? [], latencyMs });
    }

    if (action === 'test_rls') {
      if (!isPlatformAdmin) return jsonResp({ error: 'Forbidden: platform_admin only' }, 403);
      const { targetUserId, sql } = payload;
      const { data, error } = await adminClient.rpc('dev_test_rls_as_user', {
        p_user_id: targetUserId,
        p_sql: sql,
      });
      if (error) return jsonResp({ error: error.message }, 400);
      return jsonResp({ ok: true, rows: data ?? [] });
    }

    if (action === 'generate_export') {
      if (!['platform_admin', 'tenant_admin', 'tenant_operator', 'billing'].includes(callerRole)) {
        return jsonResp({ error: 'Forbidden' }, 403);
      }
      if (!targetTenantId) return jsonResp({ error: 'No tenant context' }, 400);

      const { entityType = 'rooms', format = 'csv', filters = {} } = payload;
      const { data: job, error: jobErr } = await adminClient
        .from('export_jobs')
        .insert({
          tenant_id: targetTenantId,
          created_by: callerId,
          entity_type: entityType,
          format,
          filters,
          status: 'processing',
        })
        .select('*')
        .single();
      if (jobErr) throw jobErr;

      let rows: Record<string, unknown>[] = [];
      if (entityType === 'audit_log') {
        const { data } = await adminClient
          .from('audit_log')
          .select('*')
          .eq('tenant_id', targetTenantId)
          .order('created_at', { ascending: false })
          .limit(2000);
        rows = (data ?? []) as Record<string, unknown>[];
      } else if (entityType === 'members') {
        const { data } = await adminClient
          .from('customer_workspaces')
          .select('user_id, workspace_data, updated_at')
          .eq('tenant_id', targetTenantId);
        rows = (data ?? []).map((cw: { user_id: string; workspace_data: unknown; updated_at: string }) => ({
          user_id: cw.user_id,
          name: (cw.workspace_data as Record<string, Record<string, unknown>>)?.profile?.fullName ?? '',
          email: (cw.workspace_data as Record<string, Record<string, unknown>>)?.profile?.email ?? '',
          phone: (cw.workspace_data as Record<string, Record<string, unknown>>)?.profile?.phone ?? '',
          roomNumber: (cw.workspace_data as Record<string, Record<string, unknown>>)?.room?.roomNumber ?? '',
          updated_at: cw.updated_at,
        }));
      } else {
        const { data } = await adminClient
          .from('workspaces')
          .select('*')
          .eq('tenant_id', targetTenantId);
        for (const ws of data ?? []) {
          if (entityType === 'rooms' && Array.isArray(ws.rooms)) rows.push(...ws.rooms);
          else if (entityType === 'staff' && Array.isArray(ws.staff)) rows.push(...ws.staff);
          else if (entityType === 'transactions' && Array.isArray(ws.transactions)) rows.push(...ws.transactions);
          else if (entityType === 'deposits' && ws.deposits) {
            rows.push(...Object.values(ws.deposits as Record<string, Record<string, unknown>>));
          } else if (entityType === 'workspaces') {
            rows.push(ws as Record<string, unknown>);
          }
        }
      }

      const path = `${targetTenantId}/${job.id}.${format}`;
      let blob: Blob;
      if (format === 'json') {
        blob = new Blob([JSON.stringify(rows, null, 2)], { type: 'application/json' });
      } else if (format === 'xlsx') {
        const wb = XLSX.utils.book_new();
        const ws = XLSX.utils.json_to_sheet(rows);
        XLSX.utils.book_append_sheet(wb, ws, entityType);
        const bytes = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
        blob = new Blob([bytes], {
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        });
      } else {
        const csv = Papa.unparse(rows);
        blob = new Blob([csv], { type: 'text/csv' });
      }

      await adminClient.storage.from('dev-exports').upload(path, blob, { upsert: true });
      const { data: signed } = await adminClient.storage.from('dev-exports').createSignedUrl(path, 3600);

      const { data: finishedJob } = await adminClient
        .from('export_jobs')
        .update({
          status: 'completed',
          storage_path: path,
          download_url: signed?.signedUrl ?? null,
          row_count: rows.length,
          completed_at: new Date().toISOString(),
        })
        .eq('id', job.id)
        .select('*')
        .single();

      await adminClient.from('audit_log').insert({
        tenant_id: targetTenantId,
        actor_user_id: callerId,
        actor_role: callerRole,
        action: 'generate_export',
        entity_type: entityType,
        entity_id: job.id,
        after_data: { format, rowCount: rows.length },
        request_id: requestId,
      });

      return jsonResp({ ok: true, job: finishedJob });
    }

    if (action === 'notify_scheduled_maintenance') {
      if (!isPlatformAdmin && callerRole !== 'tenant_admin') {
        return jsonResp({ error: 'Forbidden' }, 403);
      }
      if (!targetTenantId) return jsonResp({ error: 'No tenant context' }, 400);
      const { title, message, leadWindow = '24h' } = payload;

      const { data: workspaces } = await adminClient
        .from('workspaces')
        .select('user_id, notifications')
        .eq('tenant_id', targetTenantId);

      const now = Date.now();
      for (const ws of workspaces ?? []) {
        const currentNotices = Array.isArray(ws.notifications) ? ws.notifications : [];
        const newNotice = {
          id: `sys-maint-${leadWindow}-${now}`,
          type: 'system',
          title: title || `Scheduled Maintenance (${leadWindow} Notice)`,
          senderName: 'Luvora Platform',
          tag: 'Maintenance',
          message: message || 'Planned system maintenance is scheduled.',
          time: 'Just now',
          createdAt: now,
          isRead: false,
        };
        await adminClient
          .from('workspaces')
          .update({
            notifications: [newNotice, ...currentNotices],
            updated_at: new Date().toISOString(),
          })
          .eq('user_id', ws.user_id);
      }

      return jsonResp({ ok: true, notifiedWorkspaces: (workspaces ?? []).length });
    }

    if (action === 'set_subscription') {
      if (!isPlatformAdmin) return jsonResp({ error: 'Forbidden: platform_admin only' }, 403);
      if (!targetTenantId) return jsonResp({ error: 'No tenant context' }, 400);
      const { reason = 'Subscription updated via Developer Portal' } = payload;

      const { data: before } = await adminClient
        .from('tenants')
        .select('subscription_active, subscription_expires_at')
        .eq('id', targetTenantId)
        .maybeSingle();
      if (!before) return jsonResp({ error: 'Tenant not found' }, 404);

      const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };

      if ('active' in payload && typeof payload.active === 'boolean') {
        patch.subscription_active = payload.active;
      }
      if ('expiresAt' in payload) {
        patch.subscription_expires_at = payload.expiresAt ?? null;
      }
      if ('renewYears' in payload && typeof payload.renewYears === 'number' && payload.renewYears > 0) {
        const current = before.subscription_expires_at
          ? new Date(before.subscription_expires_at)
          : new Date();
        const base = current.getTime() > Date.now() ? current : new Date();
        const next = new Date(base);
        next.setFullYear(next.getFullYear() + payload.renewYears);
        patch.subscription_expires_at = next.toISOString();
        patch.subscription_active = true;
      }

      if (Object.keys(patch).length <= 1) {
        return jsonResp({ error: 'No subscription change supplied' }, 400);
      }

      const { data: tenant, error: subErr } = await adminClient
        .from('tenants')
        .update(patch)
        .eq('id', targetTenantId)
        .select('*')
        .single();
      if (subErr) throw subErr;

      await adminClient.from('audit_log').insert({
        tenant_id: targetTenantId,
        actor_user_id: callerId,
        actor_role: callerRole,
        action: 'set_subscription',
        entity_type: 'tenants',
        entity_id: targetTenantId,
        reason,
        before_data: before,
        after_data: {
          subscription_active: tenant.subscription_active,
          subscription_expires_at: tenant.subscription_expires_at,
        },
        request_id: requestId,
      });

      return jsonResp({ ok: true, tenant });
    }

    return jsonResp({ error: `Unknown action: ${action}` }, 400);
  } catch (err) {
    return jsonResp(
      { error: err instanceof Error ? err.message : 'dev-admin Edge Function error' },
      500
    );
  }
});
