import React, { useCallback, useEffect, useState } from 'react';
import {
  FlatList,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Palette, Radius, Typography } from '../../constants/theme';
import { KeyboardModalOverlay } from '../../components/KeyboardAwareShell';
import {
  fetchTenantCustomerWorkspaces,
  fetchTenantOwnerWorkspaces,
  updateOwnerWorkspaceColumn,
  upsertCustomerWorkspaceRecord,
} from '../../services/devPortalService';
import type { OwnerWorkspaceRow } from '../../services/supabaseService';
import type { RoomItem } from '../../types/appData';
import { formatRupeeAmount, parseRupeeAmount, sortRoomsByNumber } from '../../utils/finance';
import { useDevPortal } from './DevPortalContext';
import { DevRoomFormBody } from './DevRoomForm';
import { DevBadge, DevButton, DevCard, DevFormModal, DevPageHeader, DevSkeletonList, DevToastBanner, DevTypedConfirmModal, plural } from './DevUiPrimitives';

export default function DevRoomList({ embedded = false }: { embedded?: boolean }) {
  const { activeTenant, session, navigate, goBack, canWriteOps } = useDevPortal();
  const [ownerWs, setOwnerWs] = useState<OwnerWorkspaceRow | null>(null);
  const [rooms, setRooms] = useState<RoomItem[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [bulkModal, setBulkModal] = useState(false);
  const [rangeStart, setRangeStart] = useState('101');
  const [rangeEnd, setRangeEnd] = useState('120');
  const [bulkRent, setBulkRent] = useState('12000');
  const [bulkWing, setBulkWing] = useState('Floor 1');
  const [deleteTarget, setDeleteTarget] = useState<RoomItem | null>(null);
  const [formTarget, setFormTarget] = useState<{ room?: RoomItem } | null>(null);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  const tenantId = activeTenant?.id ?? session.tenantId;

  const loadRooms = useCallback(async () => {
    setLoading(true);
    try {
      const wss = await fetchTenantOwnerWorkspaces(tenantId);
      const ws = wss[0] ?? null;
      setOwnerWs(ws);
      setRooms([...(ws?.rooms ?? [])].sort(sortRoomsByNumber));
    } catch (err) {
      setToast({ msg: err instanceof Error ? err.message : 'Failed to load rooms', type: 'error' });
    } finally {
      setLoading(false);
    }
  }, [tenantId]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadRooms();
    }, 0);
    return () => clearTimeout(t);
  }, [loadRooms]);

  const handleBulkCreate = async () => {
    if (!ownerWs) return;
    const start = parseInt(rangeStart, 10);
    const end = parseInt(rangeEnd, 10);
    if (Number.isNaN(start) || Number.isNaN(end) || end < start || end - start > 200) {
      setToast({ msg: 'Provide a valid room range (max 200 rooms at once).', type: 'error' });
      return;
    }

    const existingNums = new Set(rooms.map((r) => r.roomNumber.toLowerCase()));
    const rentFormatted = formatRupeeAmount(parseRupeeAmount(bulkRent));
    const created: RoomItem[] = [];
    for (let n = start; n <= end; n += 1) {
      const roomNumber = `Room ${n}`;
      if (existingNums.has(roomNumber.toLowerCase())) continue;
      created.push({
        id: `room-${n}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        roomNumber,
        wing: bulkWing.trim() || 'Floor 1',
        type: '1 BHK',
        monthlyRent: rentFormatted,
        depositAmount: '₹0',
        status: 'Vacant',
        members: [],
      });
    }

    setBulkModal(false);
    if (created.length === 0) {
      setToast({ msg: 'All rooms in range already exist.', type: 'error' });
      return;
    }

    try {
      const nextRooms = [...rooms, ...created].sort(sortRoomsByNumber);
      await updateOwnerWorkspaceColumn({
        ownerUserId: ownerWs.user_id,
        tenantId: tenantId ?? null,
        column: 'rooms',
        value: nextRooms,
        actor: { uid: session.uid, role: session.role },
        action: 'bulk_create_rooms',
        reason: `Created ${created.length} rooms (${start}-${end})`,
      });
      setToast({ msg: `Created ${created.length} rooms.`, type: 'success' });
      await loadRooms();
    } catch (err) {
      setToast({ msg: err instanceof Error ? err.message : 'Bulk create failed', type: 'error' });
    }
  };

  const handleDeleteRoom = async (reason: string) => {
    if (!ownerWs || !deleteTarget) return;
    const room = deleteTarget;
    setDeleteTarget(null);
    try {
      // Move any assigned customer_workspaces out first
      const cws = await fetchTenantCustomerWorkspaces(tenantId);
      for (const cw of cws) {
        if (cw.workspace_data?.room?.roomNumber === room.roomNumber) {
          await upsertCustomerWorkspaceRecord({
            userId: cw.user_id,
            tenantId: cw.tenant_id ?? tenantId ?? null,
            workspaceData: {
              ...cw.workspace_data,
              profile: { ...cw.workspace_data.profile, roomNumber: 'Unassigned' },
              room: { ...cw.workspace_data.room, roomNumber: 'Unassigned', status: 'Vacant' },
            },
            actor: { uid: session.uid, role: session.role },
            action: 'unassign_member_before_room_delete',
            reason,
          });
        }
      }

      const nextRooms = rooms.filter((r) => r.id !== room.id);
      await updateOwnerWorkspaceColumn({
        ownerUserId: ownerWs.user_id,
        tenantId: tenantId ?? null,
        column: 'rooms',
        value: nextRooms,
        actor: { uid: session.uid, role: session.role },
        action: 'delete_room',
        reason,
      });
      setToast({ msg: `Deleted ${room.roomNumber} (members moved out first).`, type: 'success' });
      await loadRooms();
    } catch (err) {
      setToast({ msg: err instanceof Error ? err.message : 'Delete failed', type: 'error' });
    }
  };

  const filtered = rooms.filter((r) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return r.roomNumber.toLowerCase().includes(q) || r.wing.toLowerCase().includes(q);
  });

  const headerActions = canWriteOps ? (
    <View style={styles.actionRowTop}>
      <DevButton label="Range" small variant="secondary" icon="layers" onPress={() => setBulkModal(true)} />
      <DevButton
        label="Import"
        small
        variant="secondary"
        icon="upload"
        onPress={() => navigate('ImportWizard', { entityType: 'rooms' })}
      />
      <DevButton label="Add" small icon="plus" onPress={() => setFormTarget({})} />
    </View>
  ) : null;

  return (
    <View style={styles.container}>
      {!embedded ? (
        <DevPageHeader
          title="Rooms"
          subtitle={plural(filtered.length, 'room')}
          onBack={goBack}
          rightAction={headerActions}
        />
      ) : (
        <View style={styles.embeddedBar}>
          <Text style={styles.embeddedTitle}>{plural(filtered.length, 'room')}</Text>
          {headerActions}
        </View>
      )}

      <DevToastBanner message={toast?.msg ?? null} type={toast?.type} onDismiss={() => setToast(null)} />

      <TextInput
        style={styles.searchInput}
        placeholder="Search rooms by number or wing..."
        placeholderTextColor={Palette.textMuted}
        value={search}
        onChangeText={setSearch}
      />

      {loading ? (
        <DevSkeletonList count={5} />
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => (
            <DevCard>
              <View style={styles.rowTop}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.title}>{item.roomNumber}</Text>
                  <Text style={styles.meta}>
                    {item.wing} · {item.type} · Rent {item.monthlyRent} · Members: {item.members?.length ?? 0}
                  </Text>
                </View>
                <DevBadge
                  label={item.status}
                  tone={
                    item.status === 'Occupied'
                      ? 'success'
                      : item.status === 'Rent due'
                      ? 'warn'
                      : 'default'
                  }
                />
              </View>
              {canWriteOps ? (
                <View style={styles.actions}>
                  <DevButton
                    label="Edit"
                    small
                    variant="secondary"
                    onPress={() => setFormTarget({ room: item })}
                  />
                  <DevButton
                    label="Delete"
                    small
                    variant="danger"
                    onPress={() => setDeleteTarget(item)}
                  />
                </View>
              ) : null}
            </DevCard>
          )}
          ListEmptyComponent={<Text style={styles.empty}>No rooms configured.</Text>}
        />
      )}

      <Modal visible={bulkModal} transparent statusBarTranslucent animationType="fade">
        <KeyboardModalOverlay style={styles.modalBackdrop}>
          {(cardMaxHeightStyle) => (
            <View style={[styles.modalCard, cardMaxHeightStyle]}>
              <ScrollView
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                nestedScrollEnabled
              >
                <Text style={styles.modalTitle}>Bulk Create Rooms</Text>
                <Text style={styles.label}>Start Number</Text>
                <TextInput style={styles.searchInput} value={rangeStart} onChangeText={setRangeStart} keyboardType="numeric" />
                <Text style={styles.label}>End Number</Text>
                <TextInput style={styles.searchInput} value={rangeEnd} onChangeText={setRangeEnd} keyboardType="numeric" />
                <Text style={styles.label}>Floor / Wing</Text>
                <TextInput style={styles.searchInput} value={bulkWing} onChangeText={setBulkWing} />
                <Text style={styles.label}>Monthly Rent (₹)</Text>
                <TextInput style={styles.searchInput} value={bulkRent} onChangeText={setBulkRent} keyboardType="numeric" />
                <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}>
                  <DevButton label="Cancel" variant="secondary" onPress={() => setBulkModal(false)} />
                  <DevButton label="Create Range" onPress={() => void handleBulkCreate()} />
                </View>
              </ScrollView>
            </View>
          )}
        </KeyboardModalOverlay>
      </Modal>

      <DevTypedConfirmModal
        visible={deleteTarget !== null}
        title={`Delete ${deleteTarget?.roomNumber ?? 'Room'}`}
        description="Assigned residents will be unassigned and moved out before removing this room."
        confirmKeyword="DELETE"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={(reason) => void handleDeleteRoom(reason)}
      />

      <DevFormModal
        visible={formTarget !== null}
        title={formTarget?.room ? `Edit ${formTarget.room.roomNumber}` : 'Add Room'}
        onClose={() => setFormTarget(null)}
      >
        <DevRoomFormBody
          key={formTarget?.room?.id ?? 'new-room'}
          existing={formTarget?.room}
          ownerUserId={ownerWs?.user_id}
          rooms={rooms}
          onSaved={() => {
            setFormTarget(null);
            void loadRooms();
          }}
        />
      </DevFormModal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 14 },
  actionRowTop: { flexDirection: 'row', gap: 6 },
  embeddedBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
    gap: 8,
  },
  embeddedTitle: { fontSize: Typography.fontSize.md, fontWeight: '800', color: Palette.text },
  searchInput: {
    height: 44,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: Radius.sm,
    paddingHorizontal: 12,
    backgroundColor: Palette.surface,
    color: Palette.text,
    marginBottom: 10,
  },
  rowTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  title: { fontSize: Typography.fontSize.md, fontWeight: '800', color: Palette.text },
  meta: { fontSize: Typography.fontSize.xs, color: Palette.textMuted, marginTop: 2 },
  actions: { flexDirection: 'row', gap: 8, marginTop: 10 },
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
});
