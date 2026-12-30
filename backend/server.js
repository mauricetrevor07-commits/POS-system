require('dotenv').config();
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const morgan = require('morgan');
const path = require('path');

const db = require('./database.js');
const { deviceGate, getAuthorizedDevice } = require('./middleware/auth.js');
const { globalErrorHandler } = require('./middleware/errorHandler');

const deviceRoutes = require('./src/modules/devices/device.routes.js');

const app = express();
app.set('trust proxy', 1);
app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors());
app.use(morgan('dev'));
app.use(express.json({ limit: '1mb' }));

const apiLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 5000 });
app.use('/api/', apiLimiter);

// Health check (before deviceGate so uptime monitors can reach it)
app.get('/api/health', async (req, res) => {
  try {
    await db.query('SELECT 1');
    res.json({ status: 'ok', version: '1.0.0', db: 'connected', ts: new Date().toISOString() });
  } catch (err) {
    res.status(503).json({ status: 'error', db: 'disconnected', message: err.message });
  }
});

// Device enrollment stays before deviceGate
app.use('/api/devices', deviceRoutes);
app.use('/api', deviceGate);

app.use(async (req, res, next) => {
  if (process.env.DEV_BYPASS_AUTH === 'true') return next();
  const openPaths = ['/css', '/manifest.json', '/favicon', '/apple-touch-icon', '/enroll.html'];
  if (openPaths.some(p => req.path.startsWith(p))) return next();

  const device = await getAuthorizedDevice(req);
  if (!device) {
    return res.sendFile(path.join(__dirname, '../renderer/enroll.html'));
  }
  next();
});

app.use(express.static(path.join(__dirname, '../renderer')));
app.use('/templates', express.static(path.join(__dirname, '../renderer/templates')));
app.use('/templates', express.static(path.join(__dirname, 'templates')));

app.use('/api/auth',          require('./src/modules/auth/auth.routes.js'));
app.use('/api/sales',         require('./src/modules/sales/sales.routes.js'));
app.use('/api/products',      require('./src/modules/products/products.routes.js'));
app.use('/api/users',         require('./src/modules/users/users.routes.js'));
app.use('/api/branches',      require('./src/modules/branches/branch.routes.js'));
app.use('/api/payments',      require('./src/modules/payments/payments.routes.js'));
app.use('/api/reports',       require('./src/modules/reports/report.routes.js'));
app.use('/api/transfers',     require('./src/modules/stock-transfers/transfers.routes.js'));
app.use('/api/settings',      require('./src/modules/settings/settings.routes.js'));
app.use('/api/customers',     require('./src/modules/customers/customer.routes.js'));
app.use('/api/notifications', require('./src/modules/notifications/notification.routes.js'));
app.use('/api/branches',      require('./src/modules/branches/branch.routes.js'));
app.use('/api/branch',        require('./src/modules/branches/branch.routes.js'));

app.all('/api/*', (req, res) => {
  res.status(404).json({ error: `API route ${req.method} ${req.originalUrl} not found` });
});

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '../renderer/index.html'));
});

app.use(globalErrorHandler);

const start = async () => {
  try {
    await db.init();
    const PORT = process.env.PORT || 3001;
    app.listen(PORT, '0.0.0.0', () => console.log(`pos running on port ${PORT}`));
  } catch (err) {
    console.error('Failed to start server:', err);
    process.exit(1);
  }
};

start();