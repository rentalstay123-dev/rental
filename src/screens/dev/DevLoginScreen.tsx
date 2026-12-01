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
import LuvoraLogo from '../../components/LuvoraLogo';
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
  const [isEmailFocused, setIsEmailFocused] = useState(false);
  const [isPasswordFocused, setIsPasswordFocused] = useState(false);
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
        setErrorMsg('Access denied. Elevated developer or tenant admin role required.');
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
        style={styles.keyboardContainer}
      >
        <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
          <View style={styles.headerSection}>
            <LuvoraLogo size={120} />
          </View>

          <View style={styles.cardContainer}>
            <Text style={styles.welcomeTitle}>Developer Portal</Text>
            <Text style={styles.welcomeSubtitle}>Sign in with your elevated Luvora credentials</Text>

            {errorMsg ? (
              <View style={styles.errorBanner}>
                <Text style={styles.errorBannerText}>{errorMsg}</Text>
              </View>
            ) : null}

            {mfaFactorId ? (
              <>
                <View style={styles.inputGroup}>
                  <Text style={styles.inputLabel}>Authenticator TOTP Code</Text>
                  <View style={styles.inputContainer}>
                    <Feather name="shield" size={Typography.iconSize.base} color={Palette.primary} style={styles.leftIcon} />
                    <TextInput
                      style={styles.textInput}
                      placeholder="6-digit code"
                      placeholderTextColor={Palette.textMuted}
                      keyboardType="number-pad"
                      maxLength={6}
                      value={mfaCode}
                      onChangeText={setMfaCode}
                    />
                  </View>
                </View>

                <TouchableOpacity
                  style={[styles.signInButton, loading && styles.signInButtonDisabled]}
                  onPress={handleVerifyMfa}
                  disabled={loading}
                  activeOpacity={0.88}
                >
                  {loading ? (
                    <ActivityIndicator color={Palette.surface} size="small" />
                  ) : (
                    <Text style={styles.signInButtonText}>Verify MFA & Sign in</Text>
                  )}
                </TouchableOpacity>
              </>
            ) : (
              <>
                <View style={styles.inputGroup}>
                  <Text style={styles.inputLabel}>Email address</Text>
                  <View
                    style={[
                      styles.inputContainer,
                      isEmailFocused && styles.inputContainerFocused,
                    ]}
                  >
                    <Feather
                      name="mail"
                      size={Typography.iconSize.base}
                      color={Palette.primary}
                      style={styles.leftIcon}
                    />
                    <TextInput
                      style={styles.textInput}
                      placeholder="Enter your developer email"
                      placeholderTextColor={Palette.textMuted}
                      keyboardType="email-address"
                      autoCapitalize="none"
                      autoCorrect={false}
                      value={email}
                      onChangeText={(value) => {
                        setEmail(value);
                        if (errorMsg) setErrorMsg(null);
                      }}
                      onFocus={() => setIsEmailFocused(true)}
                      onBlur={() => setIsEmailFocused(false)}
                    />
                  </View>
                </View>

                <View style={styles.passwordGroup}>
                  <Text style={styles.inputLabel}>Password</Text>
                  <View
                    style={[
                      styles.inputContainer,
                      isPasswordFocused && styles.inputContainerFocused,
                    ]}
                  >
                    <Feather
                      name="lock"
                      size={Typography.iconSize.base}
                      color={Palette.primary}
                      style={styles.leftIcon}
                    />
                    <TextInput
                      style={styles.textInput}
                      placeholder="Enter your password"
                      placeholderTextColor={Palette.textMuted}
                      secureTextEntry={!isPasswordVisible}
                      autoCapitalize="none"
                      autoCorrect={false}
                      value={password}
                      onChangeText={(value) => {
                        setPassword(value);
                        if (errorMsg) setErrorMsg(null);
                      }}
                      onFocus={() => setIsPasswordFocused(true)}
                      onBlur={() => setIsPasswordFocused(false)}
                    />
                    <TouchableOpacity
                      onPress={() => setIsPasswordVisible(!isPasswordVisible)}
                      hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                      activeOpacity={0.7}
                    >
                      <Feather
                        name={isPasswordVisible ? 'eye-off' : 'eye'}
                        size={Typography.iconSize.base}
                        color={Palette.primary}
                      />
                    </TouchableOpacity>
                  </View>
                </View>

                <TouchableOpacity
                  style={[styles.signInButton, loading && styles.signInButtonDisabled]}
                  onPress={handleDevSignIn}
                  disabled={loading}
                  activeOpacity={0.88}
                >
                  {loading ? (
                    <ActivityIndicator color={Palette.surface} size="small" />
                  ) : (
                    <View style={styles.signInButtonContent}>
                      <Text style={styles.signInButtonText}>Sign in</Text>
                      <Feather
                        name="arrow-right"
                        size={Typography.iconSize.base}
                        color={Palette.surface}
                        style={styles.signInButtonArrow}
                      />
                    </View>
                  )}
                </TouchableOpacity>
              </>
            )}

            <TouchableOpacity style={styles.backRow} onPress={onBack} activeOpacity={0.7}>
              <Text style={styles.backText}>Return to standard login</Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Palette.background },
  keyboardContainer: { flex: 1 },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 22,
    paddingVertical: 24,
  },
  headerSection: { alignItems: 'center', marginBottom: 20 },
  cardContainer: {
    width: '100%',
    maxWidth: 440,
    alignSelf: 'center',
    backgroundColor: Palette.surface,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Palette.border,
    paddingHorizontal: 22,
    paddingVertical: 26,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 3,
    elevation: 1,
  },
  welcomeTitle: {
    fontSize: Typography.fontSize.xxl,
    fontWeight: '800',
    color: Palette.text,
    textAlign: 'center',
    marginBottom: 4,
    letterSpacing: -0.3,
  },
  welcomeSubtitle: {
    fontSize: Typography.fontSize.sm,
    color: Palette.textSecondary,
    textAlign: 'center',
    marginBottom: 24,
  },
  errorBanner: {
    backgroundColor: Palette.status.overdue.bg,
    borderRadius: Radius.sm,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 14,
  },
  errorBannerText: {
    color: Palette.status.overdue.text,
    fontSize: Typography.fontSize.xs,
    fontWeight: '600',
    lineHeight: 18,
  },
  inputGroup: { marginBottom: 16 },
  passwordGroup: { marginBottom: 20 },
  inputLabel: {
    fontSize: Typography.fontSize.sm,
    fontWeight: '600',
    color: Palette.text,
    marginBottom: 6,
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 50,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: Radius.sm,
    backgroundColor: Palette.surface,
    paddingHorizontal: 14,
  },
  inputContainerFocused: { borderColor: Palette.primary },
  leftIcon: { marginRight: 10 },
  textInput: {
    flex: 1,
    fontSize: Typography.fontSize.base,
    color: Palette.text,
    paddingVertical: 0,
  },
  signInButton: {
    height: 50,
    backgroundColor: Palette.primary,
    borderRadius: Radius.sm,
    justifyContent: 'center',
    alignItems: 'center',
  },
  signInButtonDisabled: { opacity: 0.75 },
  signInButtonContent: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  signInButtonText: {
    color: Palette.surface,
    fontSize: Typography.fontSize.md,
    fontWeight: '700',
    marginRight: 8,
  },
  signInButtonArrow: { marginTop: 1 },
  backRow: { marginTop: 20, alignItems: 'center' },
  backText: { fontSize: Typography.fontSize.sm, fontWeight: '700', color: Palette.primary },
});
