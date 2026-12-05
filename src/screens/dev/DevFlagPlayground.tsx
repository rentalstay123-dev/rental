import React, { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { Palette, Radius, Typography } from '../../constants/theme';
import { listFeatureFlags, upsertFeatureFlag } from '../../services/devPortalService';
import type { FeatureFlag } from '../../types/devPortal';
import { evaluateFeatureFlag } from '../../utils/importExport';
import { useDevPortal } from './DevPortalContext';
import { DevBadge, DevCard, DevPageHeader, DevToastBanner } from './DevUiPrimitives';

export default function DevFlagPlayground({ embedded = false }: { embedded?: boolean }) {
  const { activeTenant, session, goBack, canAdminConfig } = useDevPortal();
  const [flags, setFlags] = useState<FeatureFlag[]>([]);
  const [seedUserId, setSeedUserId] = useState(session.uid);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  const tenantId = activeTenant?.id ?? session.tenantId;

  const loadFlags = useCallback(async () => {
    const list = await listFeatureFlags(tenantId).catch(() => []);
    setFlags(list);
  }, [tenantId]);

  useEffect(() => {
    let active = true;
    void listFeatureFlags(tenantId)
      .catch(() => [])
      .then((list) => {
        if (active) setFlags(list);
      });
    return () => {
      active = false;
    };
  }, [tenantId]);

  const handleToggle = async (flag: FeatureFlag) => {
    if (!canAdminConfig) return;
    try {
      await upsertFeatureFlag(
        { ...flag, enabled: !flag.enabled },
        { uid: session.uid, role: session.role }
      );
      await loadFlags();
      setToast({ msg: `Updated flag ${flag.key}`, type: 'success' });
    } catch (err) {
      setToast({ msg: err instanceof Error ? err.message : 'Update failed', type: 'error' });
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
          title="Flag Playground"
          subtitle="Toggle feature flags & preview rollout evaluation"
          onBack={goBack}
        />
      ) : null}
      <DevToastBanner message={toast?.msg ?? null} type={toast?.type} onDismiss={() => setToast(null)} />

      <DevCard>
        <Text style={styles.label}>Evaluate Rollout % for Seed User / Property ID</Text>
        <TextInput
          style={styles.input}
          value={seedUserId}
          onChangeText={setSeedUserId}
          placeholder="user or property id"
        />
      </DevCard>

      {flags.map((f) => {
        const effective = evaluateFeatureFlag(f.enabled, f.rollout_pct, `${f.key}:${seedUserId}`);
        return (
          <DevCard key={f.id}>
            <View style={styles.row}>
              <View style={{ flex: 1 }}>
                <Text style={styles.key}>{f.key}</Text>
                <Text style={styles.meta}>
                  {f.tenant_id ? 'Property' : 'Global'} · Rollout {f.rollout_pct}%
                </Text>
              </View>
              <DevBadge label={effective ? 'ACTIVE' : 'OFF'} tone={effective ? 'success' : 'default'} />
              {canAdminConfig ? (
                <Switch value={f.enabled} onValueChange={() => void handleToggle(f)} />
              ) : null}
            </View>
          </DevCard>
        );
      })}
      {flags.length === 0 ? <Text style={styles.empty}>No feature flags configured yet.</Text> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 14, paddingBottom: 32 },
  label: { fontSize: Typography.fontSize.xs, fontWeight: '700', color: Palette.text, marginBottom: 6 },
  input: {
    height: 42,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: Radius.sm,
    paddingHorizontal: 10,
    backgroundColor: Palette.background,
    color: Palette.text,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  key: { fontSize: Typography.fontSize.md, fontWeight: '700', color: Palette.text },
  meta: { fontSize: Typography.fontSize.xs, color: Palette.textMuted, marginTop: 2 },
  empty: { textAlign: 'center', color: Palette.textMuted, marginTop: 24 },
});
