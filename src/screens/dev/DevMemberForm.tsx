import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Palette, Radius, Typography } from '../../constants/theme';
import {
  buildCustomerDataTemplate,
  createCredentials,
  fetchTenantOwnerWorkspaces,
  updateOwnerWorkspaceColumn,
  upsertCustomerWorkspaceRecord,
  type CustomerWorkspaceRecord,
} from '../../services/devPortalService';
import type { RoomItem } from '../../types/appData';
import { formatRupeeAmount, formatShortDate, parseRupeeAmount } from '../../utils/finance';
import { useDevPortal } from './DevPortalContext';
import { DevButton, DevCard, DevPageHeader, DevToastBanner } from './DevUiPrimitives';

export interface DevMemberFormBodyProps {
  existing?: CustomerWorkspaceRecord;
  onSaved?: () => void;
}

export function DevMemberFormBody({ existing, onSaved }: DevMemberFormBodyProps) {
  const { activeTenant, session } = useDevPortal();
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
  const [alertsEnabled, setAlertsEnabled] = useState(wsData?.profile?.alertsEnabled ?? true);
  const [docTitle, setDocTitle] = useState(wsData?.documents?.[0]?.title ?? '');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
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
      const cleanEmail = email.trim().toLowerCase();
      const cleanPassword = password.trim();
      const existingUserId = existing?.user_id ?? '';

      if (!existing) {
        if (!cleanEmail) {
          setToast({ msg: 'Email is required to create the resident login.', type: 'error' });
          setSaving(false);
          return;
        }
        if (cleanPassword.length < 6) {
          setToast({ msg: 'Password must be at least 6 characters.', type: 'error' });
          setSaving(false);
          return;
        }
      } else if (cleanPassword && cleanPassword.length < 6) {
        setToast({ msg: 'Password must be at least 6 characters.', type: 'error' });
        setSaving(false);
        return;
      }

      let targetUserId = existingUserId;
      if (!existing || cleanPassword) {
        if (!tenantId) {
          setToast({ msg: 'No property context for the login.', type: 'error' });
          setSaving(false);
          return;
        }
        if (!cleanEmail) {
          setToast({ msg: 'Email is required to create the resident login.', type: 'error' });
          setSaving(false);
          return;
        }
        const cred = await createCredentials({
          tenantId,
          email: cleanEmail,
          password: cleanPassword,
          role: 'customer',
          fullName: fullName.trim(),
        });
        targetUserId = cred.userId;
      }
      if (!targetUserId) {
        targetUserId = cleanEmail ? `member-${cleanEmail}` : `member-${Date.now()}`;
      }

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

      base.profile = { ...base.profile, alertsEnabled };

      await upsertCustomerWorkspaceRecord({
        userId: targetUserId,
        tenantId: tenantId ?? null,
        workspaceData: base,
        actor: { uid: session.uid, role: session.role },
        action: existing ? 'update_member' : 'create_member',
      });

      const wss = await fetchTenantOwnerWorkspaces(tenantId).catch(() => []);
      const ownerWs = wss[0];
      if (ownerWs) {
        const rooms: RoomItem[] = ownerWs.rooms || [];
        const memberId = `res-${targetUserId}`;
        const roomMember = {
          id: memberId,
          name: fullName.trim(),
          role: 'Primary Resident',
          phone: phone.trim(),
        };
        const roomIdx = rooms.findIndex(
          (r) => r.roomNumber.trim().toLowerCase() === normalizedRoom.trim().toLowerCase()
        );
        let nextRooms: RoomItem[];
        if (roomIdx >= 0) {
          nextRooms = rooms.map((r, i) => {
            if (i !== roomIdx) return r;
            const others = r.members.filter(
              (m) => m.id !== memberId && m.name !== roomMember.name
            );
            return {
              ...r,
              status: 'Occupied',
              monthlyRent: formattedRent,
              joinedDate: r.joinedDate ?? formatShortDate(new Date()),
              bookingType: r.bookingType ?? 'Family',
              members: [roomMember, ...others],
            };
          });
        } else {
          const floor = 'Floor 1';
          nextRooms = [
            ...rooms,
            {
              id: `room-${Date.now()}`,
              roomNumber: normalizedRoom,
              floor,
              wing: floor,
              type: '1 BHK',
              monthlyRent: formattedRent,
              depositAmount: formattedRent,
              status: 'Occupied',
              joinedDate: formatShortDate(new Date()),
              bookingType: 'Family',
              members: [roomMember],
            },
          ];
        }
        await updateOwnerWorkspaceColumn({
          ownerUserId: ownerWs.user_id,
          tenantId: tenantId ?? null,
          column: 'rooms',
          value: nextRooms,
          actor: { uid: session.uid, role: session.role },
          action: existing ? 'update_member_room' : 'create_member_room',
        });
      }

      onSaved?.();
    } catch (err) {
      setToast({ msg: err instanceof Error ? err.message : 'Save failed', type: 'error' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <DevToastBanner
        message={toast?.msg ?? null}
        type={toast?.type}
        onDismiss={() => setToast(null)}
      />

      <DevCard>
        <Text style={styles.label}>Full Name *</Text>
        <TextInput style={styles.input} value={fullName} onChangeText={setFullName} placeholder="Resident name" placeholderTextColor={Palette.textMuted} />

        <Text style={styles.label}>Email {existing ? '' : '*'}</Text>
        <TextInput style={styles.input} value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" placeholder="resident@email.com" placeholderTextColor={Palette.textMuted} />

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

        <Text style={styles.label}>Alerts</Text>
        <View style={styles.pillRow}>
          {([true, false] as const).map((val) => (
            <TouchableOpacity
              key={String(val)}
              style={[styles.pill, alertsEnabled === val && styles.pillActive]}
              onPress={() => setAlertsEnabled(val)}
            >
              <Text style={[styles.pillText, alertsEnabled === val && styles.pillTextActive]}>
                {val ? 'Enabled' : 'Disabled'}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        <Text style={styles.label}>Document Reference Title (optional)</Text>
        <TextInput style={styles.input} value={docTitle} onChangeText={setDocTitle} placeholder="e.g. Rental Agreement 2026" placeholderTextColor={Palette.textMuted} />

        <DevButton label="Save Member" icon="save" loading={saving} onPress={() => void handleSave()} />
      </DevCard>
    </>
  );
}

export default function DevMemberForm() {
  const { navParams, goBack } = useDevPortal();
  const existing = navParams.member as CustomerWorkspaceRecord | undefined;

  return (
    <ScrollView
      style={{ flex: 1 }}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
    >
      <DevPageHeader
        title={existing ? 'Edit Member' : 'Add Member'}
        subtitle="Maps to customer_workspaces.workspace_data"
        onBack={goBack}
      />
      <DevMemberFormBody existing={existing} onSaved={goBack} />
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
