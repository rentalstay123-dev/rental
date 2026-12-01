import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Palette, Radius, Typography } from '../../constants/theme';
import {
  fetchTenantOwnerWorkspaces,
  updateOwnerWorkspaceColumn,
} from '../../services/devPortalService';
import type { StaffMember, StaffShift, StaffStatus } from '../../types/appData';
import { formatRupeeAmount, formatShortDate, parseRupeeAmount } from '../../utils/finance';
import { useDevPortal } from './DevPortalContext';
import { DevButton, DevCard, DevPageHeader, DevToastBanner } from './DevUiPrimitives';

export default function DevStaffForm() {
  const { activeTenant, session, navParams, goBack } = useDevPortal();
  const existing = navParams.member as StaffMember | undefined;
  const passedList = navParams.staff as StaffMember[] | undefined;
  const passedOwnerId = navParams.ownerUserId as string | undefined;

  const [name, setName] = useState(existing?.name ?? '');
  const [role, setRole] = useState(existing?.role ?? 'Caretaker');
  const [phone, setPhone] = useState(existing?.phone ?? '');
  const [salary, setSalary] = useState(existing ? String(existing.numericSalary) : '12000');
  const [shift, setShift] = useState<StaffShift>(existing?.shift ?? 'Full Day');
  const [status, setStatus] = useState<StaffStatus>(existing?.status ?? 'Active');
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ msg: string; type: 'error' | 'success' } | null>(null);

  const tenantId = activeTenant?.id ?? session.tenantId;

  const handleSave = async () => {
    if (!name.trim()) {
      setToast({ msg: 'Staff name is required.', type: 'error' });
      return;
    }
    setSaving(true);
    try {
      let targetOwnerId = passedOwnerId;
      let currentStaff = passedList ?? [];
      if (!targetOwnerId) {
        const wss = await fetchTenantOwnerWorkspaces(tenantId);
        if (!wss[0]) throw new Error('No owner workspace found for tenant');
        targetOwnerId = wss[0].user_id;
        currentStaff = wss[0].staff || [];
      }

      const numSalary = parseRupeeAmount(salary);
      const nextMember: StaffMember = {
        id: existing?.id ?? `staff-${Date.now()}`,
        name: name.trim(),
        role: role.trim() || 'Staff',
        phone: phone.trim(),
        salary: formatRupeeAmount(numSalary),
        numericSalary: numSalary,
        shift,
        status,
        joinedDate: existing?.joinedDate ?? formatShortDate(new Date()),
        lastPaidDate: existing?.lastPaidDate,
      };

      const nextList = existing
        ? currentStaff.map((s) => (s.id === existing.id ? nextMember : s))
        : [...currentStaff, nextMember];

      await updateOwnerWorkspaceColumn({
        ownerUserId: targetOwnerId,
        tenantId: tenantId ?? null,
        column: 'staff',
        value: nextList,
        actor: { uid: session.uid, role: session.role },
        action: existing ? 'update_staff' : 'create_staff',
      });
      goBack();
    } catch (err) {
      setToast({ msg: err instanceof Error ? err.message : 'Save failed', type: 'error' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.content}>
      <DevPageHeader
        title={existing ? 'Edit Staff' : 'Add Staff'}
        subtitle="Maps to workspaces.staff"
        onBack={goBack}
      />
      <DevToastBanner message={toast?.msg ?? null} type={toast?.type} onDismiss={() => setToast(null)} />
      <DevCard>
        <Text style={styles.label}>Name *</Text>
        <TextInput style={styles.input} value={name} onChangeText={setName} placeholder="Staff full name" placeholderTextColor={Palette.textMuted} />
        <Text style={styles.label}>Role</Text>
        <TextInput style={styles.input} value={role} onChangeText={setRole} placeholder="Security Guard / Caretaker" placeholderTextColor={Palette.textMuted} />
        <Text style={styles.label}>Phone</Text>
        <TextInput style={styles.input} value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="+91 ..." placeholderTextColor={Palette.textMuted} />
        <Text style={styles.label}>Monthly Salary (₹)</Text>
        <TextInput style={styles.input} value={salary} onChangeText={setSalary} keyboardType="numeric" />

        <Text style={styles.label}>Shift</Text>
        <View style={styles.pillRow}>
          {(['Full Day', 'Morning', 'Night', 'On Call'] as const).map((sh) => (
            <TouchableOpacity
              key={sh}
              style={[styles.pill, shift === sh && styles.pillActive]}
              onPress={() => setShift(sh)}
            >
              <Text style={[styles.pillText, shift === sh && styles.pillTextActive]}>{sh}</Text>
            </TouchableOpacity>
          ))}
        </View>

        <Text style={styles.label}>Status</Text>
        <View style={styles.pillRow}>
          {(['Active', 'On Leave'] as const).map((st) => (
            <TouchableOpacity
              key={st}
              style={[styles.pill, status === st && styles.pillActive]}
              onPress={() => setStatus(st)}
            >
              <Text style={[styles.pillText, status === st && styles.pillTextActive]}>{st}</Text>
            </TouchableOpacity>
          ))}
        </View>

        <DevButton label="Save Staff Member" icon="save" loading={saving} onPress={() => void handleSave()} />
      </DevCard>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 14, paddingBottom: 32 },
  label: { fontSize: Typography.fontSize.sm, fontWeight: '600', color: Palette.text, marginBottom: 6 },
  input: {
    height: 44,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: Radius.sm,
    paddingHorizontal: 12,
    backgroundColor: Palette.background,
    color: Palette.text,
    marginBottom: 12,
  },
  pillRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 14 },
  pill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Palette.border,
    backgroundColor: Palette.background,
  },
  pillActive: { backgroundColor: Palette.primary, borderColor: Palette.primary },
  pillText: { fontSize: Typography.fontSize.xs, fontWeight: '700', color: Palette.text },
  pillTextActive: { color: Palette.onPrimary },
});
