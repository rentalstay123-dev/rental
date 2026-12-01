import React, { useCallback, useEffect, useState } from 'react';
import {
  Image,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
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
import type { DevPortalPage, Tenant } from '../../types/devPortal';
import { useDevPortal } from './DevPortalContext';
import { DevSkeletonList } from './DevUiPrimitives';

const netProfitBg = require('../../../assets/net-profit-bg.png');

export default function DevDashboard() {
  const { session, activeTenant, setActiveTenant, navigate, isPlatformAdmin } = useDevPortal();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [tenantsList, setTenantsList] = useState<Tenant[]>([]);
  const [stats, setStats] = useState({
    tenantsCount: 0,
    activeTenants: 0,
    usersCount: 0,
    roomsCount: 0,
    occupiedRooms: 0,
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

      setTenantsList(tenants);
      if (!activeTenant && tenants.length > 0) {
        const matched = tenants.find((t) => t.id === session.tenantId) ?? tenants[0];
        setActiveTenant(matched);
      }

      let roomsCount = 0;
      let occupiedRooms = 0;
      let revenue = 0;
      for (const ws of owners) {
        if (Array.isArray(ws.rooms)) {
          roomsCount += ws.rooms.length;
          occupiedRooms += ws.rooms.filter((r) => r.status !== 'Vacant').length;
        }
        if (Array.isArray(ws.transactions)) {
          for (const tx of ws.transactions) {
            if (tx.kind === 'income') revenue += Number(tx.numericAmount || 0);
          }
        }
      }

      setStats({
        tenantsCount: tenants.length,
        activeTenants: tenants.filter((t) => t.status === 'active').length,
        usersCount: owners.length + customers.length,
        roomsCount,
        occupiedRooms,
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
    const t = setTimeout(() => {
      void loadOverview();
    }, 0);
    return () => clearTimeout(t);
  }, [loadOverview]);

  const firstName =
    (session.displayName || session.email.split('@')[0] || 'Developer').trim().split(/\s+/)[0];
  const occupancyPct =
    stats.roomsCount > 0 ? Math.round((stats.occupiedRooms / stats.roomsCount) * 100) : 0;

  const allToolRows: { page: DevPortalPage; title: string; tag: string; roles?: string[] }[] = [
    { page: 'ConfigEditor', title: 'Config, Maintenance & Force Update', tag: 'Config' },
    { page: 'ImportWizard', title: 'Bulk Import Wizard (CSV / XLSX / JSON)', tag: 'Import' },
    { page: 'ExportWizard', title: 'Async Data Export Wizard', tag: 'Export' },
    { page: 'DataBrowser', title: 'Inline Data Browser & Editor', tag: 'Data' },
    { page: 'AuditLog', title: 'Immutable Audit Trail', tag: 'Audit' },
    { page: 'UsageDashboard', title: 'Usage Metrics & Plan Billing', tag: 'Usage' },
    { page: 'SupportTools', title: 'Support Tools & Impersonation', tag: 'Support' },
    { page: 'SqlConsole', title: 'Read-Only SQL Console', tag: 'SQL', roles: ['platform_admin'] },
    { page: 'RlsTester', title: 'RLS Policy Simulator', tag: 'RLS', roles: ['platform_admin'] },
    { page: 'FlagPlayground', title: 'Feature Flag Playground', tag: 'Flags' },
    { page: 'NotificationComposer', title: 'Resident Notification Composer', tag: 'Notify' },
    { page: 'PolicyEditor', title: 'House Rules & Policy Editor', tag: 'Policy' },
  ];
  const toolRows = allToolRows.filter((row) => {
    if (row.roles && !row.roles.includes(session.role)) return false;
    if (session.role === 'billing') {
      return ['UsageDashboard', 'ExportWizard', 'AuditLog'].includes(row.page);
    }
    return true;
  });

  return (
    <ScrollView
      style={styles.scrollView}
      showsVerticalScrollIndicator={false}
      contentContainerStyle={styles.scrollContent}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            setRefreshing(true);
            void loadOverview();
          }}
          tintColor={Palette.primary}
          colors={[Palette.primary]}
        />
      }
    >
      <View style={styles.contentWrapper}>
        <Text style={styles.welcomeTitle}>Welcome, {firstName}</Text>

        {loading ? (
          <DevSkeletonList count={4} />
        ) : (
          <>
            {/* Hero Card matching Admin DashboardView Net Income Card */}
            <TouchableOpacity
              style={styles.heroCard}
              activeOpacity={0.85}
              onPress={() => navigate('Reports')}
            >
              <Image source={netProfitBg} style={styles.heroCardBgImage} resizeMode="cover" />
              <View style={styles.heroCardContent}>
                <View style={styles.heroHeaderRow}>
                  <Text style={styles.heroHeader} numberOfLines={1}>
                    {activeTenant ? `${activeTenant.name} · Revenue` : 'Platform Revenue'}
                  </Text>
                  <Text
                    style={[
                      styles.healthBadgeText,
                      !health?.dbOk && { color: Palette.status.overdue.text },
                    ]}
                  >
                    {health?.dbOk ? `Healthy ${health.dbLatencyMs}ms` : 'Checking...'}
                  </Text>
                </View>

                <Text style={styles.heroAmount}>₹{stats.revenue.toLocaleString('en-IN')}</Text>
                <Text style={styles.heroBreakdown}>
                  Tenants {stats.tenantsCount}  ·  Users {stats.usersCount}  ·  Rooms {stats.roomsCount}
                </Text>

                <View style={styles.heroTrack}>
                  <View style={[styles.heroFill, { width: `${occupancyPct}%` }]} />
                </View>
              </View>
            </TouchableOpacity>

            {/* 2-Column Metric Cards matching Admin DashboardView */}
            <View style={styles.metricRow}>
              <View style={styles.metricCol}>
                <Text style={styles.metricHeading}>Active tenants</Text>
                <TouchableOpacity
                  style={styles.metricCard}
                  activeOpacity={0.85}
                  onPress={() => navigate(isPlatformAdmin ? 'TenantList' : 'RoomList')}
                >
                  <Text style={styles.metricValue}>
                    {stats.activeTenants} / {stats.tenantsCount}
                  </Text>
                  <Text style={styles.metricSubtext}>
                    {stats.occupiedRooms}/{stats.roomsCount} rooms occupied
                  </Text>
                </TouchableOpacity>
              </View>

              <View style={styles.metricCol}>
                <Text style={styles.metricHeading}>System errors</Text>
                <TouchableOpacity
                  style={styles.metricCard}
                  activeOpacity={0.85}
                  onPress={() => navigate('LogViewer')}
                >
                  <Text
                    style={[
                      styles.metricValue,
                      {
                        color:
                          stats.errorsCount > 0 ? Palette.status.overdue.text : Palette.primary,
                      },
                    ]}
                  >
                    {stats.errorsCount}
                  </Text>
                  <Text style={styles.metricSubtext}>recent error logs</Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* Section 1: Tenants / Properties (matching "Rent Due" card list) */}
            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionTitle}>
                {isPlatformAdmin ? 'Properties' : 'Active Property'}
              </Text>
              <TouchableOpacity
                style={styles.viewAllButton}
                activeOpacity={0.7}
                onPress={() =>
                  navigate(isPlatformAdmin ? 'TenantList' : 'RoomList')
                }
              >
                <Text style={styles.viewAllText}>View All</Text>
                <Feather name="chevron-right" size={Typography.iconSize.sm} color={Palette.primary} />
              </TouchableOpacity>
            </View>

            <View style={styles.cardContainer}>
              {tenantsList.length === 0 ? (
                <TouchableOpacity
                  style={styles.emptyCardRow}
                  activeOpacity={0.7}
                  onPress={() => navigate(isPlatformAdmin ? 'CreateTenant' : 'RoomList')}
                >
                  <Text style={styles.emptyCardText}>
                    {isPlatformAdmin
                      ? 'No tenants provisioned yet. Tap to create your first property.'
                      : 'No property linked yet. Tap to manage rooms.'}
                  </Text>
                </TouchableOpacity>
              ) : (
                tenantsList.slice(0, 5).map((tenant, index) => {
                  const isLast = index === Math.min(tenantsList.length, 5) - 1;
                  const isActiveStatus = tenant.status === 'active';
                  return (
                    <React.Fragment key={tenant.id}>
                      <TouchableOpacity
                        style={styles.listItemRow}
                        activeOpacity={0.7}
                        onPress={() => {
                          setActiveTenant(tenant);
                          navigate('TenantDetail', { tenantId: tenant.id });
                        }}
                      >
                        <View style={styles.listLeftCol}>
                          <View style={styles.titleBadgeRow}>
                            <Text style={styles.itemTitle} numberOfLines={1}>
                              {tenant.name}
                            </Text>
                            <Text
                              style={[
                                styles.statusInlineText,
                                !isActiveStatus && { color: Palette.status.overdue.text },
                              ]}
                            >
                              {tenant.status}
                            </Text>
                          </View>
                          <Text style={styles.itemSubtext}>
                            /{tenant.slug} · {tenant.plan.toUpperCase()}
                          </Text>
                        </View>
                        <View style={styles.rowRightAction}>
                          <Text style={styles.rightTagText}>{tenant.currency}</Text>
                          <Feather
                            name="chevron-right"
                            size={Typography.iconSize.sm}
                            color={Palette.primary}
                          />
                        </View>
                      </TouchableOpacity>
                      {!isLast && <View style={styles.divider} />}
                    </React.Fragment>
                  );
                })
              )}
            </View>

            {/* Section 2: Developer Tools (matching "Service Requests" card list + primary button) */}
            <View style={[styles.sectionHeaderRow, { marginTop: 24 }]}>
              <Text style={styles.sectionTitle}>Developer Tools</Text>
              {isPlatformAdmin ? (
                <TouchableOpacity
                  style={styles.headerActionButton}
                  activeOpacity={0.7}
                  onPress={() => navigate('CreateTenant')}
                >
                  <Text style={styles.headerActionButtonText}>New Tenant</Text>
                </TouchableOpacity>
              ) : null}
            </View>

            <View style={styles.cardContainer}>
              {toolRows.map((tool, index) => {
                const isLast = index === toolRows.length - 1;
                return (
                  <React.Fragment key={tool.page}>
                    <TouchableOpacity
                      style={styles.toolItem}
                      activeOpacity={0.7}
                      onPress={() => navigate(tool.page)}
                    >
                      <Text style={styles.toolTitle} numberOfLines={1}>
                        {tool.title}
                      </Text>
                      <View style={styles.toolRightRow}>
                        <Text style={styles.singleWordTag}>{tool.tag}</Text>
                        <Feather
                          name="chevron-right"
                          size={Typography.iconSize.sm}
                          color={Palette.primary}
                        />
                      </View>
                    </TouchableOpacity>
                    {!isLast && <View style={styles.divider} />}
                  </React.Fragment>
                );
              })}
            </View>
          </>
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scrollView: { flex: 1 },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: 24,
    backgroundColor: Palette.background,
  },
  contentWrapper: {
    width: '100%',
    maxWidth: 540,
    alignSelf: 'center',
  },
  welcomeTitle: {
    fontSize: Typography.fontSize.xxl,
    fontWeight: '800',
    color: Palette.text,
    marginBottom: 16,
    letterSpacing: -0.3,
  },
  heroCard: {
    backgroundColor: Palette.iconBg,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: Palette.border,
    marginBottom: 14,
    overflow: 'hidden',
    position: 'relative',
  },
  heroCardBgImage: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    width: '100%',
    height: '100%',
  },
  heroCardContent: {
    width: '100%',
    paddingVertical: 20,
    paddingHorizontal: 20,
  },
  heroHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  heroHeader: {
    fontSize: Typography.fontSize.base,
    color: Palette.textSecondary,
    fontWeight: '600',
    flex: 1,
  },
  healthBadgeText: {
    color: Palette.status.active.text,
    fontSize: Typography.fontSize.xs,
    fontWeight: '700',
  },
  heroAmount: {
    fontSize: Typography.fontSize.hero,
    fontWeight: '800',
    color: Palette.primary,
    marginVertical: 6,
    letterSpacing: -0.5,
  },
  heroBreakdown: {
    fontSize: Typography.fontSize.sm,
    color: Palette.textSecondary,
    fontWeight: '500',
  },
  heroTrack: {
    width: '100%',
    height: 6,
    backgroundColor: Palette.border,
    borderRadius: Radius.xs,
    overflow: 'hidden',
    marginTop: 14,
  },
  heroFill: {
    height: '100%',
    backgroundColor: Palette.primary,
    borderRadius: Radius.xs,
  },
  metricRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 20,
  },
  metricCol: { width: '48.5%' },
  metricHeading: {
    fontSize: Typography.fontSize.sm,
    color: Palette.text,
    fontWeight: '700',
    marginBottom: 8,
  },
  metricCard: {
    backgroundColor: Palette.surface,
    borderRadius: 5,
    padding: 16,
    borderWidth: 1,
    borderColor: Palette.border,
  },
  metricValue: {
    fontSize: Typography.fontSize.xl,
    fontWeight: '800',
    color: Palette.text,
    marginBottom: 4,
  },
  metricSubtext: {
    fontSize: Typography.fontSize.sm,
    color: Palette.textSecondary,
    fontWeight: '400',
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  sectionTitle: {
    fontSize: Typography.fontSize.lg,
    fontWeight: '800',
    color: Palette.text,
    letterSpacing: -0.2,
  },
  viewAllButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingVertical: 2,
  },
  viewAllText: {
    fontSize: Typography.fontSize.viewAll,
    fontWeight: '700',
    color: Palette.primary,
    textDecorationLine: 'underline',
    textDecorationColor: Palette.primary,
  },
  cardContainer: {
    backgroundColor: Palette.surface,
    borderRadius: 5,
    paddingHorizontal: 16,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: Palette.border,
  },
  emptyCardRow: { paddingVertical: 18, alignItems: 'center' },
  emptyCardText: { fontSize: Typography.fontSize.sm, color: Palette.textSecondary, textAlign: 'center' },
  listItemRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 12,
  },
  listLeftCol: { flex: 1, marginRight: 12 },
  titleBadgeRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 4 },
  itemTitle: { fontSize: Typography.fontSize.md, fontWeight: '700', color: Palette.text, marginRight: 8 },
  statusInlineText: {
    color: Palette.status.active.text,
    fontSize: Typography.fontSize.xs,
    fontWeight: '700',
    textTransform: 'capitalize',
  },
  itemSubtext: { fontSize: Typography.fontSize.sm, color: Palette.textSecondary },
  rowRightAction: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  rightTagText: { fontSize: Typography.fontSize.sm, fontWeight: '800', color: Palette.primary },
  headerActionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Palette.primary,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 5,
  },
  headerActionButtonText: {
    fontSize: Typography.fontSize.xs,
    fontWeight: '700',
    color: Palette.onPrimary,
  },
  toolItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 14,
  },
  toolTitle: {
    fontSize: Typography.fontSize.md,
    fontWeight: '700',
    color: Palette.text,
    flexShrink: 1,
    marginRight: 12,
  },
  toolRightRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  singleWordTag: { fontSize: Typography.fontSize.xs, fontWeight: '700', color: Palette.primary },
  divider: { height: 1, backgroundColor: Palette.border },
});
