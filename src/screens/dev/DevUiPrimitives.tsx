import React, { useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Palette, Radius, Typography } from '../../constants/theme';
import { KeyboardModalOverlay } from '../../components/KeyboardAwareShell';
import { SkeletonList } from '../../components/ShimmerLoader';

export function DevPageHeader({
  title,
  subtitle,
  onBack,
  rightAction,
}: {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  rightAction?: React.ReactNode;
}) {
  return (
    <View style={styles.headerRow}>
      <View style={styles.headerLeft}>
        {onBack ? (
          <TouchableOpacity style={styles.backBtn} onPress={onBack} activeOpacity={0.7}>
            <Feather name="chevron-left" size={18} color={Palette.primary} />
          </TouchableOpacity>
        ) : null}
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle} numberOfLines={1}>{title}</Text>
          {subtitle ? <Text style={styles.headerSub} numberOfLines={1}>{subtitle}</Text> : null}
        </View>
      </View>
      {rightAction}
    </View>
  );
}

export function DevCard({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: object;
}) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function DevBadge({
  label,
  tone = 'default',
}: {
  label: string;
  tone?: 'default' | 'success' | 'warn' | 'danger' | 'primary';
}) {
  const colors =
    tone === 'success'
      ? { bg: Palette.status.active.bg, fg: Palette.status.active.text }
      : tone === 'warn'
      ? { bg: Palette.status.pending.bg, fg: Palette.status.pending.text }
      : tone === 'danger'
      ? { bg: Palette.status.overdue.bg, fg: Palette.status.overdue.text }
      : tone === 'primary'
      ? { bg: Palette.primary, fg: Palette.onPrimary }
      : { bg: Palette.iconBg, fg: Palette.primary };

  return (
    <View style={[styles.badge, { backgroundColor: colors.bg }]}>
      <Text style={[styles.badgeText, { color: colors.fg }]}>{label}</Text>
    </View>
  );
}

