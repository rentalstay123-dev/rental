import React, { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getSupabaseAuthErrorMessage, supabase } from '../../config/supabase';
import { Palette, Radius, Typography } from '../../constants/theme';
import {
  logAppEvent,
  recordAuditLog,
  resolveCallerTenantId,
  saveDevSession,
  verifyMfaTotp,
} from '../../services/devPortalService';
import { fetchUserRole } from '../../services/supabaseService';
import { isDevPortalRole } from '../../types/appData';
import type { DevSession } from '../../types/devPortal';

interface DevLoginScreenProps {
  onBack: () => void;
  onSuccess: (session: DevSession) => void;
}

export default function DevLoginScreen({ onBack, onSuccess }: DevLoginScreenProps) {
  const insets = useSafeAreaInsets();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mfaFactorId, setMfaFactorId] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [pendingSession, setPendingSession] = useState<DevSession | null>(null);
  const [isPasswordVisible, setIsPasswordVisible] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const finalizeLogin = async (session: DevSession) => {
    await saveDevSession(session);
    void recordAuditLog({
      tenantId: session.tenantId,
      actorUserId: session.uid,
      actorRole: session.role,
      action: 'dev_portal_login',
      entityType: 'auth',
      entityId: session.uid,
    });
    void logAppEvent({
      tenantId: session.tenantId,
      userId: session.uid,
      level: 'info',
      source: 'dev-auth',
      message: `Developer portal sign-in (${session.role})`,
    });
    onSuccess(session);
  };

  const handleDevSignIn = async () => {
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setErrorMsg('Developer email and password are required.');
      return;
    }

    setErrorMsg(null);
    setLoading(true);
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: trimmedEmail,
        password,
      });
      if (error) throw error;
      if (!data.user) throw new Error('No user returned');

      const uid = data.user.id;
      const role = await fetchUserRole(uid);
      if (!isDevPortalRole(role)) {
        await supabase.auth.signOut().catch(() => {});
        void logAppEvent({
          userId: uid,
          level: 'warn',
          source: 'dev-auth',
          message: `Access denied for non-dev role: ${role ?? 'unknown'}`,
        });
        setErrorMsg('Access denied. Elevated developer or property admin role required.');
        return;
      }

      const tenantId = await resolveCallerTenantId(uid);
      const now = Date.now();
      const devSession: DevSession = {
        uid,
        email: data.user.email ?? trimmedEmail,
        displayName:
          (data.user.user_metadata?.displayName as string | undefined) ||
          (data.user.user_metadata?.full_name as string | undefined),
        role,
        tenantId,
        loginAt: now,
        lastActivityAt: now,
        mfaVerified: false,
      };

      // Enforce MFA if user has a verified TOTP factor enrolled
      try {
        const { data: factors } = await supabase.auth.mfa.listFactors();
        const verifiedTotp = factors?.totp?.find((f) => f.status === 'verified');
        if (verifiedTotp) {
          setMfaFactorId(verifiedTotp.id);
          setPendingSession(devSession);
          return;
        }
      } catch {
        // MFA not enabled on project or no factors enrolled
      }

      await finalizeLogin(devSession);
    } catch (err) {
      setErrorMsg(getSupabaseAuthErrorMessage(err, 'Developer authentication failed.'));
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyMfa = async () => {
    if (!mfaFactorId || !pendingSession || !mfaCode.trim()) {
      setErrorMsg('Enter your 6-digit authenticator code.');
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      await verifyMfaTotp(mfaFactorId, mfaCode);
      await finalizeLogin({ ...pendingSession, mfaVerified: true });
    } catch (err) {
      setErrorMsg(getSupabaseAuthErrorMessage(err, 'Invalid MFA code.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={[styles.container, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1 }}
      >
        <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
          <TouchableOpacity style={styles.backRow} onPress={onBack} activeOpacity={0.7}>
            <Feather name="chevron-left" size={18} color={Palette.primary} />
            <Text style={styles.backText}>Back to standard login</Text>
          </TouchableOpacity>

          <View style={styles.card}>
            <View style={styles.shieldBadge}>
              <Feather name="shield" size={22} color={Palette.primary} />
            </View>
            <Text style={styles.title}>Developer Portal</Text>
            <Text style={styles.subtitle}>
              Restricted access for platform admins, property admins, operators, support, and billing.
            </Text>

            {errorMsg ? (
              <View style={styles.errorBox}>
                <Feather name="alert-circle" size={15} color={Palette.status.overdue.text} />
                <Text style={styles.errorText}>{errorMsg}</Text>
              </View>
            ) : null}

            {mfaFactorId ? (
              <>
                <Text style={styles.label}>Authenticator TOTP Code</Text>
                <TextInput
                  style={styles.input}
                  placeholder="6-digit code"
                  placeholderTextColor={Palette.textMuted}
                  keyboardType="number-pad"
                  maxLength={6}
                  value={mfaCode}
                  onChangeText={setMfaCode}
                />
                <TouchableOpacity
                  style={styles.primaryBtn}
                  onPress={handleVerifyMfa}
                  disabled={loading}
                  activeOpacity={0.85}
                >
                  {loading ? (
                    <ActivityIndicator color={Palette.onPrimary} size="small" />
                  ) : (
                    <Text style={styles.primaryBtnText}>Verify MFA & Enter Portal</Text>
                  )}
                </TouchableOpacity>
              </>
            ) : (
              <>
                <Text style={styles.label}>Developer Email</Text>
                <TextInput
                  style={styles.input}
                  placeholder="admin@luvora.dev"
                  placeholderTextColor={Palette.textMuted}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoCorrect={false}
                  value={email}
                  onChangeText={setEmail}
                />

                <Text style={styles.label}>Password</Text>
                <View style={styles.passwordWrap}>
                  <TextInput
                    style={styles.passwordInput}
                    placeholder="Enter developer password"
                    placeholderTextColor={Palette.textMuted}
                    secureTextEntry={!isPasswordVisible}
                    autoCapitalize="none"
                    value={password}
                    onChangeText={setPassword}
                  />
                  <TouchableOpacity onPress={() => setIsPasswordVisible((v) => !v)}>
                    <Feather
                      name={isPasswordVisible ? 'eye-off' : 'eye'}
                      size={18}
                      color={Palette.primary}
                    />
                  </TouchableOpacity>
                </View>

                <TouchableOpacity
                  style={styles.primaryBtn}
                  onPress={handleDevSignIn}
                  disabled={loading}
                  activeOpacity={0.85}
                >
                  {loading ? (
                    <ActivityIndicator color={Palette.onPrimary} size="small" />
                  ) : (
                    <Text style={styles.primaryBtnText}>Authenticate to Portal</Text>
                  )}
                </TouchableOpacity>
              </>
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Palette.background,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 22,
    paddingVertical: 24,
  },
  backRow: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'center',
    width: '100%',
    maxWidth: 440,
    marginBottom: 14,
    gap: 6,
  },
  backText: {
    fontSize: Typography.fontSize.sm,
    fontWeight: '700',
    color: Palette.primary,
  },
  card: {
    width: '100%',
    maxWidth: 440,
    alignSelf: 'center',
    backgroundColor: Palette.surface,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: 24,
  },
  shieldBadge: {
    width: 48,
    height: 48,
    borderRadius: Radius.pill,
    backgroundColor: Palette.iconBg,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    marginBottom: 12,
  },
  title: {
    fontSize: Typography.fontSize.xxl,
    fontWeight: '800',
    color: Palette.text,
    textAlign: 'center',
    marginBottom: 6,
  },
  subtitle: {
    fontSize: Typography.fontSize.sm,
    color: Palette.textMuted,
    textAlign: 'center',
    marginBottom: 20,
    lineHeight: Typography.lineHeight.sm,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Palette.status.overdue.bg,
    borderRadius: Radius.sm,
    padding: 10,
    marginBottom: 14,
  },
  errorText: {
    flex: 1,
    color: Palette.status.overdue.text,
    fontSize: Typography.fontSize.sm,
    fontWeight: '600',
  },
  label: {
    fontSize: Typography.fontSize.sm,
    fontWeight: '600',
    color: Palette.text,
    marginBottom: 6,
  },
  input: {
    height: 48,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: Radius.sm,
    paddingHorizontal: 14,
    fontSize: Typography.fontSize.base,
    color: Palette.text,
    backgroundColor: Palette.background,
    marginBottom: 14,
  },
  passwordWrap: {
    height: 48,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: Radius.sm,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Palette.background,
    marginBottom: 18,
  },
  passwordInput: {
    flex: 1,
    fontSize: Typography.fontSize.base,
    color: Palette.text,
  },
  primaryBtn: {
    height: 48,
    backgroundColor: Palette.primary,
    borderRadius: Radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: {
    color: Palette.onPrimary,
    fontSize: Typography.fontSize.md,
    fontWeight: '700',
  },
});
