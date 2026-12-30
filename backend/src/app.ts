import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import cookieParser from 'cookie-parser';

import env from './config/env.js';
import { notFound } from './utils/asyncHandler.js';
import { errorHandler } from './middleware/errorHandler.js';

import authRoutes from './routes/authRoutes.js';
import jobCardRoutes from './routes/jobCardRoutes.js';
import estimateRoutes from './routes/estimateRoutes.js';
import customerRoutes from './routes/customerRoutes.js';
import vehicleRoutes from './routes/vehicleRoutes.js';
import advisorRoutes from './routes/advisorRoutes.js';
import analyticsRoutes from './routes/analyticsRoutes.js';
import reportRoutes from './routes/reportRoutes.js';
import settingsRoutes from './routes/settingsRoutes.js';
import salesRoutes from './routes/salesRoutes.js';
import productsRoutes from './routes/productsRoutes.js';
import stockRoutes from './routes/stockRoutes.js';
import inventoryRoutes from './routes/inventoryRoutes.js';
import partOrderRoutes from './routes/partOrderRoutes.js';
import publicRoutes from './routes/publicRoutes.js';
import userRoutes from './routes/userRoutes.js';
import accountRoutes from './routes/accountRoutes.js';
import platformRoutes from './routes/platformRoutes.js';
import bookingRoutes from './routes/bookingRoutes.js';
import auditRoutes from './routes/auditRoutes.js';
import integrationRoutes from './routes/integrationRoutes.js';
import { auditTrail } from './services/auditService.js';

const app = express();

// Behind nginx / a load balancer, trust its X-Forwarded-For so rate limits see client IPs.
if (env.trustProxy) app.set('trust proxy', env.trustProxy);

// Security headers. Pages of the built frontend skip CSP: the print views open
// pop-ups that write their own HTML, which would inherit and break under it.
const apiHelmet = helmet();
const pageHelmet = helmet({ contentSecurityPolicy: false });
app.use((req, res, next) => (req.path.startsWith('/api') ? apiHelmet : pageHelmet)(req, res, next));
app.use(
  cors({
    origin: env.clientUrl,
    credentials: true,
  })
);
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());
if (env.nodeEnv === 'development') {
  app.use(morgan('dev'));
}

// Health check (the root serves the web app instead when STATIC_DIR is set)
if (!env.staticDir) {
  app.get('/', (req, res) =>
    res.json({ success: true, message: `${env.saas.productName} API is running`, health: '/api/health' })
  );
}

app.get('/api/health', (req, res) =>
  res.json({ success: true, message: `${env.saas.productName} API is running`, uptime: process.uptime() })
);

// Governance: every change request (and refused request) lands in the audit log.
app.use(auditTrail);

// API routes
app.use('/api/auth', authRoutes);
app.use('/api/account', accountRoutes);
app.use('/api/users', userRoutes);
app.use('/api/platform', platformRoutes);
app.use('/api/jobcards', jobCardRoutes);
app.use('/api/estimates', estimateRoutes);
app.use('/api/customers', customerRoutes);
app.use('/api/vehicles', vehicleRoutes);
app.use('/api/advisors', advisorRoutes);
app.use('/api/analytics', analyticsRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/sales', salesRoutes);
app.use('/api/products', productsRoutes);
app.use('/api/inventory', inventoryRoutes);
app.use('/api/stock-transactions', stockRoutes);
app.use('/api/part-orders', partOrderRoutes);
app.use('/api/bookings', bookingRoutes);
app.use('/api/audit', auditRoutes);
app.use('/api/integrations', integrationRoutes);

// Customer-facing, token authenticated (no login). Mounted last so a public
// path can never shadow an authenticated API route.
app.use('/api/public', publicRoutes);

// Production: serve the built frontend from the same origin, with client-side
// routes (e.g. /jobcards/123, /approval/:token) falling back to index.html.
if (env.staticDir && fs.existsSync(path.join(env.staticDir, 'index.html'))) {
  const indexFile = path.join(env.staticDir, 'index.html');
  app.use(
    express.static(env.staticDir, {
      index: false,
      setHeaders: (res, filePath) => {
        // Vite fingerprints everything under assets/, so it can be cached for good.
        if (filePath.includes(`${path.sep}assets${path.sep}`)) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        }
      },
    })
  );
  app.get(/^\/(?!api(?:\/|$)).*/, (req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(indexFile);
  });
}

// 404 + error handling
app.use(notFound);
app.use(errorHandler);

export default app;
