import React, { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { Palette, Radius, Typography } from '../../constants/theme';
import {
  enrollMfaTotp,
  fetchTenantOwnerWorkspaces,
  invokeDevAdmin,
  listAppVersions,
  listFeatureFlags,
  updateOwnerWorkspaceColumn,
  updateTenantConfig,
  upsertAppVersion,
  upsertFeatureFlag,
  verifyMfaTotp,
} from '../../services/devPortalService';
import type { AppVersionConfig, FeatureFlag } from '../../types/devPortal';
import { useDevPortal } from './DevPortalContext';
import { DevBadge, DevButton, DevCard, DevPageHeader, DevToastBanner } from './DevUiPrimitives';

export default function DevConfigEditor({ embedded = false }: { embedded?: boolean }) {
  const { activeTenant, setActiveTenant, session, goBack, canAdminConfig, isPlatformAdmin } = useDevPortal();
  const tenantId = activeTenant?.id ?? session.tenantId;

  const [currency, setCurrency] = useState(activeTenant?.currency ?? 'INR');
  const [timezone, setTimezone] = useState(activeTenant?.timezone ?? 'Asia/Kolkata');
  const [brandColor, setBrandColor] = useState(activeTenant?.brand_color ?? '#4B0082');
  const [logoUrl, setLogoUrl] = useState(activeTenant?.logo_url ?? '');
  const [rentCycleDay, setRentCycleDay] = useState('1st of month');
  const [welcomeSubject, setWelcomeSubject] = useState(
    activeTenant?.config?.emailTemplates?.welcomeSubject ?? 'Welcome to Rentit'
  );
  const [maintenanceMode, setMaintenanceMode] = useState(activeTenant?.maintenance_mode ?? false);
  const [maintenanceMessage, setMaintenanceMessage] = useState(
    activeTenant?.maintenance_message ?? ''
  );
  const [maintenanceUntil, setMaintenanceUntil] = useState(
    activeTenant?.maintenance_until ?? ''
  );
  const [schedStart, setSchedStart] = useState(
    activeTenant?.config?.scheduledMaintenance?.startAt ?? ''
  );
  const [schedEnd, setSchedEnd] = useState(
    activeTenant?.config?.scheduledMaintenance?.endAt ?? ''
  );
  const [forceUpdate, setForceUpdate] = useState(activeTenant?.force_update ?? false);
  const [minIos, setMinIos] = useState(activeTenant?.min_app_version_ios ?? '1.0.0');
  const [minAndroid, setMinAndroid] = useState(activeTenant?.min_app_version_android ?? '1.0.0');
  const [minWeb, setMinWeb] = useState(activeTenant?.min_app_version_web ?? '1.0.0');
  const [latestVer, setLatestVer] = useState('1.0.0');
  const [updateUrl, setUpdateUrl] = useState('');

  const [flags, setFlags] = useState<FeatureFlag[]>([]);
  const [newFlagKey, setNewFlagKey] = useState('');
  const [newFlagRollout, setNewFlagRollout] = useState('100');

  const [mfaSecret, setMfaSecret] = useState<string | null>(null);
  const [mfaFactorId, setMfaFactorId] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState('');

  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  const reloadFlags = useCallback(async () => {
    const fl = await listFeatureFlags(tenantId).catch(() => []);
    setFlags(fl);
  }, [tenantId]);

  useEffect(() => {
    let active = true;
    void Promise.all([
      fetchTenantOwnerWorkspaces(tenantId).catch(() => []),
      listFeatureFlags(tenantId).catch(() => []),
      listAppVersions(tenantId).catch(() => []),
    ]).then(([wss, fl, vers]) => {
      if (!active) return;
      if (wss[0]?.settings?.rentCycleDay) {
        setRentCycleDay(wss[0].settings.rentCycleDay);
      }
      setFlags(fl);
      const webOrIos = (vers as AppVersionConfig[])[0];
      if (webOrIos) {
        setLatestVer(webOrIos.latest_version);
        setUpdateUrl(webOrIos.update_url ?? '');
      }
    });
    return () => {
      active = false;
    };
  }, [tenantId]);

  const handleSaveConfig = async () => {
    if (!activeTenant || !canAdminConfig) return;
    setSaving(true);
    try {
      const updated = await updateTenantConfig(
        activeTenant.id,
        {
          currency: currency.trim() || 'INR',
          timezone: timezone.trim() || 'Asia/Kolkata',
          brand_color: brandColor.trim() || '#4B0082',
          logo_url: logoUrl.trim() || null,
          maintenance_mode: maintenanceMode,
          maintenance_message: maintenanceMessage.trim() || null,
          maintenance_until: maintenanceUntil.trim() || null,
          force_update: forceUpdate,
          min_app_version_ios: minIos.trim() || '1.0.0',
          min_app_version_android: minAndroid.trim() || '1.0.0',
          min_app_version_web: minWeb.trim() || '1.0.0',
          config: {
            ...(activeTenant.config ?? {}),
            emailTemplates: {
              ...(activeTenant.config?.emailTemplates ?? {}),
              welcomeSubject: welcomeSubject.trim(),
            },
            scheduledMaintenance: schedStart.trim()
              ? {
                  startAt: schedStart.trim(),
                  endAt: schedEnd.trim() || undefined,
                  message: maintenanceMessage.trim() || 'Scheduled maintenance',
                }
              : undefined,
          },
        },
        { uid: session.uid, role: session.role },
        'Updated property config, maintenance & version policy'
      );
      setActiveTenant(updated);

      const wss = await fetchTenantOwnerWorkspaces(activeTenant.id).catch(() => []);
      if (wss[0]) {
        await updateOwnerWorkspaceColumn({
          ownerUserId: wss[0].user_id,
          tenantId: activeTenant.id,
          column: 'settings',
          value: { ...wss[0].settings, rentCycleDay: rentCycleDay.trim() || '1st of month' },
          actor: { uid: session.uid, role: session.role },
          action: 'sync_rent_cycle_day',
        });
      }

      for (const plat of ['ios', 'android', 'web'] as const) {
        const minV = plat === 'ios' ? minIos : plat === 'android' ? minAndroid : minWeb;
        await upsertAppVersion(
          {
            tenant_id: activeTenant.id,
            platform: plat,
            min_version: minV.trim() || '1.0.0',
            latest_version: latestVer.trim() || minV.trim() || '1.0.0',
            force_update: forceUpdate,
            update_url: updateUrl.trim() || null,
          },
          { uid: session.uid, role: session.role }
        ).catch(() => {});
      }

      setToast({ msg: 'Property settings & update rules saved.', type: 'success' });
    } catch (err) {
      setToast({ msg: err instanceof Error ? err.message : 'Save failed', type: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleFlag = async (flag: FeatureFlag) => {
    if (!canAdminConfig) return;
    try {
      await upsertFeatureFlag(
        { ...flag, enabled: !flag.enabled },
        { uid: session.uid, role: session.role }
      );
      await reloadFlags();
    } catch (err) {
      setToast({ msg: err instanceof Error ? err.message : 'Flag toggle failed', type: 'error' });
    }
  };

  const handleAddFlag = async () => {
    if (!newFlagKey.trim()) return;
    try {
      await upsertFeatureFlag(
        {
          key: newFlagKey.trim().toLowerCase().replace(/\s+/g, '_'),
          tenant_id: isPlatformAdmin ? null : tenantId ?? null,
          enabled: true,
          rollout_pct: Math.max(0, Math.min(100, parseInt(newFlagRollout, 10) || 100)),
          description: 'Created from DevConfigEditor',
        },
        { uid: session.uid, role: session.role }
      );
      setNewFlagKey('');
      await reloadFlags();
      setToast({ msg: 'Feature flag saved.', type: 'success' });
    } catch (err) {
      setToast({ msg: err instanceof Error ? err.message : 'Flag create failed', type: 'error' });
    }
  };

  const handleEnrollMfa = async () => {
    try {
      const res = await enrollMfaTotp();
      setMfaFactorId(res.factorId);
      setMfaSecret(res.secret);
      setToast({ msg: 'Scan/enter TOTP secret in your authenticator app.', type: 'success' });
    } catch (err) {
      setToast({ msg: err instanceof Error ? err.message : 'MFA enroll failed', type: 'error' });
    }
  };

  const handleVerifyMfa = async () => {
    if (!mfaFactorId || !mfaCode.trim()) return;
    try {
      await verifyMfaTotp(mfaFactorId, mfaCode);
      setMfaSecret(null);
      setMfaCode('');
      setToast({ msg: 'Admin MFA TOTP verified & active!', type: 'success' });
    } catch (err) {
      setToast({ msg: err instanceof Error ? err.message : 'MFA verify failed', type: 'error' });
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
          title="Config, Maintenance & Updates"
          subtitle={activeTenant ? activeTenant.name : 'Global'}
          onBack={goBack}
        />
      ) : null}
      <DevToastBanner message={toast?.msg ?? null} type={toast?.type} onDismiss={() => setToast(null)} />

      <DevCard>
        <Text style={styles.cardTitle}>Property Settings & Branding</Text>
        <Text style={styles.label}>Currency</Text>
        <TextInput style={styles.input} value={currency} onChangeText={setCurrency} />
        <Text style={styles.label}>Timezone</Text>
        <TextInput style={styles.input} value={timezone} onChangeText={setTimezone} />
        <Text style={styles.label}>Rent Cycle Day (settings.rentCycleDay)</Text>
        <TextInput style={styles.input} value={rentCycleDay} onChangeText={setRentCycleDay} />
        <Text style={styles.label}>Brand Color</Text>
        <TextInput style={styles.input} value={brandColor} onChangeText={setBrandColor} />
        <Text style={styles.label}>Logo URL</Text>
        <TextInput style={styles.input} value={logoUrl} onChangeText={setLogoUrl} />
        <Text style={styles.label}>Welcome Email Subject</Text>
        <TextInput style={styles.input} value={welcomeSubject} onChangeText={setWelcomeSubject} />
      </DevCard>

      <DevCard>
        <Text style={styles.cardTitle}>Maintenance Mode & Scheduling</Text>
        <View style={styles.switchRow}>
          <Text style={styles.switchLabel}>Maintenance Mode Active</Text>
          <Switch value={maintenanceMode} onValueChange={setMaintenanceMode} />
        </View>
        <Text style={styles.label}>Maintenance Message</Text>
        <TextInput style={styles.input} value={maintenanceMessage} onChangeText={setMaintenanceMessage} placeholder="Scheduled upgrade in progress..." placeholderTextColor={Palette.textMuted} />
        <Text style={styles.label}>Maintenance Until (ISO timestamp)</Text>
        <TextInput style={styles.input} value={maintenanceUntil} onChangeText={setMaintenanceUntil} placeholder="2026-12-01T04:00:00Z" placeholderTextColor={Palette.textMuted} />
        <Text style={styles.label}>Scheduled Start (ISO, for pg_cron)</Text>
        <TextInput style={styles.input} value={schedStart} onChangeText={setSchedStart} placeholder="2026-12-01T02:00:00Z" placeholderTextColor={Palette.textMuted} />
        <Text style={styles.label}>Scheduled End (ISO)</Text>
        <TextInput style={styles.input} value={schedEnd} onChangeText={setSchedEnd} placeholder="2026-12-01T04:00:00Z" placeholderTextColor={Palette.textMuted} />

        {canAdminConfig ? (
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <DevButton
              label="Notify 24h"
              small
              variant="secondary"
              onPress={() =>
                void invokeDevAdmin('notify_scheduled_maintenance', {
                  tenantId,
                  leadWindow: '24h',
                  message: maintenanceMessage || 'Maintenance scheduled in 24 hours.',
                }).then(() => setToast({ msg: 'Sent 24h maintenance alert.', type: 'success' }))
              }
            />
            <DevButton
              label="Notify 1h"
              small
              variant="secondary"
              onPress={() =>
                void invokeDevAdmin('notify_scheduled_maintenance', {
                  tenantId,
                  leadWindow: '1h',
                  message: maintenanceMessage || 'Maintenance starts in 1 hour.',
                }).then(() => setToast({ msg: 'Sent 1h maintenance alert.', type: 'success' }))
              }
            />
          </View>
        ) : null}
      </DevCard>

      <DevCard>
        <Text style={styles.cardTitle}>Force Update & App Versions</Text>
        <View style={styles.switchRow}>
          <Text style={styles.switchLabel}>Enforce Minimum Version (Force Update)</Text>
          <Switch value={forceUpdate} onValueChange={setForceUpdate} />
        </View>
        <Text style={styles.label}>Min iOS / Android / Web Versions</Text>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <TextInput style={[styles.input, { flex: 1 }]} value={minIos} onChangeText={setMinIos} placeholder="iOS" />
          <TextInput style={[styles.input, { flex: 1 }]} value={minAndroid} onChangeText={setMinAndroid} placeholder="Android" />
          <TextInput style={[styles.input, { flex: 1 }]} value={minWeb} onChangeText={setMinWeb} placeholder="Web" />
        </View>
        <Text style={styles.label}>Latest Version & Store URL</Text>
        <TextInput style={styles.input} value={latestVer} onChangeText={setLatestVer} placeholder="1.0.0" />
        <TextInput style={styles.input} value={updateUrl} onChangeText={setUpdateUrl} placeholder="https://apps.apple.com/..." placeholderTextColor={Palette.textMuted} />

        {canAdminConfig ? (
          <DevButton label="Save All Config Changes" icon="save" loading={saving} onPress={() => void handleSaveConfig()} />
        ) : null}
      </DevCard>

      <DevCard>
        <Text style={styles.cardTitle}>Feature Flags (Global & Per-Property)</Text>
        {canAdminConfig ? (
          <View style={styles.flagAddRow}>
            <TextInput
              style={[styles.input, { flex: 1, marginBottom: 0 }]}
              value={newFlagKey}
              onChangeText={setNewFlagKey}
              placeholder="flag_key"
              placeholderTextColor={Palette.textMuted}
            />
            <TextInput
              style={[styles.input, { width: 64, marginBottom: 0 }]}
              value={newFlagRollout}
              onChangeText={setNewFlagRollout}
              keyboardType="numeric"
              placeholder="100"
            />
            <DevButton label="Add" small onPress={() => void handleAddFlag()} />
          </View>
        ) : null}
        {flags.map((f) => (
          <View key={f.id} style={styles.flagRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.flagKey}>{f.key}</Text>
              <Text style={styles.flagMeta}>
                {f.tenant_id ? 'Property Override' : 'Global'} · Rollout {f.rollout_pct}%
              </Text>
            </View>
            <DevBadge label={f.enabled ? 'ON' : 'OFF'} tone={f.enabled ? 'success' : 'default'} />
            {canAdminConfig ? (
              <Switch value={f.enabled} onValueChange={() => void handleToggleFlag(f)} />
            ) : null}
          </View>
        ))}
      </DevCard>

      <DevCard>
        <Text style={styles.cardTitle}>Admin MFA (Supabase Auth TOTP)</Text>
        <DevButton label="Enroll TOTP MFA" small variant="secondary" icon="lock" onPress={() => void handleEnrollMfa()} />
        {mfaSecret ? (
          <View style={{ marginTop: 10 }}>
            <Text style={styles.flagMeta}>Secret: {mfaSecret}</Text>
            <TextInput
              style={[styles.input, { marginTop: 8 }]}
              value={mfaCode}
              onChangeText={setMfaCode}
              keyboardType="number-pad"
              placeholder="Enter 6-digit code"
            />
            <DevButton label="Verify MFA Code" small onPress={() => void handleVerifyMfa()} />
          </View>
        ) : null}
      </DevCard>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 14, paddingBottom: 32 },
  cardTitle: { fontSize: Typography.fontSize.md, fontWeight: '800', color: Palette.text, marginBottom: 10 },
  label: { fontSize: Typography.fontSize.xs, fontWeight: '700', color: Palette.text, marginBottom: 4 },
  input: {
    height: 42,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: Radius.sm,
    paddingHorizontal: 10,
    backgroundColor: Palette.background,
    color: Palette.text,
    marginBottom: 10,
  },
  switchRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  switchLabel: { fontSize: Typography.fontSize.sm, fontWeight: '700', color: Palette.text, flex: 1 },
  flagAddRow: { flexDirection: 'row', gap: 8, alignItems: 'center', marginBottom: 12 },
  flagRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: Palette.divider,
  },
  flagKey: { fontSize: Typography.fontSize.sm, fontWeight: '700', color: Palette.text },
  flagMeta: { fontSize: Typography.fontSize.xs, color: Palette.textMuted },
});
