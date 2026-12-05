import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Palette, Radius, Typography } from '../../constants/theme';
import type { DevPortalPage } from '../../types/devPortal';
import type { DevModuleGroup } from './devModules';

export const DEV_SIDEBAR_WIDTH = 264;

interface DevSidebarProps {
  groups: DevModuleGroup[];
  activePage: DevPortalPage;
  onSelect: (page: DevPortalPage) => void;
  onExit: () => void;
  roleLabel: string;
  tenantLabel: string | null;
  tenantSwitcher?: boolean;
  onTenantPress?: () => void;
}

export default function DevSidebar({
  groups,
  activePage,
  onSelect,
  onExit,
  roleLabel,
  tenantLabel,
  tenantSwitcher,
  onTenantPress,
}: DevSidebarProps) {
  const insets = useSafeAreaInsets();

  return (
    <View style={styles.sidebar}>
      <View style={[styles.banner, { paddingTop: Math.max(insets.top, 12) + 8 }]}>
        <View style={styles.brandRow}>
          <View style={styles.brandIcon}>
            <Feather name="shield" size={18} color={Palette.onPrimary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.brandTitle}>Rentit</Text>
            <Text style={styles.brandSub}>Dev Portal</Text>
          </View>
        </View>

        <TouchableOpacity
          style={styles.tenantChip}
          onPress={onTenantPress}
          disabled={!tenantSwitcher || !onTenantPress}
          activeOpacity={0.8}
        >
          <Feather name="layers" size={12} color={Palette.onPrimary} />
          <Text style={styles.tenantChipText} numberOfLines={1}>
            {tenantLabel ?? 'All properties'}
          </Text>
          {tenantSwitcher ? (
            <Feather name="chevron-down" size={12} color={Palette.onPrimary} />
          ) : null}
        </TouchableOpacity>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {groups.map((group) => (
          <View key={group.title} style={styles.group}>
            <Text style={styles.groupTitle}>{group.title.toUpperCase()}</Text>
            {group.modules.map((module) => {
              const active = module.page === activePage;
              return (
                <TouchableOpacity
                  key={module.page}
                  style={[styles.row, active && styles.rowActive]}
                  onPress={() => onSelect(module.page)}
                  activeOpacity={0.75}
                >
                  <View style={[styles.iconCol, active && styles.iconColActive]}>
                    <Feather
                      name={module.icon}
                      size={15}
                      color={active ? Palette.onPrimary : Palette.primary}
                    />
                  </View>
                  <Text style={[styles.rowLabel, active && styles.rowLabelActive]} numberOfLines={1}>
                    {module.label}
                  </Text>
                  {active ? <Feather name="chevron-right" size={14} color={Palette.primary} /> : null}
                </TouchableOpacity>
              );
            })}
          </View>
        ))}
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 14) }]}>
        <Text style={styles.roleText} numberOfLines={1}>
          Signed in as {roleLabel}
        </Text>
        <TouchableOpacity style={styles.exitBtn} onPress={onExit} activeOpacity={0.85}>
          <Feather name="log-out" size={14} color={Palette.onPrimary} />
          <Text style={styles.exitBtnText}>Exit Dev Mode</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  sidebar: {
    width: DEV_SIDEBAR_WIDTH,
    height: '100%',
    backgroundColor: Palette.background,
    borderRightWidth: 1,
    borderRightColor: Palette.border,
  },
  banner: {
    backgroundColor: Palette.primary,
    paddingHorizontal: 16,
    paddingBottom: 14,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  brandIcon: {
    width: 34,
    height: 34,
    borderRadius: Radius.sm,
    backgroundColor: 'rgba(255, 255, 255, 0.22)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.35)',
  },
  brandTitle: {
    fontSize: Typography.fontSize.xl,
    fontWeight: '800',
    color: Palette.onPrimary,
    letterSpacing: 0.4,
  },
  brandSub: {
    fontSize: Typography.fontSize.xs,
    color: Palette.iconBg,
    marginTop: 1,
  },
  tenantChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 12,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: Radius.sm,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.28)',
  },
  tenantChipText: {
    flex: 1,
    fontSize: Typography.fontSize.sm,
    fontWeight: '700',
    color: Palette.onPrimary,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingVertical: 12,
    paddingHorizontal: 12,
  },
  group: {
    marginBottom: 14,
  },
  groupTitle: {
    fontSize: Typography.fontSize.caption,
    fontWeight: '800',
    color: Palette.textMuted,
    letterSpacing: 0.8,
    paddingHorizontal: 8,
    marginBottom: 6,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
    paddingHorizontal: 8,
    borderRadius: Radius.sm,
  },
  rowActive: {
    backgroundColor: Palette.tint,
  },
  iconCol: {
    width: 30,
    height: 30,
    borderRadius: Radius.pill,
    backgroundColor: Palette.iconBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconColActive: {
    backgroundColor: Palette.primary,
  },
  rowLabel: {
    flex: 1,
    fontSize: Typography.fontSize.base,
    fontWeight: '600',
    color: Palette.text,
  },
  rowLabelActive: {
    fontWeight: '800',
    color: Palette.primary,
  },
  footer: {
    borderTopWidth: 1,
    borderTopColor: Palette.border,
    paddingHorizontal: 16,
    paddingTop: 12,
    gap: 10,
  },
  roleText: {
    fontSize: Typography.fontSize.xs,
    color: Palette.textMuted,
    fontWeight: '600',
  },
  exitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: Palette.primary,
    borderRadius: Radius.sm,
    paddingVertical: 11,
  },
  exitBtnText: {
    color: Palette.onPrimary,
    fontSize: Typography.fontSize.base,
    fontWeight: '700',
  },
});
