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
    title: 'Properties',
    modules: [
      { page: 'TenantList', label: 'Properties', icon: 'layers', roles: ['platform_admin'] },
      { page: 'NotificationComposer', label: 'Send notice', icon: 'bell' },
    ],
  },
  {
    title: 'Reports',
    modules: [
      { page: 'Reports', label: 'Income report', icon: 'bar-chart-2' },
    ],
  },
  {
    title: 'Tools',
    modules: [
      { page: 'SqlConsole', label: 'SQL Console', icon: 'terminal', roles: ['platform_admin'] },
      { page: 'RlsTester', label: 'Access tester', icon: 'lock', roles: ['platform_admin'] },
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

/** Plain-English names for roles shown in the dev portal. */
const ROLE_NAMES: Record<string, string> = {
  platform_admin: 'Platform admin',
  tenant_admin: 'Owner',
  owner: 'Owner',
  admin: 'Owner',
  tenant_operator: 'Staff',
  support: 'Support',
  billing: 'Billing',
  customer: 'Resident',
};

export function friendlyRoleName(role: string | null | undefined): string {
  if (!role) return 'Unknown';
  return ROLE_NAMES[role] ?? role.replace(/_/g, ' ');
}
