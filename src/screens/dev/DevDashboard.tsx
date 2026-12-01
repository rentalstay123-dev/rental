import React, { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Palette, Radius, Typography } from '../../constants/theme';
import {
  fetchAppLogs,
  fetchTenantCustomerWorkspaces,
  fetchTenantOwnerWorkspaces,
  listTenants,
  runHealthCheck,
  type HealthCheckResult,
} from '../../services/devPortalService';
import type { DevPortalPage } from '../../types/devPortal';
import { useDevPortal } from './DevPortalContext';
import { DevBadge, DevCard, DevPageHeader, DevSkeletonList } from './DevUiPrimitives';

interface DashboardTile {
  page: DevPortalPage;
  label: string;
  icon: keyof typeof Feather.glyphMap;
  roles?: string[];
}

const MODULE_TILES: DashboardTile[] = [
  { page: 'TenantList', label: 'Tenants', icon: 'layers', roles: ['platform_admin'] },
  { page: 'CreateTenant', label: 'New Tenant', icon: 'plus-circle', roles: ['platform_admin'] },
  { page: 'MemberList', label: 'Members', icon: 'users' },
  { page: 'RoomList', label: 'Rooms', icon: 'grid' },
  { page: 'StaffList', label: 'Staff', icon: 'briefcase' },
  { page: 'TransactionList', label: 'Transactions', icon: 'dollar-sign' },
  { page: 'DepositList', label: 'Deposits', icon: 'shield' },
  { page: 'RequestList', label: 'Requests', icon: 'tool' },
  { page: 'NotificationComposer', label: 'Notify', icon: 'bell' },
  { page: 'PolicyEditor', label: 'Policy & Rules', icon: 'file-text' },
  { page: 'Reports', label: 'Reports', icon: 'bar-chart-2' },
  { page: 'DataBrowser', label: 'Data Browser', icon: 'database' },
  { page: 'ImportWizard', label: 'Import Wizard', icon: 'upload' },
  { page: 'ExportWizard', label: 'Export Wizard', icon: 'download' },
  { page: 'ConfigEditor', label: 'Config & Flags', icon: 'sliders' },
  { page: 'AuditLog', label: 'Audit Log', icon: 'activity' },
  { page: 'UsageDashboard', label: 'Usage & Billing', icon: 'pie-chart' },
  { page: 'SupportTools', label: 'Support Tools', icon: 'life-buoy' },
  { page: 'SqlConsole', label: 'SQL Console', icon: 'terminal', roles: ['platform_admin'] },
  { page: 'RlsTester', label: 'RLS Tester', icon: 'lock', roles: ['platform_admin'] },
  { page: 'FlagPlayground', label: 'Flag Playground', icon: 'flag' },
  { page: 'LogViewer', label: 'Logs & Health', icon: 'server' },
];

