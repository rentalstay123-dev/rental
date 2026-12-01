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
import {
  DevBadge,
  DevButton,
  DevCard,
  DevPageHeader,
  DevSkeletonList,
  DevToastBanner,
} from './DevUiPrimitives';

export default function DevStaffList() {
  const { activeTenant, session, navigate, goBack, canWriteOps } = useDevPortal();
  const [ownerWs, setOwnerWs] = useState<OwnerWorkspaceRow | null>(null);
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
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
      const now = Date.now();
      const dateStr = formatShortDate(new Date());
      const updatedStaff = staff.map((s) =>
        s.id === member.id ? { ...s, lastPaidDate: dateStr } : s
      );
      const tx: TransactionItem = {
        id: `tx-staff-${now}`,
        kind: 'expense',
        title: `Staff Salary (${member.name})`,
        subtitle: `${member.role} · ${member.shift}`,
        amount: formatRupeeAmount(member.numericSalary),
        numericAmount: member.numericSalary,
        date: dateStr,
        dateIso: toIsoDate(new Date()),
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

  return (
    <View style={styles.container}>
      <DevPageHeader
        title="Staff Directory"
        subtitle={`${filtered.length} staff members`}
        onBack={goBack}
        rightAction={
          canWriteOps ? (
            <View style={{ flexDirection: 'row', gap: 6 }}>
              <DevButton
                label="Import"
                icon="upload"
                small
                variant="secondary"
                onPress={() => navigate('ImportWizard', { entityType: 'staff' })}
              />
              <DevButton
                label="Add"
                icon="plus"
                small
                onPress={() => navigate('StaffForm', { ownerUserId: ownerWs?.user_id, staff })}
              />
            </View>
          ) : null
        }
      />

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
                    onPress={() =>
                      navigate('StaffForm', {
                        member: item,
                        ownerUserId: ownerWs?.user_id,
                        staff,
                      })
                    }
                  />
                  <DevButton
                    label="Pay Salary"
                    small
                    icon="dollar-sign"
                    onPress={() => void handlePaySalary(item)}
                  />
                </View>
              ) : null}
            </DevCard>
          )}
          ListEmptyComponent={<Text style={styles.empty}>No staff records found.</Text>}
        />
      )}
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
    color: Palette.text,
    marginBottom: 10,
  },
  rowTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 },
  name: { fontSize: Typography.fontSize.md, fontWeight: '800', color: Palette.text },
  meta: { fontSize: Typography.fontSize.xs, color: Palette.textMuted, marginTop: 2 },
  actions: { flexDirection: 'row', gap: 8, marginTop: 10 },
  empty: { textAlign: 'center', color: Palette.textMuted, marginTop: 30 },
});
