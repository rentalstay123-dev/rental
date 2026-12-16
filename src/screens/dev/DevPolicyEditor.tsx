import React, { useCallback, useEffect, useState } from 'react';
import { Image, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { Palette, Radius, Typography } from '../../constants/theme';
import { supabase } from '../../config/supabase';
import {
  fetchTenantOwnerWorkspaces,
  updateOwnerWorkspaceColumn,
} from '../../services/devPortalService';
import type { OwnerWorkspaceRow } from '../../services/supabaseService';
import type { PropertyRule } from '../../types/appData';
import { useDevPortal } from './DevPortalContext';
import { DevButton, DevCard, DevPageHeader, DevToastBanner, plural } from './DevUiPrimitives';

const DEFAULT_RULE_TITLE = 'Property Notice & Guidelines';
const DEFAULT_RULE_SUMMARY = 'Attached photo notice';

export default function DevPolicyEditor({ embedded = false }: { embedded?: boolean }) {
  const { activeTenant, session, goBack, canWriteOps } = useDevPortal();
  const [ownerWs, setOwnerWs] = useState<OwnerWorkspaceRow | null>(null);
  const [rules, setRules] = useState<PropertyRule[]>([]);
  const [brokenImages, setBrokenImages] = useState<Set<string>>(new Set());
  const [imageUri, setImageUri] = useState<string | null>(null);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  const tenantId = activeTenant?.id ?? session.tenantId;

  const loadRules = useCallback(async () => {
    const wss = await fetchTenantOwnerWorkspaces(tenantId).catch(() => []);
    const ws = wss[0] ?? null;
    setOwnerWs(ws);
    const settingsRules = (ws?.settings as unknown as { houseRules?: PropertyRule[] })?.houseRules;
    setRules(Array.isArray(settingsRules) ? settingsRules : []);
  }, [tenantId]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadRules();
    }, 0);
    return () => clearTimeout(t);
  }, [loadRules]);

  const persistRules = async (nextRules: PropertyRule[], action: string) => {
    setRules(nextRules);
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
      const body = await fetch(uri).then((resp) => resp.arrayBuffer());
      const path = `${tenantId ?? 'global'}/policy-${Date.now()}.jpg`;
      const { error } = await supabase.storage
        .from('tenant-assets')
        .upload(path, body, { contentType: 'image/jpeg', upsert: true });
      if (error) {
        // Never save a device-only file path: residents on other phones could not open it.
        setToast({ msg: `Could not upload rule image: ${error.message}`, type: 'error' });
        return;
      }
      const { data: pub } = supabase.storage.from('tenant-assets').getPublicUrl(path);
      setImageUri(pub.publicUrl);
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
          <Text style={styles.embeddedTitle}>{plural(rules.length, 'rule')}</Text>
        </View>
      )}
      <DevToastBanner message={toast?.msg ?? null} type={toast?.type} onDismiss={() => setToast(null)} />

      {canWriteOps ? (
        <DevCard>
          <Text style={styles.label}>Add a rules notice (image residents will see)</Text>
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
              <Text style={styles.dropTitle}>Choose image</Text>
              <Text style={styles.dropSub}>JPG or PNG</Text>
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
                <Text style={styles.ruleTitle}>{showTitle ? r.title : 'House rules notice'}</Text>
                {showSummary ? <Text style={styles.ruleSummary}>{r.summary}</Text> : null}
              </View>
              {canWriteOps ? (
                <DevButton label="Remove" small variant="danger" onPress={() => void handleRemoveRule(r.id)} />
              ) : null}
            </View>
            {r.imageUri && !brokenImages.has(r.id) ? (
              <Image
                source={{ uri: r.imageUri }}
                style={styles.ruleImg}
                resizeMode="cover"
                // A notice whose image can't load shouldn't leave a big blank box.
                onError={() => setBrokenImages((prev) => new Set(prev).add(r.id))}
              />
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
  ruleTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 },
  ruleTitle: { fontSize: Typography.fontSize.md, fontWeight: '700', color: Palette.text },
  ruleSummary: { fontSize: Typography.fontSize.sm, color: Palette.textMuted, marginTop: 2 },
  ruleImg: { width: '100%', height: 160, borderRadius: Radius.sm, marginTop: 10 },
});
