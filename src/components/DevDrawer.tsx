import React, { useState } from 'react';
import {
  Image,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Palette, Radius, Typography } from '../constants/theme';
import { ReportsBarIcon } from './CustomIcons';
import type { DevPortalRole } from '../types/appData';
import type { DevPortalPage } from '../types/devPortal';

interface DevDrawerProps {
  visible: boolean;
  role: DevPortalRole;
  userEmail: string;
  tenantName?: string | null;
  onClose: () => void;
  onSelectPage: (page: DevPortalPage) => void;
  onExitDevMode: () => void;
}

interface DrawerItemConfig {
  page: DevPortalPage;
  label: string;
  subtitle: string;
  icon: keyof typeof Feather.glyphMap;
  roles?: DevPortalRole[];
}

const PRIMARY_DEV_ITEMS: DrawerItemConfig[] = [
  {
    page: 'TenantList',
    label: 'Tenants',
    subtitle: 'All properties, plans & status',
    icon: 'layers',
    roles: ['platform_admin'],
  },
  {
    page: 'CreateTenant',
    label: 'Create Tenant',
    subtitle: 'Provision property & owner',
    icon: 'plus-circle',
    roles: ['platform_admin'],
  },
  {
    page: 'RoomList',
    label: 'Rooms',
    subtitle: 'Units, rent & bulk range',
    icon: 'grid',
  },
  {
    page: 'MemberList',
    label: 'Members',
    subtitle: 'Residents, leases & moves',
    icon: 'users',
  },
  {
    page: 'StaffList',
    label: 'Staff',
    subtitle: 'Team, shifts & salary payouts',
    icon: 'briefcase',
  },
  {
    page: 'TransactionList',
    label: 'Transactions',
    subtitle: 'Income, expenses & archive',
    icon: 'dollar-sign',
  },
  {
    page: 'DepositList',
    label: 'Deposits',
    subtitle: 'Held deposits & deductions',
    icon: 'lock',
  },
  {
    page: 'RequestList',
    label: 'Requests',
    subtitle: 'Service tickets & assignment',
    icon: 'clipboard',
  },
  {
    page: 'NotificationComposer',
    label: 'Notifications',
    subtitle: 'Broadcast to residents',
    icon: 'bell',
  },
  {
    page: 'PolicyEditor',
    label: 'Policy',
    subtitle: 'House rules & policy images',
    icon: 'file-text',
  },
  {
    page: 'Reports',
    label: 'Reports',
    subtitle: 'Charts & PDF export',
    icon: 'bar-chart-2',
  },
];

const PLATFORM_TOOLS_ITEMS: DrawerItemConfig[] = [
  {
    page: 'DataBrowser',
    label: 'Data Browser',
    subtitle: 'Inline JSON grid & CSV export',
    icon: 'database',
  },
  {
    page: 'ImportWizard',
    label: 'Import Wizard',
    subtitle: 'CSV / XLSX / JSON batch import',
    icon: 'upload',
  },
  {
    page: 'ExportWizard',
    label: 'Export Wizard',
    subtitle: 'Async tenant data exports',
    icon: 'download',
  },
  {
    page: 'ConfigEditor',
    label: 'Config & Maintenance',
    subtitle: 'Flags, maintenance & force update',
    icon: 'settings',
  },
  {
    page: 'AuditLog',
    label: 'Audit Log',
    subtitle: 'Immutable change timeline',
    icon: 'activity',
  },
  {
    page: 'UsageDashboard',
    label: 'Usage & Billing',
    subtitle: 'Plan limits & resource meters',
    icon: 'pie-chart',
  },
  {
    page: 'SupportTools',
    label: 'Support Tools',
    subtitle: 'Cache reset & impersonation',
    icon: 'life-buoy',
  },
  {
    page: 'SqlConsole',
    label: 'SQL Console',
    subtitle: 'Read-only platform queries',
    icon: 'terminal',
    roles: ['platform_admin'],
  },
  {
    page: 'RlsTester',
    label: 'RLS Tester',
    subtitle: 'Simulate user policy access',
    icon: 'shield',
    roles: ['platform_admin'],
  },
  {
    page: 'FlagPlayground',
    label: 'Flag Playground',
    subtitle: 'Test rollouts & overrides',
    icon: 'flag',
  },
  {
    page: 'LogViewer',
    label: 'Logs & Health',
    subtitle: 'Structured logs & DB latency',
    icon: 'server',
  },
];

