import crypto from 'node:crypto';
import { db, withTransaction } from '../db.js';
import {
  generateNextCode,
  isValidISODate,
  logActivity,
  recalculateInvoiceAndProject,
  refreshOverdueInvoices,
  round2,
  todayISO,
} from '../financials.js';
import { paginateList } from '../pagination.js';

export function registerPaymentRoutes(app, requireAuth) {
  // List all payments
  app.get('/api/payments', requireAuth, async (req, res) => {
    const agencyId = req.user.agency_id;
    const { search = '', method = '', client_id = '', invoice_id = '', start_date = '', end_date = '' } = req.query;

    const rows = await db
      .prepare(
        `SELECT pay.*,
           c.full_name AS client_name,
           c.company_name AS client_company,
           c.client_code,
           i.invoice_number,
           i.grand_total AS invoice_total,
           i.status AS invoice_status,
           p.name AS project_name,
           p.project_code
         FROM payments pay
         JOIN clients c ON c.id = pay.client_id
         JOIN invoices i ON i.id = pay.invoice_id
         LEFT JOIN projects p ON p.id = COALESCE(pay.project_id, i.project_id)
         WHERE pay.agency_id = ?
         ORDER BY pay.payment_date DESC, pay.created_at DESC`
      )
      .all(agencyId);

    const q = String(search || '').trim().toLowerCase();
    const payments = rows
      .filter((r) => {
        if (method && method !== 'All' && r.payment_method !== method) return false;
        if (client_id && r.client_id !== client_id) return false;
        if (invoice_id && r.invoice_id !== invoice_id) return false;
        if (start_date && r.payment_date < start_date) return false;
        if (end_date && r.payment_date > end_date) return false;
        if (!q) return true;
        return (
          r.payment_code.toLowerCase().includes(q) ||
          r.invoice_number.toLowerCase().includes(q) ||
          r.client_name.toLowerCase().includes(q) ||
          (r.client_company || '').toLowerCase().includes(q) ||
          (r.project_name || '').toLowerCase().includes(q) ||
          (r.reference_number || '').toLowerCase().includes(q)
        );
      })
      .map((r) => ({
        ...r,
        is_sample: Boolean(r.is_sample),
        amount: round2(r.amount),
      }));

    const totalCollected = round2(payments.reduce((s, p) => s + p.amount, 0));
    const { items: pagePayments, pagination } = paginateList(payments, req.query, { defaultLimit: 25 });
    res.json({ payments: pagePayments, total_collected: totalCollected, pagination });
  });

  // Record a payment (supports partial & multiple payments, idempotency key, duplicate UTR guard, strictly atomic)
  app.post('/api/payments', requireAuth, async (req, res) => {
    try {
      const agencyId = req.user.agency_id;
      const {
        invoice_id,
        amount,
        payment_date = todayISO(),
        payment_method = 'Bank Transfer',
        reference_number = '',
        notes = '',
        idempotency_key = '',
      } = req.body || {};

      const idemKey = String(req.headers['idempotency-key'] || idempotency_key || '').trim().slice(0, 128);
      const rawAmount = Number(amount);
      const numAmount = round2(rawAmount);

      if (!invoice_id) {
        return res.status(400).json({ error: 'Please select an invoice for this payment.' });
      }
      if (!Number.isFinite(rawAmount) || numAmount <= 0 || numAmount > 1e10) {
        return res.status(400).json({ error: 'Payment amount must be a valid positive number.' });
      }
      if (payment_date && !isValidISODate(String(payment_date))) {
        return res.status(400).json({ error: 'Payment date must be in YYYY-MM-DD format.' });
      }

      const cleanRef = String(reference_number || '').trim();

      const result = await withTransaction(async () => {
        // Idempotent replay check: return original recorded payment instead of double-recording
        if (idemKey) {
          const existingPay = await db
            .prepare('SELECT * FROM payments WHERE agency_id = ? AND idempotency_key = ?')
            .get(agencyId, idemKey);
          if (existingPay) {
            const existingInv = await db.prepare('SELECT * FROM invoices WHERE id = ?').get(existingPay.invoice_id);
            return { payment: existingPay, invoice: existingInv, idempotent_replay: true };
          }
        }

        const inv = await db
          .prepare('SELECT * FROM invoices WHERE id = ? AND agency_id = ?')
          .get(invoice_id, agencyId);

        if (!inv) {
          const err = new Error('Invoice not found.');
          err.status = 404;
          throw err;
        }
        if (inv.status === 'Draft') {
          const err = new Error('Finalize the draft invoice before recording a payment against it.');
          err.status = 409;
          throw err;
        }
        if (inv.status === 'Cancelled') {
          const err = new Error('Cannot record a payment against a cancelled invoice.');
          err.status = 409;
          throw err;
        }

        // Prevent accidental duplicate transaction reference (UTR/UPI Ref) on the same invoice
        if (cleanRef) {
          const dupRef = await db
            .prepare(
              'SELECT id, payment_code FROM payments WHERE agency_id = ? AND invoice_id = ? AND lower(reference_number) = ?'
            )
            .get(agencyId, inv.id, cleanRef.toLowerCase());
          if (dupRef) {
            const err = new Error(
              `A payment with reference "${cleanRef}" was already recorded for this invoice (${dupRef.payment_code}).`
            );
            err.status = 409;
            throw err;
          }
        }

        const currentPaid = round2(
          (await db
            .prepare('SELECT COALESCE(SUM(amount), 0) AS s FROM payments WHERE invoice_id = ? AND agency_id = ?')
            .get(inv.id, agencyId))?.s || 0
        );
        const remaining = round2(Math.max(0, Number(inv.grand_total) - currentPaid));

        if (remaining <= 0.005) {
          const err = new Error(`Invoice ${inv.invoice_number} is already fully paid.`);
          err.status = 409;
          throw err;
        }
        if (numAmount > remaining + 0.01) {
          const err = new Error(
            `Payment amount (₹${numAmount.toLocaleString('en-IN')}) exceeds the remaining balance of ₹${remaining.toLocaleString('en-IN')}.`
          );
          err.status = 400;
          throw err;
        }

        const id = crypto.randomUUID();
        const paymentCode = await generateNextCode('payments', 'payment_code', 'PAY', agencyId, 4);

        await db.prepare(
          `INSERT INTO payments (
             id, agency_id, payment_code, client_id, invoice_id, project_id,
             amount, payment_date, payment_method, reference_number, notes, idempotency_key
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          id,
          agencyId,
          paymentCode,
          inv.client_id,
          inv.id,
          inv.project_id || null,
          numAmount,
          payment_date || todayISO(),
          payment_method || 'Bank Transfer',
          cleanRef,
          String(notes || '').trim(),
          idemKey
        );

        // Atomically recalculate invoice balance, status, and linked project amount_received
        await recalculateInvoiceAndProject(agencyId, inv.id, inv.project_id);

        const updatedInv = await db.prepare('SELECT * FROM invoices WHERE id = ?').get(inv.id);

        await logActivity(
          agencyId,
          req.user.id,
          'payment',
          id,
          'recorded',
          `Recorded ₹${numAmount.toLocaleString('en-IN')} payment (${paymentCode}) for ${inv.invoice_number}`,
          {
            payment_id: id,
            invoice_id: inv.id,
            client_id: inv.client_id,
            project_id: inv.project_id,
            amount: numAmount,
            new_invoice_status: updatedInv.status,
          }
        );

        const payment = await db.prepare('SELECT * FROM payments WHERE id = ?').get(id);
        return { payment, invoice: updatedInv, idempotent_replay: false };
      });

      await refreshOverdueInvoices(agencyId);
      res.status(result.idempotent_replay ? 200 : 201).json(result);
    } catch (err) {
      res.status(err.status || 500).json({ error: err.message || 'Failed to record payment.' });
    }
  });

  // Delete a payment and recalculate invoice + project atomically
  app.delete('/api/payments/:id', requireAuth, async (req, res) => {
    try {
      const agencyId = req.user.agency_id;
      const existing = await db
        .prepare('SELECT * FROM payments WHERE id = ? AND agency_id = ?')
        .get(req.params.id, agencyId);

      if (!existing) {
        return res.status(404).json({ error: 'Payment not found' });
      }

      await withTransaction(async () => {
        await db.prepare('DELETE FROM payments WHERE id = ? AND agency_id = ?').run(existing.id, agencyId);
        await recalculateInvoiceAndProject(agencyId, existing.invoice_id, existing.project_id);

        await logActivity(
          agencyId,
          req.user.id,
          'payment',
          existing.id,
          'deleted',
          `Deleted payment ${existing.payment_code} (₹${Number(existing.amount).toLocaleString('en-IN')})`,
          { invoice_id: existing.invoice_id, client_id: existing.client_id, project_id: existing.project_id }
        );
      });

      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: err.message || 'Failed to delete payment.' });
    }
  });
}
