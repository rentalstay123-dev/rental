import React, { useCallback, useEffect, useState } from 'react';
import { FlatList, StyleSheet, Text, TextInput, View } from 'react-native';
import { Palette, Radius, Typography } from '../../constants/theme';
import {
  fetchTenantOwnerWorkspaces,
  updateOwnerWorkspaceColumn,
} from '../../services/devPortalService';
import type { StaffMember, TransactionItem, NotificationItem } from '../../types/appData';
import type { OwnerWorkspaceRow } from '../../services/supabaseService';
import { formatRupeeAmount, formatShortDate, toIsoDate } from '../../utils/finance';
import { useDevPortal } from './DevPortalContext';
import DevCredentialsModal from './DevCredentialsModal';
import { DevStaffFormBody } from './DevStaffForm';
import { DevBadge, DevButton, DevCard, DevFormModal, DevPageHeader, DevSkeletonList, DevToastBanner, plural } from './DevUiPrimitives';

function buildSalaryArtifacts(member: StaffMember, dateStr: string) {
  const now = Date.now();
  const tx: TransactionItem = {
    id: `tx-staff-${now}`,
    kind: 'expense',
    title: `Staff Salary (${member.name})`,
    subtitle: `${member.role} · ${member.shift}`,
    amount: formatRupeeAmount(member.numericSalary),
    numericAmount: member.numericSalary,
    date: dateStr,
    dateIso: toIsoDate(new Date(now)),
    createdAt: now,
  };
  const notice: NotificationItem = {
    id: `sys-staff-${now}`,
    type: 'system',
    title: `Salary Paid · ${member.name}`,
    senderName: 'Payroll',
    tag: 'Payroll',
    message: `Paid ${formatRupeeAmount(member.numericSalary)} to ${member.name} (${member.role}).`,
    time: 'Just now',
    createdAt: now,
    isRead: false,
  };
  return { tx, notice };
}

