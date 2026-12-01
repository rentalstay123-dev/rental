import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  FlatList,
  ScrollView,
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
  invokeDevAdmin,
  listTenants,
} from '../../services/devPortalService';
import type { Tenant } from '../../types/devPortal';
import { useDevPortal } from './DevPortalContext';
import {
  DevBadge,
  DevButton,
  DevCard,
  DevPageHeader,
  DevSkeletonList,
  DevToastBanner,
  DevTypedConfirmModal,
} from './DevUiPrimitives';

type SortKey = 'created' | 'name' | 'rooms';

export default function DevTenantList() {
  const { setActiveTenant, navigate, goBack, isPlatformAdmin } = useDevPortal();
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [countsByTenant, setCountsByTenant] = useState<Record<string, { users: number; rooms: number }>>({});
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'suspended' | 'archived'>('all');
  const [planFilter, setPlanFilter] = useState<'all' | 'starter' | 'growth' | 'pro' | 'enterprise'>('all');
  const [sortBy, setSortBy] = useState<SortKey>('created');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [pendingBulkAction, setPendingBulkAction] = useState<'active' | 'suspended' | 'archived' | null>(null);
  const [toast, setToast] = useState<{ msg: string; type: 'info' | 'success' | 'error' } | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [list, owners, customers] = await Promise.all([
        listTenants(),
        fetchTenantOwnerWorkspaces(null).catch(() => []),
        fetchTenantCustomerWorkspaces(null).catch(() => []),
      ]);
      setTenants(list);

      const map: Record<string, { users: number; rooms: number }> = {};
      for (const t of list) map[t.id] = { users: 0, rooms: 0 };
      for (const ws of owners as (typeof owners[number] & { tenant_id?: string | null })[]) {
        const tid = ws.tenant_id;
        if (tid && map[tid]) {
          map[tid].users += 1;
          map[tid].rooms += Array.isArray(ws.rooms) ? ws.rooms.length : 0;
        }
      }
      for (const cw of customers) {
        if (cw.tenant_id && map[cw.tenant_id]) {
          map[cw.tenant_id].users += 1;
        }
      }
      setCountsByTenant(map);
    } catch (err) {
      setToast({
        msg: err instanceof Error ? err.message : 'Failed to load tenants',
        type: 'error',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadData();
    }, 0);
    return () => clearTimeout(t);
  }, [loadData]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tenants
      .filter((t) => (statusFilter === 'all' ? true : t.status === statusFilter))
      .filter((t) => (planFilter === 'all' ? true : t.plan === planFilter))
      .filter((t) =>
        q ? t.name.toLowerCase().includes(q) || t.slug.toLowerCase().includes(q) : true
      )
      .sort((a, b) => {
        if (sortBy === 'name') return a.name.localeCompare(b.name);
        if (sortBy === 'rooms') {
          return (countsByTenant[b.id]?.rooms ?? 0) - (countsByTenant[a.id]?.rooms ?? 0);
        }
        return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      });
  }, [tenants, statusFilter, planFilter, search, sortBy, countsByTenant]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleBulkConfirm = async (reason: string) => {
    if (!pendingBulkAction || selectedIds.size === 0) return;
    const ids = Array.from(selectedIds);
    const targetAction = pendingBulkAction;
    setPendingBulkAction(null);
    try {
      await invokeDevAdmin('bulk_tenant_status', {
        tenantIds: ids,
        status: targetAction,
        reason,
      });
      setSelectedIds(new Set());
      setToast({ msg: `Updated ${ids.length} tenant(s) to ${targetAction}.`, type: 'success' });
      await loadData();
    } catch (err) {
      setToast({
        msg: err instanceof Error ? err.message : 'Bulk action failed',
        type: 'error',
      });
    }
  };

  return (
    <View style={styles.container}>
      <DevPageHeader
        title="Tenants"
        subtitle={`${filtered.length} properties`}
        onBack={goBack}
        rightAction={
          isPlatformAdmin ? (
            <DevButton
              label="Create"
              icon="plus"
              small
              onPress={() => navigate('CreateTenant')}
            />
          ) : null
        }
      />

      <DevToastBanner
        message={toast?.msg ?? null}
        type={toast?.type}
        onDismiss={() => setToast(null)}
      />

      <TextInput
        style={styles.searchInput}
        placeholder="Search by tenant name or slug..."
        placeholderTextColor={Palette.textMuted}
        value={search}
        onChangeText={setSearch}
      />

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filterRow}>
        {(['all', 'active', 'suspended', 'archived'] as const).map((s) => (
          <TouchableOpacity
            key={s}
            style={[styles.chip, statusFilter === s && styles.chipActive]}
            onPress={() => setStatusFilter(s)}
          >
            <Text style={[styles.chipText, statusFilter === s && styles.chipTextActive]}>
              {s.toUpperCase()}
            </Text>
          </TouchableOpacity>
        ))}
        {(['all', 'starter', 'growth', 'pro', 'enterprise'] as const).map((p) => (
          <TouchableOpacity
            key={`plan-${p}`}
            style={[styles.chip, planFilter === p && styles.chipActive]}
            onPress={() => setPlanFilter(p)}
          >
            <Text style={[styles.chipText, planFilter === p && styles.chipTextActive]}>
              {p === 'all' ? 'ALL PLANS' : p.toUpperCase()}
            </Text>
          </TouchableOpacity>
        ))}
        {(['created', 'name', 'rooms'] as const).map((sk) => (
          <TouchableOpacity
            key={`sort-${sk}`}
            style={[styles.chip, sortBy === sk && styles.chipActive]}
            onPress={() => setSortBy(sk)}
          >
            <Text style={[styles.chipText, sortBy === sk && styles.chipTextActive]}>
              Sort: {sk}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      {isPlatformAdmin && selectedIds.size > 0 ? (
        <View style={styles.bulkBar}>
          <Text style={styles.bulkCount}>{selectedIds.size} selected</Text>
          <View style={styles.bulkActions}>
            <DevButton label="Activate" small variant="secondary" onPress={() => setPendingBulkAction('active')} />
            <DevButton label="Suspend" small variant="danger" onPress={() => setPendingBulkAction('suspended')} />
            <DevButton label="Archive" small variant="danger" onPress={() => setPendingBulkAction('archived')} />
          </View>
        </View>
      ) : null}

      {loading ? (
        <DevSkeletonList count={5} />
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(item) => item.id}
          contentContainerStyle={{ paddingBottom: 30 }}
          renderItem={({ item }) => {
            const counts = countsByTenant[item.id] ?? { users: 0, rooms: 0 };
            const isSelected = selectedIds.has(item.id);
            return (
              <DevCard>
                <View style={styles.rowTop}>
                  {isPlatformAdmin ? (
                    <TouchableOpacity onPress={() => toggleSelect(item.id)} style={styles.checkbox}>
                      <Feather
                        name={isSelected ? 'check-square' : 'square'}
                        size={18}
                        color={isSelected ? Palette.primary : Palette.textMuted}
                      />
                    </TouchableOpacity>
                  ) : null}
                  <TouchableOpacity
                    style={{ flex: 1 }}
                    onPress={() => {
                      setActiveTenant(item);
                      navigate('TenantDetail', { tenantId: item.id });
                    }}
                  >
                    <Text style={styles.name}>{item.name}</Text>
                    <Text style={styles.slug}>
                      /{item.slug} · {item.plan.toUpperCase()} · {counts.users} users · {counts.rooms} rooms
                    </Text>
                    <Text style={styles.date}>
                      Created {new Date(item.created_at).toLocaleDateString()}
                    </Text>
                  </TouchableOpacity>
                  <DevBadge
                    label={item.status}
                    tone={
                      item.status === 'active'
                        ? 'success'
                        : item.status === 'suspended'
                        ? 'warn'
                        : 'danger'
                    }
                  />
                </View>
              </DevCard>
            );
          }}
          ListEmptyComponent={<Text style={styles.empty}>No tenants match your filters.</Text>}
        />
      )}

      <DevTypedConfirmModal
        visible={pendingBulkAction !== null}
        title={`Bulk ${pendingBulkAction ?? ''} tenants`}
        description={`This will update ${selectedIds.size} selected tenant(s) to "${pendingBulkAction}" and write an audit log entry.`}
        confirmKeyword="CONFIRM"
        onCancel={() => setPendingBulkAction(null)}
        onConfirm={(reason) => void handleBulkConfirm(reason)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 14 },
  searchInput: {
    height: 44,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: Radius.sm,
    paddingHorizontal: 12,
    backgroundColor: Palette.surface,
    fontSize: Typography.fontSize.base,
    color: Palette.text,
    marginBottom: 10,
  },
  filterRow: { flexGrow: 0, marginBottom: 12 },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Palette.border,
    backgroundColor: Palette.surface,
    marginRight: 8,
  },
  chipActive: {
    backgroundColor: Palette.primary,
    borderColor: Palette.primary,
  },
  chipText: { fontSize: Typography.fontSize.xs, fontWeight: '700', color: Palette.text },
  chipTextActive: { color: Palette.onPrimary },
  bulkBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Palette.tint,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: Radius.sm,
    padding: 10,
    marginBottom: 10,
  },
  bulkCount: { fontSize: Typography.fontSize.sm, fontWeight: '700', color: Palette.primary },
  bulkActions: { flexDirection: 'row', gap: 6 },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  checkbox: { padding: 4 },
  name: { fontSize: Typography.fontSize.md, fontWeight: '800', color: Palette.text },
  slug: { fontSize: Typography.fontSize.sm, color: Palette.textMuted, marginTop: 2 },
  date: { fontSize: Typography.fontSize.xs, color: Palette.textMuted, marginTop: 2 },
  empty: { textAlign: 'center', color: Palette.textMuted, marginTop: 32 },
});
