import React, { useCallback, useEffect, useState } from 'react';
import { FlatList, Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Palette, Radius, Typography } from '../../constants/theme';
import { KeyboardModalOverlay } from '../../components/KeyboardAwareShell';
import {
  fetchTenantOwnerWorkspaces,
  updateOwnerWorkspaceColumn,
} from '../../services/devPortalService';
import {
  fetchOwnerServiceRequests,
  serviceRequestToNotification,
  updateServiceRequest,
  type OwnerWorkspaceRow,
  type ServiceRequestPatch,
} from '../../services/supabaseService';
import type { NotificationItem, ServiceRequestStatus } from '../../types/appData';
import { useDevPortal } from './DevPortalContext';
import {
  DevBadge,
  DevButton,
  DevCard,
  DevPageHeader,
  DevSkeletonList,
  DevToastBanner,
} from './DevUiPrimitives';

export default function DevRequestList() {
  const { activeTenant, session, goBack, canWriteOps } = useDevPortal();
  const [ownerWs, setOwnerWs] = useState<OwnerWorkspaceRow | null>(null);
  const [requests, setRequests] = useState<NotificationItem[]>([]);
  // Ids of requests stored in the shared service_requests table
  const [sharedIds, setSharedIds] = useState<Set<string>>(new Set());
  const [staffNames, setStaffNames] = useState<string[]>([]);
  const [assignTarget, setAssignTarget] = useState<NotificationItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  const tenantId = activeTenant?.id ?? session.tenantId;

  const loadRequests = useCallback(async () => {
    setLoading(true);
    try {
      const wss = await fetchTenantOwnerWorkspaces(tenantId);
      const ws = wss[0] ?? null;
      setOwnerWs(ws);
      const shared = ws ? await fetchOwnerServiceRequests(ws.user_id) : [];
      setSharedIds(new Set(shared.map((r) => r.id)));
      setRequests(
        [...(ws?.notifications ?? []), ...shared.map(serviceRequestToNotification)].sort(
          (a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0)
        )
      );
      setStaffNames((ws?.staff ?? []).map((s) => s.name));
    } catch (err) {
      setToast({ msg: err instanceof Error ? err.message : 'Failed to load requests', type: 'error' });
    } finally {
      setLoading(false);
    }
  }, [tenantId]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadRequests();
    }, 0);
    return () => clearTimeout(t);
  }, [loadRequests]);

  const updateReq = async (id: string, patch: Partial<NotificationItem>, action: string) => {
    if (!ownerWs) return;
    const nextList = requests.map((r) => (r.id === id ? { ...r, ...patch } : r));
    setRequests(nextList);
    try {
      if (sharedIds.has(id)) {
        const rowPatch: ServiceRequestPatch = {};
        if (patch.status) rowPatch.status = patch.status;
        if (patch.priority) rowPatch.priority = patch.priority;
        if (patch.assignedStaff !== undefined) rowPatch.assigned_staff = patch.assignedStaff;
        await updateServiceRequest(id, rowPatch);
        setToast({ msg: 'Request updated.', type: 'success' });
        return;
      }
      await updateOwnerWorkspaceColumn({
        ownerUserId: ownerWs.user_id,
        tenantId: tenantId ?? null,
        column: 'notifications',
        value: nextList.filter((r) => !sharedIds.has(r.id)),
        actor: { uid: session.uid, role: session.role },
        action,
      });
      setToast({ msg: 'Request updated.', type: 'success' });
    } catch (err) {
      setToast({ msg: err instanceof Error ? err.message : 'Update failed', type: 'error' });
    }
  };

  return (
    <View style={styles.container}>
      <DevPageHeader
        title="Service Requests & Alerts"
        subtitle={`${requests.length} requests and notifications`}
        onBack={goBack}
      />
      <DevToastBanner message={toast?.msg ?? null} type={toast?.type} onDismiss={() => setToast(null)} />

      {loading ? (
        <DevSkeletonList count={4} />
      ) : (
        <FlatList
          data={requests}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => (
            <DevCard>
              <View style={styles.rowTop}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.title}>{item.title}</Text>
                  <Text style={styles.msg}>{item.message}</Text>
                  <Text style={styles.meta}>
                    Tag: {item.tag} · Type: {item.type} · Assigned: {item.assignedStaff || 'Unassigned'}
                  </Text>
                </View>
                <DevBadge
                  label={item.status || 'Open'}
                  tone={
                    item.status === 'Resolved'
                      ? 'success'
                      : item.status === 'In Progress'
                      ? 'warn'
                      : 'primary'
                  }
                />
              </View>
              {canWriteOps ? (
                <View style={styles.actions}>
                  {(['Open', 'In Progress', 'Resolved'] as ServiceRequestStatus[]).map((st) => (
                    <DevButton
                      key={st}
                      label={st}
                      small
                      variant={item.status === st ? 'primary' : 'secondary'}
                      onPress={() => void updateReq(item.id, { status: st }, 'update_request_status')}
                    />
                  ))}
                  <DevButton
                    label="Assign Staff"
                    small
                    variant="ghost"
                    onPress={() => setAssignTarget(item)}
                  />
                </View>
              ) : null}
            </DevCard>
          )}
          ListEmptyComponent={<Text style={styles.empty}>No requests or system notifications.</Text>}
        />
      )}

      <Modal visible={assignTarget !== null} transparent statusBarTranslucent animationType="fade">
        <KeyboardModalOverlay style={styles.modalBackdrop}>
          {(cardMaxHeightStyle) => (
            <View style={[styles.modalCard, cardMaxHeightStyle]}>
              <ScrollView showsVerticalScrollIndicator={false} nestedScrollEnabled>
                <Text style={styles.modalTitle}>Assign Staff Member</Text>
                {staffNames.length === 0 ? (
                  <Text style={styles.meta}>No staff found in this property workspace.</Text>
                ) : (
                  staffNames.map((name) => (
                    <TouchableOpacity
                      key={name}
                      style={styles.staffRow}
                      onPress={() => {
                        if (assignTarget) {
                          void updateReq(
                            assignTarget.id,
                            { assignedStaff: name, status: 'In Progress' },
                            'assign_request_staff'
                          );
                        }
                        setAssignTarget(null);
                      }}
                    >
                      <Text style={styles.staffName}>{name}</Text>
                    </TouchableOpacity>
                  ))
                )}
                <View style={{ marginTop: 12, alignItems: 'flex-end' }}>
                  <DevButton label="Close" variant="secondary" onPress={() => setAssignTarget(null)} />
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
  rowTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 },
  title: { fontSize: Typography.fontSize.md, fontWeight: '800', color: Palette.text },
  msg: { fontSize: Typography.fontSize.sm, color: Palette.text, marginTop: 4 },
  meta: { fontSize: Typography.fontSize.xs, color: Palette.textMuted, marginTop: 4 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
  empty: { textAlign: 'center', color: Palette.textMuted, marginTop: 30 },
  modalBackdrop: { flex: 1, backgroundColor: Palette.backdrop, justifyContent: 'center', padding: 20 },
  modalCard: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.md,
    padding: 18,
    maxWidth: 400,
    width: '100%',
    alignSelf: 'center',
  },
  modalTitle: { fontSize: Typography.fontSize.lg, fontWeight: '800', color: Palette.text, marginBottom: 12 },
  staffRow: {
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: Palette.divider,
  },
  staffName: { fontSize: Typography.fontSize.base, fontWeight: '600', color: Palette.primary },
});
