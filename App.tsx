import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { supabase, getSupabaseAuthErrorMessage } from './src/config/supabase';
import {
  clearLocalUserData,
  fetchUserRole,
  purgeLegacyMockStorage,
  ensureOwnerProperty,
  resolveWorkspaceOwnerId,
} from './src/services/supabaseService';
import {
  APP_VERSION,
  clearDevSession,
  DEV_INACTIVITY_TIMEOUT_MS,
  fetchAppRuntimeConfig,
  isDevPortalUnlocked,
  loadDevSession,
  lockDevPortal,
  touchDevActivity,
  unlockDevPortal,
} from './src/services/devPortalService';
import {
  AppRuntimeProvider,
  setGlobalMaintenanceState,
} from './src/context/AppRuntimeContext';
import type { UserRole } from './src/types/appData';
import type { AppRuntimeConfig, DevSession } from './src/types/devPortal';
import LoadingScreen from './src/screens/LoadingScreen';
import LoginScreen from './src/screens/LoginScreen';
import OwnerDashboard from './src/screens/OwnerDashboard';
import CustomerDashboard from './src/screens/CustomerDashboard';
import MaintenanceScreen from './src/screens/MaintenanceScreen';
import ForceUpdateScreen from './src/screens/ForceUpdateScreen';
import SubscriptionLockedScreen from './src/screens/SubscriptionLockedScreen';
import UpdateAvailableBanner from './src/components/UpdateAvailableBanner';
import DevLoginScreen from './src/screens/dev/DevLoginScreen';
import DevPortalNavigator from './src/screens/dev/DevPortalNavigator';

interface AuthenticatedUser {
  uid: string;
  email: string;
  displayName?: string;
  role: UserRole;
}

const SPLASH_MIN_MS = 900;

const TENANT_SCOPED_ROLES: UserRole[] = ['tenant_operator', 'support', 'billing'];

