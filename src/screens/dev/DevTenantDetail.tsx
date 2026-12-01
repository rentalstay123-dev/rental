import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Palette, Radius, Typography } from '../../constants/theme';
import {
  fetchTenantOwnerWorkspaces,
  getTenantById,
  listTenantMembers,
} from '../../services/devPortalService';
import type { Tenant, TenantMember } from '../../types/devPortal';
import DevAuditLog from './DevAuditLog';
import DevConfigEditor from './DevConfigEditor';
import DevDataBrowser from './DevDataBrowser';
import DevExportWizard from './DevExportWizard';
import DevFlagPlayground from './DevFlagPlayground';
import DevImportWizard from './DevImportWizard';
import DevMemberList from './DevMemberList';
import { useDevPortal } from './DevPortalContext';
import DevUsageDashboard from './DevUsageDashboard';
import { DevBadge, DevButton, DevCard, DevPageHeader } from './DevUiPrimitives';

const DETAIL_TABS = [
  'Overview',
  'Members',
  'Workspaces',
  'Data Browser',
  'Config',
  'Flags',
  'Imports',
  'Exports',
  'Audit',
  'Usage',
  'Billing',
] as const;

type DetailTab = (typeof DETAIL_TABS)[number];

export default function DevTenantDetail() {
  const { activeTenant, setActiveTenant, navParams, navigate, goBack, session } = useDevPortal();
  const [activeTab, setActiveTab] = useState<DetailTab>('Overview');
  const [tenant, setTenant] = useState<Tenant | null>(activeTenant);
  const [membersCount, setMembersCount] = useState(0);
  const [workspaces, setWorkspaces] = useState<{ user_id: string; rooms: unknown[]; staff: unknown[]; transactions: unknown[] }[]>([]);
  const [members, setMembers] = useState<TenantMember[]>([]);

  const targetId = (navParams.tenantId as string | undefined) || activeTenant?.id || session.tenantId;

  useEffect(() => {
    if (!targetId) return;
    void (async () => {
      const [t, mems, wss] = await Promise.all([
        getTenantById(targetId).catch(() => null),
        listTenantMembers(targetId).catch(() => []),
        fetchTenantOwnerWorkspaces(targetId).catch(() => []),
      ]);
      if (t) {
        setTenant(t);
        setActiveTenant(t);
      }
      setMembers(mems);
      setMembersCount(mems.length);
      setWorkspaces(
        wss.map((w) => ({
          user_id: w.user_id,
          rooms: Array.isArray(w.rooms) ? w.rooms : [],
          staff: Array.isArray(w.staff) ? w.staff : [],
          transactions: Array.isArray(w.transactions) ? w.transactions : [],
        }))
      );
    })();
  }, [targetId, setActiveTenant]);

  const renderTabBody = () => {
    switch (activeTab) {
      case 'Members':
        return <DevMemberList embedded />;
      case 'Workspaces':
        return (
          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 14 }}>
            {workspaces.map((ws) => (
              <DevCard key={ws.user_id}>
                <Text style={styles.wsTitle}>Workspace Owner: {ws.user_id}</Text>
                <Text style={styles.wsMeta}>
                  Rooms: {ws.rooms.length} · Staff: {ws.staff.length} · Transactions: {ws.transactions.length}
                </Text>
                <View style={styles.quickRow}>
                  <DevButton label="Rooms" small variant="secondary" onPress={() => navigate('RoomList')} />
                  <DevButton label="Staff" small variant="secondary" onPress={() => navigate('StaffList')} />
                  <DevButton label="Transactions" small variant="secondary" onPress={() => navigate('TransactionList')} />
                  <DevButton label="Deposits" small variant="secondary" onPress={() => navigate('DepositList')} />
                </View>
              </DevCard>
            ))}
            {workspaces.length === 0 ? <Text style={styles.empty}>No workspaces linked to this tenant.</Text> : null}
          </ScrollView>
        );
      case 'Data Browser':
        return <DevDataBrowser embedded />;
      case 'Config':
        return <DevConfigEditor embedded />;
      case 'Flags':
        return <DevFlagPlayground embedded />;
      case 'Imports':
        return <DevImportWizard embedded />;
      case 'Exports':
        return <DevExportWizard embedded />;
      case 'Audit':
        return <DevAuditLog embedded />;
      case 'Usage':
      case 'Billing':
        return <DevUsageDashboard embedded initialTab={activeTab === 'Billing' ? 'billing' : 'usage'} />;
      case 'Overview':
      default:
        return (
          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 14 }}>
            <DevCard>
              <View style={styles.ovHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.ovTitle}>{tenant?.name ?? 'Tenant'}</Text>
                  <Text style={styles.ovSub}>Slug: {tenant?.slug} · ID: {tenant?.id}</Text>
                </View>
                <DevBadge label={tenant?.status ?? 'active'} tone="success" />
              </View>
              <Text style={styles.ovLine}>Plan: {tenant?.plan?.toUpperCase()}</Text>
              <Text style={styles.ovLine}>Currency: {tenant?.currency} · Timezone: {tenant?.timezone}</Text>
              <Text style={styles.ovLine}>Maintenance Mode: {tenant?.maintenance_mode ? 'ENABLED' : 'OFF'}</Text>
              <Text style={styles.ovLine}>Force Update: {tenant?.force_update ? 'ENABLED' : 'OFF'}</Text>
              <Text style={styles.ovLine}>Tenant Members: {membersCount} · Owner Workspaces: {workspaces.length}</Text>
            </DevCard>

            <DevCard>
              <Text style={styles.sectionTitle}>Tenant Members & Roles</Text>
              {members.map((m) => (
                <View key={m.id} style={styles.memberRow}>
                  <Text style={styles.memberUid} numberOfLines={1}>{m.user_id}</Text>
                  <DevBadge label={m.role} tone="primary" />
                </View>
              ))}
              {members.length === 0 ? <Text style={styles.empty}>No tenant_members rows yet.</Text> : null}
            </DevCard>
          </ScrollView>
        );
    }
  };

  return (
    <View style={styles.container}>
      <View style={styles.topPad}>
        <DevPageHeader
          title={tenant?.name ?? 'Tenant Detail'}
          subtitle={tenant ? `/${tenant.slug} · ${tenant.plan}` : undefined}
          onBack={goBack}
        />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.tabBar}>
          {DETAIL_TABS.map((tab) => {
            const active = activeTab === tab;
            return (
              <TouchableOpacity
                key={tab}
                style={[styles.tabPill, active && styles.tabPillActive]}
                onPress={() => setActiveTab(tab)}
              >
                <Text style={[styles.tabText, active && styles.tabTextActive]}>{tab}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>
      <View style={{ flex: 1 }}>{renderTabBody()}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  topPad: { paddingHorizontal: 14, paddingTop: 14 },
  tabBar: { flexGrow: 0, marginBottom: 6 },
  tabPill: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Palette.border,
    backgroundColor: Palette.surface,
    marginRight: 8,
  },
  tabPillActive: { backgroundColor: Palette.primary, borderColor: Palette.primary },
  tabText: { fontSize: Typography.fontSize.xs, fontWeight: '700', color: Palette.text },
  tabTextActive: { color: Palette.onPrimary },
  ovHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  ovTitle: { fontSize: Typography.fontSize.lg, fontWeight: '800', color: Palette.text },
  ovSub: { fontSize: Typography.fontSize.xs, color: Palette.textMuted },
  ovLine: { fontSize: Typography.fontSize.sm, color: Palette.text, marginBottom: 4 },
  sectionTitle: { fontSize: Typography.fontSize.md, fontWeight: '700', color: Palette.text, marginBottom: 8 },
  memberRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: Palette.divider,
    gap: 8,
  },
  memberUid: { flex: 1, fontSize: Typography.fontSize.sm, color: Palette.text },
  wsTitle: { fontSize: Typography.fontSize.md, fontWeight: '700', color: Palette.text },
  wsMeta: { fontSize: Typography.fontSize.sm, color: Palette.textMuted, marginTop: 4, marginBottom: 10 },
  quickRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  empty: { color: Palette.textMuted, fontSize: Typography.fontSize.sm },
});
