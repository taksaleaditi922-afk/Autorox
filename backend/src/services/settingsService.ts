import Settings from '../models/Settings.js';
import ApiError from '../utils/ApiError.js';
import env from '../config/env.js';

/**
 * The current workshop's public-facing profile (customer links, SMS text).
 * Must run inside a workshop context.
 */
export const getBusinessProfile = async (): Promise<{ name: string; phone: string; whatsapp: string; logoUrl: string }> => {
  const settings = await Settings.getSingleton();
  const company = settings?.company || {};
  return {
    name: company.name || env.business.name || 'Workshop',
    phone: company.phone || env.business.phone || '',
    whatsapp: company.whatsapp || company.phone || env.business.whatsapp || '',
    logoUrl: company.logo || env.business.logoUrl || '',
  };
};

// GET /api/settings
export const getSettings = async (): Promise<any> => {
  const settings = await Settings.getSingleton();
  return { success: true, data: settings };
};

// PUT /api/settings
export const updateSettings = async (payload: any): Promise<any> => {
  const settings = await Settings.getSingleton();
  const b = payload;
  if (b.company) {
    const allowed = ['name', 'logo', 'address', 'email', 'phone', 'whatsapp', 'gstNumber'];
    const current = settings.company?.toObject ? settings.company.toObject() : { ...(settings.company || {}) };
    for (const key of allowed) {
      if (b.company[key] !== undefined) current[key] = String(b.company[key] ?? '').trim();
    }
    settings.company = current;
  }
  if (typeof b.taxRate === 'number') settings.taxRate = b.taxRate;
  if (b.currency) settings.currency = b.currency;
  if (b.inventory) settings.inventory = { ...settings.inventory, ...b.inventory };
  await settings.save();
  return { success: true, data: settings };
};

// GET /api/settings/service-types
export const getServiceTypes = async (): Promise<any> => {
  const settings = await Settings.getSingleton();
  return { success: true, data: settings.serviceTypes };
};

// POST /api/settings/service-types
export const createServiceType = async (payload: any): Promise<any> => {
  const settings = await Settings.getSingleton();
  const { name, category } = payload;
  if (!name) throw new ApiError(400, 'Service type name is required');
  const exists = settings.serviceTypes.some((s) => s.name.toLowerCase() === name.toLowerCase());
  if (exists) throw new ApiError(409, 'Service type already exists');
  settings.serviceTypes.push({ name, category, isActive: true });
  await settings.save();
  return { success: true, data: settings.serviceTypes };
};

// DELETE /api/settings/service-types/:id
export const deleteServiceType = async (routeParams: any): Promise<any> => {
  const settings = await Settings.getSingleton();
  settings.serviceTypes = settings.serviceTypes.filter(
    (s) => s._id.toString() !== routeParams.id
  );
  await settings.save();
  return { success: true, data: settings.serviceTypes };
};