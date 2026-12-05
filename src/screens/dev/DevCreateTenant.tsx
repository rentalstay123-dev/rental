import React, { useState } from 'react';
import { Image, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { Feather } from '@expo/vector-icons';
import { Palette, Radius, Typography } from '../../constants/theme';
import { invokeDevAdmin, type CredentialsResult, type OwnerCredentials } from '../../services/devPortalService';
import type { Tenant } from '../../types/devPortal';
import DevCredentialsModal from './DevCredentialsModal';
import { useDevPortal } from './DevPortalContext';
import { DevButton, DevCard, DevPageHeader, DevToastBanner } from './DevUiPrimitives';

function toCredResult(owner: OwnerCredentials | null): CredentialsResult | null {
  if (!owner) return null;
  return {
    ok: true,
    userId: owner.userId,
    email: owner.email,
    role: owner.role,
    created: owner.created,
    tempPassword: owner.tempPassword,
  };
}

export function DevCreateTenantBody({
  onCreated,
}: {
  onCreated?: (tenant: Tenant, owner: OwnerCredentials | null) => void;
} = {}) {
  const { setActiveTenant, navigate, isPlatformAdmin } = useDevPortal();
  const [name, setName] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [logoUrl, setLogoUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState<{ msg: string; type: 'error' | 'success' } | null>(null);
  const [createdTenant, setCreatedTenant] = useState<Tenant | null>(null);
  const [ownerCreds, setOwnerCreds] = useState<CredentialsResult | null>(null);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const handlePickLogo = async () => {
    try {
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.5,
        base64: true,
      });
      const asset = res.assets?.[0];
      if (!res.canceled && asset) {
        const dataUri = asset.base64
          ? `data:${asset.mimeType || 'image/jpeg'};base64,${asset.base64}`
          : asset.uri;
        if (dataUri) setLogoUrl(dataUri);
      }
    } catch {
      setToast({ msg: 'Could not open image picker.', type: 'error' });
    }
  };

  const handleSubmit = async () => {
    if (!isPlatformAdmin) {
      setToast({ msg: 'Only platform admins can create properties.', type: 'error' });
      return;
    }
    const cleanName = name.trim();
    if (!cleanName || !ownerEmail.trim()) {
      setToast({ msg: 'Name and owner email are required.', type: 'error' });
      return;
    }
    if (password.trim().length < 6) {
      setToast({ msg: 'Owner password must be at least 6 characters.', type: 'error' });
      return;
    }

    setLoading(true);
    setToast(null);
    try {
      const res = await invokeDevAdmin<{
        ok: boolean;
        tenant: Tenant;
        owner: OwnerCredentials | null;
      }>('create_tenant', {
        name: cleanName,
        ownerEmail: ownerEmail.trim(),
        password: password.trim(),
        logoUrl: logoUrl || null,
      });
      setActiveTenant(res.tenant);
      if (onCreated) {
        onCreated(res.tenant, res.owner ?? null);
      } else {
        setCreatedTenant(res.tenant);
        setOwnerCreds(toCredResult(res.owner ?? null));
        setToast({ msg: `Provisioned ${res.tenant.name} & owner workspace.`, type: 'success' });
      }
    } catch (err) {
      setToast({
        msg: err instanceof Error ? err.message : 'Failed to provision property.',
        type: 'error',
      });
    } finally {
      setLoading(false);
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
        <Text style={styles.label}>Property Name</Text>
        <TextInput
          style={styles.input}
          placeholder="e.g. Emerald Towers"
          placeholderTextColor={Palette.textMuted}
          value={name}
          onChangeText={setName}
        />

        <Text style={styles.label}>Owner Email</Text>
        <TextInput
          style={styles.input}
          placeholder="owner@emeraldtowers.com"
          placeholderTextColor={Palette.textMuted}
          keyboardType="email-address"
          autoCapitalize="none"
          value={ownerEmail}
          onChangeText={setOwnerEmail}
        />

        <Text style={styles.label}>Owner Password</Text>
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

        <Text style={styles.label}>Logo</Text>
        <View style={styles.logoRow}>
          <View style={styles.logoPreview}>
            {logoUrl ? (
              <Image source={{ uri: logoUrl }} style={styles.logoImage} resizeMode="cover" />
            ) : (
              <Text style={styles.logoPlaceholder}>No logo</Text>
            )}
          </View>
          <View style={styles.logoButtons}>
            <DevButton
              label={logoUrl ? 'Change Image' : 'Upload Image'}
              small
              variant="secondary"
              icon="image"
              onPress={() => void handlePickLogo()}
            />
            {logoUrl ? (
              <DevButton label="Remove" small variant="ghost" onPress={() => setLogoUrl('')} />
            ) : null}
          </View>
        </View>

        <DevButton
          label="Provision Property & Workspace"
          icon="check"
          loading={loading}
          onPress={() => void handleSubmit()}
        />
      </DevCard>

      {!onCreated ? (
        <DevCredentialsModal
          key={ownerCreds ? ownerCreds.email : 'none'}
          visible={ownerCreds !== null}
          title="Owner Login Credentials"
          tenantId={createdTenant?.id}
          initialResult={ownerCreds}
          onClose={() => {
            const tid = createdTenant?.id;
            setOwnerCreds(null);
            setCreatedTenant(null);
            if (tid) navigate('TenantDetail', { tenantId: tid });
          }}
        />
      ) : null}
    </>
  );
}

export default function DevCreateTenant() {
  const { goBack } = useDevPortal();
  return (
    <ScrollView
      style={{ flex: 1 }}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
    >
      <DevPageHeader
        title="Create Property"
        subtitle="Provision property, owner account, workspace & welcome notice"
        onBack={goBack}
      />
      <DevCreateTenantBody />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 14, paddingBottom: 32 },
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
  passwordRow: { position: 'relative', justifyContent: 'center', marginBottom: 14 },
  passwordInput: { paddingRight: 44, marginBottom: 0 },
  passwordToggle: {
    position: 'absolute',
    right: 12,
    height: 44,
    justifyContent: 'center',
  },
  logoRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 16 },
  logoPreview: {
    width: 64,
    height: 64,
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: Palette.border,
    backgroundColor: Palette.background,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  logoImage: { width: '100%', height: '100%' },
  logoPlaceholder: { fontSize: Typography.fontSize.xs, color: Palette.textMuted },
  logoButtons: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, flex: 1 },
});
