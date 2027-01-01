const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

function loadConfig(env = process.env) {
  const nodeEnv = (env.NODE_ENV || 'development').trim();
  const isProduction = nodeEnv === 'production';

  const databaseUrl = (env.DATABASE_URL || '').trim();
  if (!databaseUrl) {
    throw new Error('Missing required environment variable: DATABASE_URL');
  }

  const jwtSecret = (env.JWT_SECRET || '').trim();
  if (!jwtSecret) {
    throw new Error('Missing required environment variable: JWT_SECRET');
  }
  if (isProduction && jwtSecret.length < 32) {
    throw new Error('JWT_SECRET must be at least 32 characters in production.');
  }

  const portRaw = env.PORT !== undefined && env.PORT !== '' ? Number(env.PORT) : 3001;
  if (!Number.isInteger(portRaw) || portRaw < 1 || portRaw > 65535) {
    throw new Error('PORT must be an integer between 1 and 65535.');
  }

  const vatRaw = env.VAT_RATE !== undefined && env.VAT_RATE !== '' ? Number(env.VAT_RATE) : 0.16;
  if (!Number.isFinite(vatRaw) || vatRaw < 0 || vatRaw > 1) {
    throw new Error('VAT_RATE must be a finite number between 0 and 1.');
  }

  const adminMasterKey = env.ADMIN_MASTER_KEY ? env.ADMIN_MASTER_KEY.trim() : null;
  const dbSslRejectUnauthorized = env.DB_SSL_REJECT_UNAUTHORIZED !== 'false';

  // ── Daraja (M-Pesa) — declared BEFORE the return so they're in scope ──
  const darajaEnv = (env.DARAJA_ENV || 'sandbox').trim().toLowerCase();
  if (!['sandbox', 'production'].includes(darajaEnv)) {
    throw new Error('DARAJA_ENV must be "sandbox" or "production".');
  }

  const darajaConsumerKey = (env.DARAJA_CONSUMER_KEY || '').trim() || null;
  const darajaConsumerSecret = (env.DARAJA_CONSUMER_SECRET || '').trim() || null;
  const darajaPasskey = (env.DARAJA_PASSKEY || '').trim() || null;
  const darajaShortcode = (env.DARAJA_SHORTCODE || '').trim() || null;
  const darajaCallbackBaseUrl =
    (env.DARAJA_CALLBACK_BASE_URL || '').trim().replace(/\/+$/, '') || null;
  const darajaCallbackSecret = (env.DARAJA_CALLBACK_SECRET || '').trim() || null;

  const darajaConfigured = !!(
    darajaConsumerKey && darajaConsumerSecret && darajaPasskey &&
    darajaShortcode && darajaCallbackBaseUrl
  );

  if (darajaEnv === 'production' && !darajaConfigured) {
    throw new Error(
      'DARAJA_ENV=production requires DARAJA_CONSUMER_KEY, DARAJA_CONSUMER_SECRET, ' +
      'DARAJA_PASSKEY, DARAJA_SHORTCODE, and DARAJA_CALLBACK_BASE_URL.'
    );
  }
  if (darajaEnv === 'production' && !darajaCallbackSecret) {
    throw new Error('DARAJA_CALLBACK_SECRET is required when DARAJA_ENV=production.');
  }

  // ── Return — every variable above is now declared & in scope ──
  return Object.freeze({
    nodeEnv,
    isProduction,
    port: portRaw,
    databaseUrl,
    jwtSecret,
    vatRate: vatRaw,
    adminMasterKey,
    dbSslRejectUnauthorized,
    defaultWhatsapp: (env.DEFAULT_WHATSAPP || env.ADMIN_WHATSAPP_NUMBER || '+254722341025').trim(),
    initialAdminPassword: env.INITIAL_ADMIN_PASSWORD || null,

    darajaEnv,
    darajaConsumerKey,
    darajaConsumerSecret,
    darajaPasskey,
    darajaShortcode,
    darajaCallbackBaseUrl,
    darajaCallbackSecret,
    darajaConfigured
  });
}

const config = loadConfig();

module.exports = { config, loadConfig };
