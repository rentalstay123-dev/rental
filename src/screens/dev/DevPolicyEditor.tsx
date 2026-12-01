import React, { useCallback, useEffect, useState } from 'react';
import { Image, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as ImagePicker from 'expo-image-picker';
import { Palette, Radius, Typography } from '../../constants/theme';
import { createInitialPropertyRules } from '../../constants/customerInitialData';
import { supabase } from '../../config/supabase';
import {
  fetchTenantOwnerWorkspaces,
  updateOwnerWorkspaceColumn,
} from '../../services/devPortalService';
import type { OwnerWorkspaceRow } from '../../services/supabaseService';
import type { PropertyRule } from '../../types/appData';
import { useDevPortal } from './DevPortalContext';
import { DevBadge, DevButton, DevCard, DevPageHeader, DevToastBanner } from './DevUiPrimitives';

const STORAGE_KEY_ADMIN_RULES = '@luvora_admin_rules';

export default function DevPolicyEditor() {
  const { activeTenant, session, goBack, canWriteOps } = useDevPortal();
  const [ownerWs, setOwnerWs] = useState<OwnerWorkspaceRow | null>(null);
  const [rules, setRules] = useState<PropertyRule[]>([]);
  const [title, setTitle] = useState('');
  const [summary, setSummary] = useState('');
  const [category, setCategory] = useState<PropertyRule['category']>('General');
  const [imageUri, setImageUri] = useState<string | null>(null);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  const tenantId = activeTenant?.id ?? session.tenantId;

  const loadRules = useCallback(async () => {
    const [wss, rawLocal] = await Promise.all([
      fetchTenantOwnerWorkspaces(tenantId).catch(() => []),
      AsyncStorage.getItem(STORAGE_KEY_ADMIN_RULES).catch(() => null),
    ]);
    const ws = wss[0] ?? null;
    setOwnerWs(ws);
    const settingsRules = (ws?.settings as unknown as { houseRules?: PropertyRule[] })?.houseRules;
    if (Array.isArray(settingsRules) && settingsRules.length > 0) {
      setRules(settingsRules);
    } else if (rawLocal) {
      try {
        setRules(JSON.parse(rawLocal) as PropertyRule[]);
        return;
      } catch {
        // fallback
      }
    } else {
      setRules(createInitialPropertyRules());
    }
  }, [tenantId]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadRules();
    }, 0);
    return () => clearTimeout(t);
  }, [loadRules]);

  const persistRules = async (nextRules: PropertyRule[], action: string) => {
    setRules(nextRules);
    await AsyncStorage.setItem(STORAGE_KEY_ADMIN_RULES, JSON.stringify(nextRules)).catch(() => {});
    if (ownerWs) {
      await updateOwnerWorkspaceColumn({
        ownerUserId: ownerWs.user_id,
        tenantId: tenantId ?? null,
        column: 'settings',
        value: {
          ...ownerWs.settings,
          houseRules: nextRules,
        },
        actor: { uid: session.uid, role: session.role },
        action,
      });
    }
  };

  const handlePickPolicyImage = async () => {
    try {
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.75,
      });
      if (res.canceled || !res.assets?.[0]?.uri) return;
      const uri = res.assets[0].uri;
      // Try uploading to tenant-assets bucket; fall back to local URI if offline
      try {
        const resp = await fetch(uri);
        const blob = await resp.blob();
        const path = `${tenantId ?? 'global'}/policy-${Date.now()}.jpg`;
        const { error } = await supabase.storage.from('tenant-assets').upload(path, blob, { upsert: true });
        if (!error) {
          const { data: pub } = supabase.storage.from('tenant-assets').getPublicUrl(path);
          setImageUri(pub.publicUrl);
          return;
        }
      } catch {
        // Fallback to local URI
      }
      setImageUri(uri);
    } catch {
      setToast({ msg: 'Could not pick policy image.', type: 'error' });
    }
  };

  const handleAddRule = async () => {
    if (!title.trim() || !summary.trim()) {
      setToast({ msg: 'Rule title and summary are required.', type: 'error' });
      return;
    }
    const newRule: PropertyRule = {
      id: `rule-${Date.now()}`,
      category,
      title: title.trim(),
      summary: summary.trim(),
      enforcementLevel: 'Standard',
      imageUri: imageUri ?? undefined,
    };
    try {
      await persistRules([newRule, ...rules], 'add_policy_rule');
      setTitle('');
      setSummary('');
      setImageUri(null);
      setToast({ msg: 'House rule added & synced.', type: 'success' });
    } catch (err) {
      setToast({ msg: err instanceof Error ? err.message : 'Save failed', type: 'error' });
    }
  };

  const handleRemoveRule = async (id: string) => {
    try {
      await persistRules(rules.filter((r) => r.id !== id), 'remove_policy_rule');
      setToast({ msg: 'Rule removed.', type: 'success' });
    } catch (err) {
      setToast({ msg: err instanceof Error ? err.message : 'Remove failed', type: 'error' });
    }
  };

  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.content}>
      <DevPageHeader
        title="Policy & House Rules"
        subtitle="Syncs to workspaces.settings & local policy store"
        onBack={goBack}
      />
      <DevToastBanner message={toast?.msg ?? null} type={toast?.type} onDismiss={() => setToast(null)} />

      {canWriteOps ? (
        <DevCard>
          <Text style={styles.label}>Category</Text>
          <View style={styles.chipRow}>
            {(['General', 'Security', 'Visitors', 'Cleanliness', 'Quiet Hours'] as const).map((c) => (
              <TouchableOpacity
                key={c}
                style={[styles.chip, category === c && styles.chipActive]}
                onPress={() => setCategory(c)}
              >
                <Text style={[styles.chipText, category === c && styles.chipTextActive]}>{c}</Text>
              </TouchableOpacity>
            ))}
          </View>
          <Text style={styles.label}>Rule Title</Text>
          <TextInput style={styles.input} value={title} onChangeText={setTitle} placeholder="e.g. Gate Closing Hours" placeholderTextColor={Palette.textMuted} />
          <Text style={styles.label}>Summary</Text>
          <TextInput style={styles.input} value={summary} onChangeText={setSummary} placeholder="Main gate closes at 11 PM" placeholderTextColor={Palette.textMuted} />
          <View style={styles.rowBtns}>
            <DevButton label={imageUri ? 'Image Attached' : 'Upload Policy Image'} small variant="secondary" icon="image" onPress={() => void handlePickPolicyImage()} />
            <DevButton label="Add Rule" small icon="plus" onPress={() => void handleAddRule()} />
          </View>
        </DevCard>
      ) : null}

      {rules.map((r) => (
        <DevCard key={r.id}>
          <View style={styles.ruleTop}>
            <View style={{ flex: 1 }}>
              <Text style={styles.ruleTitle}>{r.title}</Text>
              <Text style={styles.ruleSummary}>{r.summary}</Text>
            </View>
            <DevBadge label={r.category} />
          </View>
          {r.imageUri ? (
            <Image source={{ uri: r.imageUri }} style={styles.ruleImg} resizeMode="cover" />
          ) : null}
          {canWriteOps ? (
            <View style={{ marginTop: 8, alignItems: 'flex-start' }}>
              <DevButton label="Remove" small variant="danger" onPress={() => void handleRemoveRule(r.id)} />
            </View>
          ) : null}
        </DevCard>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 14, paddingBottom: 32 },
  label: { fontSize: Typography.fontSize.sm, fontWeight: '600', color: Palette.text, marginBottom: 6 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 12 },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Palette.border,
    backgroundColor: Palette.background,
  },
  chipActive: { backgroundColor: Palette.primary, borderColor: Palette.primary },
  chipText: { fontSize: Typography.fontSize.xs, fontWeight: '700', color: Palette.text },
  chipTextActive: { color: Palette.onPrimary },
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
  rowBtns: { flexDirection: 'row', gap: 8 },
  ruleTop: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  ruleTitle: { fontSize: Typography.fontSize.md, fontWeight: '700', color: Palette.text },
  ruleSummary: { fontSize: Typography.fontSize.sm, color: Palette.textMuted, marginTop: 2 },
  ruleImg: { width: '100%', height: 140, borderRadius: Radius.sm, marginTop: 10 },
});
