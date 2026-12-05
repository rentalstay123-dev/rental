import React from 'react';
import { StyleSheet, Text, View, TouchableOpacity, Linking, Pressable } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import LuvoraLogo from '../components/LuvoraLogo';
import { DEV_PORTAL_UNLOCK_HOLD_MS } from '../constants/devPortal';
import { Palette, Radius, Typography } from '../constants/theme';
import { APP_VERSION } from '../services/devPortalService';

interface ForceUpdateScreenProps {
  minVersion: string;
  latestVersion: string;
  updateUrl?: string | null;
  onDevPortalUnlock?: () => void;
}

export default function ForceUpdateScreen({
  minVersion,
  latestVersion,
  updateUrl,
  onDevPortalUnlock,
}: ForceUpdateScreenProps) {
  const insets = useSafeAreaInsets();

  const handleOpenStore = () => {
    if (updateUrl) {
      void Linking.openURL(updateUrl).catch(() => {});
    }
  };

  return (
    <View style={[styles.container, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 }]}>
      <Pressable delayLongPress={DEV_PORTAL_UNLOCK_HOLD_MS} onLongPress={onDevPortalUnlock}>
        <LuvoraLogo size={100} />
      </Pressable>

      <View style={styles.card}>
        <View style={styles.iconCircle}>
          <Feather name="download-cloud" size={28} color={Palette.primary} />
        </View>
        <Text style={styles.title}>Update Required</Text>
        <Text style={styles.message}>
          A newer version of Rentit ({latestVersion}) is required to continue. Please update your app from version {APP_VERSION} to at least {minVersion}.
        </Text>

        <TouchableOpacity
          style={[styles.updateBtn, !updateUrl && styles.updateBtnDisabled]}
          onPress={handleOpenStore}
          disabled={!updateUrl}
          activeOpacity={0.85}
        >
          <Feather name="external-link" size={16} color={Palette.onPrimary} />
          <Text style={styles.updateBtnText}>
            {updateUrl ? 'Update Now' : 'Contact Administrator for Update'}
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Palette.background,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 22,
  },
  card: {
    marginTop: 24,
    width: '100%',
    maxWidth: 420,
    backgroundColor: Palette.surface,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: 24,
    alignItems: 'center',
  },
  iconCircle: {
    width: 56,
    height: 56,
    borderRadius: Radius.pill,
    backgroundColor: Palette.iconBg,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  title: {
    fontSize: Typography.fontSize.xxl,
    fontWeight: '800',
    color: Palette.text,
    marginBottom: 8,
    textAlign: 'center',
  },
  message: {
    fontSize: Typography.fontSize.base,
    color: Palette.textMuted,
    textAlign: 'center',
    lineHeight: Typography.lineHeight.base,
    marginBottom: 20,
  },
  updateBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: Palette.primary,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: Radius.sm,
    width: '100%',
  },
  updateBtnDisabled: {
    opacity: 0.65,
  },
  updateBtnText: {
    color: Palette.onPrimary,
    fontSize: Typography.fontSize.base,
    fontWeight: '700',
  },
});
