import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Palette, Radius, Typography } from '../../constants/theme';
import { invokeDevAdmin } from '../../services/devPortalService';
import { useDevPortal } from './DevPortalContext';
import { DevButton, DevCard, DevPageHeader, DevToastBanner } from './DevUiPrimitives';

export default function DevSqlConsole() {
  const { goBack, isPlatformAdmin } = useDevPortal();
  const [sql, setSql] = useState('SELECT id, slug, name, status FROM public.tenants ORDER BY created_at DESC LIMIT 20');
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [running, setRunning] = useState(false);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  if (!isPlatformAdmin) {
    return (
      <View style={styles.container}>
        <DevPageHeader title="SQL Console" onBack={goBack} />
        <DevCard>
          <Text style={styles.denied}>Access restricted to platform_admin only.</Text>
        </DevCard>
      </View>
    );
  }

  const handleRun = async () => {
    if (!sql.trim()) return;
    setRunning(true);
    setToast(null);
    try {
      const res = await invokeDevAdmin<{
        ok: boolean;
        rows: Record<string, unknown>[];
        latencyMs: number;
      }>('exec_sql', { sql });
      setRows(res.rows ?? []);
      setLatencyMs(res.latencyMs ?? null);
      setToast({
        msg: `Returned ${(res.rows ?? []).length} rows (${res.latencyMs}ms).`,
        type: 'success',
      });
    } catch (err) {
      setToast({ msg: err instanceof Error ? err.message : 'Query failed', type: 'error' });
    } finally {
      setRunning(false);
    }
  };

  const columns = rows[0] ? Object.keys(rows[0]) : [];

  return (
    <ScrollView
      style={{ flex: 1 }}
      contentContainerStyle={styles.container}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
    >
      <DevPageHeader
        title="Read-Only SQL Console"
        subtitle="Platform Admin · 30s timeout · 1000 row cap · Allowed: SELECT cols FROM table [WHERE col = value] [ORDER BY col] [LIMIT n]"
        onBack={goBack}
      />
      <DevToastBanner message={toast?.msg ?? null} type={toast?.type} onDismiss={() => setToast(null)} />

      <DevCard>
        <TextInput
          style={styles.sqlInput}
          multiline
          autoCapitalize="none"
          autoCorrect={false}
          value={sql}
          onChangeText={setSql}
        />
        <View style={styles.runRow}>
          <DevButton label="Execute Query" icon="play" loading={running} onPress={() => void handleRun()} />
          {latencyMs !== null ? <Text style={styles.meta}>{latencyMs}ms</Text> : null}
        </View>
      </DevCard>

      {rows.length > 0 ? (
        <ScrollView horizontal style={styles.tableWrap}>
          <View>
            <View style={styles.tableHead}>
              {columns.map((col) => (
                <Text key={col} style={styles.thCell} numberOfLines={1}>
                  {col}
                </Text>
              ))}
            </View>
            {rows.map((row, idx) => (
              <View key={idx} style={styles.tableRow}>
                {columns.map((col) => (
                  <Text key={col} style={styles.tdCell} numberOfLines={2}>
                    {typeof row[col] === 'object' && row[col] !== null
                      ? JSON.stringify(row[col])
                      : String(row[col] ?? '')}
                  </Text>
                ))}
              </View>
            ))}
          </View>
        </ScrollView>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 14, paddingBottom: 32 },
  denied: { color: Palette.status.overdue.text, fontWeight: '700' },
  sqlInput: {
    height: 120,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: Radius.sm,
    padding: 10,
    backgroundColor: Palette.background,
    color: Palette.text,
    fontFamily: 'monospace',
    fontSize: Typography.fontSize.xs,
    textAlignVertical: 'top',
    marginBottom: 10,
  },
  runRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  meta: { fontSize: Typography.fontSize.xs, color: Palette.textMuted, fontWeight: '700' },
  tableWrap: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Palette.border,
  },
  tableHead: {
    flexDirection: 'row',
    backgroundColor: Palette.primary,
    paddingVertical: 8,
    paddingHorizontal: 6,
  },
  thCell: {
    width: 140,
    color: Palette.onPrimary,
    fontSize: Typography.fontSize.xs,
    fontWeight: '700',
    paddingHorizontal: 6,
  },
  tableRow: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderBottomColor: Palette.divider,
    paddingVertical: 8,
    paddingHorizontal: 6,
  },
  tdCell: {
    width: 140,
    fontSize: Typography.fontSize.xs,
    color: Palette.text,
    paddingHorizontal: 6,
  },
});