export default function DevDashboard() {
  const { session, activeTenant, setActiveTenant, navigate, isPlatformAdmin } = useDevPortal();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [stats, setStats] = useState({
    tenantsCount: 0,
    usersCount: 0,
    roomsCount: 0,
    revenue: 0,
    errorsCount: 0,
  });
  const [health, setHealth] = useState<HealthCheckResult | null>(null);

  const loadOverview = useCallback(async () => {
    try {
      const scopeTenantId = isPlatformAdmin ? activeTenant?.id ?? null : session.tenantId;
      const [tenants, owners, customers, logs, healthRes] = await Promise.all([
        listTenants().catch(() => []),
        fetchTenantOwnerWorkspaces(scopeTenantId).catch(() => []),
        fetchTenantCustomerWorkspaces(scopeTenantId).catch(() => []),
        fetchAppLogs({ tenantId: scopeTenantId, level: 'error', limit: 50 }).catch(() => []),
        runHealthCheck().catch(() => null),
      ]);

      if (!activeTenant && tenants.length > 0) {
        const matched = tenants.find((t) => t.id === session.tenantId) ?? tenants[0];
        setActiveTenant(matched);
      }

      let roomsCount = 0;
      let revenue = 0;
      for (const ws of owners) {
        if (Array.isArray(ws.rooms)) roomsCount += ws.rooms.length;
        if (Array.isArray(ws.transactions)) {
          for (const tx of ws.transactions) {
            if (tx.kind === 'income') revenue += Number(tx.numericAmount || 0);
          }
        }
      }

      setStats({
        tenantsCount: tenants.length,
        usersCount: owners.length + customers.length,
        roomsCount,
        revenue,
        errorsCount: logs.length,
      });
      setHealth(healthRes);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [activeTenant, isPlatformAdmin, session.tenantId, setActiveTenant]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const visibleTiles = MODULE_TILES.filter((t) => {
    if (t.roles && !t.roles.includes(session.role)) return false;
    if (session.role === 'billing') {
      return ['UsageDashboard', 'Reports', 'ExportWizard', 'AuditLog'].includes(t.page);
    }
    return true;
  });

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            setRefreshing(true);
            void loadOverview();
          }}
        />
      }
    >
      <DevPageHeader
        title="Developer Dashboard"
        subtitle={
          activeTenant
            ? `Active Tenant: ${activeTenant.name} (${activeTenant.slug})`
            : 'All Platform Tenants'
        }
        rightAction={
          <DevBadge
            label={health?.dbOk ? `Healthy ${health.dbLatencyMs}ms` : 'Checking...'}
            tone={health?.dbOk ? 'success' : 'warn'}
          />
        }
      />

      {loading ? (
        <DevSkeletonList count={3} />
      ) : (
        <>
          <View style={styles.kpiGrid}>
            <View style={styles.kpiCard}>
              <Text style={styles.kpiLabel}>Tenants</Text>
              <Text style={styles.kpiValue}>{stats.tenantsCount}</Text>
            </View>
            <View style={styles.kpiCard}>
              <Text style={styles.kpiLabel}>Users</Text>
              <Text style={styles.kpiValue}>{stats.usersCount}</Text>
            </View>
            <View style={styles.kpiCard}>
              <Text style={styles.kpiLabel}>Rooms</Text>
              <Text style={styles.kpiValue}>{stats.roomsCount}</Text>
            </View>
            <View style={styles.kpiCard}>
              <Text style={styles.kpiLabel}>Revenue</Text>
              <Text style={styles.kpiValue}>₹{stats.revenue.toLocaleString('en-IN')}</Text>
            </View>
            <View style={styles.kpiCard}>
              <Text style={styles.kpiLabel}>Recent Errors</Text>
              <Text style={[styles.kpiValue, stats.errorsCount > 0 && { color: Palette.status.overdue.text }]}>
                {stats.errorsCount}
              </Text>
            </View>
          </View>

          {activeTenant ? (
            <DevCard>
              <View style={styles.tenantBanner}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.tenantTitle}>{activeTenant.name}</Text>
                  <Text style={styles.tenantMeta}>
                    Plan: {activeTenant.plan.toUpperCase()} · Status: {activeTenant.status.toUpperCase()} · Currency: {activeTenant.currency}
                  </Text>
                </View>
                <TouchableOpacity
                  style={styles.detailLink}
                  onPress={() => navigate('TenantDetail', { tenantId: activeTenant.id })}
                >
                  <Text style={styles.detailLinkText}>Inspect</Text>
                  <Feather name="arrow-right" size={14} color={Palette.primary} />
                </TouchableOpacity>
              </View>
            </DevCard>
          ) : null}

          <Text style={styles.sectionTitle}>Portal Modules</Text>
          <View style={styles.tileGrid}>
            {visibleTiles.map((tile) => (
              <TouchableOpacity
                key={tile.page}
                style={styles.tile}
                onPress={() => navigate(tile.page)}
                activeOpacity={0.8}
              >
                <View style={styles.tileIcon}>
                  <Feather name={tile.icon} size={18} color={Palette.primary} />
                </View>
                <Text style={styles.tileLabel} numberOfLines={1}>
                  {tile.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  content: { padding: 14, paddingBottom: 32 },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 14,
  },
  kpiCard: {
    flexGrow: 1,
    minWidth: '46%',
    backgroundColor: Palette.surface,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: 12,
  },
  kpiLabel: {
    fontSize: Typography.fontSize.xs,
    fontWeight: '700',
    color: Palette.textMuted,
    textTransform: 'uppercase',
    marginBottom: 4,
  },
  kpiValue: {
    fontSize: Typography.fontSize.xl,
    fontWeight: '800',
    color: Palette.text,
  },
  tenantBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  tenantTitle: {
    fontSize: Typography.fontSize.md,
    fontWeight: '800',
    color: Palette.text,
  },
  tenantMeta: {
    fontSize: Typography.fontSize.xs,
    color: Palette.textMuted,
    marginTop: 2,
  },
  detailLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Palette.iconBg,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: Radius.pill,
  },
  detailLinkText: {
    fontSize: Typography.fontSize.sm,
    fontWeight: '700',
    color: Palette.primary,
  },
  sectionTitle: {
    fontSize: Typography.fontSize.md,
    fontWeight: '800',
    color: Palette.text,
    marginBottom: 10,
  },
  tileGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  tile: {
    width: '31%',
    minWidth: 100,
    flexGrow: 1,
    backgroundColor: Palette.surface,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: 12,
    alignItems: 'center',
    gap: 8,
  },
  tileIcon: {
    width: 36,
    height: 36,
    borderRadius: Radius.pill,
    backgroundColor: Palette.iconBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileLabel: {
    fontSize: Typography.fontSize.sm,
    fontWeight: '700',
    color: Palette.text,
    textAlign: 'center',
  },
});
