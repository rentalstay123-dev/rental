import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  FlatList,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { KeyboardModalOverlay } from '../../components/KeyboardAwareShell';
import { Palette, Radius, Typography } from '../../constants/theme';
import {
  fetchTenantCustomerWorkspaces,
  fetchTenantOwnerWorkspaces,
  upsertCustomerWorkspaceRecord,
  type CustomerWorkspaceRecord,
} from '../../services/devPortalService';
import { useDevPortal } from './DevPortalContext';
import DevCredentialsModal from './DevCredentialsModal';
import { DevMemberFormBody } from './DevMemberForm';
import { DevBadge, DevButton, DevCard, DevFormModal, DevPageHeader, DevSkeletonList, DevToastBanner, plural } from './DevUiPrimitives';

export default function DevMemberList({ embedded = false }: { embedded?: boolean }) {
  const { activeTenant, session, navigate, goBack, canWriteOps, isPlatformAdmin } = useDevPortal();
  const [members, setMembers] = useState<CustomerWorkspaceRecord[]>([]);
  const [roomOptions, setRoomOptions] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkRoomModal, setBulkRoomModal] = useState(false);
  const [targetRoom, setTargetRoom] = useState('');
  const [moveMember, setMoveMember] = useState<CustomerWorkspaceRecord | null>(null);
  const [formTarget, setFormTarget] = useState<{ member?: CustomerWorkspaceRecord } | null>(null);
  const [credTarget, setCredTarget] = useState<CustomerWorkspaceRecord | null>(null);
  const [toast, setToast] = useState<{ msg: string; type: 'info' | 'success' | 'error' } | null>(null);

  const tenantId = activeTenant?.id ?? session.tenantId;

  const loadMembers = useCallback(async () => {
    setLoading(true);
    try {
      const [cws, owners] = await Promise.all([
        fetchTenantCustomerWorkspaces(tenantId),
        fetchTenantOwnerWorkspaces(tenantId).catch(() => []),
      ]);
      setMembers(cws);
      const nums = new Set<string>();
      for (const ws of owners) {
        for (const r of ws.rooms || []) {
          nums.add(r.roomNumber);
        }
      }
      setRoomOptions(Array.from(nums));
    } catch (err) {
      setToast({
        msg: err instanceof Error ? err.message : 'Failed to load members',
        type: 'error',
      });
    } finally {
      setLoading(false);
    }
  }, [tenantId]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadMembers();
    }, 0);
    return () => clearTimeout(t);
  }, [loadMembers]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return members;
    return members.filter((m) => {
      const name = (m.workspace_data?.profile?.fullName || '').toLowerCase();
      const email = (m.workspace_data?.profile?.email || '').toLowerCase();
      const room = (m.workspace_data?.room?.roomNumber || '').toLowerCase();
      return name.includes(q) || email.includes(q) || room.includes(q);
    });
  }, [members, search]);

  const toggleSelect = (userId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(userId)) next.delete(userId);
      else next.add(userId);
      return next;
    });
  };

  const assignRoomToMembers = async (records: CustomerWorkspaceRecord[], roomNumber: string) => {
    const cleanRoom = /^room\s+/i.test(roomNumber.trim())
      ? roomNumber.trim()
      : `Room ${roomNumber.trim()}`;
    for (const rec of records) {
      const nextData = {
        ...rec.workspace_data,
        profile: { ...rec.workspace_data.profile, roomNumber: cleanRoom },
        room: { ...rec.workspace_data.room, roomNumber: cleanRoom, status: 'Occupied' as const },
      };
      await upsertCustomerWorkspaceRecord({
        userId: rec.user_id,
        tenantId: rec.tenant_id ?? tenantId ?? null,
        workspaceData: nextData,
        actor: { uid: session.uid, role: session.role },
        action: 'assign_member_room',
        reason: `Assigned to ${cleanRoom}`,
      });
    }
  };

  const handleBulkAssign = async () => {
    if (!targetRoom.trim() || selectedIds.size === 0) return;
    const targets = members.filter((m) => selectedIds.has(m.user_id));
    setBulkRoomModal(false);
    try {
      await assignRoomToMembers(targets, targetRoom);
      setSelectedIds(new Set());
      setTargetRoom('');
      setToast({ msg: `Assigned ${targets.length} member(s).`, type: 'success' });
      await loadMembers();
    } catch (err) {
      setToast({ msg: err instanceof Error ? err.message : 'Bulk assign failed', type: 'error' });
    }
  };

  const handleMoveRoom = async () => {
    if (!moveMember || !targetRoom.trim()) return;
    const rec = moveMember;
    setMoveMember(null);
    try {
      await assignRoomToMembers([rec], targetRoom);
      setTargetRoom('');
      setToast({ msg: `Moved member to ${targetRoom}.`, type: 'success' });
      await loadMembers();
    } catch (err) {
      setToast({ msg: err instanceof Error ? err.message : 'Move failed', type: 'error' });
    }
  };

  const handleDeactivate = async (rec: CustomerWorkspaceRecord) => {
    try {
      const nextData = {
        ...rec.workspace_data,
        room: {
          ...rec.workspace_data.room,
          status: 'Vacant' as const,
          roomNumber: 'Unassigned',
        },
        profile: {
          ...rec.workspace_data.profile,
          alertsEnabled: false,
          roomNumber: 'Unassigned',
        },
      };
      await upsertCustomerWorkspaceRecord({
        userId: rec.user_id,
        tenantId: rec.tenant_id ?? tenantId ?? null,
        workspaceData: nextData,
        actor: { uid: session.uid, role: session.role },
        action: 'deactivate_member',
        reason: 'Member deactivated from portal',
      });
      setToast({ msg: 'Member deactivated & unassigned from room.', type: 'success' });
      await loadMembers();
    } catch (err) {
      setToast({ msg: err instanceof Error ? err.message : 'Deactivate failed', type: 'error' });
    }
  };

  const headerActions = canWriteOps ? (
    <View style={styles.headActions}>
      <DevButton
        label="Import"
        icon="upload"
        small
        variant="secondary"
        onPress={() => navigate('ImportWizard', { entityType: 'members' })}
      />
      <DevButton label="Add" icon="plus" small onPress={() => setFormTarget({})} />
    </View>
  ) : null;

  return (
    <View style={styles.container}>
      {!embedded ? (
        <DevPageHeader
          title="Members & Residents"
          subtitle={plural(filtered.length, 'resident')}
          onBack={goBack}
          rightAction={headerActions}
        />
      ) : (
        <View style={styles.embeddedBar}>
          <Text style={styles.embeddedTitle}>{plural(filtered.length, 'resident')}</Text>
          {headerActions}
        </View>
      )}

      <DevToastBanner
        message={toast?.msg ?? null}
        type={toast?.type}
        onDismiss={() => setToast(null)}
      />

      <TextInput
        style={styles.searchInput}
        placeholder="Search members by name, email, or room..."
        placeholderTextColor={Palette.textMuted}
        value={search}
        onChangeText={setSearch}
      />

      {canWriteOps && selectedIds.size > 0 ? (
        <View style={styles.bulkBar}>
          <Text style={styles.bulkText}>{selectedIds.size} selected</Text>
          <DevButton
            label="Bulk Assign Room"
            small
            onPress={() => setBulkRoomModal(true)}
          />
        </View>
      ) : null}

      {loading ? (
        <DevSkeletonList count={4} />
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(item) => item.user_id}
          contentContainerStyle={{ paddingBottom: 30 }}
          renderItem={({ item }) => {
            const p = item.workspace_data?.profile;
            const r = item.workspace_data?.room;
            const isSelected = selectedIds.has(item.user_id);
            const isInactive = r?.roomNumber === 'Unassigned' || r?.status === 'Vacant';
            return (
              <DevCard>
                <View style={styles.rowTop}>
                  {canWriteOps ? (
                    <TouchableOpacity onPress={() => toggleSelect(item.user_id)} style={{ padding: 4 }}>
                      <Feather
                        name={isSelected ? 'check-square' : 'square'}
                        size={18}
                        color={isSelected ? Palette.primary : Palette.textMuted}
                      />
                    </TouchableOpacity>
                  ) : null}
                  <View style={{ flex: 1 }}>
                    <Text style={styles.name}>{p?.fullName || 'Unnamed Resident'}</Text>
                    <Text style={styles.meta}>
                      {p?.email || item.user_id} · {p?.phone || 'No phone'}
                    </Text>
                    <Text style={styles.meta}>
                      Room: {r?.roomNumber || 'Unassigned'} · Rent: {r?.monthlyRent || '₹0'}
                    </Text>
                  </View>
                  <DevBadge
                    label={isInactive ? 'Inactive' : 'Active'}
                    tone={isInactive ? 'warn' : 'success'}
                  />
                </View>

                {canWriteOps ? (
                  <View style={styles.actionRow}>
                    <DevButton
                      label="Edit"
                      small
                      variant="secondary"
                      onPress={() => setFormTarget({ member: item })}
                    />
                    <DevButton
                      label="Move Room"
                      small
                      variant="secondary"
                      onPress={() => {
                        setTargetRoom(r?.roomNumber || '');
                        setMoveMember(item);
                      }}
                    />
                    <DevButton
                      label="Login"
                      small
                      variant="secondary"
                      icon="key"
                      onPress={() => setCredTarget(item)}
                    />
                    {!isInactive ? (
                      <DevButton
                        label="Deactivate"
                        small
                        variant="danger"
                        onPress={() => void handleDeactivate(item)}
                      />
                    ) : null}
                  </View>
                ) : null}
              </DevCard>
            );
          }}
          ListEmptyComponent={<Text style={styles.empty}>No members found for this property.</Text>}
        />
      )}

      <Modal visible={bulkRoomModal || moveMember !== null} transparent statusBarTranslucent animationType="fade">
        <KeyboardModalOverlay style={styles.modalBackdrop}>
          {(cardMaxHeightStyle) => (
            <View style={[styles.modalCard, cardMaxHeightStyle]}>
              <ScrollView
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                nestedScrollEnabled
              >
                <Text style={styles.modalTitle}>
                  {moveMember ? 'Move Member to Room' : 'Bulk Assign Room'}
                </Text>
                <TextInput
                  style={styles.searchInput}
                  placeholder="e.g. Room 105"
                  placeholderTextColor={Palette.textMuted}
                  value={targetRoom}
                  onChangeText={setTargetRoom}
                />
                {roomOptions.length > 0 ? (
                  <View style={styles.chipWrap}>
                    {roomOptions.slice(0, 8).map((rn) => (
                      <TouchableOpacity
                        key={rn}
                        style={styles.roomChip}
                        onPress={() => setTargetRoom(rn)}
                      >
                        <Text style={styles.roomChipText}>{rn}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                ) : null}
                <View style={styles.modalBtns}>
                  <DevButton
                    label="Cancel"
                    variant="secondary"
                    onPress={() => {
                      setBulkRoomModal(false);
                      setMoveMember(null);
                    }}
                  />
                  <DevButton
                    label="Assign"
                    onPress={() =>
                      void (moveMember ? handleMoveRoom() : handleBulkAssign())
                    }
                  />
                </View>
              </ScrollView>
            </View>
          )}
        </KeyboardModalOverlay>
      </Modal>

      <DevFormModal
        visible={formTarget !== null}
        title={formTarget?.member ? 'Edit Member' : 'Add Member'}
        onClose={() => setFormTarget(null)}
      >
        <DevMemberFormBody
          key={formTarget?.member?.user_id ?? 'new-member'}
          existing={formTarget?.member}
          onSaved={() => {
            setFormTarget(null);
            setToast({ msg: 'Member saved to customer_workspaces.', type: 'success' });
            void loadMembers();
          }}
        />
      </DevFormModal>

      <DevCredentialsModal
        key={credTarget?.user_id ?? 'none'}
        visible={credTarget !== null}
        onClose={() => setCredTarget(null)}
        tenantId={credTarget?.tenant_id ?? tenantId}
        defaultEmail={credTarget?.workspace_data?.profile?.email || ''}
        defaultName={credTarget?.workspace_data?.profile?.fullName || ''}
        defaultRole="customer"
        allowedRoles={
          isPlatformAdmin ? undefined : ['customer', 'tenant_operator', 'support', 'billing']
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 14 },
  headActions: { flexDirection: 'row', gap: 6 },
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
    fontSize: Typography.fontSize.base,
    color: Palette.text,
    marginBottom: 10,
  },
  bulkBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Palette.tint,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: Radius.sm,
    padding: 10,
    marginBottom: 10,
  },
  bulkText: { fontSize: Typography.fontSize.sm, fontWeight: '700', color: Palette.primary },
  rowTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  name: { fontSize: Typography.fontSize.md, fontWeight: '800', color: Palette.text },
  meta: { fontSize: Typography.fontSize.xs, color: Palette.textMuted, marginTop: 2 },
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  empty: { textAlign: 'center', color: Palette.textMuted, marginTop: 30 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: Palette.backdrop,
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.md,
    padding: 18,
    maxWidth: 420,
    width: '100%',
    alignSelf: 'center',
  },
  modalTitle: { fontSize: Typography.fontSize.lg, fontWeight: '800', color: Palette.text, marginBottom: 12 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 14 },
  roomChip: {
    backgroundColor: Palette.iconBg,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radius.pill,
  },
  roomChipText: { fontSize: Typography.fontSize.xs, fontWeight: '700', color: Palette.primary },
  modalBtns: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8 },
});
