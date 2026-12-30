// ---------------------------------------------------------------------------
// Role-based access control.
//
// Workshop roles (Admin, Service Manager, Service Advisor, Viewer) get a set of
// permissions such as `jobcards.edit`. The defaults below match how the app
// behaved before permissions were configurable; a workshop Admin can change
// them per role (stored on the Tenant). Admin always has everything, so a
// workshop can never lock itself out.
//
// Platform staff (people running GarageBabu itself) have a separate platform
// role: owner, admin, support or viewer.
// ---------------------------------------------------------------------------

export interface PermissionModule {
  key: string;
  label: string;
  actions: { key: string; label: string }[];
}

const VIEW = { key: 'view', label: 'View' };
const EDIT = { key: 'edit', label: 'Create & edit' };
const DELETE = { key: 'delete', label: 'Delete' };

export const PERMISSION_MODULES: PermissionModule[] = [
  { key: 'dashboard', label: 'Dashboard', actions: [VIEW] },
  { key: 'bookings', label: 'Online bookings', actions: [VIEW, { key: 'edit', label: 'Update & convert' }] },
  { key: 'jobcards', label: 'Job cards', actions: [VIEW, EDIT, DELETE] },
  { key: 'estimates', label: 'Estimates', actions: [VIEW, EDIT, DELETE] },
  { key: 'sales', label: 'Counter sales', actions: [VIEW, EDIT, { key: 'delete', label: 'Delete bills' }] },
  { key: 'customers', label: 'Customers', actions: [VIEW, EDIT, DELETE] },
  { key: 'vehicles', label: 'Vehicles', actions: [VIEW, EDIT, DELETE] },
  { key: 'advisors', label: 'Advisors', actions: [VIEW, EDIT] },
  { key: 'reports', label: 'Reports', actions: [VIEW] },
  {
    key: 'inventory',
    label: 'Inventory',
    actions: [VIEW, { key: 'stock', label: 'Add items & stock in/out' }, { key: 'edit', label: 'Edit items, receive & import' }, { key: 'delete', label: 'Delete items' }],
  },
  { key: 'partOrders', label: 'Part orders', actions: [VIEW, EDIT] },
  {
    key: 'settings',
    label: 'Settings',
    actions: [VIEW, { key: 'edit', label: 'Edit settings & integrations' }, { key: 'serviceTypes', label: 'Add service types' }],
  },
  { key: 'team', label: 'Team & roles', actions: [VIEW, { key: 'edit', label: 'Manage users & permissions' }] },
  { key: 'audit', label: 'Audit log', actions: [VIEW] },
  { key: 'billing', label: 'Plan & billing', actions: [VIEW] },
];

export const ALL_PERMISSIONS: string[] = PERMISSION_MODULES.flatMap((m) => m.actions.map((a) => `${m.key}.${a.key}`));
const KNOWN = new Set(ALL_PERMISSIONS);

const views = (...modules: string[]) => modules.map((m) => `${m}.view`);
const edits = (...modules: string[]) => modules.map((m) => `${m}.edit`);
const deletes = (...modules: string[]) => modules.map((m) => `${m}.delete`);

const OPERATIONS = ['dashboard', 'bookings', 'jobcards', 'estimates', 'sales', 'customers', 'vehicles', 'advisors', 'reports', 'inventory', 'partOrders', 'settings'];

export const DEFAULT_ROLE_PERMISSIONS: Record<string, string[]> = {
  Admin: [...ALL_PERMISSIONS],
  'Service Manager': [
    ...views(...OPERATIONS, 'team', 'audit'),
    ...edits('bookings', 'jobcards', 'estimates', 'sales', 'customers', 'vehicles', 'advisors', 'inventory', 'partOrders'),
    ...deletes('jobcards', 'estimates', 'sales', 'customers', 'vehicles'),
    'inventory.stock',
    'settings.serviceTypes',
  ],
  'Service Advisor': [
    ...views(...OPERATIONS),
    ...edits('bookings', 'jobcards', 'estimates', 'sales', 'customers', 'vehicles'),
    'inventory.stock',
  ],
  Viewer: [...views(...OPERATIONS)],
};

export const WORKSHOP_ROLES = Object.keys(DEFAULT_ROLE_PERMISSIONS);

/** Keep only known permissions; anything that edits or deletes also needs view. */
export function normalisePermissions(list: unknown): string[] {
  const set = new Set<string>();
  for (const raw of Array.isArray(list) ? list : []) {
    const key = String(raw);
    if (!KNOWN.has(key)) continue;
    set.add(key);
    const [module, action] = key.split('.');
    if (action !== 'view' && KNOWN.has(`${module}.view`)) set.add(`${module}.view`);
  }
  return ALL_PERMISSIONS.filter((key) => set.has(key));
}

/** The role matrix a workshop uses: its saved overrides over the defaults. Admin is fixed. */
export function roleMatrixFor(tenant: any): Record<string, string[]> {
  const saved = tenant?.rolePermissions || {};
  const matrix: Record<string, string[]> = {};
  for (const role of WORKSHOP_ROLES) {
    matrix[role] = role === 'Admin' || !Array.isArray(saved[role]) ? [...DEFAULT_ROLE_PERMISSIONS[role]] : normalisePermissions(saved[role]);
  }
  return matrix;
}

/** Effective workshop permissions for a user. */
export function permissionsFor(user: any, tenant: any): string[] {
  if (!user) return [];
  return roleMatrixFor(tenant)[user.role] || [];
}

// ---------------------------------------------------------------------------
// Platform staff
// ---------------------------------------------------------------------------

export const PLATFORM_PERMISSION_LIST = [
  { key: 'platform.workshops.view', label: 'See workshops and usage' },
  { key: 'platform.workshops.edit', label: 'Create, suspend and change plans of workshops' },
  { key: 'platform.users.edit', label: "Reset workshop users' passwords and sign them out" },
  { key: 'platform.staff.edit', label: 'Add and manage platform staff' },
  { key: 'platform.audit.view', label: 'Read the audit log of every workshop' },
];

export const PLATFORM_ROLES: Record<string, { label: string; permissions: string[] }> = {
  owner: { label: 'Owner', permissions: PLATFORM_PERMISSION_LIST.map((p) => p.key) },
  admin: { label: 'Admin', permissions: ['platform.workshops.view', 'platform.workshops.edit', 'platform.users.edit', 'platform.audit.view'] },
  support: { label: 'Support', permissions: ['platform.workshops.view', 'platform.users.edit', 'platform.audit.view'] },
  viewer: { label: 'Viewer', permissions: ['platform.workshops.view', 'platform.audit.view'] },
};

export const PLATFORM_ROLE_IDS = Object.keys(PLATFORM_ROLES);

/** Platform role of a user; platform admins from before roles existed are owners. */
export function platformRoleOf(user: any): string | null {
  if (!user?.isPlatformAdmin) return null;
  return PLATFORM_ROLE_IDS.includes(user.platformRole) ? user.platformRole : 'owner';
}

export function platformPermissionsFor(user: any): string[] {
  const role = platformRoleOf(user);
  return role ? [...PLATFORM_ROLES[role].permissions] : [];
}
