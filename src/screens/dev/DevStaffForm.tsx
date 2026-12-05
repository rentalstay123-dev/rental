import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Palette, Radius, Typography } from '../../constants/theme';
import {
  createCredentials,
  fetchTenantOwnerWorkspaces,
  updateOwnerWorkspaceColumn,
} from '../../services/devPortalService';
import type { StaffMember, StaffShift, StaffStatus } from '../../types/appData';
import { formatRupeeAmount, formatShortDate, parseRupeeAmount } from '../../utils/finance';
import { useDevPortal } from './DevPortalContext';
import { DevButton, DevCard, DevPageHeader, DevToastBanner } from './DevUiPrimitives';

export interface DevStaffFormBodyProps {
  existing?: StaffMember;
  ownerUserId?: string;
  staff?: StaffMember[];
  onSaved?: () => void;
}

export function DevStaffFormBody({ existing, ownerUserId, staff, onSaved }: DevStaffFormBodyProps) {
  const { activeTenant, session } = useDevPortal();

  const [name, setName] = useState(existing?.name ?? '');
  const [role, setRole] = useState(existing?.role ?? 'Caretaker');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [phone, setPhone] = useState(existing?.phone ?? '');
  const [salary, setSalary] = useState(existing ? String(existing.numericSalary) : '12000');
  const [shift, setShift] = useState<StaffShift>(existing?.shift ?? 'Full Day');
  const [status, setStatus] = useState<StaffStatus>(existing?.status ?? 'Active');
  const [joinedDate, setJoinedDate] = useState(
    existing?.joinedDate ?? formatShortDate(new Date())
  );
  const [notes, setNotes] = useState(existing?.notes ?? '');
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ msg: string; type: 'error' | 'success' } | null>(null);

  const tenantId = activeTenant?.id ?? session.tenantId;

  const handleSave = async () => {
    if (!name.trim()) {
      setToast({ msg: 'Staff name is required.', type: 'error' });
      return;
    }
    const cleanEmail = email.trim().toLowerCase();
    const cleanPassword = password.trim();
    if (!existing) {
      if (!cleanEmail) {
        setToast({ msg: 'Email is required to create the staff login.', type: 'error' });
        return;
      }
      if (cleanPassword.length < 6) {
        setToast({ msg: 'Password must be at least 6 characters.', type: 'error' });
        return;
      }
    } else if (cleanPassword && cleanPassword.length < 6) {
      setToast({ msg: 'Password must be at least 6 characters.', type: 'error' });
      return;
    }
    setSaving(true);
    try {
      if (!existing || cleanPassword) {
        if (!tenantId) throw new Error('No property context for the staff login.');
        if (!cleanEmail) throw new Error('Email is required to create the staff login.');
        await createCredentials({
          tenantId,
          email: cleanEmail,
          password: cleanPassword,
          role: 'tenant_operator',
          fullName: name.trim(),
        });
      }

      let targetOwnerId = ownerUserId;
      let currentStaff = staff ?? [];
      if (!targetOwnerId) {
        const wss = await fetchTenantOwnerWorkspaces(tenantId);
        if (!wss[0]) throw new Error('No owner workspace found for property');
        targetOwnerId = wss[0].user_id;
        currentStaff = wss[0].staff || [];
      }

      const numSalary = parseRupeeAmount(salary);
      const trimmedNotes = notes.trim();
      const nextMember: StaffMember = {
        id: existing?.id ?? `staff-${Date.now()}`,
        name: name.trim(),
        role: role.trim() || 'Staff',
        phone: phone.trim(),
        salary: formatRupeeAmount(numSalary),
        numericSalary: numSalary,
        shift,
        status,
        joinedDate: joinedDate.trim() || formatShortDate(new Date()),
        lastPaidDate: existing?.lastPaidDate,
        ...(trimmedNotes ? { notes: trimmedNotes } : {}),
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
      onSaved?.();
    } catch (err) {
      setToast({ msg: err instanceof Error ? err.message : 'Save failed', type: 'error' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <DevToastBanner message={toast?.msg ?? null} type={toast?.type} onDismiss={() => setToast(null)} />
      <DevCard>
        <Text style={styles.label}>Name *</Text>
        <TextInput style={styles.input} value={name} onChangeText={setName} placeholder="Staff full name" placeholderTextColor={Palette.textMuted} />
        <Text style={styles.label}>Role</Text>
        <TextInput style={styles.input} value={role} onChangeText={setRole} placeholder="Security Guard / Caretaker" placeholderTextColor={Palette.textMuted} />

        <Text style={styles.label}>Email {existing ? '(leave blank to keep login)' : '*'}</Text>
        <TextInput style={styles.input} value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" placeholder="staff@email.com" placeholderTextColor={Palette.textMuted} />

        <Text style={styles.label}>Login Password {existing ? '(leave blank to keep)' : '*'}</Text>
        <View style={styles.passwordRow}>
          <TextInput
            style={[styles.input, styles.passwordInput]}
            value={password}
            onChangeText={setPassword}
            secureTextEntry={!showPassword}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="Min 6 characters"
            placeholderTextColor={Palette.textMuted}
          />
          <TouchableOpacity style={styles.passwordToggle} onPress={() => setShowPassword((v) => !v)}>
            <Feather name={showPassword ? 'eye-off' : 'eye'} size={18} color={Palette.textMuted} />
          </TouchableOpacity>
        </View>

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

        <Text style={styles.label}>Joined Date</Text>
        <TextInput
          style={styles.input}
          value={joinedDate}
          onChangeText={setJoinedDate}
          placeholder="e.g. 15 Jan 2025"
          placeholderTextColor={Palette.textMuted}
        />
        <Text style={styles.label}>Notes</Text>
        <TextInput
          style={[styles.input, styles.notesInput]}
          value={notes}
          onChangeText={setNotes}
          placeholder="Optional notes"
          placeholderTextColor={Palette.textMuted}
          multiline
        />

        <DevButton label="Save Staff Member" icon="save" loading={saving} onPress={() => void handleSave()} />
      </DevCard>
    </>
  );
}

export default function DevStaffForm() {
  const { navParams, goBack } = useDevPortal();
  const existing = navParams.member as StaffMember | undefined;
  const passedList = navParams.staff as StaffMember[] | undefined;
  const passedOwnerId = navParams.ownerUserId as string | undefined;

  return (
    <ScrollView
      style={{ flex: 1 }}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
    >
      <DevPageHeader
        title={existing ? 'Edit Staff' : 'Add Staff'}
        subtitle="Maps to workspaces.staff"
        onBack={goBack}
      />
      <DevStaffFormBody
        existing={existing}
        staff={passedList}
        ownerUserId={passedOwnerId}
        onSaved={goBack}
      />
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
  notesInput: { height: 80, paddingTop: 10, textAlignVertical: 'top' },
  passwordRow: { position: 'relative', justifyContent: 'center', marginBottom: 12 },
  passwordInput: { paddingRight: 44, marginBottom: 0 },
  passwordToggle: {
    position: 'absolute',
    right: 12,
    height: 44,
    justifyContent: 'center',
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
