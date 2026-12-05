import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Palette, Radius, Typography } from '../../constants/theme';
import {
  fetchTenantOwnerWorkspaces,
  updateOwnerWorkspaceColumn,
} from '../../services/devPortalService';
import type { TransactionItem, TransactionKind } from '../../types/appData';
import { formatRupeeAmount, formatShortDate, parseRupeeAmount, toIsoDate } from '../../utils/finance';
import { useDevPortal } from './DevPortalContext';
import { DevButton, DevCard, DevPageHeader, DevToastBanner } from './DevUiPrimitives';

export default function DevTransactionForm() {
  const { activeTenant, session, navParams, goBack } = useDevPortal();
  const existing = navParams.tx as TransactionItem | undefined;
  const passedList = navParams.transactions as TransactionItem[] | undefined;
  const passedOwnerId = navParams.ownerUserId as string | undefined;

  const [kind, setKind] = useState<TransactionKind>(existing?.kind ?? 'income');
  const [title, setTitle] = useState(existing?.title ?? '');
  const [subtitle, setSubtitle] = useState(existing?.subtitle ?? '');
  const [amount, setAmount] = useState(existing ? String(existing.numericAmount) : '');
  const [dateIso, setDateIso] = useState(existing?.dateIso ?? toIsoDate(new Date()));
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ msg: string; type: 'error' | 'success' } | null>(null);

  const tenantId = activeTenant?.id ?? session.tenantId;

  const handleSave = async () => {
    const num = parseRupeeAmount(amount);
    if (!title.trim() || num <= 0) {
      setToast({ msg: 'Title and amount (> 0) are required.', type: 'error' });
      return;
    }

    setSaving(true);
    try {
      let targetOwnerId = passedOwnerId;
      let currentList = passedList ?? [];
      if (!targetOwnerId) {
        const wss = await fetchTenantOwnerWorkspaces(tenantId);
        if (!wss[0]) throw new Error('No owner workspace found');
        targetOwnerId = wss[0].user_id;
        currentList = wss[0].transactions || [];
      }

      const nextTx: TransactionItem = {
        id: existing?.id ?? `tx-${Date.now()}`,
        kind,
        title: title.trim(),
        subtitle: subtitle.trim() || (kind === 'income' ? 'Rent' : 'Maintenance'),
        amount: formatRupeeAmount(num),
        numericAmount: num,
        date: existing?.date ?? formatShortDate(new Date(dateIso || Date.now())),
        dateIso: dateIso.trim() || toIsoDate(new Date()),
        createdAt: existing?.createdAt ?? Date.now(),
        roomId: existing?.roomId,
      };

      const nextList = existing
        ? currentList.map((t) => (t.id === existing.id ? nextTx : t))
        : [nextTx, ...currentList];

      await updateOwnerWorkspaceColumn({
        ownerUserId: targetOwnerId,
        tenantId: tenantId ?? null,
        column: 'transactions',
        value: nextList,
        actor: { uid: session.uid, role: session.role },
        action: existing ? 'update_transaction' : 'create_transaction',
      });
      goBack();
    } catch (err) {
      setToast({ msg: err instanceof Error ? err.message : 'Save failed', type: 'error' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <ScrollView
      style={{ flex: 1 }}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
    >
      <DevPageHeader
        title={existing ? 'Edit Transaction' : 'Add Transaction'}
        subtitle="Maps to workspaces.transactions"
        onBack={goBack}
      />
      <DevToastBanner message={toast?.msg ?? null} type={toast?.type} onDismiss={() => setToast(null)} />
      <DevCard>
        <Text style={styles.label}>Kind</Text>
        <View style={styles.pillRow}>
          {(['income', 'expense'] as const).map((k) => (
            <TouchableOpacity
              key={k}
              style={[styles.pill, kind === k && styles.pillActive]}
              onPress={() => setKind(k)}
            >
              <Text style={[styles.pillText, kind === k && styles.pillTextActive]}>
                {k.toUpperCase()}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        <Text style={styles.label}>Title *</Text>
        <TextInput style={styles.input} value={title} onChangeText={setTitle} placeholder="e.g. Room rent (Room 101)" placeholderTextColor={Palette.textMuted} />
        <Text style={styles.label}>Category / Subtitle</Text>
        <TextInput style={styles.input} value={subtitle} onChangeText={setSubtitle} placeholder="e.g. UPI / Repairs" placeholderTextColor={Palette.textMuted} />
        <Text style={styles.label}>Amount (₹) *</Text>
        <TextInput style={styles.input} value={amount} onChangeText={setAmount} keyboardType="numeric" placeholder="12000" placeholderTextColor={Palette.textMuted} />
        <Text style={styles.label}>Date (YYYY-MM-DD)</Text>
        <TextInput style={styles.input} value={dateIso} onChangeText={setDateIso} />

        <DevButton label="Save Transaction" icon="save" loading={saving} onPress={() => void handleSave()} />
      </DevCard>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 14, paddingBottom: 32 },
  label: { fontSize: Typography.fontSize.sm, fontWeight: '600', color: Palette.text, marginBottom: 6 },
  input: {
    height: 44,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: Radius.sm,
    paddingHorizontal: 12,
    backgroundColor: Palette.background,
    color: Palette.text,
    marginBottom: 12,
  },
  pillRow: { flexDirection: 'row', gap: 8, marginBottom: 14 },
  pill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Palette.border,
    backgroundColor: Palette.background,
  },
  pillActive: { backgroundColor: Palette.primary, borderColor: Palette.primary },
  pillText: { fontSize: Typography.fontSize.xs, fontWeight: '700', color: Palette.text },
  pillTextActive: { color: Palette.onPrimary },
});