export default function App() {
  const [isSplashDone, setIsSplashDone] = useState(false);
  const [isAuthReady, setIsAuthReady] = useState(false);
  const [currentUser, setCurrentUser] = useState<AuthenticatedUser | null>(null);
  const [workspaceOwnerId, setWorkspaceOwnerId] = useState<string | null>(null);
  const [devPortalUnlocked, setDevPortalUnlocked] = useState(false);
  const [showDevLogin, setShowDevLogin] = useState(false);
  const [devSession, setDevSession] = useState<DevSession | null>(null);
  const [devSessionReady, setDevSessionReady] = useState(false);
  const [runtimeConfig, setRuntimeConfig] = useState<AppRuntimeConfig>({
    tenantId: null,
    tenantSlug: null,
    maintenanceMode: false,
    maintenanceMessage: null,
    maintenanceUntil: null,
    minVersion: APP_VERSION,
    latestVersion: APP_VERSION,
    forceUpdate: false,
    updateAvailable: false,
    updateUrl: null,
    subscriptionActive: true,
    subscriptionExpiresAt: null,
    accessAllowed: true,
  });
  const [updateBannerDismissed, setUpdateBannerDismissed] = useState(false);

  const explicitRoleRef = useRef<{ uid: string; role: UserRole } | null>(null);
  const authHoldRef = useRef(false);
  const lastActivityTouchRef = useRef(0);

  const refreshRuntimeConfig = useCallback(async () => {
    const cfg = await fetchAppRuntimeConfig();
    setRuntimeConfig(cfg);
    setGlobalMaintenanceState(cfg.maintenanceMode, cfg.maintenanceMessage);
  }, []);

  const applyAuthenticatedUser = useCallback(async (user: AuthenticatedUser) => {
    let effectiveWorkspaceId = user.uid;
    if (TENANT_SCOPED_ROLES.includes(user.role)) {
      const resolved = await resolveWorkspaceOwnerId(user.uid);
      if (resolved) effectiveWorkspaceId = resolved;
    } else if (user.role === 'owner' || user.role === 'admin') {
      void ensureOwnerProperty(user.uid);
    }
    setWorkspaceOwnerId(effectiveWorkspaceId);
    setCurrentUser(user);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        await purgeLegacyMockStorage();
        const unlocked = await isDevPortalUnlocked();
        const session = await loadDevSession();
        if (cancelled) return;
        if (unlocked) setDevPortalUnlocked(true);
        if (session) {
          setDevSession(session);
          setDevPortalUnlocked(true);
        }
      } finally {
        if (!cancelled) setDevSessionReady(true);
      }
    })();
    void refreshRuntimeConfig();
    return () => {
      cancelled = true;
    };
  }, [refreshRuntimeConfig]);

  // Auto-lock dev portal & dev mode after 30 min inactivity
  useEffect(() => {
    if (!devPortalUnlocked && !devSession) return;
    const interval = setInterval(() => {
      void isDevPortalUnlocked().then(async (stillUnlocked) => {
        if (!stillUnlocked) {
          setDevPortalUnlocked(false);
          setShowDevLogin(false);
          setDevSession(null);
          await lockDevPortal();
        } else if (devSession) {
          const valid = await loadDevSession();
          if (!valid) {
            setDevSession(null);
          }
        }
      });
    }, 60_000);
    return () => clearInterval(interval);
  }, [devPortalUnlocked, devSession]);

  useEffect(() => {
    let isCancelled = false;

    const { data: authListener } = supabase.auth.onAuthStateChange(
      (event, session) => {
        if (isCancelled) return;
        const supabaseUser = session?.user;

        if (!supabaseUser) {
          if (event === 'SIGNED_OUT') {
            void clearLocalUserData();
          }
          if (authHoldRef.current) return;
          explicitRoleRef.current = null;
          setCurrentUser(null);
          setIsAuthReady(true);
          return;
        }

        if (authHoldRef.current) {
          return;
        }

        const uid = supabaseUser.id;
        const resolveUserRole = async () => {
          await purgeLegacyMockStorage();
          let resolvedRole: UserRole = 'owner';
          try {
            const remoteRole = await fetchUserRole(uid);
            if (remoteRole) {
              resolvedRole = remoteRole === 'admin' ? 'owner' : remoteRole;
            } else {
              const cached = await AsyncStorage.getItem(`@luvora_role_${uid}`);
              if (cached === 'customer' || cached === 'owner' || cached === 'admin') {
                resolvedRole = cached === 'admin' ? 'owner' : cached;
              }
            }
          } catch {
            try {
              const cached = await AsyncStorage.getItem(`@luvora_role_${uid}`);
              if (cached === 'customer' || cached === 'owner' || cached === 'admin') {
                resolvedRole = cached === 'admin' ? 'owner' : cached;
              }
            } catch {
              resolvedRole = 'owner';
            }
          }

          if (authHoldRef.current || isCancelled) return;

          const override = explicitRoleRef.current;
          const finalRole = override && override.uid === uid ? override.role : resolvedRole;

          const metadataName =
            (supabaseUser.user_metadata?.displayName as string | undefined) ||
            (supabaseUser.user_metadata?.full_name as string | undefined);

          await applyAuthenticatedUser({
            uid,
            email: supabaseUser.email ?? '',
            displayName: metadataName,
            role: finalRole,
          });
          setIsAuthReady(true);
          void refreshRuntimeConfig();
        };

        void resolveUserRole();
      }
    );

    return () => {
      isCancelled = true;
      authListener?.subscription?.unsubscribe();
    };
  }, [refreshRuntimeConfig, applyAuthenticatedUser]);

  useEffect(() => {
    const splashTimer = setTimeout(() => setIsSplashDone(true), SPLASH_MIN_MS);
    return () => clearTimeout(splashTimer);
  }, []);

  const handleDevPortalUnlock = useCallback(() => {
    void unlockDevPortal().then(() => {
      setDevPortalUnlocked(true);
      const title = 'Developer Mode Unlocked';
      const body = 'Developer Login is now available at the bottom of the sign-in screen for 30 minutes.';
      // Alert.alert does nothing on web, so the unlock looked like it failed there.
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        window.alert(`${title}\n\n${body}`);
      } else {
        Alert.alert(title, body);
      }
    });
  }, []);

  const handleDevActivity = useCallback(() => {
    const now = Date.now();
    if (now - lastActivityTouchRef.current > 15_000) {
      lastActivityTouchRef.current = now;
      void touchDevActivity();
    }
  }, []);

  const handleExitDevMode = useCallback(async () => {
    await clearDevSession();
    setDevSession(null);
    setShowDevLogin(false);
    await refreshRuntimeConfig();
  }, [refreshRuntimeConfig]);

  const handleLogout = useCallback(async () => {
    try {
      explicitRoleRef.current = null;
      authHoldRef.current = false;
      await supabase.auth.signOut().catch(() => {});
      await clearLocalUserData();
      setWorkspaceOwnerId(null);
      setCurrentUser(null);
    } catch (error) {
      Alert.alert(
        'Logout Failed',
        getSupabaseAuthErrorMessage(error, 'Could not sign out. Please try again.')
      );
    }
  }, []);

  const runtimeContextValue = useMemo(
    () => ({
      isMaintenanceMode: runtimeConfig.maintenanceMode,
      maintenanceMessage: runtimeConfig.maintenanceMessage,
      maintenanceUntil: runtimeConfig.maintenanceUntil,
      isUpdateAvailable: runtimeConfig.updateAvailable && !updateBannerDismissed,
      latestVersion: runtimeConfig.latestVersion,
      updateUrl: runtimeConfig.updateUrl,
      dismissUpdateBanner: () => setUpdateBannerDismissed(true),
    }),
    [runtimeConfig, updateBannerDismissed]
  );

  if (!isSplashDone || !isAuthReady || !devSessionReady) {
    return (
      <SafeAreaProvider>
        <StatusBar style="dark" />
        <LoadingScreen onDevPortalUnlock={handleDevPortalUnlock} />
      </SafeAreaProvider>
    );
  }

  // Dev Mode takes precedence so admins can manage maintenance/updates
  if (devSession) {
    return (
      <SafeAreaProvider>
        <StatusBar style="light" />
        <DevPortalNavigator
          session={devSession}
          onExitDevMode={() => void handleExitDevMode()}
          onActivity={handleDevActivity}
        />
      </SafeAreaProvider>
    );
  }

  if (showDevLogin) {
    return (
      <SafeAreaProvider>
        <StatusBar style="dark" />
        <DevLoginScreen
          onBack={() => setShowDevLogin(false)}
          onSuccess={(session) => {
            setDevSession(session);
            setShowDevLogin(false);
          }}
        />
      </SafeAreaProvider>
    );
  }

  if (runtimeConfig.forceUpdate) {
    return (
      <SafeAreaProvider>
        <StatusBar style="dark" />
        <ForceUpdateScreen
          minVersion={runtimeConfig.minVersion}
          latestVersion={runtimeConfig.latestVersion}
          updateUrl={runtimeConfig.updateUrl}
          onDevPortalUnlock={handleDevPortalUnlock}
        />
      </SafeAreaProvider>
    );
  }

  if (runtimeConfig.maintenanceMode) {
    return (
      <SafeAreaProvider>
        <StatusBar style="dark" />
        <MaintenanceScreen
          message={runtimeConfig.maintenanceMessage}
          until={runtimeConfig.maintenanceUntil}
          onRetry={() => void refreshRuntimeConfig()}
          onDevPortalUnlock={handleDevPortalUnlock}
        />
      </SafeAreaProvider>
    );
  }

  if (!runtimeConfig.accessAllowed) {
    return (
      <SafeAreaProvider>
        <StatusBar style="dark" />
        <SubscriptionLockedScreen
          active={runtimeConfig.subscriptionActive}
          expiresAt={runtimeConfig.subscriptionExpiresAt}
          onRetry={() => void refreshRuntimeConfig()}
          onDevPortalUnlock={handleDevPortalUnlock}
        />
      </SafeAreaProvider>
    );
  }

  return (
    <SafeAreaProvider>
      <AppRuntimeProvider value={runtimeContextValue}>
        <StatusBar style="dark" />
        {runtimeConfig.updateAvailable && !updateBannerDismissed ? (
          <UpdateAvailableBanner
            latestVersion={runtimeConfig.latestVersion}
            updateUrl={runtimeConfig.updateUrl}
            onDismiss={() => setUpdateBannerDismissed(true)}
          />
        ) : null}
        {currentUser ? (
          currentUser.role === 'customer' ? (
            <CustomerDashboard
              key={`customer-${currentUser.uid}`}
              uid={currentUser.uid}
              userEmail={currentUser.email}
              userName={currentUser.displayName}
              onLogout={handleLogout}
            />
          ) : (
            <OwnerDashboard
              key={`owner-${workspaceOwnerId ?? currentUser.uid}`}
              uid={workspaceOwnerId ?? currentUser.uid}
              isStaff={(workspaceOwnerId ?? currentUser.uid) !== currentUser.uid}
              userEmail={currentUser.email}
              userName={currentUser.displayName}
              onLogout={handleLogout}
            />
          )
        ) : (
          <LoginScreen
            onAuthHoldChange={(holding) => {
              authHoldRef.current = holding;
            }}
            onLoginSuccess={(user) => {
              explicitRoleRef.current = { uid: user.uid, role: user.role };
              void applyAuthenticatedUser({
                uid: user.uid,
                email: user.email,
                displayName: user.displayName,
                role: user.role,
              });
            }}
            devPortalUnlocked={devPortalUnlocked}
            onDevPortalUnlock={handleDevPortalUnlock}
            onOpenDevLogin={() => {
              void touchDevActivity();
              setShowDevLogin(true);
            }}
          />
        )}
      </AppRuntimeProvider>
    </SafeAreaProvider>
  );
}
