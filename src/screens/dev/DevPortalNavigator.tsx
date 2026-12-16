import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { KeyboardAvoidingView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Palette, Radius, Typography } from '../../constants/theme';
import { useResponsiveLayout } from '../../hooks/useResponsiveLayout';
import {
  getTenantById,
  revokeImpersonationSession,
} from '../../services/devPortalService';
import type { DevPortalPage, DevSession, Tenant } from '../../types/devPortal';
import DevSidebar from './DevSidebar';
import { friendlyRoleName, getVisibleModuleGroups } from './devModules';
import CustomerDashboard from '../CustomerDashboard';
import OwnerDashboard from '../OwnerDashboard';
import DevAuditLog from './DevAuditLog';
import DevConfigEditor from './DevConfigEditor';
import DevCreateTenant from './DevCreateTenant';
import DevDashboard from './DevDashboard';
import DevDataBrowser from './DevDataBrowser';
import DevDepositList from './DevDepositList';
import DevExportWizard from './DevExportWizard';
import DevFlagPlayground from './DevFlagPlayground';
import DevImportWizard from './DevImportWizard';
import DevLogViewer from './DevLogViewer';
import DevMemberForm from './DevMemberForm';
import DevMemberList from './DevMemberList';
import DevNotificationComposer from './DevNotificationComposer';
import DevPolicyEditor from './DevPolicyEditor';
import { ActiveImpersonation, DevPortalProvider } from './DevPortalContext';
import DevReports from './DevReports';
import DevRequestList from './DevRequestList';
import DevRlsTester from './DevRlsTester';
import DevRoomForm from './DevRoomForm';
import DevRoomList from './DevRoomList';
import DevSqlConsole from './DevSqlConsole';
import DevStaffForm from './DevStaffForm';
import DevStaffList from './DevStaffList';
import DevTenantDetail from './DevTenantDetail';
import DevTenantList from './DevTenantList';
import DevTransactionForm from './DevTransactionForm';
import DevTransactionList from './DevTransactionList';
import DevUsageDashboard from './DevUsageDashboard';

interface DevPortalNavigatorProps {
  session: DevSession;
  onExitDevMode: () => void;
  onActivity?: () => void;
}

interface NavEntry {
  page: DevPortalPage;
  params: Record<string, unknown>;
}

