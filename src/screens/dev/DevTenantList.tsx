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
  type CredentialsResult,
} from '../../services/devPortalService';
import type { Tenant } from '../../types/devPortal';
import { useDevPortal } from './DevPortalContext';
import DevCredentialsModal from './DevCredentialsModal';
import { DevCreateTenantBody } from './DevCreateTenant';
import {
  DevBadge,
  DevButton,
  DevCard,
  DevFormModal,
  DevPageHeader,
  DevSkeletonList,
  DevToastBanner,
  DevTypedConfirmModal,
  plural,
} from './DevUiPrimitives';

export default function DevTenantList() {
  const { setActiveTenant, navigate, goBack, isPlatformAdmin } = useDevPortal();
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [countsByTenant, setCountsByTenant] = useState<Record<string, { users: number; rooms: number }>>({});
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [selectMode, setSelectMode] = useState(false);
  const [pendingBulkAction, setPendingBulkAction] = useState<'active' | 'suspended' | 'archived' | null>(null);
  const [createModal, setCreateModal] = useState(false);
  const [ownerCreds, setOwnerCreds] = useState<CredentialsResult | null>(null);
  const [pendingTenantId, setPendingTenantId] = useState<string | null>(null);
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
        msg: err instanceof Error ? err.message : 'Failed to load properties',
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
      .filter((t) =>
        statusFilter === 'all'
          ? true
          : statusFilter === 'active'
          ? t.status === 'active'
          : t.status !== 'active'
      )
      .filter((t) =>
        q ? t.name.toLowerCase().includes(q) || t.slug.toLowerCase().includes(q) : true
      )
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  }, [tenants, statusFilter, search]);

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
      setToast({ msg: `Updated ${ids.length} propert${ids.length === 1 ? 'y' : 'ies'} to ${targetAction}.`, type: 'success' });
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
        title="Properties"
        subtitle={`${filtered.length} properties`}
        onBack={goBack}
        rightAction={
          isPlatformAdmin ? (
            <DevButton
              label="Create"
              icon="plus"
              small
              onPress={() => setCreateModal(true)}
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
        placeholder="Search properties..."
        placeholderTextColor={Palette.textMuted}
        value={search}
        onChangeText={setSearch}
      />

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filterRow}>
        {(['all', 'active', 'inactive'] as const).map((s) => (
          <TouchableOpacity
            key={s}
            style={[styles.chip, statusFilter === s && styles.chipActive]}
            onPress={() => setStatusFilter(s)}
          >
            <Text style={[styles.chipText, statusFilter === s && styles.chipTextActive]}>
              {s === 'all' ? 'All' : s === 'active' ? 'Active' : 'Inactive'}
            </Text>
          </TouchableOpacity>
        ))}
        {isPlatformAdmin ? (
          <TouchableOpacity
            style={[styles.chip, selectMode && styles.chipActive]}
            onPress={() => {
              setSelectMode((v) => !v);
              setSelectedIds(new Set());
            }}
          >
            <Text style={[styles.chipText, selectMode && styles.chipTextActive]}>
              {selectMode ? 'Done selecting' : 'Select several'}
            </Text>
          </TouchableOpacity>
        ) : null}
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
                <TouchableOpacity
                  style={styles.rowTop}
                  activeOpacity={0.75}
                  onPress={() => {
                    if (selectMode) {
                      toggleSelect(item.id);
                      return;
                    }
                    setActiveTenant(item);
                    navigate('TenantDetail', { tenantId: item.id });
                  }}
                >
                  {isPlatformAdmin && selectMode ? (
                    <TouchableOpacity onPress={() => toggleSelect(item.id)} style={styles.checkbox}>
                      <Feather
                        name={isSelected ? 'check-square' : 'square'}
                        size={18}
                        color={isSelected ? Palette.primary : Palette.textMuted}
                      />
                    </TouchableOpacity>
                  ) : null}
                  <View style={styles.avatar}>
                    <Feather name="home" size={16} color={Palette.primary} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.name}>{item.name}</Text>
                    <Text style={styles.slug}>
                      {plural(counts.rooms, 'room')} · {plural(counts.users, 'user')}
                    </Text>
                  </View>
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
                  {!selectMode ? (
                    <Feather name="chevron-right" size={18} color={Palette.textMuted} />
                  ) : null}
                </TouchableOpacity>
              </DevCard>
            );
          }}
          ListEmptyComponent={<Text style={styles.empty}>No properties match your filters.</Text>}
        />
      )}

      <DevTypedConfirmModal
        visible={pendingBulkAction !== null}
        title={`Bulk ${pendingBulkAction ?? ''} properties`}
        description={`This will update ${selectedIds.size} selected propert${selectedIds.size === 1 ? 'y' : 'ies'} to "${pendingBulkAction}" and write an audit log entry.`}
        confirmKeyword="CONFIRM"
        onCancel={() => setPendingBulkAction(null)}
        onConfirm={(reason) => void handleBulkConfirm(reason)}
      />

      <DevFormModal
        visible={createModal}
        title="Create Property"
        onClose={() => setCreateModal(false)}
      >
        <DevCreateTenantBody
          onCreated={(t, owner) => {
            setCreateModal(false);
            setToast({ msg: `Provisioned ${t.name} & owner workspace.`, type: 'success' });
            void loadData();
            if (owner) {
              setOwnerCreds({
                ok: true,
                userId: owner.userId,
                email: owner.email,
                role: owner.role,
                created: owner.created,
                tempPassword: owner.tempPassword,
              });
              setPendingTenantId(t.id);
            } else {
              navigate('TenantDetail', { tenantId: t.id });
            }
          }}
        />
      </DevFormModal>

      <DevCredentialsModal
        key={ownerCreds ? ownerCreds.email : 'none'}
        visible={ownerCreds !== null}
        title="Owner Login Credentials"
        tenantId={pendingTenantId}
        initialResult={ownerCreds}
        onClose={() => {
          const tid = pendingTenantId;
          setOwnerCreds(null);
          setPendingTenantId(null);
          if (tid) navigate('TenantDetail', { tenantId: tid });
        }}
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
  avatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: Palette.iconBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  name: { fontSize: Typography.fontSize.md, fontWeight: '800', color: Palette.text },
  slug: { fontSize: Typography.fontSize.sm, color: Palette.textMuted, marginTop: 2 },
  date: { fontSize: Typography.fontSize.xs, color: Palette.textMuted, marginTop: 2 },
  empty: { textAlign: 'center', color: Palette.textMuted, marginTop: 32 },
});
