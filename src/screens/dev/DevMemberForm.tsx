import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput } from 'react-native';
import { Palette, Radius, Typography } from '../../constants/theme';
import {
  buildCustomerDataTemplate,
  upsertCustomerWorkspaceRecord,
  type CustomerWorkspaceRecord,
} from '../../services/devPortalService';
import { formatRupeeAmount, parseRupeeAmount } from '../../utils/finance';
import { useDevPortal } from './DevPortalContext';
import { DevButton, DevCard, DevPageHeader, DevToastBanner } from './DevUiPrimitives';

export default function DevMemberForm() {
  const { activeTenant, session, navParams, goBack } = useDevPortal();
  const existing = navParams.member as CustomerWorkspaceRecord | undefined;
  const wsData = existing?.workspace_data;

  const [fullName, setFullName] = useState(wsData?.profile?.fullName ?? '');
  const [email, setEmail] = useState(wsData?.profile?.email ?? '');
  const [phone, setPhone] = useState(wsData?.profile?.phone ?? '');
  const [roomNumber, setRoomNumber] = useState(wsData?.room?.roomNumber ?? 'Room 101');
  const [rent, setRent] = useState(wsData?.room?.monthlyRent ?? '₹0');
  const [startDate, setStartDate] = useState(wsData?.leaseInfo?.startDate ?? '');
  const [endDate, setEndDate] = useState(wsData?.leaseInfo?.endDate ?? '');
  const [emergencyName, setEmergencyName] = useState(wsData?.profile?.emergencyContactName ?? '');
  const [emergencyPhone, setEmergencyPhone] = useState(wsData?.profile?.emergencyContactPhone ?? '');
  const [docTitle, setDocTitle] = useState(wsData?.documents?.[0]?.title ?? '');
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ msg: string; type: 'error' | 'success' } | null>(null);

  const tenantId = existing?.tenant_id ?? activeTenant?.id ?? session.tenantId;

  const handleSave = async () => {
    if (!fullName.trim() || !roomNumber.trim()) {
      setToast({ msg: 'Name and room number are required.', type: 'error' });
      return;
    }

    setSaving(true);
    try {
      const normalizedRoom = /^room\s+/i.test(roomNumber.trim())
        ? roomNumber.trim()
        : `Room ${roomNumber.trim()}`;
      const formattedRent = formatRupeeAmount(parseRupeeAmount(rent));
      const targetUserId =
        existing?.user_id ||
        (email.trim() ? `member-${email.trim().toLowerCase()}` : `member-${Date.now()}`);

      const base = existing?.workspace_data
        ? {
            ...existing.workspace_data,
            profile: {
              ...existing.workspace_data.profile,
              fullName: fullName.trim(),
              email: email.trim(),
              phone: phone.trim(),
              roomNumber: normalizedRoom,
              emergencyContactName: emergencyName.trim(),
              emergencyContactPhone: emergencyPhone.trim(),
            },
            room: {
              ...existing.workspace_data.room,
              roomNumber: normalizedRoom,
              monthlyRent: formattedRent,
            },
            leaseInfo: {
              ...existing.workspace_data.leaseInfo,
              startDate: startDate.trim() || existing.workspace_data.leaseInfo.startDate,
              endDate: endDate.trim() || existing.workspace_data.leaseInfo.endDate,
            },
          }
        : buildCustomerDataTemplate({
            email: email.trim(),
            fullName: fullName.trim(),
            phone: phone.trim(),
            roomNumber: normalizedRoom,
            propertyName: activeTenant?.name,
            monthlyRent: formattedRent,
            startDate: startDate.trim(),
            endDate: endDate.trim(),
            emergencyContactName: emergencyName.trim(),
            emergencyContactPhone: emergencyPhone.trim(),
          });

      if (docTitle.trim()) {
        const docs = base.documents ?? [];
        base.documents = [
          {
            id: `doc-${Date.now()}`,
            title: docTitle.trim(),
            category: 'Agreement',
            fileType: 'PDF',
            fileSize: '1.0 MB',
            status: 'Verified',
            uploadedDate: new Date().toISOString().slice(0, 10),
          },
          ...docs.filter((d) => d.title !== docTitle.trim()),
        ];
      }

      await upsertCustomerWorkspaceRecord({
        userId: targetUserId,
        tenantId: tenantId ?? null,
        workspaceData: base,
        actor: { uid: session.uid, role: session.role },
        action: existing ? 'update_member' : 'create_member',
      });

      setToast({ msg: 'Member saved to customer_workspaces.', type: 'success' });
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
        title={existing ? 'Edit Member' : 'Add Member'}
        subtitle="Maps to customer_workspaces.workspace_data"
        onBack={goBack}
      />

      <DevToastBanner
        message={toast?.msg ?? null}
        type={toast?.type}
        onDismiss={() => setToast(null)}
      />

      <DevCard>
        <Text style={styles.label}>Full Name *</Text>
        <TextInput style={styles.input} value={fullName} onChangeText={setFullName} placeholder="Resident name" placeholderTextColor={Palette.textMuted} />

        <Text style={styles.label}>Email</Text>
        <TextInput style={styles.input} value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" placeholder="resident@email.com" placeholderTextColor={Palette.textMuted} />

        <Text style={styles.label}>Phone</Text>
        <TextInput style={styles.input} value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="+91 ..." placeholderTextColor={Palette.textMuted} />

        <Text style={styles.label}>Room Number *</Text>
        <TextInput style={styles.input} value={roomNumber} onChangeText={setRoomNumber} placeholder="Room 101" placeholderTextColor={Palette.textMuted} />

        <Text style={styles.label}>Monthly Rent</Text>
        <TextInput style={styles.input} value={rent} onChangeText={setRent} keyboardType="numeric" placeholder="12000" placeholderTextColor={Palette.textMuted} />

        <Text style={styles.label}>Lease Start Date</Text>
        <TextInput style={styles.input} value={startDate} onChangeText={setStartDate} placeholder="01 Nov 2026" placeholderTextColor={Palette.textMuted} />

        <Text style={styles.label}>Lease End Date</Text>
        <TextInput style={styles.input} value={endDate} onChangeText={setEndDate} placeholder="31 Oct 2027" placeholderTextColor={Palette.textMuted} />

        <Text style={styles.label}>Emergency Contact Name</Text>
        <TextInput style={styles.input} value={emergencyName} onChangeText={setEmergencyName} placeholder="Guardian name" placeholderTextColor={Palette.textMuted} />

        <Text style={styles.label}>Emergency Contact Phone</Text>
        <TextInput style={styles.input} value={emergencyPhone} onChangeText={setEmergencyPhone} keyboardType="phone-pad" placeholder="+91 ..." placeholderTextColor={Palette.textMuted} />

        <Text style={styles.label}>Document Reference Title (optional)</Text>
        <TextInput style={styles.input} value={docTitle} onChangeText={setDocTitle} placeholder="e.g. Rental Agreement 2026" placeholderTextColor={Palette.textMuted} />

        <DevButton label="Save Member" icon="save" loading={saving} onPress={() => void handleSave()} />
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
    fontSize: Typography.fontSize.base,
    marginBottom: 12,
  },
});
