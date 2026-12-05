import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  FlatList,
  Modal,
  Platform,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Palette, Radius, Typography } from '../../constants/theme';
import {
  fetchTenantCustomerWorkspaces,
  fetchTenantOwnerWorkspaces,
  listUserRoles,
  updateOwnerWorkspaceColumn,
  upsertCustomerWorkspaceRecord,
} from '../../services/devPortalService';
import type { OwnerWorkspaceRow } from '../../services/supabaseService';
import { serializeCsv } from '../../utils/importExport';
import { useDevPortal } from './DevPortalContext';
import { KeyboardModalOverlay } from '../../components/KeyboardAwareShell';
import {
  DevButton,
  DevCard,
  DevPageHeader,
  DevSkeletonList,
  DevToastBanner,
  DevTypedConfirmModal,
} from './DevUiPrimitives';

type BrowserSource =
  | 'workspaces'
  | 'customer_workspaces'
  | 'user_roles'
  | 'rooms'
  | 'staff'
  | 'transactions'
  | 'notifications';

interface GridRow {
  rowKey: string;
  ownerUserId?: string;
  label: string;
  json: Record<string, unknown>;
}

const PAGE_SIZE = 50;

export default function DevDataBrowser({ embedded = false }: { embedded?: boolean }) {
  const { activeTenant, session, goBack, canWriteOps } = useDevPortal();
  const [source, setSource] = useState<BrowserSource>('workspaces');
  const [rows, setRows] = useState<GridRow[]>([]);
  const [ownerWorkspaces, setOwnerWorkspaces] = useState<OwnerWorkspaceRow[]>([]);
  const [search, setSearch] = useState('');
  const [sortAsc, setSortAsc] = useState(true);
  const [page, setPage] = useState(0);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [editingRow, setEditingRow] = useState<GridRow | null>(null);
  const [editJsonText, setEditJsonText] = useState('');
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  const tenantId = activeTenant?.id ?? session.tenantId;

  const loadSource = useCallback(async () => {
    setLoading(true);
    setSelectedKeys(new Set());
    setPage(0);
    try {
      if (source === 'user_roles') {
        const roles = await listUserRoles(tenantId);
        setRows(
          roles.map((r) => ({
            rowKey: r.user_id,
            label: `${r.user_id} (${r.role})`,
            json: r as unknown as Record<string, unknown>,
          }))
        );
      } else if (source === 'customer_workspaces') {
        const cws = await fetchTenantCustomerWorkspaces(tenantId);
        setRows(
          cws.map((cw) => ({
            rowKey: cw.user_id,
            label: cw.workspace_data?.profile?.fullName || cw.user_id,
            json: cw as unknown as Record<string, unknown>,
          }))
        );
      } else {
        const wss = await fetchTenantOwnerWorkspaces(tenantId);
        setOwnerWorkspaces(wss);
        if (source === 'workspaces') {
          setRows(
            wss.map((w) => ({
              rowKey: w.user_id,
              ownerUserId: w.user_id,
              label: w.profile?.propertyName || w.user_id,
              json: w as unknown as Record<string, unknown>,
            }))
          );
        } else {
          const collected: GridRow[] = [];
          for (const ws of wss) {
            const arr = (ws[source] as unknown[]) ?? [];
            arr.forEach((item, idx) => {
              const obj = item as Record<string, unknown>;
              collected.push({
                rowKey: `${ws.user_id}::${String(obj.id ?? idx)}`,
                ownerUserId: ws.user_id,
                label: String(obj.roomNumber ?? obj.name ?? obj.title ?? obj.id ?? idx),
                json: obj,
              });
            });
          }
          setRows(collected);
        }
      }
    } catch (err) {
      setToast({ msg: err instanceof Error ? err.message : 'Failed to load table', type: 'error' });
    } finally {
      setLoading(false);
    }
  }, [source, tenantId]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadSource();
    }, 0);
    return () => clearTimeout(t);
  }, [loadSource]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = q
      ? rows.filter(
          (r) =>
            r.label.toLowerCase().includes(q) ||
            JSON.stringify(r.json).toLowerCase().includes(q)
        )
      : rows;
    return [...list].sort((a, b) =>
      sortAsc ? a.label.localeCompare(b.label) : b.label.localeCompare(a.label)
    );
  }, [rows, search, sortAsc]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const paged = filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);

  const handleSaveInline = async () => {
    if (!editingRow) return;
    try {
      const parsed = JSON.parse(editJsonText) as Record<string, unknown>;
      if (source === 'customer_workspaces') {
        const wsData = parsed.workspace_data as Parameters<typeof upsertCustomerWorkspaceRecord>[0]['workspaceData'];
        await upsertCustomerWorkspaceRecord({
          userId: editingRow.rowKey,
          tenantId: (parsed.tenant_id as string | null) ?? tenantId ?? null,
          workspaceData: wsData,
          actor: { uid: session.uid, role: session.role },
          action: 'data_browser_edit_customer',
        });
      } else if (source === 'rooms' || source === 'staff' || source === 'transactions' || source === 'notifications') {
        const ws = ownerWorkspaces.find((w) => w.user_id === editingRow.ownerUserId);
        if (!ws) throw new Error('Parent owner workspace not found');
        const currentArr = ((ws[source] as unknown) as Record<string, unknown>[]) ?? [];
        const nextArr = currentArr.map((item) =>
          String(item.id) === String(editingRow.json.id) ? parsed : item
        );
        await updateOwnerWorkspaceColumn({
          ownerUserId: ws.user_id,
          tenantId: tenantId ?? null,
          column: source,
          value: nextArr,
          actor: { uid: session.uid, role: session.role },
          action: `data_browser_edit_${source}`,
        });
      } else {
        throw new Error('Inline editing for user_roles/root workspaces requires DevConfigEditor.');
      }
      setEditingRow(null);
      setToast({ msg: 'Row updated & audited.', type: 'success' });
      await loadSource();
    } catch (err) {
      setToast({ msg: err instanceof Error ? err.message : 'Invalid JSON or save error', type: 'error' });
    }
  };

  const handleBulkDelete = async (reason: string) => {
    setConfirmDeleteOpen(false);
    if (source === 'transactions') {
      setToast({
        msg: 'Financial transactions cannot be hard-deleted. Use Archive in Transaction List.',
        type: 'error',
      });
      return;
    }
    if (source !== 'rooms' && source !== 'staff' && source !== 'notifications') {
      setToast({ msg: 'Bulk delete is restricted to rooms, staff, and notifications arrays.', type: 'error' });
      return;
    }
    try {
      for (const ws of ownerWorkspaces) {
        const arr = ((ws[source] as unknown) as Record<string, unknown>[]) ?? [];
        const nextArr = arr.filter(
          (item, idx) => !selectedKeys.has(`${ws.user_id}::${String(item.id ?? idx)}`)
        );
        if (nextArr.length !== arr.length) {
          await updateOwnerWorkspaceColumn({
            ownerUserId: ws.user_id,
            tenantId: tenantId ?? null,
            column: source,
            value: nextArr,
            actor: { uid: session.uid, role: session.role },
            action: `bulk_delete_${source}`,
            reason,
          });
        }
      }
      setToast({ msg: `Deleted ${selectedKeys.size} item(s).`, type: 'success' });
      await loadSource();
    } catch (err) {
      setToast({ msg: err instanceof Error ? err.message : 'Bulk delete failed', type: 'error' });
    }
  };

  const handleExportCsv = async () => {
    const csv = serializeCsv(filtered.map((r) => r.json));
    if (Platform.OS === 'web') {
      setToast({ msg: `CSV ready (${filtered.length} rows).`, type: 'success' });
      return;
    }
    await Share.share({ message: csv, title: `${source}.csv` });
  };

  return (
    <View style={styles.container}>
      {!embedded ? (
        <DevPageHeader
          title="Data Browser"
          subtitle={`${filtered.length} rows · Page ${page + 1}/${totalPages}`}
          onBack={goBack}
          rightAction={<DevButton label="CSV" small icon="download" onPress={() => void handleExportCsv()} />}
        />
      ) : null}

      <DevToastBanner message={toast?.msg ?? null} type={toast?.type} onDismiss={() => setToast(null)} />

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.sourceTabs}>
        {(
          ['workspaces', 'customer_workspaces', 'user_roles', 'rooms', 'staff', 'transactions', 'notifications'] as BrowserSource[]
        ).map((src) => (
          <TouchableOpacity
            key={src}
            style={[styles.chip, source === src && styles.chipActive]}
            onPress={() => setSource(src)}
          >
            <Text style={[styles.chipText, source === src && styles.chipTextActive]}>{src}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      <View style={styles.searchRow}>
        <TextInput
          style={[styles.searchInput, { flex: 1, marginBottom: 0 }]}
          placeholder="Filter rows..."
          placeholderTextColor={Palette.textMuted}
          value={search}
          onChangeText={setSearch}
        />
        <DevButton
          label={sortAsc ? 'A-Z' : 'Z-A'}
          small
          variant="secondary"
          onPress={() => setSortAsc((v) => !v)}
        />
      </View>

      {canWriteOps && selectedKeys.size > 0 ? (
        <View style={styles.bulkBar}>
          <Text style={styles.bulkText}>{selectedKeys.size} selected</Text>
          <DevButton label="Bulk Delete" small variant="danger" onPress={() => setConfirmDeleteOpen(true)} />
        </View>
      ) : null}

      {loading ? (
        <DevSkeletonList count={5} />
      ) : (
        <FlatList
          data={paged}
          keyExtractor={(item) => item.rowKey}
          renderItem={({ item }) => {
            const selected = selectedKeys.has(item.rowKey);
            return (
              <DevCard>
                <View style={styles.rowHeader}>
                  {canWriteOps ? (
                    <TouchableOpacity
                      onPress={() =>
                        setSelectedKeys((prev) => {
                          const next = new Set(prev);
                          if (next.has(item.rowKey)) next.delete(item.rowKey);
                          else next.add(item.rowKey);
                          return next;
                        })
                      }
                    >
                      <Feather
                        name={selected ? 'check-square' : 'square'}
                        size={17}
                        color={selected ? Palette.primary : Palette.textMuted}
                      />
                    </TouchableOpacity>
                  ) : null}
                  <Text style={styles.rowTitle} numberOfLines={1}>{item.label}</Text>
                  {canWriteOps ? (
                    <DevButton
                      label="Edit"
                      small
                      variant="secondary"
                      onPress={() => {
                        setEditingRow(item);
                        setEditJsonText(JSON.stringify(item.json, null, 2));
                      }}
                    />
                  ) : null}
                </View>
                <Text style={styles.jsonPreview} numberOfLines={3}>
                  {JSON.stringify(item.json)}
                </Text>
              </DevCard>
            );
          }}
          ListFooterComponent={
            totalPages > 1 ? (
              <View style={styles.pageFooter}>
                <DevButton label="Prev" small variant="secondary" disabled={page === 0} onPress={() => setPage((p) => p - 1)} />
                <Text style={styles.pageLabel}>{page + 1} / {totalPages}</Text>
                <DevButton label="Next" small variant="secondary" disabled={page + 1 >= totalPages} onPress={() => setPage((p) => p + 1)} />
              </View>
            ) : undefined
          }
        />
      )}

      <Modal visible={editingRow !== null} transparent statusBarTranslucent animationType="slide">
        <KeyboardModalOverlay style={styles.modalBackdrop}>
          {(cardMaxHeightStyle) => (
            <View style={[styles.modalCard, cardMaxHeightStyle]}>
              <ScrollView
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                nestedScrollEnabled
              >
                <Text style={styles.modalTitle}>Inline JSON Edit: {editingRow?.label}</Text>
                <TextInput
                  style={styles.jsonEditor}
                  multiline
                  value={editJsonText}
                  onChangeText={setEditJsonText}
                />
                <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}>
                  <DevButton label="Cancel" variant="secondary" onPress={() => setEditingRow(null)} />
                  <DevButton label="Save Row" onPress={() => void handleSaveInline()} />
                </View>
              </ScrollView>
            </View>
          )}
        </KeyboardModalOverlay>
      </Modal>

      <DevTypedConfirmModal
        visible={confirmDeleteOpen}
        title="Confirm Bulk Delete"
        description={`Delete ${selectedKeys.size} selected item(s) from ${source}? This action is audited.`}
        confirmKeyword="DELETE"
        onCancel={() => setConfirmDeleteOpen(false)}
        onConfirm={(reason) => void handleBulkDelete(reason)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 14 },
  sourceTabs: { flexGrow: 0, marginBottom: 10 },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Palette.border,
    backgroundColor: Palette.surface,
    marginRight: 6,
  },
  chipActive: { backgroundColor: Palette.primary, borderColor: Palette.primary },
  chipText: { fontSize: Typography.fontSize.xs, fontWeight: '700', color: Palette.text },
  chipTextActive: { color: Palette.onPrimary },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 },
  searchInput: {
    height: 42,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: Radius.sm,
    paddingHorizontal: 10,
    backgroundColor: Palette.surface,
    color: Palette.text,
  },
  bulkBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: Palette.tint,
    borderRadius: Radius.sm,
    padding: 8,
    marginBottom: 10,
  },
  bulkText: { fontSize: Typography.fontSize.sm, fontWeight: '700', color: Palette.primary },
  rowHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
  rowTitle: { flex: 1, fontSize: Typography.fontSize.sm, fontWeight: '800', color: Palette.text },
  jsonPreview: { fontSize: Typography.fontSize.xs, color: Palette.textMuted, fontFamily: 'monospace' },
  pageFooter: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 14, paddingVertical: 12 },
  pageLabel: { fontSize: Typography.fontSize.sm, fontWeight: '700', color: Palette.text },
  modalBackdrop: { flex: 1, backgroundColor: Palette.backdrop, justifyContent: 'center', padding: 16 },
  modalCard: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.md,
    padding: 16,
    maxWidth: 480,
    width: '100%',
    alignSelf: 'center',
  },
  modalTitle: { fontSize: Typography.fontSize.md, fontWeight: '800', color: Palette.text, marginBottom: 10 },
  jsonEditor: {
    height: 240,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: Radius.sm,
    padding: 10,
    backgroundColor: Palette.background,
    color: Palette.text,
    fontSize: Typography.fontSize.xs,
    fontFamily: 'monospace',
    textAlignVertical: 'top',
    marginBottom: 12,
  },
});
