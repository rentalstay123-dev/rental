import React from 'react';
import { StyleSheet, Text, View, TouchableOpacity, Linking } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Palette, Radius, Typography } from '../constants/theme';

interface UpdateAvailableBannerProps {
  latestVersion: string;
  updateUrl?: string | null;
  onDismiss: () => void;
}

export default function UpdateAvailableBanner({
  latestVersion,
  updateUrl,
  onDismiss,
}: UpdateAvailableBannerProps) {
  return (
    <View style={styles.banner}>
      <View style={styles.left}>
        <Feather name="arrow-up-circle" size={16} color={Palette.primary} />
        <Text style={styles.text} numberOfLines={1}>
          Update v{latestVersion} available
        </Text>
      </View>
      <View style={styles.actions}>
        {updateUrl ? (
          <TouchableOpacity
            style={styles.updatePill}
            onPress={() => void Linking.openURL(updateUrl).catch(() => {})}
          >
            <Text style={styles.updatePillText}>Update</Text>
          </TouchableOpacity>
        ) : null}
        <TouchableOpacity onPress={onDismiss} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
          <Feather name="x" size={16} color={Palette.textMuted} />
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Palette.tint,
    borderBottomWidth: 1,
    borderBottomColor: Palette.border,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  left: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  text: {
    fontSize: Typography.fontSize.sm,
    fontWeight: '600',
    color: Palette.primary,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  updatePill: {
    backgroundColor: Palette.primary,
    borderRadius: Radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  updatePillText: {
    color: Palette.onPrimary,
    fontSize: Typography.fontSize.xs,
    fontWeight: '700',
  },
});