export default function DevStaffList({ embedded = false }: { embedded?: boolean }) {
  const { activeTenant, session, navigate, goBack, canWriteOps, isPlatformAdmin } = useDevPortal();
  const [ownerWs, setOwnerWs] = useState<OwnerWorkspaceRow | null>(null);
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [formTarget, setFormTarget] = useState<{ member?: StaffMember } | null>(null);
  const [credTarget, setCredTarget] = useState<StaffMember | null>(null);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  const tenantId = activeTenant?.id ?? session.tenantId;

  const loadStaff = useCallback(async () => {
    setLoading(true);
    try {
      const wss = await fetchTenantOwnerWorkspaces(tenantId);
      const ws = wss[0] ?? null;
      setOwnerWs(ws);
      setStaff(Array.isArray(ws?.staff) ? ws.staff : []);
    } catch (err) {
      setToast({ msg: err instanceof Error ? err.message : 'Failed to load staff', type: 'error' });
    } finally {
      setLoading(false);
    }
  }, [tenantId]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadStaff();
    }, 0);
    return () => clearTimeout(t);
  }, [loadStaff]);

  const handlePaySalary = async (member: StaffMember) => {
    if (!ownerWs) return;
    try {
      const dateStr = formatShortDate(new Date());
      const updatedStaff = staff.map((s) =>
        s.id === member.id ? { ...s, lastPaidDate: dateStr } : s
      );
      const { tx, notice } = buildSalaryArtifacts(member, dateStr);
      const nextTx = [tx, ...(ownerWs.transactions || [])];
      const nextNotices = [notice, ...(ownerWs.notifications || [])];

      await updateOwnerWorkspaceColumn({
        ownerUserId: ownerWs.user_id,
        tenantId: tenantId ?? null,
        column: 'staff',
        value: updatedStaff,
        actor: { uid: session.uid, role: session.role },
        action: 'pay_staff_salary',
      });
      await updateOwnerWorkspaceColumn({
        ownerUserId: ownerWs.user_id,
        tenantId: tenantId ?? null,
        column: 'transactions',
        value: nextTx,
        actor: { uid: session.uid, role: session.role },
        action: 'record_salary_tx',
      });
      await updateOwnerWorkspaceColumn({
        ownerUserId: ownerWs.user_id,
        tenantId: tenantId ?? null,
        column: 'notifications',
        value: nextNotices,
        actor: { uid: session.uid, role: session.role },
        action: 'record_salary_notice',
      });

      setToast({ msg: `Paid salary to ${member.name} & created tx + notice.`, type: 'success' });
      await loadStaff();
    } catch (err) {
      setToast({ msg: err instanceof Error ? err.message : 'Pay salary failed', type: 'error' });
    }
  };

  const filtered = staff.filter((s) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return s.name.toLowerCase().includes(q) || s.role.toLowerCase().includes(q);
  });

  const headerActions = canWriteOps ? (
    <View style={styles.headActions}>
      <DevButton
        label="Import"
        icon="upload"
        small
        variant="secondary"
        onPress={() => navigate('ImportWizard', { entityType: 'staff' })}
      />
      <DevButton label="Add" icon="plus" small onPress={() => setFormTarget({})} />
    </View>
  ) : null;

  return (
    <View style={styles.container}>
      {!embedded ? (
        <DevPageHeader
          title="Staff Directory"
          subtitle={plural(filtered.length, 'staff member')}
          onBack={goBack}
          rightAction={headerActions}
        />
      ) : (
        <View style={styles.embeddedBar}>
          <Text style={styles.embeddedTitle}>{plural(filtered.length, 'staff member')}</Text>
          {headerActions}
        </View>
      )}

      <DevToastBanner message={toast?.msg ?? null} type={toast?.type} onDismiss={() => setToast(null)} />

      <TextInput
        style={styles.searchInput}
        placeholder="Search staff by name or role..."
        placeholderTextColor={Palette.textMuted}
        value={search}
        onChangeText={setSearch}
      />

      {loading ? (
        <DevSkeletonList count={4} />
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => (
            <DevCard>
              <View style={styles.rowTop}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.name}>{item.name}</Text>
                  <Text style={styles.meta}>
                    {item.role} · {item.shift} · {item.salary}
                  </Text>
                  <Text style={styles.meta}>
                    Last Paid: {item.lastPaidDate || 'Never'} · Phone: {item.phone || 'N/A'}
                  </Text>
                </View>
                <DevBadge label={item.status} tone={item.status === 'Active' ? 'success' : 'warn'} />
              </View>
              {canWriteOps ? (
                <View style={styles.actions}>
                  <DevButton
                    label="Edit"
                    small
                    variant="secondary"
                    onPress={() => setFormTarget({ member: item })}
                  />
                  <DevButton
                    label="Pay Salary"
                    small
                    icon="dollar-sign"
                    onPress={() => void handlePaySalary(item)}
                  />
                  <DevButton
                    label="Login"
                    small
                    variant="secondary"
                    icon="key"
                    onPress={() => setCredTarget(item)}
                  />
                </View>
              ) : null}
            </DevCard>
          )}
          ListEmptyComponent={<Text style={styles.empty}>No staff records found.</Text>}
        />
      )}

      <DevFormModal
        visible={formTarget !== null}
        title={formTarget?.member ? 'Edit Staff' : 'Add Staff'}
        onClose={() => setFormTarget(null)}
      >
        <DevStaffFormBody
          key={formTarget?.member?.id ?? 'new-staff'}
          existing={formTarget?.member}
          ownerUserId={ownerWs?.user_id}
          staff={staff}
          onSaved={() => {
            setFormTarget(null);
            void loadStaff();
          }}
        />
      </DevFormModal>

      <DevCredentialsModal
        key={credTarget?.id ?? 'none'}
        visible={credTarget !== null}
        onClose={() => setCredTarget(null)}
        tenantId={tenantId}
        defaultName={credTarget?.name || ''}
        defaultRole="tenant_operator"
        allowedRoles={
          isPlatformAdmin ? undefined : ['tenant_operator', 'customer', 'support', 'billing']
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 14 },
  headActions: { flexDirection: 'row', gap: 6 },
  embeddedBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
    gap: 8,
  },
  embeddedTitle: { fontSize: Typography.fontSize.md, fontWeight: '800', color: Palette.text },
  searchInput: {
    height: 44,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: Radius.sm,
    paddingHorizontal: 12,
    backgroundColor: Palette.surface,
    color: Palette.text,
    marginBottom: 10,
  },
  rowTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 },
  name: { fontSize: Typography.fontSize.md, fontWeight: '800', color: Palette.text },
  meta: { fontSize: Typography.fontSize.xs, color: Palette.textMuted, marginTop: 2 },
  actions: { flexDirection: 'row', gap: 8, marginTop: 10 },
  empty: { textAlign: 'center', color: Palette.textMuted, marginTop: 30 },
});
