import React, { useCallback, useEffect, useState } from 'react';
import { FlatList, Modal, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Palette, Radius, Typography } from '../../constants/theme';
import { KeyboardModalOverlay } from '../../components/KeyboardAwareShell';
import {
  fetchTenantOwnerWorkspaces,
  updateOwnerWorkspaceColumn,
} from '../../services/devPortalService';
import type { OwnerWorkspaceRow } from '../../services/supabaseService';
import type { RoomDepositOverride } from '../../types/appData';
import { formatRupeeAmount, formatShortDate, parseRupeeAmount } from '../../utils/finance';
import { useDevPortal } from './DevPortalContext';
import { DevBadge, DevButton, DevCard, DevPageHeader, DevSkeletonList, DevToastBanner, plural } from './DevUiPrimitives';

export default function DevDepositList({ embedded = false }: { embedded?: boolean }) {
  const { activeTenant, session, navigate, goBack, canWriteOps } = useDevPortal();
  const [ownerWs, setOwnerWs] = useState<OwnerWorkspaceRow | null>(null);
  const [deposits, setDeposits] = useState<Record<string, RoomDepositOverride>>({});
  const [modalOpen, setModalOpen] = useState(false);
  const [roomNumber, setRoomNumber] = useState('');
  const [amount, setAmount] = useState('');
  const [deductAmount, setDeductAmount] = useState('0');
  const [note, setNote] = useState('');
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  const tenantId = activeTenant?.id ?? session.tenantId;

  const loadDeposits = useCallback(async () => {
    setLoading(true);
    try {
      const wss = await fetchTenantOwnerWorkspaces(tenantId);
      const ws = wss[0] ?? null;
      setOwnerWs(ws);
      setDeposits(ws?.deposits ?? {});
    } catch (err) {
      setToast({ msg: err instanceof Error ? err.message : 'Failed to load deposits', type: 'error' });
    } finally {
      setLoading(false);
    }
  }, [tenantId]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadDeposits();
    }, 0);
    return () => clearTimeout(t);
  }, [loadDeposits]);

  const handleSaveDeposit = async () => {
    if (!ownerWs || !roomNumber.trim()) return;
    const numAmt = parseRupeeAmount(amount);
    const numDed = parseRupeeAmount(deductAmount);
    const key = /^room\s+/i.test(roomNumber.trim()) ? roomNumber.trim() : `Room ${roomNumber.trim()}`;
    const existing = deposits[key];
    const nowStr = formatShortDate(new Date());

    const nextOverride: RoomDepositOverride = {
      roomNumber: key,
      roomId: existing?.roomId,
      amount: formatRupeeAmount(numAmt),
      numericAmount: numAmt,
      deductedAmount: formatRupeeAmount(numDed),
      numericDeducted: numDed,
      dateReceived: existing?.dateReceived || nowStr,
      paymentMode: existing?.paymentMode ?? 'UPI',
      status: numAmt > 0 ? 'Held' : 'No Deposit',
      history: [
        {
          id: `dep-${Date.now()}`,
          title: numDed > 0 ? 'Deposit Adjusted / Deducted' : 'Deposit Recorded',
          amount: formatRupeeAmount(numDed > 0 ? numDed : numAmt),
          date: nowStr,
          mode: numDed > 0 ? 'Deduction' : 'UPI',
          note: note.trim() || 'Updated via Developer Portal',
        },
        ...(existing?.history ?? []),
      ],
    };

    const nextMap = { ...deposits, [key]: nextOverride };
    setModalOpen(false);
    try {
      await updateOwnerWorkspaceColumn({
        ownerUserId: ownerWs.user_id,
        tenantId: tenantId ?? null,
        column: 'deposits',
        value: nextMap,
        actor: { uid: session.uid, role: session.role },
        action: 'upsert_deposit',
        reason: note.trim() || `Updated deposit for ${key}`,
      });
      setToast({ msg: `Saved deposit for ${key}.`, type: 'success' });
      await loadDeposits();
    } catch (err) {
      setToast({ msg: err instanceof Error ? err.message : 'Save failed', type: 'error' });
    }
  };

  const entries = Object.entries(deposits);

  const headerActions = canWriteOps ? (
    <View style={{ flexDirection: 'row', gap: 6 }}>
      <DevButton
        label="Import"
        small
        variant="secondary"
        icon="upload"
        onPress={() => navigate('ImportWizard', { entityType: 'deposits' })}
      />
      <DevButton
        label="Record"
        small
        icon="plus"
        onPress={() => {
          setRoomNumber('Room 101');
          setAmount('25000');
          setDeductAmount('0');
          setNote('');
          setModalOpen(true);
        }}
      />
    </View>
  ) : null;

  return (
    <View style={styles.container}>
      {!embedded ? (
        <DevPageHeader
          title="Security Deposits"
          subtitle={`${entries.length} room deposit records`}
          onBack={goBack}
          rightAction={headerActions}
        />
      ) : (
        <View style={styles.embeddedBar}>
          <Text style={styles.embeddedTitle}>{plural(entries.length, 'deposit')}</Text>
          {headerActions}
        </View>
      )}
      <DevToastBanner message={toast?.msg ?? null} type={toast?.type} onDismiss={() => setToast(null)} />

      {loading ? (
        <DevSkeletonList count={4} />
      ) : (
        <FlatList
          data={entries}
          keyExtractor={([key]) => key}
          renderItem={({ item: [key, dep] }) => (
            <DevCard>
              <View style={styles.rowTop}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.title}>{dep.roomNumber || key}</Text>
                  <Text style={styles.meta}>
                    Held: {dep.amount} · Deducted: {dep.deductedAmount || '₹0'} · Mode: {dep.paymentMode}
                  </Text>
                </View>
                <DevBadge label={dep.status} tone={dep.status === 'Held' ? 'success' : 'warn'} />
              </View>
              {canWriteOps ? (
                <View style={{ marginTop: 8, flexDirection: 'row' }}>
                  <DevButton
                    label="Adjust / Deduct"
                    small
                    variant="secondary"
                    onPress={() => {
                      setRoomNumber(dep.roomNumber || key);
                      setAmount(String(dep.numericAmount));
                      setDeductAmount(String(dep.numericDeducted || 0));
                      setNote('');
                      setModalOpen(true);
                    }}
                  />
                </View>
              ) : null}
            </DevCard>
          )}
          ListEmptyComponent={<Text style={styles.empty}>No deposit overrides recorded yet.</Text>}
        />
      )}

      <Modal visible={modalOpen} transparent statusBarTranslucent animationType="fade">
        <KeyboardModalOverlay style={styles.modalBackdrop}>
          {(cardMaxHeightStyle) => (
            <View style={[styles.modalCard, cardMaxHeightStyle]}>
              <ScrollView
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                nestedScrollEnabled
              >
                <Text style={styles.modalTitle}>Record / Adjust Deposit</Text>
                <Text style={styles.label}>Room Number</Text>
                <TextInput style={styles.input} value={roomNumber} onChangeText={setRoomNumber} />
                <Text style={styles.label}>Deposit Amount (₹)</Text>
                <TextInput style={styles.input} value={amount} onChangeText={setAmount} keyboardType="numeric" />
                <Text style={styles.label}>Deducted Amount (₹)</Text>
                <TextInput style={styles.input} value={deductAmount} onChangeText={setDeductAmount} keyboardType="numeric" />
                <Text style={styles.label}>Note</Text>
                <TextInput style={styles.input} value={note} onChangeText={setNote} placeholder="Inspection / deduction reason" placeholderTextColor={Palette.textMuted} />
                <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}>
                  <DevButton label="Cancel" variant="secondary" onPress={() => setModalOpen(false)} />
                  <DevButton label="Save" onPress={() => void handleSaveDeposit()} />
                </View>
              </ScrollView>
            </View>
          )}
        </KeyboardModalOverlay>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 14 },
  embeddedBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
    gap: 8,
  },
  embeddedTitle: { fontSize: Typography.fontSize.md, fontWeight: '800', color: Palette.text },
  rowTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  title: { fontSize: Typography.fontSize.md, fontWeight: '800', color: Palette.text },
  meta: { fontSize: Typography.fontSize.xs, color: Palette.textMuted, marginTop: 2 },
  empty: { textAlign: 'center', color: Palette.textMuted, marginTop: 30 },
  modalBackdrop: { flex: 1, backgroundColor: Palette.backdrop, justifyContent: 'center', padding: 20 },
  modalCard: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.md,
    padding: 18,
    maxWidth: 420,
    width: '100%',
    alignSelf: 'center',
  },
  modalTitle: { fontSize: Typography.fontSize.lg, fontWeight: '800', color: Palette.text, marginBottom: 12 },
  label: { fontSize: Typography.fontSize.xs, fontWeight: '700', color: Palette.text, marginBottom: 4 },
  input: {
    height: 42,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: Radius.sm,
    paddingHorizontal: 10,
    backgroundColor: Palette.background,
    color: Palette.text,
    marginBottom: 10,
  },
});
