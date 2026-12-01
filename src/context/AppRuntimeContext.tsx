import React, { createContext, useContext } from 'react';

let globalMaintenanceMode = false;
let globalMaintenanceMessage: string | null = null;

export function setGlobalMaintenanceState(enabled: boolean, message: string | null = null): void {
  globalMaintenanceMode = enabled;
  globalMaintenanceMessage = message;
}

export function isGlobalMaintenanceActive(): boolean {
  return globalMaintenanceMode;
}

export function getGlobalMaintenanceMessage(): string {
  return globalMaintenanceMessage || 'Maintenance mode is active. Writes are temporarily paused.';
}

export interface AppRuntimeContextValue {
  isMaintenanceMode: boolean;
  maintenanceMessage: string | null;
  maintenanceUntil: string | null;
  isUpdateAvailable: boolean;
  latestVersion: string;
  updateUrl: string | null;
  dismissUpdateBanner: () => void;
}

const AppRuntimeContext = createContext<AppRuntimeContextValue>({
  isMaintenanceMode: false,
  maintenanceMessage: null,
  maintenanceUntil: null,
  isUpdateAvailable: false,
  latestVersion: '1.0.0',
  updateUrl: null,
  dismissUpdateBanner: () => {},
});

export function AppRuntimeProvider({
  value,
  children,
}: {
  value: AppRuntimeContextValue;
  children: React.ReactNode;
}) {
  return <AppRuntimeContext.Provider value={value}>{children}</AppRuntimeContext.Provider>;
}

export function useAppRuntime(): AppRuntimeContextValue {
  return useContext(AppRuntimeContext);
}
