import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Palette, Radius, Typography } from '../../constants/theme';
import { invokeDevAdmin } from '../../services/devPortalService';
import { useDevPortal } from './DevPortalContext';
import { DevButton, DevCard, DevPageHeader, DevToastBanner } from './DevUiPrimitives';

export default function DevRlsTester() {
  const { goBack, isPlatformAdmin, session } = useDevPortal();
  const [targetUserId, setTargetUserId] = useState(session.uid);
  const [sql, setSql] = useState('SELECT user_id, tenant_id, initialized FROM public.workspaces');
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const [running, setRunning] = useState(false);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  if (!isPlatformAdmin) {
    return (
      <View style={styles.container}>
        <DevPageHeader title="RLS Policy Tester" onBack={goBack} />
        <DevCard>
          <Text style={styles.denied}>Access restricted to platform_admin only.</Text>
        </DevCard>
      </View>
    );
  }

  const handleTest = async () => {
    if (!targetUserId.trim() || !sql.trim()) return;
    setRunning(true);
    setToast(null);
    try {
      const res = await invokeDevAdmin<{ ok: boolean; rows: Record<string, unknown>[] }>(
        'test_rls',
        { targetUserId: targetUserId.trim(), sql }
      );
      setRows(res.rows ?? []);
      setToast({
        msg: `User ${targetUserId.trim()} sees ${(res.rows ?? []).length} row(s).`,
        type: 'success',
      });
    } catch (err) {
      setToast({ msg: err instanceof Error ? err.message : 'RLS test failed', type: 'error' });
    } finally {
      setRunning(false);
    }
  };

  return (
    <ScrollView
      style={{ flex: 1 }}
      contentContainerStyle={styles.container}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
    >
      <DevPageHeader
        title="RLS Policy Tester"
        subtitle="Simulates authenticated JWT sub inside rolled-back transaction · Allowed: SELECT cols FROM table [WHERE col = value] [ORDER BY col] [LIMIT n]"
        onBack={goBack}
      />
      <DevToastBanner message={toast?.msg ?? null} type={toast?.type} onDismiss={() => setToast(null)} />

      <DevCard>
        <Text style={styles.label}>Simulated User ID (auth.uid)</Text>
        <TextInput
          style={styles.input}
          value={targetUserId}
          onChangeText={setTargetUserId}
          autoCapitalize="none"
        />
        <Text style={styles.label}>SELECT Query</Text>
        <TextInput
          style={styles.sqlInput}
          multiline
          autoCapitalize="none"
          value={sql}
          onChangeText={setSql}
        />
        <DevButton label="Test as User" icon="shield" loading={running} onPress={() => void handleTest()} />
      </DevCard>

      <DevCard>
        <Text style={styles.label}>Result Rows ({rows.length})</Text>
        <Text style={styles.jsonOut}>{JSON.stringify(rows, null, 2)}</Text>
      </DevCard>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 14, paddingBottom: 32 },
  denied: { color: Palette.status.overdue.text, fontWeight: '700' },
  label: { fontSize: Typography.fontSize.xs, fontWeight: '700', color: Palette.text, marginBottom: 6 },
  input: {
    height: 42,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: Radius.sm,
    paddingHorizontal: 10,
    backgroundColor: Palette.background,
    color: Palette.text,
    marginBottom: 12,
  },
  sqlInput: {
    height: 90,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: Radius.sm,
    padding: 10,
    backgroundColor: Palette.background,
    color: Palette.text,
    fontFamily: 'monospace',
    fontSize: Typography.fontSize.xs,
    textAlignVertical: 'top',
    marginBottom: 12,
  },
  jsonOut: {
    fontFamily: 'monospace',
    fontSize: Typography.fontSize.xs,
    color: Palette.text,
  },
});