export default function DevPortalNavigator({
  session,
  onExitDevMode,
  onActivity,
}: DevPortalNavigatorProps) {
  const insets = useSafeAreaInsets();
  const [stack, setStack] = useState<NavEntry[]>([{ page: 'Dashboard', params: {} }]);
  const [activeTenant, setActiveTenant] = useState<Tenant | null>(null);
  const [impersonation, setImpersonation] = useState<ActiveImpersonation | null>(null);

  useEffect(() => {
    if (session.tenantId && !activeTenant) {
      void getTenantById(session.tenantId)
        .then((t) => {
          if (t) setActiveTenant(t);
        })
        .catch(() => {});
    }
  }, [session.tenantId, activeTenant]);

  // Auto-expire short-lived impersonation sessions
  useEffect(() => {
    if (!impersonation) return;
    const msLeft = Math.max(0, new Date(impersonation.session.expires_at).getTime() - Date.now());
    const timer = setTimeout(() => {
      void revokeImpersonationSession(impersonation.session.id).catch(() => {});
      setImpersonation(null);
    }, msLeft);
    return () => clearTimeout(timer);
  }, [impersonation]);

  const currentEntry = stack[stack.length - 1];

  const { isLaptop } = useResponsiveLayout();
  const moduleGroups = useMemo(() => getVisibleModuleGroups(session.role), [session.role]);

  const navigate = useCallback((page: DevPortalPage, params: Record<string, unknown> = {}) => {
    onActivity?.();
    setStack((prev) => [...prev, { page, params }]);
  }, [onActivity]);

  const goBack = useCallback(() => {
    onActivity?.();
    setStack((prev) => (prev.length > 1 ? prev.slice(0, -1) : prev));
  }, [onActivity]);

  const navigateRoot = useCallback((page: DevPortalPage, params: Record<string, unknown> = {}) => {
    onActivity?.();
    setStack([{ page, params }]);
  }, [onActivity]);

  const role = session.role;
  const isPlatformAdmin = role === 'platform_admin';
  const canAdminConfig = role === 'platform_admin' || role === 'tenant_admin';
  const canWriteOps =
    role === 'platform_admin' || role === 'tenant_admin' || role === 'tenant_operator';
  const canViewBilling =
    role === 'platform_admin' || role === 'tenant_admin' || role === 'billing';
  const isReadOnlyRole = role === 'support' || role === 'billing';

  const contextValue = useMemo(
    () => ({
      session,
      activeTenant,
      setActiveTenant,
      currentPage: currentEntry.page,
      navParams: currentEntry.params,
      navigate,
      goBack,
      isPlatformAdmin,
      canAdminConfig,
      canWriteOps,
      canViewBilling,
      isReadOnlyRole,
      startImpersonationPreview: (imp: ActiveImpersonation) => setImpersonation(imp),
    }),
    [
      session,
      activeTenant,
      currentEntry,
      navigate,
      goBack,
      isPlatformAdmin,
      canAdminConfig,
      canWriteOps,
      canViewBilling,
      isReadOnlyRole,
    ]
  );

  const renderScreen = () => {
    switch (currentEntry.page) {
      case 'TenantList':
        return <DevTenantList />;
      case 'TenantDetail':
        return <DevTenantDetail />;
      case 'CreateTenant':
        return <DevCreateTenant />;
      case 'MemberList':
        return <DevMemberList />;
      case 'MemberForm':
        return <DevMemberForm />;
      case 'StaffList':
        return <DevStaffList />;
      case 'StaffForm':
        return <DevStaffForm />;
      case 'RoomList':
        return <DevRoomList />;
      case 'RoomForm':
        return <DevRoomForm />;
      case 'TransactionList':
        return <DevTransactionList />;
      case 'TransactionForm':
        return <DevTransactionForm />;
      case 'DepositList':
        return <DevDepositList />;
      case 'RequestList':
        return <DevRequestList />;
      case 'NotificationComposer':
        return <DevNotificationComposer />;
      case 'PolicyEditor':
        return <DevPolicyEditor />;
      case 'Reports':
        return <DevReports />;
      case 'DataBrowser':
        return <DevDataBrowser />;
      case 'ImportWizard':
        return <DevImportWizard />;
      case 'ExportWizard':
        return <DevExportWizard />;
      case 'ConfigEditor':
        return <DevConfigEditor />;
      case 'AuditLog':
        return <DevAuditLog />;
      case 'UsageDashboard':
        return <DevUsageDashboard />;
      case 'SqlConsole':
        return <DevSqlConsole />;
      case 'RlsTester':
        return <DevRlsTester />;
      case 'FlagPlayground':
        return <DevFlagPlayground />;
      case 'LogViewer':
        return <DevLogViewer />;
      case 'Dashboard':
      default:
        return <DevDashboard />;
    }
  };

  if (impersonation) {
    const endImpersonation = () => {
      void revokeImpersonationSession(impersonation.session.id).catch(() => {});
      setImpersonation(null);
    };
    return (
      <View style={[styles.container, { paddingTop: insets.top }]}>
        <View style={styles.impBanner}>
          <Text style={styles.impText} numberOfLines={1}>
            Impersonating {impersonation.targetUserId} ({impersonation.targetRole})
          </Text>
          <TouchableOpacity style={styles.impBtn} onPress={endImpersonation}>
            <Text style={styles.impBtnText}>End Impersonation</Text>
          </TouchableOpacity>
        </View>
        {impersonation.targetRole === 'customer' ? (
          <CustomerDashboard uid={impersonation.targetUserId} onLogout={endImpersonation} />
        ) : (
          <OwnerDashboard uid={impersonation.targetUserId} onLogout={endImpersonation} />
        )}
      </View>
    );
  }

  if (isLaptop) {
    const tenantLabel = activeTenant
      ? activeTenant.name
      : isPlatformAdmin
      ? 'All properties'
      : session.tenantId
      ? 'Assigned property'
      : null;
    return (
      <DevPortalProvider value={contextValue}>
        <View style={styles.laptopContainer}>
          <DevSidebar
            groups={moduleGroups}
            activePage={currentEntry.page}
            onSelect={navigateRoot}
            onExit={onExitDevMode}
            roleLabel={friendlyRoleName(session.role)}
            tenantLabel={tenantLabel}
            tenantSwitcher={isPlatformAdmin}
            onTenantPress={isPlatformAdmin ? () => navigateRoot('TenantList') : undefined}
          />
          <KeyboardAvoidingView
            behavior="padding"
            style={[styles.mainPane, { paddingTop: insets.top, paddingBottom: insets.bottom }]}
            onTouchStart={onActivity}
          >
            {renderScreen()}
          </KeyboardAvoidingView>
        </View>
      </DevPortalProvider>
    );
  }

  return (
    <DevPortalProvider value={contextValue}>
      <View
        style={[styles.container, { paddingTop: insets.top, paddingBottom: insets.bottom }]}
        onTouchStart={onActivity}
      >
        <View style={styles.topBar}>
          <TouchableOpacity
            style={styles.topBarLeft}
            onPress={() => setStack([{ page: 'Dashboard', params: {} }])}
          >
            <Feather name="shield" size={16} color={Palette.onPrimary} />
            <View>
              <Text style={styles.topBarTitle}>Rentit Dev Portal</Text>
              <Text style={styles.topBarSub}>
                {session.role} {activeTenant ? `· ${activeTenant.slug}` : ''}
              </Text>
            </View>
          </TouchableOpacity>

          <TouchableOpacity style={styles.exitBtn} onPress={onExitDevMode}>
            <Feather name="log-out" size={12} color={Palette.primary} />
            <Text style={styles.exitBtnText}>Exit Dev Mode</Text>
          </TouchableOpacity>
        </View>

        <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
          {renderScreen()}
        </KeyboardAvoidingView>
      </View>
    </DevPortalProvider>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Palette.background },
  laptopContainer: { flex: 1, flexDirection: 'row', backgroundColor: Palette.background },
  mainPane: { flex: 1, backgroundColor: Palette.background },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Palette.primary,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  topBarLeft: { flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 },
  topBarTitle: { color: Palette.onPrimary, fontWeight: '800', fontSize: Typography.fontSize.base },
  topBarSub: { color: Palette.iconBg, fontSize: Typography.fontSize.xs },
  exitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: Palette.surface,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: Radius.pill,
  },
  exitBtnText: { color: Palette.primary, fontSize: Typography.fontSize.xs, fontWeight: '700' },
  impBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Palette.status.pending.bg,
    borderBottomWidth: 1,
    borderBottomColor: Palette.status.pending.text,
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 8,
  },
  impText: {
    flex: 1,
    color: Palette.status.pending.text,
    fontSize: Typography.fontSize.xs,
    fontWeight: '700',
  },
  impBtn: {
    backgroundColor: Palette.status.pending.text,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.pill,
  },
  impBtnText: { color: Palette.onPrimary, fontSize: Typography.fontSize.xs, fontWeight: '700' },
});