export function DevToastBanner({
  message,
  type = 'info',
  onDismiss,
}: {
  message: string | null;
  type?: 'info' | 'success' | 'error';
  onDismiss?: () => void;
}) {
  if (!message) return null;
  const bg =
    type === 'error'
      ? Palette.status.overdue.bg
      : type === 'success'
      ? Palette.status.active.bg
      : Palette.tint;
  const fg =
    type === 'error'
      ? Palette.status.overdue.text
      : type === 'success'
      ? Palette.status.active.text
      : Palette.primary;

  return (
    <View style={[styles.toast, { backgroundColor: bg, borderColor: fg }]}>
      <Text style={[styles.toastText, { color: fg }]}>{message}</Text>
      {onDismiss ? (
        <TouchableOpacity onPress={onDismiss}>
          <Feather name="x" size={15} color={fg} />
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

export function DevSkeletonList({ count = 4 }: { count?: number }) {
  return <SkeletonList count={count} />;
}

export function DevButton({
  label,
  onPress,
  variant = 'primary',
  icon,
  loading,
  disabled,
  small,
}: {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
  icon?: keyof typeof Feather.glyphMap;
  loading?: boolean;
  disabled?: boolean;
  small?: boolean;
}) {
  // Small danger buttons sit on list cards: keep them quiet (soft red) so every
  // card isn't shouting; full-size danger buttons (confirm dialogs) stay solid.
  const softDanger = variant === 'danger' && small;
  const bg =
    variant === 'primary'
      ? Palette.primary
      : softDanger
      ? Palette.status.overdue.bg
      : variant === 'danger'
      ? Palette.status.overdue.text
      : variant === 'secondary'
      ? Palette.iconBg
      : 'transparent';
  const fg = softDanger
    ? Palette.status.overdue.text
    : variant === 'primary' || variant === 'danger'
    ? Palette.onPrimary
    : Palette.primary;

  return (
    <TouchableOpacity
      style={[
        styles.btn,
        small && styles.btnSmall,
        { backgroundColor: bg },
        variant === 'ghost' && styles.btnGhost,
        (disabled || loading) && { opacity: 0.6 },
      ]}
      onPress={onPress}
      disabled={disabled || loading}
      activeOpacity={0.82}
    >
      {loading ? (
        <ActivityIndicator size="small" color={fg} />
      ) : (
        <>
          {icon ? <Feather name={icon} size={small ? 13 : 15} color={fg} /> : null}
          <Text style={[styles.btnText, small && styles.btnTextSmall, { color: fg }]}>{label}</Text>
        </>
      )}
    </TouchableOpacity>
  );
}

export function DevTypedConfirmModal({
  visible,
  title,
  description,
  confirmKeyword = 'CONFIRM',
  requireReason = true,
  onCancel,
  onConfirm,
}: {
  visible: boolean;
  title: string;
  description: string;
  confirmKeyword?: string;
  requireReason?: boolean;
  onCancel: () => void;
  onConfirm: (reason: string) => void;
}) {
  const [typed, setTyped] = useState('');
  const [reason, setReason] = useState('');

  const canSubmit =
    typed.trim().toUpperCase() === confirmKeyword.toUpperCase() &&
    (!requireReason || reason.trim().length >= 3);

  const handleConfirm = () => {
    if (!canSubmit) return;
    const cleanReason = reason.trim();
    setTyped('');
    setReason('');
    onConfirm(cleanReason);
  };

  const handleCancel = () => {
    setTyped('');
    setReason('');
    onCancel();
  };

  return (
    <Modal
      visible={visible}
      transparent
      statusBarTranslucent
      animationType="fade"
      onRequestClose={handleCancel}
    >
      <KeyboardModalOverlay style={styles.modalBackdrop}>
        {(cardMaxHeightStyle) => (
          <View style={[styles.modalCard, cardMaxHeightStyle]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{title}</Text>
              <TouchableOpacity onPress={handleCancel}>
                <Feather name="x" size={18} color={Palette.textMuted} />
              </TouchableOpacity>
            </View>
            <ScrollView
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              nestedScrollEnabled
              style={styles.formModalScroll}
              contentContainerStyle={{ paddingBottom: 4 }}
            >
              <Text style={styles.modalDesc}>{description}</Text>

              {requireReason ? (
                <>
                  <Text style={styles.fieldLabel}>Reason (required for audit log)</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="Enter reason for this action..."
                    placeholderTextColor={Palette.textMuted}
                    value={reason}
                    onChangeText={setReason}
                  />
                </>
              ) : null}

              <Text style={styles.fieldLabel}>Type {confirmKeyword} to confirm</Text>
              <TextInput
                style={styles.input}
                placeholder={confirmKeyword}
                placeholderTextColor={Palette.textMuted}
                autoCapitalize="characters"
                value={typed}
                onChangeText={setTyped}
              />

              <View style={styles.modalActions}>
                <DevButton label="Cancel" variant="secondary" onPress={handleCancel} />
                <DevButton
                  label="Execute"
                  variant="danger"
                  onPress={handleConfirm}
                  disabled={!canSubmit}
                />
              </View>
            </ScrollView>
          </View>
        )}
      </KeyboardModalOverlay>
    </Modal>
  );
}

export function DevFormModal({
  visible,
  title,
  onClose,
  children,
}: {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <Modal
      visible={visible}
      transparent
      statusBarTranslucent
      animationType="fade"
      onRequestClose={onClose}
    >
      <KeyboardModalOverlay style={styles.modalBackdrop}>
        {(cardMaxHeightStyle) => (
          <View style={[styles.modalCard, styles.formModalCard, cardMaxHeightStyle]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{title}</Text>
              <TouchableOpacity onPress={onClose}>
                <Feather name="x" size={18} color={Palette.textMuted} />
              </TouchableOpacity>
            </View>
            <ScrollView
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              nestedScrollEnabled
              style={styles.formModalScroll}
              contentContainerStyle={{ paddingBottom: 4 }}
            >
              {children}
            </ScrollView>
          </View>
        )}
      </KeyboardModalOverlay>
    </Modal>
  );
}

const styles = StyleSheet.create({
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
    gap: 10,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    gap: 10,
  },
  backBtn: {
    width: 34,
    height: 34,
    borderRadius: Radius.pill,
    backgroundColor: Palette.iconBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: Typography.fontSize.xl,
    fontWeight: '800',
    color: Palette.text,
  },
  headerSub: {
    fontSize: Typography.fontSize.sm,
    color: Palette.textMuted,
    marginTop: 1,
  },
  card: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: 14,
    marginBottom: 12,
  },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radius.pill,
    alignSelf: 'flex-start',
  },
  badgeText: {
    fontSize: Typography.fontSize.xs,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderRadius: Radius.sm,
    paddingHorizontal: 12,
    paddingVertical: 9,
    marginBottom: 12,
    gap: 8,
  },
  toastText: {
    fontSize: Typography.fontSize.sm,
    fontWeight: '600',
    flex: 1,
  },
  skeletonCard: {
    backgroundColor: Palette.tint,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: 14,
    gap: 8,
  },
  skeletonLineWide: {
    height: 14,
    width: '72%',
    borderRadius: Radius.xs,
    backgroundColor: Palette.border,
  },
  skeletonLineShort: {
    height: 10,
    width: '44%',
    borderRadius: Radius.xs,
    backgroundColor: Palette.divider,
  },
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: Radius.sm,
  },
  btnSmall: {
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  btnGhost: {
    borderWidth: 1,
    borderColor: Palette.border,
  },
  btnText: {
    fontSize: Typography.fontSize.base,
    fontWeight: '700',
  },
  btnTextSmall: {
    fontSize: Typography.fontSize.sm,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: Palette.backdrop,
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: 18,
    maxWidth: 420,
    width: '100%',
    alignSelf: 'center',
  },
  formModalCard: { backgroundColor: Palette.background, maxHeight: '88%' },
  formModalScroll: { flexGrow: 0 },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  modalTitle: {
    fontSize: Typography.fontSize.lg,
    fontWeight: '800',
    color: Palette.text,
  },
  modalDesc: {
    fontSize: Typography.fontSize.sm,
    color: Palette.textMuted,
    marginBottom: 14,
    lineHeight: Typography.lineHeight.sm,
  },
  fieldLabel: {
    fontSize: Typography.fontSize.sm,
    fontWeight: '600',
    color: Palette.text,
    marginBottom: 6,
  },
  input: {
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: Radius.sm,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: Typography.fontSize.base,
    color: Palette.text,
    marginBottom: 12,
    backgroundColor: Palette.background,
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 6,
  },
});

/** "1 room", "2 rooms". */
export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}
