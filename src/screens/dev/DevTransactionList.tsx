import React, { useCallback, useEffect, useMemo, useState } from 'react';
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
import {
  fetchTenantOwnerWorkspaces,
  updateTenantConfig,
} from '../../services/devPortalService';
import type { OwnerWorkspaceRow } from '../../services/supabaseService';
import type { TransactionItem } from '../../types/appData';
import { serializeCsv } from '../../utils/importExport';
import { useDevPortal } from './DevPortalContext';
import { DevBadge, DevButton, DevCard, DevPageHeader, DevSkeletonList, DevToastBanner, DevTypedConfirmModal, plural } from './DevUiPrimitives';

export default function DevTransactionList({ embedded = false }: { embedded?: boolean }) {
  const { activeTenant, setActiveTenant, session, navigate, goBack, canWriteOps } = useDevPortal();
  const [ownerWs, setOwnerWs] = useState<OwnerWorkspaceRow | null>(null);
  const [transactions, setTransactions] = useState<TransactionItem[]>([]);
  const [kindFilter, setKindFilter] = useState<'all' | 'income' | 'expense'>('all');
  const [search, setSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [archiveTarget, setArchiveTarget] = useState<TransactionItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  const tenantId = activeTenant?.id ?? session.tenantId;
  const archivedIds = useMemo(
    () => new Set(activeTenant?.config?.archivedTransactionIds ?? []),
    [activeTenant]
  );

  const loadTx = useCallback(async () => {
    setLoading(true);
    try {
      const wss = await fetchTenantOwnerWorkspaces(tenantId);
      const ws = wss[0] ?? null;
      setOwnerWs(ws);
      setTransactions(
        [...(ws?.transactions ?? [])].sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))
      );
    } catch (err) {
      setToast({ msg: err instanceof Error ? err.message : 'Failed to load transactions', type: 'error' });
    } finally {
      setLoading(false);
    }
  }, [tenantId]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadTx();
    }, 0);
    return () => clearTimeout(t);
  }, [loadTx]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return transactions
      .filter((t) => (showArchived ? true : !archivedIds.has(t.id)))
      .filter((t) => (kindFilter === 'all' ? true : t.kind === kindFilter))
      .filter((t) => (dateFrom.trim() ? t.dateIso >= dateFrom.trim() : true))
      .filter((t) =>
        q
          ? t.title.toLowerCase().includes(q) || t.subtitle.toLowerCase().includes(q)
          : true
      );
  }, [transactions, showArchived, archivedIds, kindFilter, dateFrom, search]);

  const handleArchiveTx = async (reason: string) => {
    if (!archiveTarget || !activeTenant) return;
    const target = archiveTarget;
    setArchiveTarget(null);
    try {
      const nextArchived = Array.from(new Set([...(activeTenant.config?.archivedTransactionIds ?? []), target.id]));
      const updated = await updateTenantConfig(
        activeTenant.id,
        { config: { ...(activeTenant.config ?? {}), archivedTransactionIds: nextArchived } },
        { uid: session.uid, role: session.role },
        `Soft-archived transaction ${target.id}: ${reason}`
      );
      setActiveTenant(updated);
      setToast({ msg: 'Transaction soft-archived (financial audit preserved).', type: 'success' });
    } catch (err) {
      setToast({ msg: err instanceof Error ? err.message : 'Archive failed', type: 'error' });
    }
  };

  const handleExportCsv = async () => {
    const csv = serializeCsv(
      filtered.map((t) => ({
        id: t.id,
        kind: t.kind,
        title: t.title,
        subtitle: t.subtitle,
        amount: t.numericAmount,
        dateIso: t.dateIso,
      }))
    );
    if (Platform.OS === 'web') {
      setToast({ msg: `Prepared CSV (${filtered.length} rows).`, type: 'success' });
      return;
    }
    await Share.share({ message: csv, title: 'transactions.csv' });
  };

  const headerActions = (
    <View style={{ flexDirection: 'row', gap: 6 }}>
      <DevButton label="CSV" small variant="secondary" icon="download" onPress={() => void handleExportCsv()} />
      {canWriteOps ? (
        <>
          <DevButton
            label="Import"
            small
            variant="secondary"
            icon="upload"
            onPress={() => navigate('ImportWizard', { entityType: 'transactions' })}
          />
          <DevButton
            label="Add"
            small
            icon="plus"
            onPress={() =>
              navigate('TransactionForm', { ownerUserId: ownerWs?.user_id, transactions })
            }
          />
        </>
      ) : null}
    </View>
  );

  return (
    <View style={styles.container}>
      {!embedded ? (
        <DevPageHeader
          title="Transactions"
          subtitle={`${filtered.length} records`}
          onBack={goBack}
          rightAction={headerActions}
        />
      ) : (
        <View style={styles.embeddedBar}>
          <Text style={styles.embeddedTitle}>{plural(filtered.length, 'transaction')}</Text>
          {headerActions}
        </View>
      )}

      <DevToastBanner message={toast?.msg ?? null} type={toast?.type} onDismiss={() => setToast(null)} />

      <View style={styles.filterInputs}>
        <TextInput
          style={[styles.input, { flex: 1 }]}
          placeholder="Search..."
          placeholderTextColor={Palette.textMuted}
          value={search}
          onChangeText={setSearch}
        />
        <TextInput
          style={[styles.input, { width: 150 }]}
          placeholder="From (2026-12)"
          placeholderTextColor={Palette.textMuted}
          value={dateFrom}
          onChangeText={setDateFrom}
        />
      </View>

      <View style={styles.chipRow}>
        {(['all', 'income', 'expense'] as const).map((k) => (
          <TouchableOpacity
            key={k}
            style={[styles.chip, kindFilter === k && styles.chipActive]}
            onPress={() => setKindFilter(k)}
          >
            <Text style={[styles.chipText, kindFilter === k && styles.chipTextActive]}>
              {k === 'all' ? 'All' : k === 'income' ? 'Income' : 'Expenses'}
            </Text>
          </TouchableOpacity>
        ))}
        <TouchableOpacity
          style={[styles.chip, showArchived && styles.chipActive]}
          onPress={() => setShowArchived((v) => !v)}
        >
          <Text style={[styles.chipText, showArchived && styles.chipTextActive]}>
            {showArchived ? 'Hide Archived' : 'Show Archived'}
          </Text>
        </TouchableOpacity>
      </View>

      {loading ? (
        <DevSkeletonList count={5} />
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => {
            const isArchived = archivedIds.has(item.id);
            return (
              <DevCard>
                <View style={styles.rowTop}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.title}>{item.title}</Text>
                    <Text style={styles.meta}>
                      {item.subtitle} · {item.dateIso}
                    </Text>
                  </View>
                  <View style={{ alignItems: 'flex-end', gap: 4 }}>
                    <Text
                      style={[
                        styles.amount,
                        {
                          color:
                            item.kind === 'income'
                              ? Palette.status.active.text
                              : Palette.status.overdue.text,
                        },
                      ]}
                    >
                      {item.kind === 'income' ? '+' : '-'}
                      {item.amount}
                    </Text>
                    {isArchived ? <DevBadge label="Archived" tone="warn" /> : null}
                  </View>
                </View>
                {canWriteOps && !isArchived ? (
                  <View style={styles.actions}>
                    <DevButton
                      label="Edit"
                      small
                      variant="secondary"
                      onPress={() =>
                        navigate('TransactionForm', {
                          tx: item,
                          ownerUserId: ownerWs?.user_id,
                          transactions,
                        })
                      }
                    />
                    {activeTenant ? (
                      <DevButton
                        label="Archive"
                        small
                        variant="danger"
                        onPress={() => setArchiveTarget(item)}
                      />
                    ) : null}
                  </View>
                ) : null}
              </DevCard>
            );
          }}
          ListEmptyComponent={<Text style={styles.empty}>No transactions found.</Text>}
        />
      )}

      <DevTypedConfirmModal
        visible={archiveTarget !== null}
        title="Archive Financial Transaction"
        description="Financial entries are never hard-deleted. Archiving hides this transaction from active views while preserving the ledger and audit trail."
        confirmKeyword="ARCHIVE"
        onCancel={() => setArchiveTarget(null)}
        onConfirm={(reason) => void handleArchiveTx(reason)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 14 },
  embeddedBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
    gap: 8,
  },
  embeddedTitle: { fontSize: Typography.fontSize.md, fontWeight: '800', color: Palette.text },
  filterInputs: { flexDirection: 'row', gap: 8, marginBottom: 8 },
  input: {
    height: 42,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: Radius.sm,
    paddingHorizontal: 10,
    backgroundColor: Palette.surface,
    color: Palette.text,
  },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 10 },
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
  rowTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  title: { fontSize: Typography.fontSize.md, fontWeight: '700', color: Palette.text },
  meta: { fontSize: Typography.fontSize.xs, color: Palette.textMuted, marginTop: 2 },
  amount: { fontSize: Typography.fontSize.md, fontWeight: '800' },
  actions: { flexDirection: 'row', gap: 8, marginTop: 10 },
  empty: { textAlign: 'center', color: Palette.textMuted, marginTop: 30 },
});
