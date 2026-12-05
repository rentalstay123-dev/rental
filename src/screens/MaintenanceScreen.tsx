import React from 'react';
import { StyleSheet, Text, View, TouchableOpacity, Pressable } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import LuvoraLogo from '../components/LuvoraLogo';
import { DEV_PORTAL_UNLOCK_HOLD_MS } from '../constants/devPortal';
import { Palette, Radius, Typography } from '../constants/theme';

interface MaintenanceScreenProps {
  message?: string | null;
  until?: string | null;
  onRetry?: () => void;
  onDevPortalUnlock?: () => void;
}

export default function MaintenanceScreen({
  message,
  until,
  onRetry,
  onDevPortalUnlock,
}: MaintenanceScreenProps) {
  const insets = useSafeAreaInsets();
  const formattedEta = until ? new Date(until).toLocaleString() : null;

  return (
    <View style={[styles.container, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 }]}>
      <Pressable delayLongPress={DEV_PORTAL_UNLOCK_HOLD_MS} onLongPress={onDevPortalUnlock}>
        <LuvoraLogo size={100} />
      </Pressable>

      <View style={styles.card}>
        <View style={styles.iconCircle}>
          <Feather name="tool" size={28} color={Palette.primary} />
        </View>
        <Text style={styles.title}>{"We'll be right back"}</Text>
        <Text style={styles.message}>
          {message?.trim() ||
            'Rentit is currently undergoing scheduled maintenance to improve your experience.'}
        </Text>

        {formattedEta ? (
          <View style={styles.etaBox}>
            <Feather name="clock" size={14} color={Palette.primary} />
            <Text style={styles.etaText}>Estimated completion: {formattedEta}</Text>
          </View>
        ) : null}

        {onRetry ? (
          <TouchableOpacity style={styles.retryBtn} onPress={onRetry} activeOpacity={0.85}>
            <Feather name="refresh-cw" size={16} color={Palette.onPrimary} />
            <Text style={styles.retryText}>Check Again</Text>
          </TouchableOpacity>
        ) : null}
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
    marginBottom: 16,
  },
  etaBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Palette.tint,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: Radius.sm,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 18,
  },
  etaText: {
    fontSize: Typography.fontSize.sm,
    color: Palette.primary,
    fontWeight: '600',
  },
  retryBtn: {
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
  retryText: {
    color: Palette.onPrimary,
    fontSize: Typography.fontSize.base,
    fontWeight: '700',
  },
});
