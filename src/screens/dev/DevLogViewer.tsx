import React, { useCallback, useEffect, useState } from 'react';
import { FlatList, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Palette, Radius, Typography } from '../../constants/theme';
import {
  fetchAppLogs,
  runHealthCheck,
  type HealthCheckResult,
} from '../../services/devPortalService';
import type { AppLogEntry } from '../../types/devPortal';
import { useDevPortal } from './DevPortalContext';
import { DevBadge, DevButton, DevCard, DevPageHeader, DevSkeletonList } from './DevUiPrimitives';

export default function DevLogViewer() {
  const { activeTenant, session, goBack, isPlatformAdmin } = useDevPortal();
  const [logs, setLogs] = useState<AppLogEntry[]>([]);
  const [levelFilter, setLevelFilter] = useState<'all' | 'info' | 'warn' | 'error'>('all');
  const [userFilter, setUserFilter] = useState('');
  const [health, setHealth] = useState<HealthCheckResult | null>(null);
  const [loading, setLoading] = useState(true);

  const tenantId = isPlatformAdmin ? activeTenant?.id ?? null : session.tenantId;

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [l, h] = await Promise.all([
        fetchAppLogs({ tenantId, level: levelFilter, limit: 200 }),
        runHealthCheck().catch(() => null),
      ]);
      setLogs(l);
      setHealth(h);
    } finally {
      setLoading(false);
    }
  }, [tenantId, levelFilter]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadAll();
    }, 0);
    return () => clearTimeout(t);
  }, [loadAll]);

  const filtered = logs.filter((l) =>
    userFilter.trim()
      ? (l.user_id ?? '').toLowerCase().includes(userFilter.trim().toLowerCase()) ||
        l.message.toLowerCase().includes(userFilter.trim().toLowerCase())
      : true
  );

  return (
    <View style={styles.container}>
      <DevPageHeader
        title="Logs & Health"
        subtitle={`${filtered.length} log entries`}
        onBack={goBack}
        rightAction={<DevButton label="Refresh" small icon="refresh-cw" onPress={() => void loadAll()} />}
      />

      {health ? (
        <DevCard>
          <View style={styles.healthRow}>
            <Text style={styles.healthTitle}>Health</Text>
            <DevBadge label={health.dbOk ? 'Working' : 'Problem'} tone={health.dbOk ? 'success' : 'danger'} />
          </View>
          <Text style={styles.meta}>
            Database: {health.dbOk ? 'working' : 'not reachable'} · App version check:{' '}
            {health.versionEndpointOk ? 'working' : 'not reachable'} · Sign-in:{' '}
            {health.authOk ? 'working' : 'not working'}
          </Text>
        </DevCard>
      ) : null}

      <TextInput
        style={styles.input}
        placeholder="Search logs..."
        placeholderTextColor={Palette.textMuted}
        value={userFilter}
        onChangeText={setUserFilter}
      />

      <View style={styles.chipRow}>
        {(['all', 'info', 'warn', 'error'] as const).map((lv) => (
          <TouchableOpacity
            key={lv}
            style={[styles.chip, levelFilter === lv && styles.chipActive]}
            onPress={() => setLevelFilter(lv)}
          >
            <Text style={[styles.chipText, levelFilter === lv && styles.chipTextActive]}>
              {lv.toUpperCase()}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {loading ? (
        <DevSkeletonList count={5} />
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => (
            <DevCard>
              <View style={styles.healthRow}>
                <Text style={styles.source}>{item.source}</Text>
                <DevBadge
                  label={item.level}
                  tone={item.level === 'error' ? 'danger' : item.level === 'warn' ? 'warn' : 'default'}
                />
              </View>
              <Text style={styles.msg}>{item.message}</Text>
              <Text style={styles.meta}>
                {new Date(item.created_at).toLocaleString()} · req: {item.request_id || '-'} ·{' '}
                {item.latency_ms ? `${item.latency_ms}ms` : ''}
              </Text>
            </DevCard>
          )}
          ListEmptyComponent={<Text style={styles.empty}>No logs match filters.</Text>}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 14 },
  healthRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
  healthTitle: { fontSize: Typography.fontSize.md, fontWeight: '800', color: Palette.text },
  input: {
    height: 42,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: Radius.sm,
    paddingHorizontal: 10,
    backgroundColor: Palette.surface,
    color: Palette.text,
    marginBottom: 8,
  },
  chipRow: { flexDirection: 'row', gap: 8, marginBottom: 10 },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Palette.border,
    backgroundColor: Palette.surface,
  },
  chipActive: { backgroundColor: Palette.primary, borderColor: Palette.primary },
  chipText: { fontSize: Typography.fontSize.xs, fontWeight: '700', color: Palette.text },
  chipTextActive: { color: Palette.onPrimary },
  source: { fontSize: Typography.fontSize.sm, fontWeight: '800', color: Palette.primary },
  msg: { fontSize: Typography.fontSize.sm, color: Palette.text, marginBottom: 4 },
  meta: { fontSize: Typography.fontSize.xs, color: Palette.textMuted },
  empty: { textAlign: 'center', color: Palette.textMuted, marginTop: 30 },
});
