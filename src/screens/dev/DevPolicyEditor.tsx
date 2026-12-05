import React, { useCallback, useEffect, useState } from 'react';
import { Image, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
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
const DEFAULT_RULE_TITLE = 'Property Notice & Guidelines';
const DEFAULT_RULE_SUMMARY = 'Attached photo notice';

export default function DevPolicyEditor({ embedded = false }: { embedded?: boolean }) {
  const { activeTenant, session, goBack, canWriteOps } = useDevPortal();
  const [ownerWs, setOwnerWs] = useState<OwnerWorkspaceRow | null>(null);
  const [rules, setRules] = useState<PropertyRule[]>([]);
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
      return;
    }
    if (rawLocal) {
      try {
        const parsed = JSON.parse(rawLocal) as PropertyRule[];
        if (Array.isArray(parsed) && parsed.length > 0) {
          setRules(parsed);
          return;
        }
      } catch {
        // fallback below
      }
    }
    setRules(createInitialPropertyRules());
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
    } else if (tenantId) {
      const wss = await fetchTenantOwnerWorkspaces(tenantId).catch(() => []);
      const ws = wss[0];
      if (ws) {
        setOwnerWs(ws);
        await updateOwnerWorkspaceColumn({
          ownerUserId: ws.user_id,
          tenantId: tenantId ?? null,
          column: 'settings',
          value: {
            ...ws.settings,
            houseRules: nextRules,
          },
          actor: { uid: session.uid, role: session.role },
          action,
        });
      }
    }
  };

  const handlePickRuleImage = async () => {
    try {
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.75,
      });
      if (res.canceled || !res.assets?.[0]?.uri) return;
      const uri = res.assets[0].uri;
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
        // fall back to local URI
      }
      setImageUri(uri);
    } catch {
      setToast({ msg: 'Could not pick rule image.', type: 'error' });
    }
  };

  const handleAddRule = async () => {
    if (!imageUri) {
      setToast({ msg: 'Upload a rule image first.', type: 'error' });
      return;
    }
    const newRule: PropertyRule = {
      id: `rule-${Date.now()}`,
      category: 'General',
      title: DEFAULT_RULE_TITLE,
      summary: DEFAULT_RULE_SUMMARY,
      enforcementLevel: 'Standard',
      imageUri,
    };
    try {
      await persistRules([newRule, ...rules], 'add_policy_rule');
      setImageUri(null);
      setToast({ msg: 'Rule added & synced.', type: 'success' });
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
    <ScrollView
      style={{ flex: 1 }}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
    >
      {!embedded ? (
        <DevPageHeader
          title="Property Rules"
          subtitle="Same house rules shown in the owner & resident apps"
          onBack={goBack}
        />
      ) : (
        <View style={styles.embeddedBar}>
          <Text style={styles.embeddedTitle}>{rules.length} rules</Text>
        </View>
      )}
      <DevToastBanner message={toast?.msg ?? null} type={toast?.type} onDismiss={() => setToast(null)} />

      {canWriteOps ? (
        <DevCard>
          <Text style={styles.label}>Add Rule Image *</Text>
          {imageUri ? (
            <View style={styles.previewBox}>
              <Image source={{ uri: imageUri }} style={styles.previewImg} resizeMode="cover" />
              <View style={styles.previewActions}>
                <DevButton label="Change Photo" small variant="secondary" icon="image" onPress={() => void handlePickRuleImage()} />
                <DevButton label="Add Rule" small icon="plus" onPress={() => void handleAddRule()} />
              </View>
            </View>
          ) : (
            <TouchableOpacity style={styles.dropZone} onPress={() => void handlePickRuleImage()} activeOpacity={0.7}>
              <Text style={styles.dropTitle}>Upload Rules Image</Text>
              <Text style={styles.dropSub}>JPG or PNG notice shown to residents</Text>
            </TouchableOpacity>
          )}
        </DevCard>
      ) : null}

      {rules.map((r) => {
        const showTitle = r.title && r.title !== DEFAULT_RULE_TITLE;
        const showSummary = r.summary && r.summary !== DEFAULT_RULE_SUMMARY;
        return (
          <DevCard key={r.id}>
            <View style={styles.ruleTop}>
              <View style={{ flex: 1 }}>
                <View style={styles.badgeRow}>
                  <DevBadge label={r.category || 'General'} />
                  {r.enforcementLevel ? <DevBadge label={r.enforcementLevel} /> : null}
                </View>
                {showTitle ? <Text style={styles.ruleTitle}>{r.title}</Text> : null}
                {showSummary ? <Text style={styles.ruleSummary}>{r.summary}</Text> : null}
              </View>
              {canWriteOps ? (
                <DevButton label="Remove" small variant="danger" onPress={() => void handleRemoveRule(r.id)} />
              ) : null}
            </View>
            {r.imageUri ? (
              <Image source={{ uri: r.imageUri }} style={styles.ruleImg} resizeMode="cover" />
            ) : null}
          </DevCard>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 14, paddingBottom: 32 },
  embeddedBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  embeddedTitle: { fontSize: Typography.fontSize.md, fontWeight: '800', color: Palette.text },
  label: { fontSize: Typography.fontSize.sm, fontWeight: '600', color: Palette.text, marginBottom: 8 },
  dropZone: {
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: Palette.primary,
    backgroundColor: Palette.tint,
    borderRadius: Radius.sm,
    paddingVertical: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dropTitle: { fontSize: Typography.fontSize.sm, fontWeight: '700', color: Palette.primary },
  dropSub: { fontSize: Typography.fontSize.xs, color: Palette.textMuted, marginTop: 3 },
  previewBox: { gap: 10 },
  previewImg: { width: '100%', height: 160, borderRadius: Radius.sm },
  previewActions: { flexDirection: 'row', gap: 8 },
  badgeRow: { flexDirection: 'row', gap: 6, marginBottom: 6, flexWrap: 'wrap' },
  ruleTop: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  ruleTitle: { fontSize: Typography.fontSize.md, fontWeight: '700', color: Palette.text },
  ruleSummary: { fontSize: Typography.fontSize.sm, color: Palette.textMuted, marginTop: 2 },
  ruleImg: { width: '100%', height: 160, borderRadius: Radius.sm, marginTop: 10 },
});
