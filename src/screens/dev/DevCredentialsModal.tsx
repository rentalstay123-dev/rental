import React, { useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Palette, Radius, Typography } from '../../constants/theme';
import { createCredentials, type CredentialsResult } from '../../services/devPortalService';
import { DevButton, DevFormModal } from './DevUiPrimitives';

const ROLE_OPTIONS: { value: string; label: string }[] = [
  { value: 'tenant_admin', label: 'Property Owner' },
  { value: 'tenant_operator', label: 'Staff' },
  { value: 'customer', label: 'Resident' },
  { value: 'support', label: 'Support' },
  { value: 'billing', label: 'Billing' },
];

const ALL_ROLES = ROLE_OPTIONS.map((r) => r.value);

function roleLabel(role: string): string {
  return ROLE_OPTIONS.find((r) => r.value === role)?.label ?? role;
}

export default function DevCredentialsModal({
  visible,
  onClose,
  tenantId,
  defaultEmail = '',
  defaultName = '',
  defaultRole = 'customer',
  allowedRoles = ALL_ROLES,
  title = 'Create Login Credentials',
  initialResult = null,
  onCreated,
}: {
  visible: boolean;
  onClose: () => void;
  tenantId: string | null | undefined;
  defaultEmail?: string;
  defaultName?: string;
  defaultRole?: string;
  allowedRoles?: string[];
  title?: string;
  initialResult?: CredentialsResult | null;
  onCreated?: (result: CredentialsResult) => void;
}) {
  const [name, setName] = useState(defaultName);
  const [email, setEmail] = useState(defaultEmail);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [role, setRole] = useState(
    allowedRoles.includes(defaultRole) ? defaultRole : allowedRoles[0]
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CredentialsResult | null>(initialResult);

  const roles = ROLE_OPTIONS.filter((r) => allowedRoles.includes(r.value));

  const handleSubmit = async () => {
    if (!tenantId) {
      setError('No property selected.');
      return;
    }
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) {
      setError('Login email is required.');
      return;
    }
    const cleanPassword = password.trim();
    if (cleanPassword.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await createCredentials({
        tenantId,
        email: cleanEmail,
        password: cleanPassword,
        role,
        fullName: name.trim(),
      });
      setResult(res);
      onCreated?.(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create credentials.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <DevFormModal visible={visible} title={title} onClose={onClose}>
      {result ? (
        <View>
          <Text style={styles.successTitle}>
            {result.created ? 'Login created' : 'Existing account linked'}
          </Text>
          <Text style={styles.hint}>
            Share these credentials with the user. They can change the password after signing in.
          </Text>
          <View style={styles.credBox}>
            <Text style={styles.credLabel}>Email</Text>
            <Text selectable style={styles.credValue}>{result.email}</Text>
            <Text style={styles.credLabel}>Role</Text>
            <Text selectable style={styles.credValue}>{roleLabel(result.role)}</Text>
            <Text style={styles.credLabel}>Password</Text>
            <Text selectable style={styles.credValue}>{result.tempPassword ?? '—'}</Text>
          </View>
          <View style={styles.actions}>
            <DevButton
              label="Create Another"
              variant="secondary"
              onPress={() => {
                setResult(null);
                setError(null);
                setName('');
                setEmail('');
                setPassword('');
              }}
            />
            <DevButton label="Done" onPress={onClose} />
          </View>
        </View>
      ) : (
        <View>
          {error ? <Text style={styles.error}>{error}</Text> : null}

          <Text style={styles.label}>Full Name (optional)</Text>
          <TextInput
            style={styles.input}
            placeholder="e.g. Priya Sharma"
            placeholderTextColor={Palette.textMuted}
            value={name}
            onChangeText={setName}
          />

          <Text style={styles.label}>Login Email</Text>
          <TextInput
            style={styles.input}
            placeholder="user@example.com"
            placeholderTextColor={Palette.textMuted}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            value={email}
            onChangeText={setEmail}
          />

          <Text style={styles.label}>Password</Text>
          <View style={styles.passwordRow}>
            <TextInput
              style={[styles.input, styles.passwordInput]}
              placeholder="Min 6 characters"
              placeholderTextColor={Palette.textMuted}
              secureTextEntry={!showPassword}
              autoCapitalize="none"
              autoCorrect={false}
              value={password}
              onChangeText={setPassword}
            />
            <TouchableOpacity
              style={styles.passwordToggle}
              onPress={() => setShowPassword((v) => !v)}
            >
              <Feather name={showPassword ? 'eye-off' : 'eye'} size={18} color={Palette.textMuted} />
            </TouchableOpacity>
          </View>

          <Text style={styles.label}>Role</Text>
          <View style={styles.chipWrap}>
            {roles.map((r) => (
              <TouchableOpacity
                key={r.value}
                style={[styles.chip, role === r.value && styles.chipActive]}
                onPress={() => setRole(r.value)}
              >
                <Text style={[styles.chipText, role === r.value && styles.chipTextActive]}>
                  {r.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          <DevButton
            label="Create Login"
            icon="key"
            loading={loading}
            onPress={() => void handleSubmit()}
          />
        </View>
      )}
    </DevFormModal>
  );
}

const styles = StyleSheet.create({
  label: {
    fontSize: Typography.fontSize.sm,
    fontWeight: '600',
    color: Palette.text,
    marginBottom: 6,
  },
  input: {
    height: 44,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: Radius.sm,
    paddingHorizontal: 12,
    backgroundColor: Palette.background,
    color: Palette.text,
    fontSize: Typography.fontSize.base,
    marginBottom: 14,
  },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 16 },
  passwordRow: { position: 'relative', justifyContent: 'center', marginBottom: 14 },
  passwordInput: { paddingRight: 44, marginBottom: 0 },
  passwordToggle: {
    position: 'absolute',
    right: 12,
    height: 44,
    justifyContent: 'center',
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Palette.border,
    backgroundColor: Palette.surface,
  },
  chipActive: { backgroundColor: Palette.primary, borderColor: Palette.primary },
  chipText: { fontSize: Typography.fontSize.xs, fontWeight: '700', color: Palette.text },
  chipTextActive: { color: Palette.onPrimary },
  successTitle: {
    fontSize: Typography.fontSize.lg,
    fontWeight: '800',
    color: Palette.text,
    marginBottom: 4,
  },
  hint: {
    fontSize: Typography.fontSize.sm,
    color: Palette.textMuted,
    marginBottom: 12,
    lineHeight: Typography.lineHeight.sm,
  },
  credBox: {
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: Radius.sm,
    backgroundColor: Palette.background,
    padding: 12,
    marginBottom: 14,
  },
  credLabel: {
    fontSize: Typography.fontSize.xs,
    fontWeight: '700',
    color: Palette.textMuted,
    textTransform: 'uppercase',
    marginBottom: 2,
    marginTop: 8,
  },
  credValue: {
    fontSize: Typography.fontSize.base,
    fontWeight: '700',
    color: Palette.text,
  },
  credMuted: { fontSize: Typography.fontSize.sm, color: Palette.textMuted },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10 },
  error: {
    fontSize: Typography.fontSize.sm,
    fontWeight: '600',
    color: Palette.status.overdue.text,
    backgroundColor: Palette.status.overdue.bg,
    borderRadius: Radius.sm,
    paddingHorizontal: 12,
    paddingVertical: 9,
    marginBottom: 12,
  },
});
