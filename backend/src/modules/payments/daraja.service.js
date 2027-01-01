const { config } = require('../../config');

const DARAJA_BASE = {
  sandbox: 'https://sandbox.safaricom.co.ke',
  production: 'https://api.safaricom.co.ke'
};

// Token cache — OAuth tokens are valid for ~3600s, refresh 60s early
const tokenCache = { token: null, expiresAt: 0 };

async function getAccessToken() {
  const now = Date.now();
  if (tokenCache.token && now < tokenCache.expiresAt) {
    return tokenCache.token;
  }

  const base = DARAJA_BASE[config.darajaEnv];
  const credentials = Buffer.from(
    `${config.darajaConsumerKey}:${config.darajaConsumerSecret}`
  ).toString('base64');

  const res = await fetch(`${base}/oauth/v1/generate?grant_type=client_credentials`, {
    headers: { Authorization: `Basic ${credentials}` }
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Daraja OAuth failed: ${res.status} ${text.slice(0, 200)}`);
  }

  const data = await res.json();
  tokenCache.token = data.access_token;
  tokenCache.expiresAt = now + Math.max(60, (data.expires_in || 3600) - 60) * 1000;
  return tokenCache.token;
}

function generateTimestamp() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}` +
         `${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

function normalizePhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.startsWith('254') && digits.length === 12) return digits;
  if (digits.startsWith('0') && digits.length === 10) return '254' + digits.slice(1);
  if ((digits.startsWith('7') || digits.startsWith('1')) && digits.length === 9) return '254' + digits;
  return digits; // caller validates
}

async function stkPush({ phone, amount, accountReference, transactionDesc }) {
  if (!config.darajaConfigured) {
    throw new Error('Daraja is not configured. Set DARAJA_* environment variables.');
  }

  const base = DARAJA_BASE[config.darajaEnv];
  const token = await getAccessToken();
  const timestamp = generateTimestamp();
  const password = Buffer.from(
    `${config.darajaShortcode}${config.darajaPasskey}${timestamp}`
  ).toString('base64');

  // Safaricom requires Amount to be a whole number
  const stkAmount = Math.ceil(Number(amount));

  const callbackUrl = config.darajaCallbackSecret
    ? `${config.darajaCallbackBaseUrl}/api/payments/mpesa-callback?secret=${encodeURIComponent(config.darajaCallbackSecret)}`
    : `${config.darajaCallbackBaseUrl}/api/payments/mpesa-callback`;

  const body = {
    BusinessShortCode: config.darajaShortcode,
    Password: password,
    Timestamp: timestamp,
    TransactionType: 'CustomerPayBillOnline',
    Amount: stkAmount,
    PartyA: phone,
    PartyB: config.darajaShortcode,
    PhoneNumber: phone,
    CallBackURL: callbackUrl,
    AccountReference: accountReference,
    TransactionDesc: transactionDesc
  };

  const res = await fetch(`${base}/mpesa/stkpush/v1/processrequest`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(body)
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data.errorMessage || data.ResponseDescription || `HTTP ${res.status}`;
    const err = new Error(`Daraja STK push failed: ${msg}`);
    err.darajaResponse = data;
    throw err;
  }

  return data; // { MerchantRequestID, CheckoutRequestID, ResponseCode, ... }
}

module.exports = { getAccessToken, stkPush, normalizePhone, generateTimestamp };