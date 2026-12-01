import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Palette, Radius, Typography } from '../../constants/theme';
import {
  fetchTenantOwnerWorkspaces,
  updateOwnerWorkspaceColumn,
} from '../../services/devPortalService';
import type { RoomItem } from '../../types/appData';
import { formatRupeeAmount, parseRupeeAmount, sortRoomsByNumber } from '../../utils/finance';
import { useDevPortal } from './DevPortalContext';
import { DevButton, DevCard, DevPageHeader, DevToastBanner } from './DevUiPrimitives';

export default function DevRoomForm() {
  const { activeTenant, session, navParams, goBack } = useDevPortal();
  const existing = navParams.room as RoomItem | undefined;
  const passedRooms = navParams.rooms as RoomItem[] | undefined;
  const passedOwnerId = navParams.ownerUserId as string | undefined;

  const [roomNumber, setRoomNumber] = useState(existing?.roomNumber ?? 'Room 101');
  const [wing, setWing] = useState(existing?.wing ?? 'Floor 1');
  const [type, setType] = useState(existing?.type ?? '1 BHK');
  const [monthlyRent, setMonthlyRent] = useState(
    existing ? String(parseRupeeAmount(existing.monthlyRent)) : '12000'
  );
  const [depositAmount, setDepositAmount] = useState(
    existing ? String(parseRupeeAmount(existing.depositAmount)) : '25000'
  );
  const [status, setStatus] = useState<RoomItem['status']>(existing?.status ?? 'Vacant');
  const [memberNames, setMemberNames] = useState(
    existing?.members?.map((m) => m.name).join(', ') ?? ''
  );
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ msg: string; type: 'error' | 'success' } | null>(null);

  const tenantId = activeTenant?.id ?? session.tenantId;

  const handleSave = async () => {
    if (!roomNumber.trim()) {
      setToast({ msg: 'Room number is required.', type: 'error' });
      return;
    }
    setSaving(true);
    try {
      let targetOwnerId = passedOwnerId;
      let currentRooms = passedRooms ?? [];
      if (!targetOwnerId) {
        const wss = await fetchTenantOwnerWorkspaces(tenantId);
        if (!wss[0]) throw new Error('No owner workspace found for tenant');
        targetOwnerId = wss[0].user_id;
        currentRooms = wss[0].rooms || [];
      }

      const normNumber = /^room\s+/i.test(roomNumber.trim())
        ? roomNumber.trim()
        : `Room ${roomNumber.trim()}`;

      const parsedMembers = memberNames
        .split(',')
        .map((n) => n.trim())
        .filter(Boolean)
        .map((name, idx) => ({
          id: existing?.members?.[idx]?.id ?? `m-${Date.now()}-${idx}`,
          name,
          role: idx === 0 ? 'Primary Resident' : 'Co-Resident',
          phone: existing?.members?.[idx]?.phone ?? '',
        }));

      const nextRoom: RoomItem = {
        ...(existing ?? {}),
        id: existing?.id ?? `room-${Date.now()}`,
        roomNumber: normNumber,
        wing: wing.trim() || 'Floor 1',
        type: type.trim() || '1 BHK',
        monthlyRent: formatRupeeAmount(parseRupeeAmount(monthlyRent)),
        depositAmount: formatRupeeAmount(parseRupeeAmount(depositAmount)),
        status,
        members: parsedMembers,
      };

      const nextList = (
        existing
          ? currentRooms.map((r) => (r.id === existing.id ? nextRoom : r))
          : [...currentRooms, nextRoom]
      ).sort(sortRoomsByNumber);

      await updateOwnerWorkspaceColumn({
        ownerUserId: targetOwnerId,
        tenantId: tenantId ?? null,
        column: 'rooms',
        value: nextList,
        actor: { uid: session.uid, role: session.role },
        action: existing ? 'update_room' : 'create_room',
      });
      goBack();
    } catch (err) {
      setToast({ msg: err instanceof Error ? err.message : 'Save failed', type: 'error' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.content}>
      <DevPageHeader
        title={existing ? `Edit ${existing.roomNumber}` : 'Add Room'}
        subtitle="Maps to workspaces.rooms"
        onBack={goBack}
      />
      <DevToastBanner message={toast?.msg ?? null} type={toast?.type} onDismiss={() => setToast(null)} />
      <DevCard>
        <Text style={styles.label}>Room Number *</Text>
        <TextInput style={styles.input} value={roomNumber} onChangeText={setRoomNumber} />
        <Text style={styles.label}>Floor / Wing</Text>
        <TextInput style={styles.input} value={wing} onChangeText={setWing} />
        <Text style={styles.label}>Room Type</Text>
        <TextInput style={styles.input} value={type} onChangeText={setType} />
        <Text style={styles.label}>Monthly Rent (₹)</Text>
        <TextInput style={styles.input} value={monthlyRent} onChangeText={setMonthlyRent} keyboardType="numeric" />
        <Text style={styles.label}>Deposit Amount (₹)</Text>
        <TextInput style={styles.input} value={depositAmount} onChangeText={setDepositAmount} keyboardType="numeric" />
        <Text style={styles.label}>Members (comma separated)</Text>
        <TextInput style={styles.input} value={memberNames} onChangeText={setMemberNames} placeholder="Alice, Bob" placeholderTextColor={Palette.textMuted} />

        <Text style={styles.label}>Status</Text>
        <View style={styles.pillRow}>
          {(['Vacant', 'Occupied', 'Rent due'] as const).map((st) => (
            <TouchableOpacity
              key={st}
              style={[styles.pill, status === st && styles.pillActive]}
              onPress={() => setStatus(st)}
            >
              <Text style={[styles.pillText, status === st && styles.pillTextActive]}>{st}</Text>
            </TouchableOpacity>
          ))}
        </View>

        <DevButton label="Save Room" icon="save" loading={saving} onPress={() => void handleSave()} />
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
  pillRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 14 },
  pill: {
    paddingHorizontal: 10,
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
