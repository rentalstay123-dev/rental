import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Palette, Radius, Typography } from '../../constants/theme';
import {
  fetchTenantOwnerWorkspaces,
  updateOwnerWorkspaceColumn,
} from '../../services/devPortalService';
import type { RoomItem } from '../../types/appData';
import { formatRupeeAmount, formatShortDate, parseRupeeAmount, sortRoomsByNumber } from '../../utils/finance';
import { useDevPortal } from './DevPortalContext';
import { DevButton, DevCard, DevPageHeader, DevToastBanner } from './DevUiPrimitives';

export interface DevRoomFormBodyProps {
  existing?: RoomItem;
  ownerUserId?: string;
  rooms?: RoomItem[];
  onSaved?: () => void;
}

export function DevRoomFormBody({ existing, ownerUserId, rooms, onSaved }: DevRoomFormBodyProps) {
  const { activeTenant, session } = useDevPortal();
  const [roomNumber, setRoomNumber] = useState(existing?.roomNumber ?? 'Room 101');
  const [floor, setFloor] = useState(existing?.floor ?? 'Floor 1');
  const [wing, setWing] = useState(existing?.wing ?? 'Floor 1');
  const [type, setType] = useState(existing?.type ?? '1 BHK');
  const [monthlyRent, setMonthlyRent] = useState(
    existing ? String(parseRupeeAmount(existing.monthlyRent)) : '12000'
  );
  const [depositAmount, setDepositAmount] = useState(
    existing ? String(parseRupeeAmount(existing.depositAmount)) : '25000'
  );
  const [status, setStatus] = useState<RoomItem['status']>(existing?.status ?? 'Vacant');
  const [tenantName, setTenantName] = useState(existing?.members?.[0]?.name ?? '');
  const [tenantPhone, setTenantPhone] = useState(existing?.members?.[0]?.phone ?? '');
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
      let targetOwnerId = ownerUserId;
      let currentRooms = rooms ?? [];
      if (!targetOwnerId) {
        const wss = await fetchTenantOwnerWorkspaces(tenantId);
        if (!wss[0]) throw new Error('No owner workspace found for property');
        targetOwnerId = wss[0].user_id;
        currentRooms = wss[0].rooms || [];
      }

      const normNumber = /^room\s+/i.test(roomNumber.trim())
        ? roomNumber.trim()
        : `Room ${roomNumber.trim()}`;

      const members: RoomItem['members'] = [];
      if (tenantName.trim()) {
        members.push({
          id: existing?.members?.[0]?.id ?? `m-${Date.now()}`,
          name: tenantName.trim(),
          role: 'Primary Resident',
          phone: tenantPhone.trim(),
          imageUri: existing?.members?.[0]?.imageUri,
          documentName: existing?.members?.[0]?.documentName,
          documentUri: existing?.members?.[0]?.documentUri,
        });
        if (existing?.members && existing.members.length > 1) {
          members.push(...existing.members.slice(1));
        }
      }

      const occupied = status !== 'Vacant';
      const cleanFloor = floor.trim() || 'Floor 1';

      const nextRoom: RoomItem = {
        ...(existing ?? {}),
        id: existing?.id ?? `room-${Date.now()}`,
        roomNumber: normNumber,
        floor: cleanFloor,
        wing: wing.trim() || cleanFloor,
        type: type.trim() || '1 BHK',
        monthlyRent: formatRupeeAmount(parseRupeeAmount(monthlyRent)),
        depositAmount: formatRupeeAmount(parseRupeeAmount(depositAmount)),
        status,
        joinedDate: occupied
          ? existing?.joinedDate ?? formatShortDate(new Date())
          : undefined,
        bookingType: occupied ? existing?.bookingType ?? 'Family' : undefined,
        members,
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
      onSaved?.();
    } catch (err) {
      setToast({ msg: err instanceof Error ? err.message : 'Save failed', type: 'error' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <DevToastBanner message={toast?.msg ?? null} type={toast?.type} onDismiss={() => setToast(null)} />
      <DevCard>
        <Text style={styles.label}>Room Number *</Text>
        <TextInput style={styles.input} value={roomNumber} onChangeText={setRoomNumber} />
        <Text style={styles.label}>Floor</Text>
        <TextInput style={styles.input} value={floor} onChangeText={setFloor} placeholder="Floor 1" placeholderTextColor={Palette.textMuted} />
        <Text style={styles.label}>Wing / Block</Text>
        <TextInput style={styles.input} value={wing} onChangeText={setWing} placeholder="Floor 1 / A Wing" placeholderTextColor={Palette.textMuted} />
        <Text style={styles.label}>Room Type</Text>
        <TextInput style={styles.input} value={type} onChangeText={setType} />
        <Text style={styles.label}>Monthly Rent (₹)</Text>
        <TextInput style={styles.input} value={monthlyRent} onChangeText={setMonthlyRent} keyboardType="numeric" />
        <Text style={styles.label}>Deposit Amount (₹)</Text>
        <TextInput style={styles.input} value={depositAmount} onChangeText={setDepositAmount} keyboardType="numeric" />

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

        <Text style={styles.label}>Primary Resident Name</Text>
        <TextInput style={styles.input} value={tenantName} onChangeText={setTenantName} placeholder="Resident name" placeholderTextColor={Palette.textMuted} />
        <Text style={styles.label}>Primary Resident Phone</Text>
        <TextInput style={styles.input} value={tenantPhone} onChangeText={setTenantPhone} keyboardType="phone-pad" placeholder="+91 ..." placeholderTextColor={Palette.textMuted} />

        <DevButton label="Save Room" icon="save" loading={saving} onPress={() => void handleSave()} />
      </DevCard>
    </>
  );
}

export default function DevRoomForm() {
  const { navParams, goBack } = useDevPortal();
  const existing = navParams.room as RoomItem | undefined;
  const passedRooms = navParams.rooms as RoomItem[] | undefined;
  const passedOwnerId = navParams.ownerUserId as string | undefined;

  return (
    <ScrollView
      style={{ flex: 1 }}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
    >
      <DevPageHeader
        title={existing ? `Edit ${existing.roomNumber}` : 'Add Room'}
        subtitle="Maps to workspaces.rooms"
        onBack={goBack}
      />
      <DevRoomFormBody
        existing={existing}
        rooms={passedRooms}
        ownerUserId={passedOwnerId}
        onSaved={goBack}
      />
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
