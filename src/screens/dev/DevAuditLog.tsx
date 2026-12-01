import React, { useEffect, useMemo, useState } from 'react';
import {
  FlatList,
  Platform,
  Share,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Palette, Radius, Typography } from '../../constants/theme';
import { fetchAuditLogs } from '../../services/devPortalService';
import type { AuditLogEntry } from '../../types/devPortal';
import { serializeCsv } from '../../utils/importExport';
import { useDevPortal } from './DevPortalContext';
import { DevBadge, DevButton, DevCard, DevPageHeader, DevSkeletonList } from './DevUiPrimitives';

export default function DevAuditLog({ embedded = false }: { embedded?: boolean }) {
  const { activeTenant, session, goBack, isPlatformAdmin } = useDevPortal();
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [search, setSearch] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const tenantId = isPlatformAdmin ? activeTenant?.id ?? null : session.tenantId;

  useEffect(() => {
    let active = true;
    void fetchAuditLogs({ tenantId, limit: 200 })
      .then((rows) => {
        if (active) setLogs(rows);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [tenantId]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return logs;
    return logs.filter(
      (l) =>
        l.action.toLowerCase().includes(q) ||
        l.entity_type.toLowerCase().includes(q) ||
        l.actor_user_id.toLowerCase().includes(q) ||
        (l.reason ?? '').toLowerCase().includes(q)
    );
  }, [logs, search]);

  const handleExport = async () => {
    const csv = serializeCsv(
      filtered.map((l) => ({
        created_at: l.created_at,
        actor_user_id: l.actor_user_id,
        actor_role: l.actor_role,
        action: l.action,
        entity_type: l.entity_type,
        entity_id: l.entity_id,
        reason: l.reason,
      }))
    );
    if (Platform.OS !== 'web') {
      await Share.share({ message: csv, title: 'audit_log.csv' });
    }
  };

  return (
    <View style={styles.container}>
      {!embedded ? (
        <DevPageHeader
          title="Audit Log"
          subtitle={`${filtered.length} immutable events`}
          onBack={goBack}
          rightAction={<DevButton label="Export" small icon="download" onPress={() => void handleExport()} />}
        />
      ) : null}

      <TextInput
        style={styles.searchInput}
        placeholder="Filter by action, entity, actor, or reason..."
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
          renderItem={({ item }) => {
            const expanded = expandedId === item.id;
            return (
              <DevCard>
                <TouchableOpacity
                  onPress={() => setExpandedId(expanded ? null : item.id)}
                  activeOpacity={0.8}
                >
                  <View style={styles.rowTop}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.action}>{item.action}</Text>
                      <Text style={styles.meta}>
                        {item.entity_type} {item.entity_id ? `(${item.entity_id})` : ''} · {item.actor_role || 'user'}
                      </Text>
                      {item.reason ? <Text style={styles.reason}>Reason: {item.reason}</Text> : null}
                      <Text style={styles.time}>
                        {new Date(item.created_at).toLocaleString()}
                      </Text>
                    </View>
                    <DevBadge label={expanded ? 'Hide Diff' : 'Diff'} />
                  </View>
                </TouchableOpacity>
                {expanded ? (
                  <View style={styles.diffBox}>
                    <Text style={styles.diffLabel}>Before:</Text>
                    <Text style={styles.diffCode}>
                      {JSON.stringify(item.before_data ?? {}, null, 2)}
                    </Text>
                    <Text style={styles.diffLabel}>After:</Text>
                    <Text style={styles.diffCode}>
                      {JSON.stringify(item.after_data ?? {}, null, 2)}
                    </Text>
                  </View>
                ) : null}
              </DevCard>
            );
          }}
          ListEmptyComponent={<Text style={styles.empty}>No audit events found.</Text>}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 14 },
  searchInput: {
    height: 42,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: Radius.sm,
    paddingHorizontal: 12,
    backgroundColor: Palette.surface,
    color: Palette.text,
    marginBottom: 10,
  },
  rowTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 },
  action: { fontSize: Typography.fontSize.md, fontWeight: '800', color: Palette.text },
  meta: { fontSize: Typography.fontSize.xs, color: Palette.textMuted, marginTop: 2 },
  reason: { fontSize: Typography.fontSize.xs, color: Palette.primary, marginTop: 2, fontWeight: '600' },
  time: { fontSize: Typography.fontSize.xs, color: Palette.textMuted, marginTop: 2 },
  diffBox: {
    marginTop: 10,
    backgroundColor: Palette.background,
    borderRadius: Radius.sm,
    padding: 10,
    borderWidth: 1,
    borderColor: Palette.border,
  },
  diffLabel: { fontSize: Typography.fontSize.xs, fontWeight: '700', color: Palette.primary, marginTop: 4 },
  diffCode: { fontSize: Typography.fontSize.xs, color: Palette.text, fontFamily: 'monospace' },
  empty: { textAlign: 'center', color: Palette.textMuted, marginTop: 30 },
});
