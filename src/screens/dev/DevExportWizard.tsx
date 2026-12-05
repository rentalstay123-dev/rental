import React, { useCallback, useEffect, useState } from 'react';
import { Linking, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Palette, Radius, Typography } from '../../constants/theme';
import { invokeDevAdmin, listExportJobs } from '../../services/devPortalService';
import type { ExportJob, ImportFormat } from '../../types/devPortal';
import { useDevPortal } from './DevPortalContext';
import { DevBadge, DevButton, DevCard, DevPageHeader, DevToastBanner } from './DevUiPrimitives';

const EXPORT_ENTITIES: ExportJob['entity_type'][] = [
  'rooms',
  'members',
  'transactions',
  'staff',
  'deposits',
  'audit_log',
  'workspaces',
];

export default function DevExportWizard({ embedded = false }: { embedded?: boolean }) {
  const { activeTenant, session, goBack } = useDevPortal();
  const [entityType, setEntityType] = useState<ExportJob['entity_type']>('rooms');
  const [format, setFormat] = useState<ImportFormat>('csv');
  const [dateFilter, setDateFilter] = useState('');
  const [jobs, setJobs] = useState<ExportJob[]>([]);
  const [running, setRunning] = useState(false);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  const tenantId = activeTenant?.id ?? session.tenantId;

  const loadJobs = useCallback(async () => {
    const list = await listExportJobs(tenantId).catch(() => []);
    setJobs(list);
  }, [tenantId]);

  useEffect(() => {
    let active = true;
    void listExportJobs(tenantId)
      .catch(() => [])
      .then((list) => {
        if (active) setJobs(list);
      });
    return () => {
      active = false;
    };
  }, [tenantId]);

  const handleRunExport = async () => {
    setRunning(true);
    setToast(null);
    try {
      const res = await invokeDevAdmin<{ ok: boolean; job: ExportJob }>('generate_export', {
        tenantId,
        entityType,
        format,
        filters: dateFilter.trim() ? { dateFrom: dateFilter.trim() } : {},
      });
      setToast({
        msg: `Export ready (${res.job.row_count} rows).`,
        type: 'success',
      });
      await loadJobs();
    } catch (err) {
      setToast({ msg: err instanceof Error ? err.message : 'Export failed', type: 'error' });
    } finally {
      setRunning(false);
    }
  };

  return (
    <ScrollView
      style={{ flex: 1 }}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
    >
      {!embedded ? (
        <DevPageHeader
          title="Export Wizard"
          subtitle="Async server-side exports (CSV / XLSX / JSON)"
          onBack={goBack}
        />
      ) : null}
      <DevToastBanner message={toast?.msg ?? null} type={toast?.type} onDismiss={() => setToast(null)} />

      <DevCard>
        <Text style={styles.label}>Entity</Text>
        <View style={styles.chipRow}>
          {EXPORT_ENTITIES.map((e) => (
            <TouchableOpacity
              key={e}
              style={[styles.chip, entityType === e && styles.chipActive]}
              onPress={() => setEntityType(e)}
            >
              <Text style={[styles.chipText, entityType === e && styles.chipTextActive]}>{e}</Text>
            </TouchableOpacity>
          ))}
        </View>

        <Text style={styles.label}>Format</Text>
        <View style={styles.chipRow}>
          {(['csv', 'xlsx', 'json'] as ImportFormat[]).map((f) => (
            <TouchableOpacity
              key={f}
              style={[styles.chip, format === f && styles.chipActive]}
              onPress={() => setFormat(f)}
            >
              <Text style={[styles.chipText, format === f && styles.chipTextActive]}>
                {f.toUpperCase()}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        <Text style={styles.label}>Date Filter (optional YYYY-MM)</Text>
        <TextInput
          style={styles.input}
          value={dateFilter}
          onChangeText={setDateFilter}
          placeholder="2026-11"
          placeholderTextColor={Palette.textMuted}
        />

        <DevButton
          label="Generate Export"
          icon="download"
          loading={running}
          onPress={() => void handleRunExport()}
        />
      </DevCard>

      <Text style={styles.sectionTitle}>Recent Export Jobs</Text>
      {jobs.map((j) => (
        <DevCard key={j.id}>
          <View style={styles.jobTop}>
            <View style={{ flex: 1 }}>
              <Text style={styles.jobTitle}>
                {j.entity_type} · {j.format.toUpperCase()}
              </Text>
              <Text style={styles.jobMeta}>
                {j.row_count} rows · {new Date(j.created_at).toLocaleString()}
              </Text>
            </View>
            <DevBadge label={j.status} tone={j.status === 'completed' ? 'success' : 'warn'} />
          </View>
          {j.download_url ? (
            <View style={{ marginTop: 8, alignItems: 'flex-start' }}>
              <DevButton
                label="Download File"
                small
                variant="secondary"
                icon="external-link"
                onPress={() => void Linking.openURL(j.download_url!).catch(() => {})}
              />
            </View>
          ) : null}
        </DevCard>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 14, paddingBottom: 32 },
  label: { fontSize: Typography.fontSize.sm, fontWeight: '600', color: Palette.text, marginBottom: 6 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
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
    marginBottom: 14,
  },
  sectionTitle: { fontSize: Typography.fontSize.md, fontWeight: '800', color: Palette.text, marginBottom: 8 },
  jobTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  jobTitle: { fontSize: Typography.fontSize.base, fontWeight: '700', color: Palette.text },
  jobMeta: { fontSize: Typography.fontSize.xs, color: Palette.textMuted, marginTop: 2 },
});
