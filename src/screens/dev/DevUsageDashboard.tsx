import React, { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Palette, Radius, Typography } from '../../constants/theme';
import {
  fetchTenantCustomerWorkspaces,
  fetchTenantOwnerWorkspaces,
  fetchUsageMetrics,
} from '../../services/devPortalService';
import type { TenantUsage } from '../../types/devPortal';
import { useDevPortal } from './DevPortalContext';
import { DevBadge, DevCard, DevPageHeader } from './DevUiPrimitives';

const PLAN_DEFAULTS: Record<string, { rooms: number; users: number; imports: number; price: string }> = {
  starter: { rooms: 25, users: 50, imports: 1000, price: '₹1,999/mo' },
  growth: { rooms: 100, users: 250, imports: 10000, price: '₹4,999/mo' },
  pro: { rooms: 300, users: 1000, imports: 50000, price: '₹9,999/mo' },
  enterprise: { rooms: 2000, users: 10000, imports: 500000, price: 'Custom' },
};

export default function DevUsageDashboard({
  embedded = false,
  initialTab = 'usage',
}: {
  embedded?: boolean;
  initialTab?: 'usage' | 'billing';
}) {
  const { activeTenant, session, goBack } = useDevPortal();
  const [usage, setUsage] = useState<TenantUsage | null>(null);
  const [liveCounts, setLiveCounts] = useState({ rooms: 0, users: 0, transactions: 0 });

  const tenantId = activeTenant?.id ?? session.tenantId;
  const plan = activeTenant?.plan ?? 'starter';
  const limits = PLAN_DEFAULTS[plan] ?? PLAN_DEFAULTS.starter;

  const loadUsage = useCallback(async () => {
    const [rows, owners, customers] = await Promise.all([
      fetchUsageMetrics(tenantId).catch(() => []),
      fetchTenantOwnerWorkspaces(tenantId).catch(() => []),
      fetchTenantCustomerWorkspaces(tenantId).catch(() => []),
    ]);
    setUsage(rows[0] ?? null);
    let rooms = 0;
    let transactions = 0;
    for (const ws of owners) {
      rooms += Array.isArray(ws.rooms) ? ws.rooms.length : 0;
      transactions += Array.isArray(ws.transactions) ? ws.transactions.length : 0;
    }
    setLiveCounts({ rooms, users: owners.length + customers.length, transactions });
  }, [tenantId]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadUsage();
    }, 0);
    return () => clearTimeout(t);
  }, [loadUsage]);

  const roomsUsed = usage?.rooms_count || liveCounts.rooms;
  const usersUsed = usage?.users_count || liveCounts.users;
  const importsUsed = usage?.import_rows_month || 0;

  const renderBar = (label: string, used: number, max: number) => {
    const pct = Math.min(100, Math.round((used / Math.max(1, max)) * 100));
    return (
      <View style={styles.meterWrap}>
        <View style={styles.meterHead}>
          <Text style={styles.meterLabel}>{label}</Text>
          <Text style={styles.meterVal}>{used} / {max} ({pct}%)</Text>
        </View>
        <View style={styles.track}>
          <View style={[styles.fill, { width: `${pct}%` }]} />
        </View>
      </View>
    );
  };

  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.content}>
      {!embedded ? (
        <DevPageHeader
          title={initialTab === 'billing' ? 'Billing & Plan' : 'Usage & Quotas'}
          subtitle={activeTenant ? `${activeTenant.name} (${plan.toUpperCase()})` : 'Platform Summary'}
          onBack={goBack}
        />
      ) : null}

      <DevCard>
        <View style={styles.planTop}>
          <View>
            <Text style={styles.planName}>{plan.toUpperCase()} Plan</Text>
            <Text style={styles.planPrice}>{limits.price}</Text>
          </View>
          <DevBadge label={activeTenant?.status ?? 'active'} tone="success" />
        </View>
        {renderBar('Rooms Quota', roomsUsed, usage?.plan_limits?.maxRooms ?? limits.rooms)}
        {renderBar('Active Users Quota', usersUsed, usage?.plan_limits?.maxUsers ?? limits.users)}
        {renderBar('Monthly Import Rows', importsUsed, usage?.plan_limits?.maxImportRows ?? limits.imports)}
      </DevCard>

      <DevCard>
        <Text style={styles.sectionTitle}>Live Activity Counters</Text>
        <Text style={styles.line}>Transactions Recorded: {usage?.transactions_count || liveCounts.transactions}</Text>
        <Text style={styles.line}>API Calls (Month): {usage?.api_calls ?? 0}</Text>
        <Text style={styles.line}>
          Storage Used: {((usage?.storage_bytes ?? 0) / (1024 * 1024)).toFixed(2)} MB
        </Text>
      </DevCard>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 14, paddingBottom: 32 },
  planTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
  planName: { fontSize: Typography.fontSize.lg, fontWeight: '800', color: Palette.text },
  planPrice: { fontSize: Typography.fontSize.sm, fontWeight: '700', color: Palette.primary },
  meterWrap: { marginBottom: 12 },
  meterHead: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 },
  meterLabel: { fontSize: Typography.fontSize.sm, fontWeight: '600', color: Palette.text },
  meterVal: { fontSize: Typography.fontSize.xs, fontWeight: '700', color: Palette.textMuted },
  track: { height: 8, backgroundColor: Palette.border, borderRadius: Radius.pill, overflow: 'hidden' },
  fill: { height: '100%', backgroundColor: Palette.primary },
  sectionTitle: { fontSize: Typography.fontSize.md, fontWeight: '800', color: Palette.text, marginBottom: 8 },
  line: { fontSize: Typography.fontSize.sm, color: Palette.text, marginBottom: 4 },
});
