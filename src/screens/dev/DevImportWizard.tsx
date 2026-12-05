import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { Palette, Radius, Typography } from '../../constants/theme';
import {
  createAndRunImportJob,
  listTenants,
  subscribeImportJob,
  updateTenantConfig,
} from '../../services/devPortalService';
import type { ImportEntityType, ImportFormat, ImportJob, Tenant } from '../../types/devPortal';
import {
  autoDetectColumnMapping,
  ENTITY_TARGET_FIELDS,
  parseCsv,
  validateImportBatch,
} from '../../utils/importExport';
import { useDevPortal } from './DevPortalContext';
import { DevBadge, DevButton, DevCard, DevPageHeader, DevToastBanner } from './DevUiPrimitives';
import { SkeletonList } from '../../components/ShimmerLoader';

export default function DevImportWizard({ embedded = false }: { embedded?: boolean }) {
  const { activeTenant, setActiveTenant, session, navParams, goBack, isPlatformAdmin } =
    useDevPortal();
  const initialEntity = (navParams.entityType as ImportEntityType | undefined) ?? 'rooms';

  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [entityType, setEntityType] = useState<ImportEntityType>(initialEntity);
  const [defaultPassword, setDefaultPassword] = useState(
    initialEntity === 'staff' ? 'Staff@123' : 'Resident@123'
  );
  const [fileName, setFileName] = useState('');
  const [format, setFormat] = useState<ImportFormat>('csv');
  const [rawText, setRawText] = useState('');
  const [rawBlob, setRawBlob] = useState<Blob | null>(null);
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [activeJob, setActiveJob] = useState<ImportJob | null>(null);
  const [running, setRunning] = useState(false);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [pickedTenantId, setPickedTenantId] = useState<string | null>(null);

  useEffect(() => {
    if (!isPlatformAdmin) return;
    let alive = true;
    void listTenants()
      .then((list) => {
        if (alive) setTenants(list);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [isPlatformAdmin]);

  const selectedTenantId = pickedTenantId ?? activeTenant?.id ?? session.tenantId ?? null;

  const selectedTenant =
    tenants.find((t) => t.id === selectedTenantId) ??
    (activeTenant && activeTenant.id === selectedTenantId ? activeTenant : null);
  const tenantId = selectedTenant?.id ?? selectedTenantId;

  useEffect(() => {
    if (!activeJob?.id) return;
    return subscribeImportJob(activeJob.id, (updated) => {
      setActiveJob(updated);
    });
  }, [activeJob?.id]);

  const handleEntityChange = (e: ImportEntityType) => {
    setEntityType(e);
    setDefaultPassword(e === 'staff' ? 'Staff@123' : 'Resident@123');
  };

  const handlePickFile = async () => {
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: ['text/csv', 'application/json', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '*/*'],
        copyToCacheDirectory: true,
      });
      if (res.canceled || !res.assets?.[0]) return;
      const asset = res.assets[0];
      const name = asset.name || 'import.csv';
      const lower = name.toLowerCase();
      const detectedFmt: ImportFormat = lower.endsWith('.xlsx')
        ? 'xlsx'
        : lower.endsWith('.json')
        ? 'json'
        : 'csv';

      setFileName(name);
      setFormat(detectedFmt);

      const response = await fetch(asset.uri);
      const blob = await response.blob();
      setRawBlob(blob);

      if (detectedFmt === 'xlsx') {
        setHeaders([]);
        setRows([]);
        setToast({
          msg: 'XLSX file staged. The worker will parse the first sheet; click Next to continue.',
          type: 'success',
        });
        setStep(2);
        return;
      }

      const text = await blob.text();
      setRawText(text);

      if (detectedFmt === 'json') {
        const parsedJson = JSON.parse(text);
        const arr = Array.isArray(parsedJson) ? parsedJson : [];
        const hdrs = arr[0] ? Object.keys(arr[0]) : [];
        setHeaders(hdrs);
        setRows(arr);
        setMapping(autoDetectColumnMapping(entityType, hdrs));
      } else {
        const parsedCsv = parseCsv(text);
        setHeaders(parsedCsv.headers);
        setRows(parsedCsv.rows);
        setMapping(autoDetectColumnMapping(entityType, parsedCsv.headers));
      }
      setStep(2);
    } catch (err) {
      setToast({ msg: err instanceof Error ? err.message : 'File read error', type: 'error' });
    }
  };

  const handleSaveTemplate = async () => {
    if (!selectedTenant) return;
    try {
      const updated = await updateTenantConfig(
        selectedTenant.id,
        {
          config: {
            ...(selectedTenant.config ?? {}),
            importTemplates: {
              ...(selectedTenant.config?.importTemplates ?? {}),
              [entityType]: mapping,
            },
          },
        },
        { uid: session.uid, role: session.role },
        `Saved import mapping template for ${entityType}`
      );
      setActiveTenant(updated);
      setToast({ msg: `Saved ${entityType} column mapping template.`, type: 'success' });
    } catch (err) {
      setToast({ msg: err instanceof Error ? err.message : 'Save template failed', type: 'error' });
    }
  };

  const dryRun = validateImportBatch(entityType, rows, mapping, 50);

  const handleConfirmImport = async () => {
    if (!tenantId) {
      setToast({ msg: 'Select a property first.', type: 'error' });
      return;
    }
    const needsLogin = entityType === 'members' || entityType === 'staff';
    if (needsLogin && defaultPassword.trim().length < 6) {
      setToast({ msg: 'Default login password must be at least 6 characters.', type: 'error' });
      return;
    }
    setRunning(true);
    try {
      const job = await createAndRunImportJob({
        tenantId,
        createdBy: session.uid,
        entityType,
        format,
        fileName: fileName || `import.${format}`,
        fileContent: rawBlob ?? rawText,
        columnMapping: mapping,
        totalRows: rows.length,
        options: needsLogin ? { defaultPassword: defaultPassword.trim() } : {},
      });
      setActiveJob(job);
      setStep(4);
      setToast({ msg: 'Import job queued & worker started.', type: 'success' });
    } catch (err) {
      setToast({ msg: err instanceof Error ? err.message : 'Import start failed', type: 'error' });
    } finally {
      setRunning(false);
    }
  };

  const pct =
    activeJob && activeJob.total_rows > 0
      ? Math.min(100, Math.round((activeJob.processed_rows / activeJob.total_rows) * 100))
      : 0;

  return (
    <ScrollView
      style={{ flex: 1 }}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
    >
      {!embedded ? (
        <DevPageHeader
          title="Import Wizard"
          subtitle={`Step ${step} of 4 · ${entityType}`}
          onBack={goBack}
        />
      ) : null}
      <DevToastBanner message={toast?.msg ?? null} type={toast?.type} onDismiss={() => setToast(null)} />

      {isPlatformAdmin ? (
        <DevCard>
          <Text style={styles.cardTitle}>Target Apartment</Text>
          {tenants.length === 0 ? (
            <SkeletonList count={1} compact />
          ) : (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.tenantRow}>
              {tenants.map((t) => (
                <TouchableOpacity
                  key={t.id}
                  style={[styles.chip, selectedTenantId === t.id && styles.chipActive]}
                  onPress={() => {
                    setPickedTenantId(t.id);
                    setActiveTenant(t);
                  }}
                >
                  <Text
                    style={[styles.chipText, selectedTenantId === t.id && styles.chipTextActive]}
                  >
                    {t.name}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          )}
          <Text style={styles.meta}>
            {selectedTenant
              ? `Importing into ${selectedTenant.name} (/${selectedTenant.slug})`
              : 'Select the apartment to import into.'}
          </Text>
        </DevCard>
      ) : null}

      {step === 1 ? (
        <DevCard>
          <Text style={styles.cardTitle}>1. Choose Entity & File (CSV / XLSX / JSON)</Text>
          <View style={styles.chipRow}>
            {(['rooms', 'members', 'staff', 'transactions', 'deposits'] as ImportEntityType[]).map((e) => (
              <TouchableOpacity
                key={e}
                style={[styles.chip, entityType === e && styles.chipActive]}
                onPress={() => handleEntityChange(e)}
              >
                <Text style={[styles.chipText, entityType === e && styles.chipTextActive]}>{e}</Text>
              </TouchableOpacity>
            ))}
          </View>
          {entityType === 'members' || entityType === 'staff' ? (
            <View style={styles.mapRow}>
              <Text style={styles.mapTarget}>Default login password</Text>
              <TextInput
                style={styles.input}
                value={defaultPassword}
                onChangeText={setDefaultPassword}
                secureTextEntry
                autoCapitalize="none"
                autoCorrect={false}
                placeholder="Min 6 characters"
                placeholderTextColor={Palette.textMuted}
              />
              <Text style={styles.meta}>
                Used when a row has no password column. Imports create real {entityType === 'members' ? 'resident' : 'staff'} logins and sync into the property.
              </Text>
            </View>
          ) : null}
          <DevButton label="Select File via Picker" icon="file-plus" onPress={() => void handlePickFile()} />
        </DevCard>
      ) : null}

      {step === 2 ? (
        <DevCard>
          <Text style={styles.cardTitle}>2. Column Mapping ({fileName})</Text>
          {ENTITY_TARGET_FIELDS[entityType].map((field) => {
            const currentSrc = mapping[field.key] ?? '';
            return (
              <View key={field.key} style={styles.mapRow}>
                <Text style={styles.mapTarget}>
                  {field.key} {field.required ? '*' : ''}
                </Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                  {headers.map((h) => (
                    <TouchableOpacity
                      key={h}
                      style={[styles.chip, currentSrc === h && styles.chipActive]}
                      onPress={() => setMapping((prev) => ({ ...prev, [field.key]: h }))}
                    >
                      <Text style={[styles.chipText, currentSrc === h && styles.chipTextActive]}>
                        {h}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </View>
            );
          })}
          <View style={styles.navBtns}>
            <DevButton label="Save Template" small variant="secondary" onPress={() => void handleSaveTemplate()} />
            <DevButton label="Dry-Run Preview" small onPress={() => setStep(3)} />
          </View>
        </DevCard>
      ) : null}

      {step === 3 ? (
        <DevCard>
          <Text style={styles.cardTitle}>
            3. Dry-Run Preview (First 50 of {dryRun.totalRows} rows)
          </Text>
          <Text style={styles.summaryText}>
            Valid: {dryRun.validCount} · Errors: {dryRun.errorCount}
          </Text>
          {dryRun.preview.map((r) => (
            <View key={r.rowNumber} style={styles.previewRow}>
              <Text style={styles.previewNum}>#{r.rowNumber}</Text>
              <Text style={styles.previewVal} numberOfLines={1}>
                {JSON.stringify(
                  Object.fromEntries(
                    Object.entries(r.mapped).filter(([key]) => !/password/i.test(key))
                  )
                )}
              </Text>
              <DevBadge label={r.valid ? 'OK' : r.errors[0] || 'Error'} tone={r.valid ? 'success' : 'danger'} />
            </View>
          ))}
          <View style={styles.navBtns}>
            <DevButton label="Back" small variant="secondary" onPress={() => setStep(2)} />
            <DevButton
              label="Confirm & Run Import"
              small
              loading={running}
              onPress={() => void handleConfirmImport()}
            />
          </View>
        </DevCard>
      ) : null}

      {step === 4 && activeJob ? (
        <DevCard>
          <Text style={styles.cardTitle}>4. Import Progress ({activeJob.status.toUpperCase()})</Text>
          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: `${pct}%` }]} />
          </View>
          <Text style={styles.summaryText}>
            Processed {activeJob.processed_rows} / {activeJob.total_rows} · Succeeded: {activeJob.success_rows} · Errors: {activeJob.error_rows}
          </Text>
          {activeJob.errors_csv_path ? (
            <Text style={styles.meta}>Error CSV stored at: {activeJob.errors_csv_path}</Text>
          ) : null}
          {Array.isArray(activeJob.summary?.credentials) &&
          (activeJob.summary.credentials as unknown[]).length > 0 ? (
            <Text style={styles.meta}>
              {(activeJob.summary.credentials as unknown[]).length} login(s) created or updated — set with the default/row password.
            </Text>
          ) : null}
          <DevButton label="Start Another Import" variant="secondary" onPress={() => setStep(1)} />
        </DevCard>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 14, paddingBottom: 32 },
  cardTitle: { fontSize: Typography.fontSize.md, fontWeight: '800', color: Palette.text, marginBottom: 12 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 14 },
  tenantRow: { flexGrow: 0, marginBottom: 8 },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Palette.border,
    backgroundColor: Palette.background,
    marginRight: 6,
  },
  chipActive: { backgroundColor: Palette.primary, borderColor: Palette.primary },
  chipText: { fontSize: Typography.fontSize.xs, fontWeight: '700', color: Palette.text },
  chipTextActive: { color: Palette.onPrimary },
  mapRow: { marginBottom: 12 },
  mapTarget: { fontSize: Typography.fontSize.sm, fontWeight: '700', color: Palette.text, marginBottom: 6 },
  input: {
    height: 44,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: Radius.sm,
    paddingHorizontal: 12,
    backgroundColor: Palette.background,
    color: Palette.text,
    fontSize: Typography.fontSize.base,
    marginBottom: 8,
  },
  navBtns: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 12 },
  summaryText: { fontSize: Typography.fontSize.sm, fontWeight: '700', color: Palette.primary, marginBottom: 10 },
  previewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: Palette.divider,
  },
  previewNum: { fontSize: Typography.fontSize.xs, fontWeight: '700', color: Palette.textMuted },
  previewVal: { flex: 1, fontSize: Typography.fontSize.xs, color: Palette.text },
  progressTrack: {
    height: 10,
    backgroundColor: Palette.border,
    borderRadius: Radius.pill,
    overflow: 'hidden',
    marginBottom: 10,
  },
  progressFill: { height: '100%', backgroundColor: Palette.primary },
  meta: { fontSize: Typography.fontSize.xs, color: Palette.textMuted, marginBottom: 10 },
});
