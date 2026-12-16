import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Palette, Radius, Typography } from '../../constants/theme';
import {
  fetchTenantOwnerWorkspaces,
  fetchTenantSummary,
  getTenantById,
  listTenantMembers,
} from '../../services/devPortalService';
import type { Tenant, TenantMember } from '../../types/devPortal';
import type { TenantSummary } from '../../services/devPortalService';
import DevAuditLog from './DevAuditLog';
import DevConfigEditor from './DevConfigEditor';
import DevCredentialsModal from './DevCredentialsModal';
import DevDataBrowser from './DevDataBrowser';
import DevDepositList from './DevDepositList';
import DevExportWizard from './DevExportWizard';
import DevFlagPlayground from './DevFlagPlayground';
import DevImportWizard from './DevImportWizard';
import DevMemberList from './DevMemberList';
import { useDevPortal } from './DevPortalContext';
import DevPolicyEditor from './DevPolicyEditor';
import DevRoomList from './DevRoomList';
import DevStaffList from './DevStaffList';
import DevTransactionList from './DevTransactionList';
import DevUsageDashboard from './DevUsageDashboard';
import { DevBadge, DevButton, DevCard, DevPageHeader } from './DevUiPrimitives';
import { friendlyRoleName } from './devModules';
import { DetailCardPageSkeleton, SkeletonList, useShimmerGate } from '../../components/ShimmerLoader';

const DETAIL_TABS = [
  'Overview',
  'Members',
  'Rooms',
  'Staff',
  'Transactions',
  'Deposits',
  'Rules',
  'Workspaces',
  'Data Browser',
  'Config',
  'Flags',
  'Imports',
  'Exports',
  'Audit',
  'Usage',
] as const;

type DetailTab = (typeof DETAIL_TABS)[number];

/** Everyday tabs are always shown; the rest sit behind "More tools". */
const MAIN_TABS: DetailTab[] = ['Overview', 'Members', 'Rooms', 'Staff', 'Transactions', 'Deposits', 'Rules'];
const TAB_LABELS: Partial<Record<DetailTab, string>> = {
  Members: 'People',
  Transactions: 'Money',
  Workspaces: 'Raw data',
  Config: 'Settings',
  Flags: 'Feature flags',
  Audit: 'Activity',
};

