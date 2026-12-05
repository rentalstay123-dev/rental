import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { Palette, Radius, Typography } from '../../constants/theme';
import {
  fetchTenantCustomerWorkspaces,
  fetchTenantOwnerWorkspaces,
  getTenantById,
  setTenantSubscription,
} from '../../services/devPortalService';
import type { Tenant } from '../../types/devPortal';
import { useDevPortal } from './DevPortalContext';
import { DevBadge, DevButton, DevCard, DevPageHeader, DevSkeletonList, DevToastBanner } from './DevUiPrimitives';
import { useShimmerGate } from '../../components/ShimmerLoader';

function formatDate(value: string | null): string {
  if (!value) return 'No expiry';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return 'No expiry';
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

function computeAccess(t: Tenant | null): boolean {
  if (!t) return true;
  if (!t.subscription_active) return false;
  if (!t.subscription_expires_at) return true;
  return new Date(t.subscription_expires_at).getTime() > Date.now();
}

export default function DevUsageDashboard({
  embedded = false,
  initialTab = 'usage',
}: {
  embedded?: boolean;
  initialTab?: 'usage' | 'billing';
}) {
  const { activeTenant, setActiveTenant, session, goBack, isPlatformAdmin, navigate } = useDevPortal();
  const [tenant, setTenant] = useState<Tenant | null>(activeTenant);
  const [counts, setCounts] = useState({ rooms: 0, users: 0, transactions: 0 });
  const [accessAllowed, setAccessAllowed] = useState(true);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(Boolean(activeTenant?.id ?? session.tenantId));
  const [toast, setToast] = useState<{ msg: string; type: 'info' | 'success' | 'error' } | null>(null);
  const showSkeleton = useShimmerGate(loading);

  const tenantId = tenant?.id ?? activeTenant?.id ?? session.tenantId;

  const load = useCallback(async () => {
    if (!tenantId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [t, owners, customers] = await Promise.all([
        getTenantById(tenantId).catch(() => null),
        fetchTenantOwnerWorkspaces(tenantId).catch(() => []),
        fetchTenantCustomerWorkspaces(tenantId).catch(() => []),
      ]);
      if (t) {
        setTenant(t);
        setActiveTenant(t);
      }
      setAccessAllowed(computeAccess(t));
      let rooms = 0;
      let transactions = 0;
      for (const ws of owners) {
        rooms += Array.isArray(ws.rooms) ? ws.rooms.length : 0;
        transactions += Array.isArray(ws.transactions) ? ws.transactions.length : 0;
      }
      setCounts({ rooms, users: owners.length + customers.length, transactions });
    } finally {
      setLoading(false);
    }
  }, [tenantId, setActiveTenant]);

  useEffect(() => {
    const t = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(t);
  }, [load]);

  const statusBadge = useMemo(() => {
    if (!tenant) return { label: 'unknown', tone: 'default' as const };
    if (!tenant.subscription_active) return { label: 'paused', tone: 'danger' as const };
    if (!accessAllowed) return { label: 'expired', tone: 'danger' as const };
    return { label: 'active', tone: 'success' as const };
  }, [tenant, accessAllowed]);

  const runAction = useCallback(
    async (params: { active?: boolean; renewYears?: number; reason: string; success: string }) => {
      if (!tenantId) return;
      setBusy(true);
      try {
        const updated = await setTenantSubscription({
          tenantId,
          active: params.active,
          renewYears: params.renewYears,
          reason: params.reason,
        });
        setTenant(updated);
        setActiveTenant(updated);
        setAccessAllowed(computeAccess(updated));
        setToast({ msg: params.success, type: 'success' });
      } catch (err) {
        setToast({
          msg: err instanceof Error ? err.message : 'Subscription update failed',
          type: 'error',
        });
      } finally {
        setBusy(false);
      }
    },
    [tenantId, setActiveTenant]
  );

  const handleToggle = useCallback(
    (next: boolean) => {
      void runAction({
        active: next,
        renewYears: next && !accessAllowed ? 1 : undefined,
        reason: next ? 'Subscription switched on via Developer Portal' : 'Subscription switched off via Developer Portal',
        success: next ? 'Subscription switched on' : 'Subscription switched off',
      });
    },
    [runAction, accessAllowed]
  );

  const handleRenew = useCallback(() => {
    void runAction({
      renewYears: 1,
      reason: 'Annual subscription renewed via Developer Portal',
      success: 'Subscription renewed for 1 year',
    });
  }, [runAction]);

  if (!tenantId) {
    return (
      <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.content}>
        {!embedded ? (
          <DevPageHeader title="Subscription" subtitle="Platform Summary" onBack={goBack} />
        ) : null}
        <DevCard>
          <Text style={styles.sectionTitle}>Select a property</Text>
          <Text style={styles.line}>
            Pick a property to view or manage its yearly subscription.
          </Text>
          <View style={{ height: 10 }} />
          <DevButton label="Open Properties" icon="layers" onPress={() => navigate('TenantList')} />
        </DevCard>
      </ScrollView>
    );
  }

  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.content}>
      {!embedded ? (
        <DevPageHeader
          title="Subscription"
          subtitle={tenant ? tenant.name : 'Platform Summary'}
          onBack={goBack}
        />
      ) : null}

      <DevToastBanner
        message={toast?.msg ?? null}
        type={toast?.type ?? 'info'}
        onDismiss={() => setToast(null)}
      />

      {showSkeleton ? (
        <DevSkeletonList count={4} />
      ) : (
        <>
      <DevCard>
        <View style={styles.cardHead}>
          <Text style={styles.cardHeadTitle}>Yearly Subscription</Text>
          <DevBadge label={statusBadge.label} tone={statusBadge.tone} />
        </View>

        <View style={styles.toggleRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.toggleLabel}>Subscription access</Text>
            <Text style={styles.toggleSub}>
              {tenant?.subscription_active ? 'Switched on' : 'Switched off'} · Whole property (owner + residents)
            </Text>
          </View>
          <Switch
            value={Boolean(tenant?.subscription_active)}
            onValueChange={handleToggle}
            disabled={!isPlatformAdmin || busy}
            trackColor={{ false: Palette.border, true: Palette.secondary }}
            thumbColor={tenant?.subscription_active ? Palette.primary : Palette.surface}
          />
        </View>

        <View style={styles.metaRow}>
          <Text style={styles.metaLabel}>Expires</Text>
          <Text style={styles.metaValue}>{formatDate(tenant?.subscription_expires_at ?? null)}</Text>
        </View>
        <View style={styles.metaRow}>
          <Text style={styles.metaLabel}>App access</Text>
          <Text style={[styles.metaValue, { color: accessAllowed ? Palette.status.active.text : Palette.status.overdue.text }]}>
            {accessAllowed ? 'Granted' : 'Blocked'}
          </Text>
        </View>

        {!isPlatformAdmin ? (
          <Text style={styles.readOnly}>Read-only: platform_admin required to change the subscription.</Text>
        ) : (
          <View style={styles.actions}>
            <DevButton
              label="Renew +1 Year"
              icon="calendar"
              onPress={handleRenew}
              loading={busy}
            />
          </View>
        )}
      </DevCard>

      <DevCard>
        <Text style={styles.sectionTitle}>Workspace Snapshot</Text>
        <Text style={styles.line}>Residents & owners: {counts.users}</Text>
        <Text style={styles.line}>Rooms: {counts.rooms}</Text>
        <Text style={styles.line}>Transactions recorded: {counts.transactions}</Text>
      </DevCard>

      {initialTab === 'billing' ? (
        <Text style={styles.footnote}>Billing is handled per yearly subscription cycle.</Text>
      ) : null}
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 14, paddingBottom: 32 },
  cardHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
  cardHeadTitle: { fontSize: Typography.fontSize.lg, fontWeight: '800', color: Palette.text },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: Palette.tint,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: Radius.sm,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 12,
  },
  toggleLabel: { fontSize: Typography.fontSize.base, fontWeight: '700', color: Palette.text },
  toggleSub: { fontSize: Typography.fontSize.xs, color: Palette.textMuted, marginTop: 2 },
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: Palette.divider,
  },
  metaLabel: { fontSize: Typography.fontSize.sm, color: Palette.textMuted, fontWeight: '600' },
  metaValue: { fontSize: Typography.fontSize.base, color: Palette.text, fontWeight: '700' },
  readOnly: { fontSize: Typography.fontSize.sm, color: Palette.textMuted, marginTop: 12 },
  actions: { marginTop: 14, flexDirection: 'row', gap: 10 },
  sectionTitle: { fontSize: Typography.fontSize.md, fontWeight: '800', color: Palette.text, marginBottom: 8 },
  line: { fontSize: Typography.fontSize.sm, color: Palette.text, marginBottom: 4 },
  footnote: { fontSize: Typography.fontSize.xs, color: Palette.textMuted, textAlign: 'center', marginTop: 4 },
});
