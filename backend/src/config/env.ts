import dotenv from 'dotenv';
import path from 'node:path';

dotenv.config();

const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: parseInt(process.env.PORT, 10) || 9014,
  host: process.env.HOST || '0.0.0.0',
  mongoUri: process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/autogarage',
  jwtSecret: process.env.JWT_SECRET || 'supersecret-jwt-key-change-me',
  jwtAccessExpires: process.env.JWT_ACCESS_EXPIRES || '30m',
  jwtRefreshSecret: process.env.JWT_REFRESH_SECRET || 'super-refresh-key-change-me',
  jwtRefreshExpires: process.env.JWT_REFRESH_EXPIRES || '7d',
  clientUrl: process.env.CLIENT_URL || 'http://localhost:5173',
  uploadDir: process.env.UPLOAD_DIR || 'uploads',
  maxFileSizeMb: parseInt(process.env.MAX_FILE_SIZE_MB, 10) || 10,
  seedAdminEmail: process.env.SEED_ADMIN_EMAIL || 'admin@example.com',
  seedAdminPassword: process.env.SEED_ADMIN_PASSWORD || '',
  seedWorkshopName: process.env.SEED_WORKSHOP_NAME || 'Platform Workshop',

  // SaaS: product name, self-serve signup and trial length.
  saas: {
    productName: process.env.PRODUCT_NAME || 'AutoGarage',
    signupEnabled: String(process.env.SIGNUP_ENABLED ?? 'true').toLowerCase() !== 'false',
    trialDays: parseInt(process.env.TRIAL_DAYS, 10) || 14,
    supportEmail: process.env.SUPPORT_EMAIL || '',
  },
  /** Built frontend (frontend/dist) to serve from the API's own origin in production. */
  staticDir: process.env.STATIC_DIR ? path.resolve(process.env.STATIC_DIR) : '',
  /** Number of reverse proxies in front of the API (nginx = 1); needed for client IPs. */
  trustProxy: parseInt(process.env.TRUST_PROXY, 10) || 0,

  // Vehicle registry (RC) lookup. Deliberately unset by default: without a URL
  // the API reports `NOT_CONFIGURED` and the UI falls back to manual entry.
  // Works with Surepass / Cashfree / Signzy / Perfios / Zoop / VahanX or any
  // endpoint that takes a registration number and answers with vehicle JSON.
  //   VEHICLE_REGISTRY_URL=https://kyc-api.example.com/api/v1/vehicle/rc/{reg}
  vehicleRegistry: {
    url: process.env.VEHICLE_REGISTRY_URL || '',
    key: process.env.VEHICLE_REGISTRY_KEY || '',
    method: String(process.env.VEHICLE_REGISTRY_METHOD || 'GET').toUpperCase() === 'POST' ? 'POST' : 'GET',
    /** bearer | x-api-key | basic | query */
    authStyle: String(process.env.VEHICLE_REGISTRY_AUTH_STYLE || 'bearer').toLowerCase(),
    authHeader: process.env.VEHICLE_REGISTRY_AUTH_HEADER || 'x-api-key',
    keyParam: process.env.VEHICLE_REGISTRY_KEY_PARAM || 'key',
    clientId: process.env.VEHICLE_REGISTRY_CLIENT_ID || '',
    clientSecret: process.env.VEHICLE_REGISTRY_CLIENT_SECRET || '',
    /** Name of the registration-number field, used for GET query and POST body. */
    param: process.env.VEHICLE_REGISTRY_PARAM || 'registrationNumber',
    timeoutMs: parseInt(process.env.VEHICLE_REGISTRY_TIMEOUT_MS, 10) || 8000,
    cacheTtlSeconds: parseInt(process.env.VEHICLE_REGISTRY_CACHE_TTL_SECONDS, 10) || 86400,
  },

  /** Outgoing email (password reset links) via the host's sendmail; off unless MAIL_FROM is set. */
  mail: {
    from: process.env.MAIL_FROM || '',
    fromName: process.env.MAIL_FROM_NAME || process.env.PRODUCT_NAME || 'AutoGarage',
    sendmailPath: process.env.SENDMAIL_PATH || '/usr/sbin/sendmail',
  },
  /** Web app address used in emailed links (reset password). */
  appUrl: (process.env.APP_URL || process.env.PUBLIC_APP_URL || process.env.CLIENT_URL || 'http://localhost:5173').replace(/\/+$/, ''),

  /** Base URL customers open; used to build the public service-list approval link. */
  publicUrl: process.env.PUBLIC_APP_URL || process.env.CLIENT_URL || 'http://localhost:5173',
  // Fallbacks only: each workshop's own name, phone and logo come from its Settings.
  business: {
    name: process.env.BUSINESS_NAME || '',
    phone: process.env.BUSINESS_PHONE || '',
    whatsapp: process.env.BUSINESS_WHATSAPP || process.env.BUSINESS_PHONE || '',
    logoUrl: process.env.BUSINESS_LOGO_URL || '',
  },

  // Customer notifications (SMS / WhatsApp / Email) for the service list approval
  // link and status updates. Unset by default: sharing still records the action
  // and returns the link, but nothing is transmitted until a provider is wired.
  //   NOTIFY_WEBHOOK_URL=https://api.provider.com/v1/messages
  notifications: {
    webhookUrl: process.env.NOTIFY_WEBHOOK_URL || '',
    webhookToken: process.env.NOTIFY_WEBHOOK_TOKEN || '',
    sender: process.env.NOTIFY_SENDER || process.env.PRODUCT_NAME || 'AutoGarage',
    timeoutMs: parseInt(process.env.NOTIFY_TIMEOUT_MS, 10) || 8000,
  },
};

// Refuse to run a production server that anyone could forge tokens for.
const DEFAULT_SECRETS = ['supersecret-jwt-key-change-me', 'super-refresh-key-change-me'];
if (env.nodeEnv === 'production') {
  if (!process.env.MONGODB_URI) {
    throw new Error('MONGODB_URI is not set. Add the MongoDB Atlas connection string to the production config.');
  }
  const weak = [env.jwtSecret, env.jwtRefreshSecret].some((secret) => DEFAULT_SECRETS.includes(secret) || secret.length < 32);
  if (weak) {
    throw new Error('JWT_SECRET and JWT_REFRESH_SECRET must be set to random values of at least 32 characters in production.');
  }
}

export default env;