export default function DevTenantDetail() {
  const { activeTenant, setActiveTenant, navParams, navigate, goBack, session, isPlatformAdmin } = useDevPortal();
  const [activeTab, setActiveTab] = useState<DetailTab>('Overview');
  const [showMoreTabs, setShowMoreTabs] = useState(false);
  const [tenant, setTenant] = useState<Tenant | null>(activeTenant);
  const [membersCount, setMembersCount] = useState(0);
  const [workspaces, setWorkspaces] = useState<{ user_id: string; rooms: unknown[]; staff: unknown[]; transactions: unknown[] }[]>([]);
  const [members, setMembers] = useState<TenantMember[]>([]);
  const [summary, setSummary] = useState<TenantSummary | null>(null);
  const [credModal, setCredModal] = useState(false);
  const targetId = (navParams.tenantId as string | undefined) || activeTenant?.id || session.tenantId;
  const [loading, setLoading] = useState(Boolean(targetId));
  const showSkeleton = useShimmerGate(loading && Boolean(targetId));

  useEffect(() => {
    if (!targetId) return;
    let active = true;
    const timer = setTimeout(() => {
      if (!active) return;
      setLoading(true);
      void (async () => {
        try {
          const [t, mems, wss, sum] = await Promise.all([
            getTenantById(targetId).catch(() => null),
            listTenantMembers(targetId).catch(() => []),
            fetchTenantOwnerWorkspaces(targetId).catch(() => []),
            fetchTenantSummary(targetId).catch(() => null),
          ]);
          if (!active) return;
          if (t) {
            setTenant(t);
            setActiveTenant(t);
          }
          setMembers(mems);
          setMembersCount(mems.length);
          setSummary(sum);
          setWorkspaces(
            wss.map((w) => ({
              user_id: w.user_id,
              rooms: Array.isArray(w.rooms) ? w.rooms : [],
              staff: Array.isArray(w.staff) ? w.staff : [],
              transactions: Array.isArray(w.transactions) ? w.transactions : [],
            }))
          );
        } finally {
          if (active) setLoading(false);
        }
      })();
    }, 0);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [targetId, setActiveTenant]);

  const renderTabBody = () => {
    switch (activeTab) {
      case 'Members':
        return <DevMemberList embedded />;
      case 'Rooms':
        return <DevRoomList embedded />;
      case 'Staff':
        return <DevStaffList embedded />;
      case 'Transactions':
        return <DevTransactionList embedded />;
      case 'Deposits':
        return <DevDepositList embedded />;
      case 'Rules':
        return <DevPolicyEditor embedded />;
      case 'Workspaces':
        return (
          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 14 }}>
            {showSkeleton ? (
              <SkeletonList count={3} />
            ) : (
              <>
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
            {workspaces.length === 0 ? <Text style={styles.empty}>No workspaces linked to this property.</Text> : null}
              </>
            )}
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
        return <DevUsageDashboard embedded />;
      case 'Overview':
      default:
        return (
          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 14 }}>
            {showSkeleton ? (
              <DetailCardPageSkeleton />
            ) : (
              <>
            <DevCard>
              <View style={styles.ovHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.ovTitle}>{tenant?.name ?? 'Property'}</Text>
                  <Text style={styles.ovSub}>/{tenant?.slug}</Text>
                </View>
                <DevBadge label={tenant?.status ?? 'active'} tone="success" />
              </View>
              <Text style={styles.ovLine}>
                Subscription:{' '}
                {tenant?.subscription_active
                  ? tenant?.subscription_expires_at
                    ? `Active until ${new Date(tenant.subscription_expires_at).toLocaleDateString()}`
                    : 'Active, no end date'
                  : 'Off (app is blocked for this property)'}
              </Text>
              <Text style={styles.ovLine}>
                People: {summary?.counts.members ?? membersCount} · Residents:{' '}
                {summary?.counts.residents ?? 0}
              </Text>
              {tenant?.maintenance_mode ? (
                <Text style={styles.ovLine}>The app is in maintenance mode for this property.</Text>
              ) : null}
              {tenant?.force_update ? (
                <Text style={styles.ovLine}>Users must update the app before using it.</Text>
              ) : null}
            </DevCard>

            <DevCard>
              <Text style={styles.sectionTitle}>People</Text>
              {(summary?.members.length ? summary.members : members).map((m) => {
                const email =
                  'email' in m ? (m.email as string | null) : null;
                const fullName =
                  'full_name' in m ? (m.full_name as string | null) : null;
                const status = 'status' in m ? (m.status as string) : 'active';
                return (
                  <View key={m.id} style={styles.memberRow}>
                    <View style={styles.memberInfo}>
                      <Text style={styles.memberName} numberOfLines={1}>
                        {fullName || email || 'Unnamed user'}
                      </Text>
                      <Text style={styles.memberMeta} numberOfLines={1}>
                        {email || m.user_id}
                        {status !== 'active' ? ` · ${status}` : ''}
                      </Text>
                    </View>
                    <DevBadge label={friendlyRoleName(m.role)} tone="primary" />
                  </View>
                );
              })}
              {members.length === 0 && !summary?.members.length ? (
                <Text style={styles.empty}>No members yet.</Text>
              ) : null}
            </DevCard>

            <DevCard>
              <Text style={styles.sectionTitle}>Logins</Text>
              <Text style={styles.ovLine}>
                Make a login for the owner, staff or a resident, then share the email and
                password with them.
              </Text>
              <View style={styles.quickRow}>
                <DevButton
                  label="Create Login"
                  icon="key"
                  small
                  onPress={() => setCredModal(true)}
                />
              </View>
            </DevCard>
              </>
            )}
          </ScrollView>
        );
    }
  };

  return (
    <View style={styles.container}>
      <View style={styles.topPad}>
        <DevPageHeader
          title={tenant?.name ?? 'Property Detail'}
          subtitle={tenant ? `/${tenant.slug}` : undefined}
          onBack={goBack}
        />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.tabBar}>
          {DETAIL_TABS.filter(
            (tab) => showMoreTabs || MAIN_TABS.includes(tab) || tab === activeTab
          ).map((tab) => {
            const active = activeTab === tab;
            return (
              <TouchableOpacity
                key={tab}
                style={[styles.tabPill, active && styles.tabPillActive]}
                onPress={() => setActiveTab(tab)}
              >
                <Text style={[styles.tabText, active && styles.tabTextActive]}>
                  {TAB_LABELS[tab] ?? tab}
                </Text>
              </TouchableOpacity>
            );
          })}
          <TouchableOpacity style={styles.tabPill} onPress={() => setShowMoreTabs((v) => !v)}>
            <Text style={styles.tabText}>{showMoreTabs ? 'Fewer tools' : 'More tools…'}</Text>
          </TouchableOpacity>
        </ScrollView>
      </View>
      <View style={{ flex: 1 }}>{renderTabBody()}</View>

      <DevCredentialsModal
        key={credModal ? 'open' : 'closed'}
        visible={credModal}
        onClose={() => setCredModal(false)}
        tenantId={tenant?.id ?? targetId}
        allowedRoles={
          isPlatformAdmin
            ? undefined
            : ['tenant_operator', 'customer', 'support', 'billing']
        }
      />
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
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: Palette.divider,
    gap: 8,
  },
  memberInfo: { flex: 1 },
  memberName: { fontSize: Typography.fontSize.sm, fontWeight: '700', color: Palette.text },
  memberMeta: { fontSize: Typography.fontSize.xs, color: Palette.textMuted, marginTop: 2 },
  wsTitle: { fontSize: Typography.fontSize.md, fontWeight: '700', color: Palette.text },
  wsMeta: { fontSize: Typography.fontSize.sm, color: Palette.textMuted, marginTop: 4, marginBottom: 10 },
  quickRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  empty: { color: Palette.textMuted, fontSize: Typography.fontSize.sm },
});