export default function DevDrawer({
  visible,
  role,
  userEmail,
  tenantName,
  onClose,
  onSelectPage,
  onExitDevMode,
}: DevDrawerProps) {
  const insets = useSafeAreaInsets();
  const [showExitConfirm, setShowExitConfirm] = useState(false);

  const handleClose = () => {
    setShowExitConfirm(false);
    onClose();
  };

  const handleItemPress = (page: DevPortalPage) => {
    onSelectPage(page);
    handleClose();
  };

  const filterByRole = (items: DrawerItemConfig[]) =>
    items.filter((item) => {
      if (item.roles && !item.roles.includes(role)) return false;
      if (role === 'billing') {
        return ['UsageDashboard', 'Reports', 'ExportWizard', 'AuditLog'].includes(item.page);
      }
      return true;
    });

  const primaryItems = filterByRole(PRIMARY_DEV_ITEMS);
  const toolItems = filterByRole(PLATFORM_TOOLS_ITEMS);

  return (
    <Modal visible={visible} animationType="fade" transparent onRequestClose={handleClose}>
      <View style={styles.modalOverlay}>
        <TouchableWithoutFeedback onPress={handleClose}>
          <View style={styles.backdrop} />
        </TouchableWithoutFeedback>

        <View style={styles.drawerPanel}>
          <View style={[styles.headerBanner, { paddingTop: Math.max(insets.top, 20) + 10 }]}>
            <View style={styles.brandRow}>
              <Image
                source={require('../../assets/logo.png')}
                style={styles.logoImage}
                resizeMode="contain"
              />
              <View style={{ marginLeft: 10 }}>
                <Text style={styles.brandTitle}>Luvora</Text>
                <Text style={styles.brandSub} numberOfLines={1}>
                  {role.replace('_', ' ')} {tenantName ? `· ${tenantName}` : ''}
                </Text>
              </View>
            </View>

            <TouchableOpacity
              onPress={handleClose}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
              style={styles.closeSquareButton}
              activeOpacity={0.7}
            >
              <Feather name="x" size={Typography.iconSize.header} color={Palette.onPrimary} />
            </TouchableOpacity>
          </View>

          <ScrollView
            style={styles.menuScroll}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={[
              styles.menuScrollContent,
              { paddingBottom: Math.max(insets.bottom, 16) + 20 },
            ]}
          >
            {primaryItems.map((item) => (
              <TouchableOpacity
                key={item.page}
                style={styles.menuRow}
                onPress={() => handleItemPress(item.page)}
                activeOpacity={0.7}
              >
                <View style={styles.iconCol}>
                  {item.page === 'Reports' ? (
                    <ReportsBarIcon size={20} color={Palette.primary} />
                  ) : (
                    <Feather name={item.icon} size={20} color={Palette.primary} />
                  )}
                </View>
                <View style={styles.textCol}>
                  <Text style={styles.menuLabel}>{item.label}</Text>
                  <Text style={styles.menuSubtitle}>{item.subtitle}</Text>
                </View>
                <Feather name="chevron-right" size={Typography.iconSize.base} color={Palette.primary} />
              </TouchableOpacity>
            ))}

            <View style={styles.menuDivider} />
            <Text style={styles.sectionHeader}>DEVELOPER TOOLS</Text>

            {toolItems.map((item) => (
              <TouchableOpacity
                key={item.page}
                style={styles.menuRow}
                onPress={() => handleItemPress(item.page)}
                activeOpacity={0.7}
              >
                <View style={styles.iconCol}>
                  <Feather name={item.icon} size={20} color={Palette.primary} />
                </View>
                <View style={styles.textCol}>
                  <Text style={styles.menuLabel}>{item.label}</Text>
                  <Text style={styles.menuSubtitle}>{item.subtitle}</Text>
                </View>
                <Feather name="chevron-right" size={Typography.iconSize.base} color={Palette.primary} />
              </TouchableOpacity>
            ))}

            <View style={styles.menuDivider} />
            <Text style={styles.sectionHeader}>SESSION</Text>
            <Text style={styles.sessionEmail} numberOfLines={1}>
              Signed in as {userEmail}
            </Text>

            <TouchableOpacity
              style={styles.logoutButton}
              onPress={() => setShowExitConfirm(true)}
              activeOpacity={0.85}
            >
              <Feather
                name="log-out"
                size={Typography.iconSize.base}
                color={Palette.onPrimary}
                style={styles.logoutIcon}
              />
              <Text style={styles.logoutText}>Exit Dev Mode</Text>
            </TouchableOpacity>
          </ScrollView>
        </View>

        {showExitConfirm && (
          <View style={styles.confirmBackdrop}>
            <TouchableWithoutFeedback onPress={() => setShowExitConfirm(false)}>
              <View style={StyleSheet.absoluteFill} />
            </TouchableWithoutFeedback>
            <View style={styles.confirmCard}>
              <View style={styles.confirmHeader}>
                <Text style={styles.confirmTitle}>Exit Developer Mode</Text>
                <TouchableOpacity
                  onPress={() => setShowExitConfirm(false)}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  style={styles.confirmCloseBtn}
                >
                  <Feather name="x" size={Typography.iconSize.base} color={Palette.textSecondary} />
                </TouchableOpacity>
              </View>
              <Text style={styles.confirmBody}>
                Return to the standard Luvora application view?
              </Text>
              <View style={styles.confirmBtnRow}>
                <TouchableOpacity
                  style={styles.confirmCancelBtn}
                  activeOpacity={0.75}
                  onPress={() => setShowExitConfirm(false)}
                >
                  <Text style={styles.confirmCancelText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.confirmLogoutBtn}
                  activeOpacity={0.85}
                  onPress={() => {
                    setShowExitConfirm(false);
                    onClose();
                    onExitDevMode();
                  }}
                >
                  <Text style={styles.confirmLogoutText}>Exit</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalOverlay: { flex: 1, flexDirection: 'row' },
  backdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: Palette.backdrop,
  },
  drawerPanel: {
    width: '84%',
    maxWidth: 330,
    backgroundColor: Palette.background,
    height: '100%',
    shadowColor: '#000',
    shadowOffset: { width: 4, height: 0 },
    shadowOpacity: 0.12,
    shadowRadius: 10,
    elevation: 16,
  },
  headerBanner: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: Palette.primary,
    paddingHorizontal: 20,
    paddingBottom: 18,
  },
  brandRow: { flexDirection: 'row', alignItems: 'center', flex: 1, marginRight: 10 },
  logoImage: { width: 32, height: 26 },
  brandTitle: {
    fontSize: Typography.fontSize.xxl,
    fontWeight: '700',
    color: Palette.onPrimary,
    letterSpacing: 0.5,
  },
  brandSub: {
    fontSize: Typography.fontSize.xs,
    color: Palette.iconBg,
    textTransform: 'capitalize',
    fontWeight: '600',
  },
  closeSquareButton: {
    width: 34,
    height: 34,
    borderRadius: Radius.sm,
    backgroundColor: 'rgba(255, 255, 255, 0.22)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.35)',
  },
  menuScroll: { flex: 1, paddingHorizontal: 18, backgroundColor: Palette.background },
  menuScrollContent: { paddingTop: 14 },
  menuRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 13, paddingHorizontal: 4 },
  iconCol: {
    width: 38,
    height: 38,
    borderRadius: Radius.pill,
    backgroundColor: Palette.iconBg,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  textCol: { flex: 1 },
  menuLabel: { fontSize: Typography.fontSize.md, fontWeight: '700', color: Palette.text },
  menuSubtitle: { fontSize: Typography.fontSize.xs, color: Palette.textSecondary, marginTop: 2 },
  menuDivider: { height: 1, backgroundColor: Palette.border, marginTop: 10, marginBottom: 16 },
  sectionHeader: {
    fontSize: Typography.fontSize.caption,
    fontWeight: '700',
    color: Palette.primary,
    letterSpacing: 0.8,
    marginBottom: 6,
    paddingHorizontal: 4,
  },
  sessionEmail: {
    fontSize: Typography.fontSize.xs,
    color: Palette.textMuted,
    paddingHorizontal: 4,
    marginBottom: 4,
  },
  logoutButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Palette.primary,
    borderRadius: Radius.sm,
    paddingVertical: 13,
    marginTop: 14,
  },
  logoutIcon: { marginRight: 8 },
  logoutText: { color: Palette.onPrimary, fontSize: Typography.fontSize.md, fontWeight: '700' },
  confirmBackdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 22,
    zIndex: 9999,
  },
  confirmCard: {
    width: '100%',
    maxWidth: 340,
    backgroundColor: Palette.surface,
    borderRadius: Radius.md,
    padding: 22,
    borderWidth: 1,
    borderColor: Palette.border,
  },
  confirmHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  confirmTitle: { fontSize: Typography.fontSize.lg, fontWeight: '800', color: Palette.text },
  confirmCloseBtn: { padding: 4 },
  confirmBody: { fontSize: Typography.fontSize.base, color: Palette.textSecondary, lineHeight: 22, marginBottom: 20 },
  confirmBtnRow: { flexDirection: 'row', gap: 12 },
  confirmCancelBtn: {
    flex: 1,
    backgroundColor: Palette.surface,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: Radius.sm,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmCancelText: { color: Palette.text, fontSize: Typography.fontSize.base, fontWeight: '600' },
  confirmLogoutBtn: {
    flex: 1,
    backgroundColor: Palette.primary,
    borderRadius: Radius.sm,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmLogoutText: { color: Palette.onPrimary, fontSize: Typography.fontSize.base, fontWeight: '700' },
});
