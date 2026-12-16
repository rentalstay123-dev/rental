import React, { useCallback, useEffect, useState } from 'react';
import {
  FlatList,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Palette, Radius, Typography } from '../../constants/theme';
import {
  fetchTenantCustomerWorkspaces,
  fetchTenantOwnerWorkspaces,
  updateOwnerWorkspaceColumn,
  upsertCustomerWorkspaceRecord,
  type CustomerWorkspaceRecord,
} from '../../services/devPortalService';
import type { OwnerWorkspaceRow } from '../../services/supabaseService';
import type { CustomerNotice, NotificationItem } from '../../types/appData';
import { useDevPortal } from './DevPortalContext';
import { DevButton, DevCard, DevPageHeader, DevToastBanner } from './DevUiPrimitives';

export default function DevNotificationComposer() {
  const { activeTenant, session, goBack, canWriteOps } = useDevPortal();
  const [ownerWs, setOwnerWs] = useState<OwnerWorkspaceRow | null>(null);
  const [customers, setCustomers] = useState<CustomerWorkspaceRecord[]>([]);
  const [selectedUserIds, setSelectedUserIds] = useState<Set<string>>(new Set());
  const [sendToAll, setSendToAll] = useState(true);
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [tag, setTag] = useState<'Property' | 'Billing' | 'Maintenance'>('Property');
  const [sending, setSending] = useState(false);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  const tenantId = activeTenant?.id ?? session.tenantId;

  const loadData = useCallback(async () => {
    const [wss, cws] = await Promise.all([
      fetchTenantOwnerWorkspaces(tenantId).catch(() => []),
      fetchTenantCustomerWorkspaces(tenantId).catch(() => []),
    ]);
    setOwnerWs(wss[0] ?? null);
    setCustomers(cws);
  }, [tenantId]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadData();
    }, 0);
    return () => clearTimeout(t);
  }, [loadData]);

  const toggleResident = (uid: string) => {
    setSelectedUserIds((prev) => {
      const next = new Set(prev);
      if (next.has(uid)) next.delete(uid);
      else next.add(uid);
      return next;
    });
  };

  const handleSend = async () => {
    if (!title.trim() || !message.trim()) {
      setToast({ msg: 'Title and message are required.', type: 'error' });
      return;
    }
    setSending(true);
    try {
      const now = Date.now();
      if (ownerWs) {
        const notice: NotificationItem = {
          id: `sys-bc-${now}`,
          type: 'system',
          title: title.trim(),
          senderName: activeTenant?.name ?? 'Property Admin',
          tag,
          message: message.trim(),
          time: 'Just now',
          createdAt: now,
          isRead: false,
        };
        await updateOwnerWorkspaceColumn({
          ownerUserId: ownerWs.user_id,
          tenantId: tenantId ?? null,
          column: 'notifications',
          value: [notice, ...(ownerWs.notifications ?? [])],
          actor: { uid: session.uid, role: session.role },
          action: 'send_broadcast_notification',
        });
      }

      const targetCustomers = sendToAll
        ? customers
        : customers.filter((c) => selectedUserIds.has(c.user_id));

      for (const cw of targetCustomers) {
        const cNotice: CustomerNotice = {
          id: `cnot-bc-${now}`,
          category: tag,
          title: title.trim(),
          message: message.trim(),
          timeLabel: 'Just now',
          createdAt: now,
          isRead: false,
        };
        await upsertCustomerWorkspaceRecord({
          userId: cw.user_id,
          tenantId: cw.tenant_id ?? tenantId ?? null,
          workspaceData: {
            ...cw.workspace_data,
            notices: [cNotice, ...(cw.workspace_data.notices ?? [])],
          },
          actor: { uid: session.uid, role: session.role },
          action: 'deliver_resident_notice',
        });
      }

      setTitle('');
      setMessage('');
      setToast({
        msg: `Sent notification to ${targetCustomers.length} resident(s) + owner feed.`,
        type: 'success',
      });
      await loadData();
    } catch (err) {
      setToast({ msg: err instanceof Error ? err.message : 'Send failed', type: 'error' });
    } finally {
      setSending(false);
    }
  };

  const history = ownerWs?.notifications ?? [];

  return (
    <ScrollView
      style={{ flex: 1 }}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
    >
      <DevPageHeader
        title="Send notice"
        subtitle={activeTenant ? `To residents of ${activeTenant.name}` : 'Open a property first, from Properties'}
        onBack={goBack}
      />
      <DevToastBanner message={toast?.msg ?? null} type={toast?.type} onDismiss={() => setToast(null)} />

      {canWriteOps ? (
        <DevCard>
          <Text style={styles.label}>Category</Text>
          <View style={styles.chipRow}>
            {(['Property', 'Billing', 'Maintenance'] as const).map((c) => (
              <TouchableOpacity
                key={c}
                style={[styles.chip, tag === c && styles.chipActive]}
                onPress={() => setTag(c)}
              >
                <Text style={[styles.chipText, tag === c && styles.chipTextActive]}>{c}</Text>
              </TouchableOpacity>
            ))}
          </View>

          <Text style={styles.label}>Audience</Text>
          <View style={styles.chipRow}>
            <TouchableOpacity
              style={[styles.chip, sendToAll && styles.chipActive]}
              onPress={() => setSendToAll(true)}
            >
              <Text style={[styles.chipText, sendToAll && styles.chipTextActive]}>
                All Residents ({customers.length})
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.chip, !sendToAll && styles.chipActive]}
              onPress={() => setSendToAll(false)}
            >
              <Text style={[styles.chipText, !sendToAll && styles.chipTextActive]}>
                Selected ({selectedUserIds.size})
              </Text>
            </TouchableOpacity>
          </View>

          {!sendToAll ? (
            <View style={styles.residentPicker}>
              {customers.map((c) => {
                const selected = selectedUserIds.has(c.user_id);
                return (
                  <TouchableOpacity
                    key={c.user_id}
                    style={[styles.chip, selected && styles.chipActive]}
                    onPress={() => toggleResident(c.user_id)}
                  >
                    <Text style={[styles.chipText, selected && styles.chipTextActive]}>
                      {c.workspace_data?.profile?.fullName || c.user_id} ({c.workspace_data?.room?.roomNumber})
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          ) : null}

          <Text style={styles.label}>Title</Text>
          <TextInput style={styles.input} value={title} onChangeText={setTitle} placeholder="Water tank cleaning tomorrow" placeholderTextColor={Palette.textMuted} />
          <Text style={styles.label}>Message</Text>
          <TextInput
            style={[styles.input, { height: 90, textAlignVertical: 'top', paddingTop: 10 }]}
            multiline
            value={message}
            onChangeText={setMessage}
            placeholder="Write your notice..."
            placeholderTextColor={Palette.textMuted}
          />
          <DevButton label="Send Notification" icon="send" loading={sending} onPress={() => void handleSend()} />
        </DevCard>
      ) : null}

      <Text style={styles.sectionTitle}>Notification History ({history.length})</Text>
      <FlatList
        data={history.slice(0, 30)}
        scrollEnabled={false}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => (
          <DevCard>
            <Text style={styles.histTitle}>{item.title}</Text>
            <Text style={styles.histMsg}>{item.message}</Text>
            <Text style={styles.histMeta}>{item.tag} · {item.time}</Text>
          </DevCard>
        )}
        ListEmptyComponent={<Text style={styles.histMeta}>No notifications yet.</Text>}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 14, paddingBottom: 32 },
  label: { fontSize: Typography.fontSize.sm, fontWeight: '600', color: Palette.text, marginBottom: 6 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  residentPicker: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 12 },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Palette.border,
    backgroundColor: Palette.background,
  },
  chipActive: { backgroundColor: Palette.primary, borderColor: Palette.primary },
  chipText: { fontSize: Typography.fontSize.xs, fontWeight: '700', color: Palette.text },
  chipTextActive: { color: Palette.onPrimary },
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
  sectionTitle: { fontSize: Typography.fontSize.md, fontWeight: '800', color: Palette.text, marginBottom: 8 },
  histTitle: { fontSize: Typography.fontSize.base, fontWeight: '700', color: Palette.text },
  histMsg: { fontSize: Typography.fontSize.sm, color: Palette.textMuted, marginTop: 2 },
  histMeta: { fontSize: Typography.fontSize.xs, color: Palette.textMuted, marginTop: 4 },
});
