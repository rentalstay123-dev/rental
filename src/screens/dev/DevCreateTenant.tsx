import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { Palette, Radius, Typography } from '../../constants/theme';
import { invokeDevAdmin } from '../../services/devPortalService';
import type { Tenant, TenantPlan } from '../../types/devPortal';
import { useDevPortal } from './DevPortalContext';
import { DevButton, DevCard, DevPageHeader, DevToastBanner } from './DevUiPrimitives';

export default function DevCreateTenant() {
  const { setActiveTenant, navigate, goBack, isPlatformAdmin } = useDevPortal();
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [plan, setPlan] = useState<TenantPlan>('starter');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [logoUrl, setLogoUrl] = useState('');
  const [brandColor, setBrandColor] = useState('#4B0082');
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState<{ msg: string; type: 'error' | 'success' } | null>(null);

  const handlePickLogo = async () => {
    try {
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.7,
      });
      if (!res.canceled && res.assets?.[0]?.uri) {
        setLogoUrl(res.assets[0].uri);
      }
    } catch {
      setToast({ msg: 'Could not open image picker.', type: 'error' });
    }
  };

  const handleSubmit = async () => {
    if (!isPlatformAdmin) {
      setToast({ msg: 'Only platform admins can create tenants.', type: 'error' });
      return;
    }
    const cleanName = name.trim();
    const cleanSlug =
      slug.trim().toLowerCase().replace(/[^a-z0-9-]/g, '-') ||
      cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    if (!cleanName || !cleanSlug || !ownerEmail.trim()) {
      setToast({ msg: 'Name, slug, and owner email are required.', type: 'error' });
      return;
    }

    setLoading(true);
    setToast(null);
    try {
      const res = await invokeDevAdmin<{ ok: boolean; tenant: Tenant }>('create_tenant', {
        name: cleanName,
        slug: cleanSlug,
        plan,
        ownerEmail: ownerEmail.trim(),
        logoUrl: logoUrl.trim() || null,
        brandColor: brandColor.trim() || '#4B0082',
      });
      setActiveTenant(res.tenant);
      setToast({ msg: `Provisioned ${res.tenant.name} & owner workspace.`, type: 'success' });
      navigate('TenantDetail', { tenantId: res.tenant.id });
    } catch (err) {
      setToast({
        msg: err instanceof Error ? err.message : 'Failed to provision tenant.',
        type: 'error',
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.content}>
      <DevPageHeader
        title="Create Tenant"
        subtitle="Provision property, owner account, workspace & welcome notice"
        onBack={goBack}
      />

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
          onChangeText={(v) => {
            setName(v);
            if (!slug) {
              setSlug(v.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''));
            }
          }}
        />

        <Text style={styles.label}>Slug (unique identifier)</Text>
        <TextInput
          style={styles.input}
          placeholder="emerald-towers"
          placeholderTextColor={Palette.textMuted}
          autoCapitalize="none"
          value={slug}
          onChangeText={setSlug}
        />

        <Text style={styles.label}>Plan</Text>
        <View style={styles.planRow}>
          {(['starter', 'growth', 'pro', 'enterprise'] as const).map((p) => (
            <TouchableOpacity
              key={p}
              style={[styles.planPill, plan === p && styles.planPillActive]}
              onPress={() => setPlan(p)}
            >
              <Text style={[styles.planText, plan === p && styles.planTextActive]}>
                {p.toUpperCase()}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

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

        <Text style={styles.label}>Logo URL (optional)</Text>
        <View style={styles.logoRow}>
          <TextInput
            style={[styles.input, { flex: 1, marginBottom: 0 }]}
            placeholder="https://... or pick image"
            placeholderTextColor={Palette.textMuted}
            autoCapitalize="none"
            value={logoUrl}
            onChangeText={setLogoUrl}
          />
          <DevButton label="Pick" small variant="secondary" icon="image" onPress={() => void handlePickLogo()} />
        </View>

        <Text style={[styles.label, { marginTop: 12 }]}>Brand Color</Text>
        <TextInput
          style={styles.input}
          placeholder="#4B0082"
          placeholderTextColor={Palette.textMuted}
          value={brandColor}
          onChangeText={setBrandColor}
        />

        <DevButton
          label="Provision Tenant & Workspace"
          icon="check"
          loading={loading}
          onPress={() => void handleSubmit()}
        />
      </DevCard>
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
  planRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 14 },
  planPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Palette.border,
    backgroundColor: Palette.background,
  },
  planPillActive: { backgroundColor: Palette.primary, borderColor: Palette.primary },
  planText: { fontSize: Typography.fontSize.xs, fontWeight: '700', color: Palette.text },
  planTextActive: { color: Palette.onPrimary },
  logoRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
});
