import React, { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Palette, Radius, Typography } from '../../constants/theme';
import {
  fetchTenantOwnerWorkspaces,
  invokeDevAdmin,
  listImpersonationSessions,
  listTenants,
  revokeImpersonationSession,
} from '../../services/devPortalService';
import type { ImpersonationSession, Tenant } from '../../types/devPortal';
import { useDevPortal } from './DevPortalContext';
import {
  DevBadge,
  DevButton,
  DevCard,
  DevPageHeader,
  DevToastBanner,
  DevTypedConfirmModal,
} from './DevUiPrimitives';

export default function DevSupportTools() {
  const {
    activeTenant,
    setActiveTenant,
    session,
    navigate,
    goBack,
    canAdminConfig,
    startImpersonationPreview,
  } = useDevPortal();
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [search, setSearch] = useState('');
  const [targetUserId, setTargetUserId] = useState('');
  const [impReason, setImpReason] = useState('');
  const [sessions, setSessions] = useState<ImpersonationSession[]>([]);
  const [resetTargetUid, setResetTargetUid] = useState<string | null>(null);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  const tenantId = activeTenant?.id ?? session.tenantId;

  const loadSupportData = useCallback(async () => {
    const [ts, imps, wss] = await Promise.all([
      listTenants({ search }).catch(() => []),
      listImpersonationSessions(tenantId).catch(() => []),
      fetchTenantOwnerWorkspaces(tenantId).catch(() => []),
    ]);
    setTenants(ts);
    setSessions(imps);
    if (!targetUserId && wss[0]) {
      setTargetUserId(wss[0].user_id);
    }
  }, [tenantId, search, targetUserId]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadSupportData();
    }, 0);
    return () => clearTimeout(t);
  }, [loadSupportData]);

  const handleClearLocalCache = async () => {
    const keys = await AsyncStorage.getAllKeys();
    const cacheKeys = keys.filter(
      (k) => k.startsWith('@luvora_ws_') || k.startsWith('@luvora_cws_')
    );
    if (cacheKeys.length > 0) {
      await AsyncStorage.multiRemove(cacheKeys);
    }
    setToast({ msg: `Cleared ${cacheKeys.length} local workspace cache key(s).`, type: 'success' });
  };

  const handleStartImpersonation = async () => {
    if (!targetUserId.trim() || !impReason.trim()) {
      setToast({ msg: 'Target user ID and audit reason are required.', type: 'error' });
      return;
    }
    try {
      const res = await invokeDevAdmin<{
        ok: boolean;
        session: ImpersonationSession;
        targetRole: string;
      }>('start_impersonation', {
        tenantId,
        targetUserId: targetUserId.trim(),
        reason: impReason.trim(),
      });
      setImpReason('');
      await loadSupportData();
      startImpersonationPreview({
        session: res.session,
        targetRole: res.targetRole,
        targetUserId: targetUserId.trim(),
      });
    } catch (err) {
      setToast({
        msg: err instanceof Error ? err.message : 'Could not start impersonation',
        type: 'error',
      });
    }
  };

  const handleResetWorkspace = async (reason: string) => {
    if (!resetTargetUid) return;
    const uid = resetTargetUid;
    setResetTargetUid(null);
    try {
      await invokeDevAdmin('reset_workspace', {
        ownerUserId: uid,
        reason,
        confirmation: 'RESET',
      });
      setToast({ msg: `Workspace ${uid} reset & audited.`, type: 'success' });
    } catch (err) {
      setToast({ msg: err instanceof Error ? err.message : 'Reset failed', type: 'error' });
    }
  };

  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.content}>
      <DevPageHeader
        title="Support Tools"
        subtitle="Tenant lookup, cache reset, time-boxed impersonation"
        onBack={goBack}
      />
      <DevToastBanner message={toast?.msg ?? null} type={toast?.type} onDismiss={() => setToast(null)} />

      <DevCard>
        <Text style={styles.cardTitle}>Quick Tenant Search</Text>
        <TextInput
          style={styles.input}
          value={search}
          onChangeText={setSearch}
          placeholder="Search tenant name or slug..."
          placeholderTextColor={Palette.textMuted}
        />
        {tenants.slice(0, 5).map((t) => (
          <TouchableOpacity
            key={t.id}
            style={styles.tenantPick}
            onPress={() => {
              setActiveTenant(t);
              setToast({ msg: `Switched context to ${t.name}`, type: 'success' });
            }}
          >
            <Text style={styles.tenantName}>{t.name}</Text>
            <Text style={styles.meta}>/{t.slug}</Text>
          </TouchableOpacity>
        ))}
      </DevCard>

      <DevCard>
        <Text style={styles.cardTitle}>Time-Boxed Impersonation (15 min, Audited)</Text>
        <Text style={styles.label}>Target User ID</Text>
        <TextInput style={styles.input} value={targetUserId} onChangeText={setTargetUserId} placeholder="user uuid" placeholderTextColor={Palette.textMuted} />
        <Text style={styles.label}>Support Ticket / Reason</Text>
        <TextInput style={styles.input} value={impReason} onChangeText={setImpReason} placeholder="Investigating rent ledger discrepancy" placeholderTextColor={Palette.textMuted} />
        <DevButton label="Start Impersonation Session" icon="eye" onPress={() => void handleStartImpersonation()} />
      </DevCard>

      <DevCard>
        <Text style={styles.cardTitle}>Workspace Maintenance Actions</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          <DevButton label="Clear Local Cache" small variant="secondary" icon="trash-2" onPress={() => void handleClearLocalCache()} />
          <DevButton label="Send Notice" small variant="secondary" icon="bell" onPress={() => navigate('NotificationComposer')} />
          {canAdminConfig && targetUserId ? (
            <DevButton label="Reset Workspace" small variant="danger" onPress={() => setResetTargetUid(targetUserId)} />
          ) : null}
        </View>
      </DevCard>

      <DevCard>
        <Text style={styles.cardTitle}>Impersonation Sessions ({sessions.length})</Text>
        {sessions.map((s) => (
          <View key={s.id} style={styles.sessRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.tenantName}>Target: {s.target_user_id}</Text>
              <Text style={styles.meta}>Reason: {s.reason}</Text>
              <Text style={styles.meta}>Expires: {new Date(s.expires_at).toLocaleTimeString()}</Text>
            </View>
            <DevBadge label={s.status} tone={s.status === 'active' ? 'warn' : 'default'} />
            {s.status === 'active' ? (
              <DevButton
                label="Revoke"
                small
                variant="danger"
                onPress={() =>
                  void revokeImpersonationSession(s.id).then(() => loadSupportData())
                }
              />
            ) : null}
          </View>
        ))}
      </DevCard>

      <DevTypedConfirmModal
        visible={resetTargetUid !== null}
        title="Reset Owner Workspace"
        description="This clears rooms, rent_records, deposits, transactions, notifications, and staff for the target workspace. Type RESET to proceed."
        confirmKeyword="RESET"
        onCancel={() => setResetTargetUid(null)}
        onConfirm={(reason) => void handleResetWorkspace(reason)}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 14, paddingBottom: 32 },
  cardTitle: { fontSize: Typography.fontSize.md, fontWeight: '800', color: Palette.text, marginBottom: 10 },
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
  tenantPick: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: Palette.divider,
  },
  tenantName: { fontSize: Typography.fontSize.sm, fontWeight: '700', color: Palette.text },
  meta: { fontSize: Typography.fontSize.xs, color: Palette.textMuted },
  sessRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: Palette.divider,
  },
});
