import React, { createContext, useContext } from 'react';
import type {
  DevPortalPage,
  DevSession,
  ImpersonationSession,
  Tenant,
} from '../../types/devPortal';

export interface ActiveImpersonation {
  session: ImpersonationSession;
  targetRole: string;
  targetUserId: string;
}

export interface DevPortalContextValue {
  session: DevSession;
  activeTenant: Tenant | null;
  setActiveTenant: (tenant: Tenant | null) => void;
  currentPage: DevPortalPage;
  navParams: Record<string, unknown>;
  navigate: (page: DevPortalPage, params?: Record<string, unknown>) => void;
  goBack: () => void;
  isPlatformAdmin: boolean;
  canAdminConfig: boolean;
  canWriteOps: boolean;
  canViewBilling: boolean;
  isReadOnlyRole: boolean;
  startImpersonationPreview: (imp: ActiveImpersonation) => void;
}

const DevPortalContext = createContext<DevPortalContextValue | null>(null);

export function DevPortalProvider({
  value,
  children,
}: {
  value: DevPortalContextValue;
  children: React.ReactNode;
}) {
  return <DevPortalContext.Provider value={value}>{children}</DevPortalContext.Provider>;
}

export function useDevPortal(): DevPortalContextValue {
  const ctx = useContext(DevPortalContext);
  if (!ctx) throw new Error('useDevPortal must be used within DevPortalProvider');
  return ctx;
}
