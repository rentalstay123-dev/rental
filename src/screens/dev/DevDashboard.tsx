import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Palette, Radius, Typography } from '../../constants/theme';
import { useResponsiveLayout } from '../../hooks/useResponsiveLayout';
import {
  fetchAppLogs,
  fetchTenantCustomerWorkspaces,
  fetchTenantOwnerWorkspaces,
  listTenants,
  runHealthCheck,
  type HealthCheckResult,
} from '../../services/devPortalService';
import type { AppLogEntry, DevPortalPage } from '../../types/devPortal';
import { useDevPortal } from './DevPortalContext';
import { DevBadge, DevCard, DevPageHeader, DevSkeletonList } from './DevUiPrimitives';
import { getVisibleModuleGroups, getVisibleModuleList } from './devModules';

type IconName = keyof typeof Feather.glyphMap;

interface KpiDef {
  label: string;
  value: string;
  icon: IconName;
  page?: DevPortalPage;
  danger?: boolean;
}

interface QuickAction {
  label: string;
  icon: IconName;
  page: DevPortalPage;
}

function formatRelative(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

export default function DevDashboard() {
  const { session, activeTenant, setActiveTenant, navigate, isPlatformAdmin } = useDevPortal();
  const { isLaptop } = useResponsiveLayout();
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
  const [recentErrors, setRecentErrors] = useState<AppLogEntry[]>([]);
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);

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
      setRecentErrors(logs.slice(0, 5));
      setHealth(healthRes);
      setLastUpdated(Date.now());
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [activeTenant, isPlatformAdmin, session.tenantId, setActiveTenant]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const visiblePageSet = useMemo(
    () => new Set(getVisibleModuleList(session.role, true).map((m) => m.page)),
    [session.role]
  );

  const moduleGroups = useMemo(
    () =>
      getVisibleModuleGroups(session.role)
        .map((group) => ({
          ...group,
          modules: group.modules.filter((m) => m.page !== 'Dashboard'),
        }))
        .filter((group) => group.modules.length > 0),
    [session.role]
  );

  const kpis: KpiDef[] = [
    { label: 'Properties', value: String(stats.tenantsCount), icon: 'layers', page: 'TenantList' },
    { label: 'Users', value: String(stats.usersCount), icon: 'users', page: 'MemberList' },
    { label: 'Rooms', value: String(stats.roomsCount), icon: 'grid', page: 'RoomList' },
    {
      label: 'Revenue',
      value: `₹${stats.revenue.toLocaleString('en-IN')}`,
      icon: 'trending-up',
      page: 'Reports',
    },
    {
      label: 'Recent Errors',
      value: String(stats.errorsCount),
      icon: 'alert-triangle',
      page: 'LogViewer',
      danger: stats.errorsCount > 0,
    },
  ];

  const quickActions = (
    [
      isPlatformAdmin && { label: 'Properties', icon: 'layers', page: 'TenantList' as DevPortalPage },
      { label: 'Import Data', icon: 'upload', page: 'ImportWizard' as DevPortalPage },
      { label: 'Export', icon: 'download', page: 'ExportWizard' as DevPortalPage },
      { label: 'Audit Log', icon: 'activity', page: 'AuditLog' as DevPortalPage },
      { label: 'Logs & Health', icon: 'server', page: 'LogViewer' as DevPortalPage },
    ] as (QuickAction | false)[]
  ).filter((a): a is QuickAction => Boolean(a) && visiblePageSet.has((a as QuickAction).page));

  const healthRows = health
    ? [
        {
          label: 'Database',
          ok: health.dbOk,
          detail: health.dbOk ? `${health.dbLatencyMs} ms` : 'Unreachable',
        },
        {
          label: 'Version API',
          ok: health.versionEndpointOk,
          detail: health.versionEndpointOk ? `${health.versionLatencyMs} ms` : 'Unreachable',
        },
        {
          label: 'Auth Session',
          ok: health.authOk,
          detail: health.authOk ? 'Active' : 'Missing',
        },
      ]
    : [];

  const overallOk = Boolean(health?.dbOk && health?.versionEndpointOk && health?.authOk);

  if (loading) {
    return (
      <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
        <DevPageHeader title="Developer Dashboard" subtitle="Loading workspace overview…" />
        <DevSkeletonList count={4} />
      </ScrollView>
    );
  }

  const heroSection = (
    <>
      <View style={styles.kpiGrid}>
        {kpis.map((kpi) => {
          const target = kpi.page && visiblePageSet.has(kpi.page) ? kpi.page : undefined;
          return (
            <TouchableOpacity
              key={kpi.label}
              style={[styles.kpiCard, isLaptop && styles.kpiCardWide]}
              activeOpacity={target ? 0.8 : 1}
              disabled={!target}
              onPress={() => target && navigate(target)}
            >
              <View style={styles.kpiTop}>
                <Text style={styles.kpiLabel}>{kpi.label}</Text>
                <View style={[styles.kpiIcon, kpi.danger && styles.kpiIconDanger]}>
                  <Feather
                    name={kpi.icon}
                    size={15}
                    color={kpi.danger ? Palette.status.overdue.text : Palette.primary}
                  />
                </View>
              </View>
              <Text style={[styles.kpiValue, kpi.danger && { color: Palette.status.overdue.text }]}>
                {kpi.value}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <DevCard>
        <View style={styles.tenantBanner}>
          <View style={styles.tenantAvatar}>
            <Feather name="layers" size={16} color={Palette.primary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.tenantTitle} numberOfLines={1}>
              {activeTenant ? activeTenant.name : 'All Platform Properties'}
            </Text>
            <View style={styles.tenantMetaRow}>
              {activeTenant ? (
                <>
                  <DevBadge
                    label={activeTenant.status}
                    tone={activeTenant.status === 'active' ? 'success' : 'warn'}
                  />
                  <Text style={styles.tenantMeta}>{activeTenant.currency}</Text>
                  {activeTenant.maintenance_mode ? (
                    <DevBadge label="Maintenance" tone="danger" />
                  ) : null}
                </>
              ) : (
                <Text style={styles.tenantMeta}>Select a property to scope the workspace</Text>
              )}
            </View>
          </View>
          {activeTenant ? (
            <TouchableOpacity
              style={styles.detailLink}
              onPress={() => navigate('TenantDetail', { tenantId: activeTenant.id })}
            >
              <Text style={styles.detailLinkText}>Inspect</Text>
              <Feather name="arrow-right" size={14} color={Palette.primary} />
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              style={styles.detailLink}
              onPress={() => navigate('TenantList')}
            >
              <Text style={styles.detailLinkText}>Select</Text>
              <Feather name="arrow-right" size={14} color={Palette.primary} />
            </TouchableOpacity>
          )}
        </View>
      </DevCard>
    </>
  );

  const modulesSection = (
    <>
      <Text style={styles.sectionTitle}>Portal Modules</Text>
      {moduleGroups.map((group) => (
        <View key={group.title} style={styles.moduleGroup}>
          <Text style={styles.groupLabel}>{group.title}</Text>
          <View style={styles.tileGrid}>
            {group.modules.map((tile) => (
              <TouchableOpacity
                key={tile.page}
                style={[styles.tile, isLaptop && styles.tileWide]}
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
        </View>
      ))}
    </>
  );

  const healthSection = (
    <DevCard>
      <View style={styles.cardHeader}>
        <Text style={styles.cardTitle}>System Health</Text>
        <View style={styles.healthHead}>
          <View
            style={[
              styles.statusDot,
              { backgroundColor: overallOk ? Palette.status.active.text : Palette.status.pending.text },
            ]}
          />
          <Text style={[styles.healthHeadText, { color: overallOk ? Palette.status.active.text : Palette.status.pending.text }]}>
            {overallOk ? 'Operational' : 'Degraded'}
          </Text>
        </View>
      </View>
      {healthRows.map((row) => (
        <View key={row.label} style={styles.healthRow}>
          <View
            style={[
              styles.statusDot,
              { backgroundColor: row.ok ? Palette.status.active.text : Palette.status.overdue.text },
            ]}
          />
          <Text style={styles.healthLabel}>{row.label}</Text>
          <Text style={styles.healthDetail}>{row.detail}</Text>
        </View>
      ))}
      {health ? (
        <Text style={styles.healthFoot}>Checked {formatRelative(health.checkedAt)}</Text>
      ) : null}
    </DevCard>
  );

  const quickSection = quickActions.length ? (
    <DevCard>
      <Text style={[styles.cardTitle, styles.cardTitleSpaced]}>Quick Actions</Text>
      <View style={styles.actionGrid}>
        {quickActions.map((action) => (
          <TouchableOpacity
            key={action.page}
            style={styles.actionBtn}
            onPress={() => navigate(action.page)}
            activeOpacity={0.8}
          >
            <View style={styles.actionIcon}>
              <Feather name={action.icon} size={15} color={Palette.primary} />
            </View>
            <Text style={styles.actionLabel} numberOfLines={1}>
              {action.label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>
    </DevCard>
  ) : null;

  const errorsSection = (
    <DevCard>
      <View style={styles.cardHeader}>
        <Text style={styles.cardTitle}>Recent Errors</Text>
        {visiblePageSet.has('LogViewer') ? (
          <TouchableOpacity style={styles.viewAll} onPress={() => navigate('LogViewer')}>
            <Text style={styles.viewAllText}>View all</Text>
            <Feather name="chevron-right" size={13} color={Palette.primary} />
          </TouchableOpacity>
        ) : null}
      </View>
      {recentErrors.length === 0 ? (
        <View style={styles.emptyState}>
          <Feather name="check-circle" size={20} color={Palette.status.active.text} />
          <Text style={styles.emptyText}>No recent errors</Text>
        </View>
      ) : (
        recentErrors.map((log) => (
          <View key={log.id} style={styles.errorRow}>
            <View style={styles.errorIcon}>
              <Feather name="alert-triangle" size={13} color={Palette.status.overdue.text} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.errorMessage} numberOfLines={1}>
                {log.message}
              </Text>
              <Text style={styles.errorMeta} numberOfLines={1}>
                {log.source} · {formatRelative(log.created_at)}
              </Text>
            </View>
          </View>
        ))
      )}
    </DevCard>
  );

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
            ? `Active Property: ${activeTenant.name} (${activeTenant.slug})`
            : 'All Platform Properties'
        }
        rightAction={
          <DevBadge
            label={health?.dbOk ? `Healthy ${health.dbLatencyMs}ms` : 'Checking...'}
            tone={health?.dbOk ? 'success' : 'warn'}
          />
        }
      />

      {isLaptop ? (
        <View style={styles.laptopCols}>
          <View style={styles.colMain}>
            {heroSection}
            {modulesSection}
          </View>
          <View style={styles.colSide}>
            {healthSection}
            {quickSection}
            {errorsSection}
            {lastUpdated ? (
              <Text style={styles.updatedFoot}>Updated {formatRelative(new Date(lastUpdated).toISOString())}</Text>
            ) : null}
          </View>
        </View>
      ) : (
        <>
          {heroSection}
          {healthSection}
          {quickSection}
          {modulesSection}
          {errorsSection}
          {lastUpdated ? (
            <Text style={styles.updatedFoot}>Updated {formatRelative(new Date(lastUpdated).toISOString())}</Text>
          ) : null}
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  content: {
    padding: 14,
    paddingBottom: 32,
    width: '100%',
    maxWidth: 1200,
    alignSelf: 'center',
  },
  laptopCols: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 14,
  },
  colMain: { flex: 1.7, minWidth: 0 },
  colSide: { flex: 1, minWidth: 0 },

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
  kpiCardWide: {
    minWidth: 140,
  },
  kpiTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  kpiLabel: {
    fontSize: Typography.fontSize.xs,
    fontWeight: '700',
    color: Palette.textMuted,
    textTransform: 'uppercase',
  },
  kpiIcon: {
    width: 28,
    height: 28,
    borderRadius: Radius.pill,
    backgroundColor: Palette.iconBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  kpiIconDanger: {
    backgroundColor: Palette.status.overdue.bg,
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
  tenantAvatar: {
    width: 38,
    height: 38,
    borderRadius: Radius.pill,
    backgroundColor: Palette.iconBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tenantTitle: {
    fontSize: Typography.fontSize.md,
    fontWeight: '800',
    color: Palette.text,
  },
  tenantMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 4,
  },
  tenantMeta: {
    fontSize: Typography.fontSize.xs,
    color: Palette.textMuted,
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
    fontSize: Typography.fontSize.lg,
    fontWeight: '800',
    color: Palette.text,
    marginBottom: 10,
  },
  moduleGroup: {
    marginBottom: 14,
  },
  groupLabel: {
    fontSize: Typography.fontSize.caption,
    fontWeight: '800',
    color: Palette.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    marginBottom: 8,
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
  tileWide: {
    width: '15%',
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

  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
    gap: 8,
  },
  cardTitle: {
    fontSize: Typography.fontSize.md,
    fontWeight: '800',
    color: Palette.text,
  },
  cardTitleSpaced: {
    marginBottom: 10,
  },
  healthHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  healthHeadText: {
    fontSize: Typography.fontSize.xs,
    fontWeight: '700',
  },
  healthRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 7,
    borderTopWidth: 1,
    borderTopColor: Palette.divider,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: Radius.pill,
  },
  healthLabel: {
    flex: 1,
    fontSize: Typography.fontSize.base,
    fontWeight: '600',
    color: Palette.text,
  },
  healthDetail: {
    fontSize: Typography.fontSize.sm,
    color: Palette.textMuted,
    fontWeight: '600',
  },
  healthFoot: {
    fontSize: Typography.fontSize.xs,
    color: Palette.textMuted,
    marginTop: 10,
  },

  actionGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  actionBtn: {
    flexGrow: 1,
    minWidth: '46%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Palette.background,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: Radius.sm,
    paddingHorizontal: 10,
    paddingVertical: 9,
  },
  actionIcon: {
    width: 26,
    height: 26,
    borderRadius: Radius.pill,
    backgroundColor: Palette.iconBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionLabel: {
    flex: 1,
    fontSize: Typography.fontSize.sm,
    fontWeight: '700',
    color: Palette.text,
  },

  viewAll: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  viewAllText: {
    fontSize: Typography.fontSize.sm,
    fontWeight: '700',
    color: Palette.primary,
  },
  emptyState: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 8,
  },
  emptyText: {
    fontSize: Typography.fontSize.base,
    color: Palette.textMuted,
    fontWeight: '600',
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: Palette.divider,
  },
  errorIcon: {
    width: 26,
    height: 26,
    borderRadius: Radius.pill,
    backgroundColor: Palette.status.overdue.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorMessage: {
    fontSize: Typography.fontSize.base,
    fontWeight: '600',
    color: Palette.text,
  },
  errorMeta: {
    fontSize: Typography.fontSize.xs,
    color: Palette.textMuted,
    marginTop: 1,
  },
  updatedFoot: {
    fontSize: Typography.fontSize.xs,
    color: Palette.textMuted,
    textAlign: 'center',
    marginTop: 8,
  },
});
