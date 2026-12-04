import { Feather } from '@expo/vector-icons';
import type { DevPortalRole } from '../../types/appData';
import type { DevPortalPage } from '../../types/devPortal';

export interface DevModuleDef {
  page: DevPortalPage;
  label: string;
  icon: keyof typeof Feather.glyphMap;
  roles?: DevPortalRole[];
}

export interface DevModuleGroup {
  title: string;
  modules: DevModuleDef[];
}

export const DEV_MODULE_GROUPS: DevModuleGroup[] = [
  {
    title: 'Overview',
    modules: [
      { page: 'Dashboard', label: 'Dashboard', icon: 'home' },
      { page: 'UsageDashboard', label: 'Subscription', icon: 'credit-card' },
    ],
  },
  {
    title: 'Apartments',
    modules: [
      { page: 'TenantList', label: 'Properties', icon: 'layers', roles: ['platform_admin'] },
      { page: 'NotificationComposer', label: 'Notify', icon: 'bell' },
    ],
  },
  {
    title: 'Data & Reports',
    modules: [
      { page: 'Reports', label: 'Reports', icon: 'bar-chart-2' },
    ],
  },
  {
    title: 'Platform',
    modules: [
      { page: 'SqlConsole', label: 'SQL Console', icon: 'terminal', roles: ['platform_admin'] },
      { page: 'RlsTester', label: 'RLS Tester', icon: 'lock', roles: ['platform_admin'] },
      { page: 'LogViewer', label: 'Logs & Health', icon: 'server' },
    ],
  },
];

const BILLING_ALLOWED: DevPortalPage[] = [
  'Dashboard',
  'UsageDashboard',
  'Reports',
  'AuditLog',
];

export function isModuleVisible(module: DevModuleDef, role: DevPortalRole): boolean {
  if (module.roles && !module.roles.includes(role)) return false;
  if (role === 'billing') return BILLING_ALLOWED.includes(module.page);
  return true;
}

export function getVisibleModuleGroups(role: DevPortalRole): DevModuleGroup[] {
  return DEV_MODULE_GROUPS.map((group) => ({
    ...group,
    modules: group.modules.filter((module) => isModuleVisible(module, role)),
  })).filter((group) => group.modules.length > 0);
}

export function getVisibleModuleList(role: DevPortalRole, includeDashboard = false): DevModuleDef[] {
  return getVisibleModuleGroups(role)
    .flatMap((group) => group.modules)
    .filter((module) => includeDashboard || module.page !== 'Dashboard');
}
