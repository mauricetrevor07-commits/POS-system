const db = require('../../../database');
const { config } = require('../../config');

/**
 * POST /api/payments/mpesa-callback
 *
 * Safaricom sends M-Pesa STK push results here. No auth header, no device
 * cookie — Safaricom doesn't have either. This handler must ALWAYS return
 * 200 with ResultCode 0; anything else causes Safaricom to retry the callback
 * and can lead to a retry storm.
 */
module.exports = async function mpesaCallback(req, res) {
  try {
    // Optional callback secret (defense-in-depth for production)
    if (config.darajaCallbackSecret) {
      if (req.query.secret !== config.darajaCallbackSecret) {
        console.warn('[mpesa-callback] rejected: invalid secret');
        // Still return 200 to Safaricom to avoid retry storms on misconfig;
        // but do not process the callback
        return res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
      }
    }

    const cb = req.body?.Body?.stkCallback;
    if (!cb || !cb.CheckoutRequestID) {
      console.warn('[mpesa-callback] missing required fields:', JSON.stringify(req.body).slice(0, 200));
      return res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
    }

    const { CheckoutRequestID, ResultCode, ResultDesc, CallbackMetadata } = cb;

    const saleRes = await db.query(
      'SELECT id, mpesa_receipt FROM sales WHERE mpesa_checkout_request_id = $1',
      [CheckoutRequestID]
    );

    if (!saleRes.rows.length) {
      console.warn(`[mpesa-callback] no sale for CheckoutRequestID=${CheckoutRequestID}`);
      return res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
    }

    const sale = saleRes.rows[0];

    // Idempotency: if we already recorded a receipt, ignore duplicate callbacks
    if (sale.mpesa_receipt && ResultCode === 0) {
      console.log(`[mpesa-callback] duplicate callback for sale ${sale.id}, ignoring`);
      return res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
    }

    if (ResultCode === 0) {
      const items = CallbackMetadata?.Item || [];
      const getItem = (name) => items.find(i => i.Name === name)?.Value;

      const receipt = getItem('MpesaReceiptNumber') || null;
      const amount = getItem('Amount') || null;
      const phone = getItem('PhoneNumber') || null;

      if (!receipt) {
        console.warn(`[mpesa-callback] ResultCode=0 but no MpesaReceiptNumber for sale ${sale.id}`);
      }

      // Set BOTH mpesa_receipt and payment_reference — payment_reference is what
      // the existing approve flow validates against, so setting it here makes
      // the callback transparent to downstream code.
      await db.query(
        `UPDATE sales SET
           mpesa_result_code = 0,
           mpesa_result_desc = $1,
           mpesa_receipt = $2,
           payment_reference = $2,
           mpesa_paid_at = NOW()
         WHERE id = $3`,
        [ResultDesc, receipt, sale.id]
      );

      console.log(`[mpesa-callback] sale ${sale.id} paid. Receipt=${receipt} Amount=${amount} Phone=${phone}`);
    } else {
      // Failure — record the result but leave payment_status='pending_payment'
      // so the cashier can retry
      await db.query(
        `UPDATE sales SET
           mpesa_result_code = $1,
           mpesa_result_desc = $2
         WHERE id = $3`,
        [ResultCode, ResultDesc, sale.id]
      );

      console.log(`[mpesa-callback] sale ${sale.id} failed. Code=${ResultCode} Desc=${ResultDesc}`);
    }
  } catch (err) {
    // Never let an internal error cause Safaricom to retry
    console.error('[mpesa-callback] error:', err);
  }

  // Always acknowledge to Safaricom
  res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
};