import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import DevDrawer from '../../components/DevDrawer';
import { ReportsBarIcon, RoomsBedIcon } from '../../components/CustomIcons';
import { Palette, Radius, Typography } from '../../constants/theme';
import {
  getTenantById,
  revokeImpersonationSession,
} from '../../services/devPortalService';
import type { DevPortalPage, DevSession, Tenant } from '../../types/devPortal';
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
import DevSupportTools from './DevSupportTools';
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
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [isKeyboardVisible, setIsKeyboardVisible] = useState(false);

  useEffect(() => {
    const showSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow',
      () => setIsKeyboardVisible(true)
    );
    const hideSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide',
      () => setIsKeyboardVisible(false)
    );
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  useEffect(() => {
    if (session.tenantId && !activeTenant) {
      void getTenantById(session.tenantId)
        .then((t) => {
          if (t) setActiveTenant(t);
        })
        .catch(() => {});
    }
  }, [session.tenantId, activeTenant]);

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

  const navigate = useCallback(
    (page: DevPortalPage, params: Record<string, unknown> = {}) => {
      onActivity?.();
      setStack((prev) => [...prev, { page, params }]);
    },
    [onActivity]
  );

  const navigateRootTab = useCallback(
    (page: DevPortalPage) => {
      onActivity?.();
      setStack([{ page, params: {} }]);
    },
    [onActivity]
  );

  const goBack = useCallback(() => {
    onActivity?.();
    setStack((prev) => (prev.length > 1 ? prev.slice(0, -1) : [{ page: 'Dashboard', params: {} }]));
  }, [onActivity]);

  const role = session.role;
  const isPlatformAdmin = role === 'platform_admin';
  const canAdminConfig = role === 'platform_admin' || role === 'tenant_admin';
  const canWriteOps =
    role === 'platform_admin' || role === 'tenant_admin' || role === 'tenant_operator';
  const canViewBilling =
    role === 'platform_admin' || role === 'tenant_admin' || role === 'billing';
  const isReadOnlyRole = role === 'support' || role === 'billing';

  const footerTabs: {
    page: DevPortalPage;
    label: string;
    icon: keyof typeof Feather.glyphMap;
  }[] = useMemo(() => {
    if (role === 'billing') {
      return [
        { page: 'Dashboard', label: 'Home', icon: 'home' },
        { page: 'UsageDashboard', label: 'Usage', icon: 'pie-chart' },
        { page: 'Reports', label: 'Reports', icon: 'bar-chart-2' },
        { page: 'ExportWizard', label: 'Exports', icon: 'download' },
        { page: 'AuditLog', label: 'Audit', icon: 'activity' },
      ];
    }
    return [
      { page: 'Dashboard', label: 'Home', icon: 'home' },
      isPlatformAdmin
        ? { page: 'TenantList', label: 'Tenants', icon: 'layers' }
        : { page: 'RoomList', label: 'Rooms', icon: 'grid' },
      { page: 'MemberList', label: 'Members', icon: 'users' },
      { page: 'DataBrowser', label: 'Data', icon: 'database' },
      { page: 'Reports', label: 'Reports', icon: 'bar-chart-2' },
    ];
  }, [isPlatformAdmin, role]);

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
      case 'SupportTools':
        return <DevSupportTools />;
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
      <View style={[styles.screen, { paddingTop: insets.top }]}>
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

  return (
    <DevPortalProvider value={contextValue}>
      <View style={styles.screen} onTouchStart={onActivity}>
        <StatusBar style="light" />

        {/* Global Top Header matching OwnerDashboard */}
        <View style={[styles.topHeader, { paddingTop: Math.max(insets.top, 12) }]}>
          <TouchableOpacity
            onPress={() => setIsDrawerOpen(true)}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            style={styles.headerIconButton}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Open developer menu"
          >
            <Feather name="menu" size={Typography.iconSize.header} color={Palette.onPrimary} />
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.headerBrandContainer}
            activeOpacity={0.8}
            onPress={() => navigateRootTab('Dashboard')}
          >
            <Text style={styles.headerLogoText}>Luvora</Text>
          </TouchableOpacity>

          <TouchableOpacity
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            style={styles.headerIconButton}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Developer Logs and Notifications"
            onPress={() => navigate('LogViewer')}
          >
            <Feather name="bell" size={Typography.iconSize.header} color={Palette.onPrimary} />
          </TouchableOpacity>
        </View>

        <KeyboardAvoidingView
          style={styles.contentContainer}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          {renderScreen()}
        </KeyboardAvoidingView>

        {/* Floating Bottom 5-Tab Pill Bar matching OwnerDashboard */}
        {!isKeyboardVisible && (
          <View style={[styles.floatingNavWrapper, { paddingBottom: Math.max(insets.bottom, 12) }]}>
            <View style={styles.floatingNavBar} accessibilityRole="tablist">
              {footerTabs.map((tab) => {
                const isActive = currentEntry.page === tab.page;
                return (
                  <TouchableOpacity
                    key={tab.page}
                    style={[styles.navTab, isActive && styles.navTabActive]}
                    onPress={() => navigateRootTab(tab.page)}
                    activeOpacity={0.85}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: isActive }}
                  >
                    {tab.page === 'RoomList' ? (
                      <RoomsBedIcon
                        size={21}
                        color={isActive ? Palette.surface : Palette.textSecondary}
                      />
                    ) : tab.page === 'Reports' ? (
                      <ReportsBarIcon
                        size={Typography.iconSize.footer}
                        color={isActive ? Palette.surface : Palette.textSecondary}
                      />
                    ) : (
                      <Feather
                        name={tab.icon}
                        size={Typography.iconSize.footer}
                        color={isActive ? Palette.surface : Palette.textSecondary}
                      />
                    )}
                    <Text
                      style={[
                        styles.navLabel,
                        isActive ? styles.navLabelActive : styles.navLabelInactive,
                      ]}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                    >
                      {tab.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        )}

        <DevDrawer
          visible={isDrawerOpen}
          role={session.role}
          userEmail={session.email}
          tenantName={activeTenant?.name}
          onClose={() => setIsDrawerOpen(false)}
          onSelectPage={(page) => navigate(page)}
          onExitDevMode={onExitDevMode}
        />
      </View>
    </DevPortalProvider>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: Palette.background,
  },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingBottom: 12,
    backgroundColor: Palette.primary,
  },
  headerIconButton: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerBrandContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  headerLogoText: {
    fontSize: Typography.fontSize.xxl,
    fontWeight: '800',
    color: Palette.onPrimary,
    letterSpacing: 0.5,
  },
  contentContainer: {
    flex: 1,
    minHeight: 0,
    backgroundColor: Palette.background,
  },
  floatingNavWrapper: {
    paddingHorizontal: 14,
    paddingTop: 8,
    backgroundColor: Palette.background,
    alignItems: 'center',
  },
  floatingNavBar: {
    width: '100%',
    maxWidth: 540,
    flexDirection: 'row',
    backgroundColor: Palette.surface,
    borderRadius: Radius.pill,
    paddingVertical: 6,
    paddingHorizontal: 6,
    justifyContent: 'space-between',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: Palette.border,
  },
  navTab: {
    flex: 1,
    height: 52,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: Radius.pill,
    paddingHorizontal: 2,
  },
  navTabActive: {
    backgroundColor: Palette.primary,
  },
  navLabel: {
    fontSize: 11,
    marginTop: 2,
  },
  navLabelActive: {
    color: Palette.surface,
    fontWeight: '700',
  },
  navLabelInactive: {
    color: Palette.textSecondary,
    fontWeight: '600',
  },
  impBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Palette.status.pending.bg,
    borderBottomWidth: 1,
    borderBottomColor: Palette.status.pending.text,
    paddingHorizontal: 14,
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
  impBtnText: {
    color: Palette.onPrimary,
    fontSize: Typography.fontSize.xs,
    fontWeight: '700',
  },
});
