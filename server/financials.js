import crypto from 'node:crypto';
import { db, withTransaction } from './db.js';

export function round2(value) {
  const n = Number(value || 0);
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function isValidISODate(val) {
  return typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val);
}

export function todayISO(offsetDays = 0) {
  const now = new Date();
  now.setDate(now.getDate() + offsetDays);
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Indian Financial Year (April 1 to March 31):
 * e.g. 2026-04-01 -> "2026-27", 2027-02-15 -> "2026-27"
 */
export function getFinancialYearLabel(dateStr, fyStartMonth = 4) {
  const d = dateStr ? new Date(`${dateStr}T00:00:00`) : new Date();
  const year = d.getFullYear();
  const month = d.getMonth() + 1;
  const startYear = month >= fyStartMonth ? year : year - 1;
  const endYearShort = String((startYear + 1) % 100).padStart(2, '0');
  return `${startYear}-${endYearShort}`;
}

export function getFinancialYearBounds(fyLabel, fyStartMonth = 4) {
  const [startYearStr] = String(fyLabel).split('-');
  const startYear = parseInt(startYearStr, 10) || new Date().getFullYear();
  const startMonth = String(fyStartMonth).padStart(2, '0');
  const endYear = fyStartMonth === 1 ? startYear : startYear + 1;
  const endMonthNum = fyStartMonth === 1 ? 12 : fyStartMonth - 1;
  const endMonth = String(endMonthNum).padStart(2, '0');
  const lastDay = new Date(endYear, endMonthNum, 0).getDate();
  return {
    startDate: `${startYear}-${startMonth}-01`,
    endDate: `${endYear}-${endMonth}-${String(lastDay).padStart(2, '0')}`,
    startYear,
    endYear,
  };
}

export function formatInvoiceNumber(prefix, fyLabel, seq, format = '{PREFIX}/{FY}/{SEQ}') {
  const padded = String(seq).padStart(3, '0');
  const cleanPrefix = (prefix || 'ADNEXA').trim().toUpperCase();
  return (format || '{PREFIX}/{FY}/{SEQ}')
    .replace('{PREFIX}', cleanPrefix)
    .replace('{FY}', fyLabel)
    .replace('{SEQ}', padded);
}

/**
 * Peek next sequential invoice number without incrementing.
 */
export async function peekNextInvoiceNumber(agencyId, issueDate) {
  const settings = await db
    .prepare('SELECT invoice_prefix, invoice_format, fy_start_month FROM business_settings WHERE agency_id = ?')
    .get(agencyId);
  const fyStartMonth = settings?.fy_start_month || 4;
  const fyLabel = getFinancialYearLabel(issueDate || todayISO(), fyStartMonth);
  const row = await db
    .prepare('SELECT last_seq FROM invoice_sequences WHERE agency_id = ? AND fy_label = ?')
    .get(agencyId, fyLabel);
  const nextSeq = (row?.last_seq || 0) + 1;
  return {
    fyLabel,
    nextSeq,
    invoiceNumber: formatInvoiceNumber(
      settings?.invoice_prefix || 'ADNEXA',
      fyLabel,
      nextSeq,
      settings?.invoice_format || '{PREFIX}/{FY}/{SEQ}'
    ),
  };
}

/**
 * Atomically allocate & lock next sequential invoice number inside a transaction.
 * Guarantees finalized numbers are strictly monotonic and NEVER reused.
 */
export async function allocateNextInvoiceNumber(agencyId, issueDate) {
  return await withTransaction(async () => {
    const settings = await db
      .prepare('SELECT invoice_prefix, invoice_format, fy_start_month FROM business_settings WHERE agency_id = ?')
      .get(agencyId);
    const fyStartMonth = settings?.fy_start_month || 4;
    const fyLabel = getFinancialYearLabel(issueDate || todayISO(), fyStartMonth);

    const existing = await db
      .prepare('SELECT last_seq FROM invoice_sequences WHERE agency_id = ? AND fy_label = ?')
      .get(agencyId, fyLabel);

    let nextSeq = (existing?.last_seq || 0) + 1;
    let candidate = formatInvoiceNumber(
      settings?.invoice_prefix || 'ADNEXA',
      fyLabel,
      nextSeq,
      settings?.invoice_format || '{PREFIX}/{FY}/{SEQ}'
    );

    // Extra safety: ensure no collision with any existing invoice_number
    while (
      await db
        .prepare('SELECT 1 FROM invoices WHERE agency_id = ? AND invoice_number = ?')
        .get(agencyId, candidate)
    ) {
      nextSeq += 1;
      candidate = formatInvoiceNumber(
        settings?.invoice_prefix || 'ADNEXA',
        fyLabel,
        nextSeq,
        settings?.invoice_format || '{PREFIX}/{FY}/{SEQ}'
      );
    }

    if (existing) {
      await db.prepare('UPDATE invoice_sequences SET last_seq = ? WHERE agency_id = ? AND fy_label = ?').run(
        nextSeq,
        agencyId,
        fyLabel
      );
    } else {
      await db.prepare('INSERT INTO invoice_sequences (agency_id, fy_label, last_seq) VALUES (?, ?, ?)').run(
        agencyId,
        fyLabel,
        nextSeq
      );
    }

    return { fyLabel, sequenceNumber: nextSeq, invoiceNumber: candidate };
  });
}

/**
 * Computes invoice totals with strict Indian GST rules:
 * - Tax is NEVER auto-applied unless taxEnabled is true AND rate > 0.
 * - Intra-state (businessState == clientState, both non-empty) -> CGST + SGST (split 50/50).
 * - Inter-state (different states or explicit IGST) -> IGST.
 */
export function computeInvoiceTotals({
  items = [],
  discountType = 'flat',
  discountValue = 0,
  taxEnabled = false,
  taxRate = 0,
  taxMode = 'AUTO',
  businessState = '',
  clientState = '',
}) {
  const normalizedItems = items.map((item, idx) => {
    const qty = Math.max(0.01, Number(item.quantity || 1));
    const price = Math.max(0, Number(item.unit_price ?? item.unitPrice ?? 0));
    const lineTotal = round2(qty * price);
    return {
      description: String(item.description || '').trim(),
      quantity: qty,
      unit_price: round2(price),
      line_total: lineTotal,
      sort_order: idx,
    };
  });

  const subtotal = round2(normalizedItems.reduce((sum, i) => sum + i.line_total, 0));
  const rawDiscVal = Math.max(0, Number(discountValue || 0));
  let discountAmount = 0;
  if (discountType === 'percent') {
    const clampedPct = Math.min(100, rawDiscVal);
    discountAmount = round2((subtotal * clampedPct) / 100);
  } else {
    discountAmount = round2(Math.min(subtotal, rawDiscVal));
  }

  const taxableAmount = round2(Math.max(0, subtotal - discountAmount));
  const rate = taxEnabled ? Math.max(0, Math.min(100, Number(taxRate || 0))) : 0;

  let resolvedTaxMode = 'NONE';
  let cgstAmount = 0;
  let sgstAmount = 0;
  let igstAmount = 0;
  let taxAmount = 0;

  if (taxEnabled && rate > 0) {
    if (taxMode === 'CGST_SGST' || taxMode === 'IGST') {
      resolvedTaxMode = taxMode;
    } else {
      const bState = (businessState || '').trim().toLowerCase();
      const cState = (clientState || '').trim().toLowerCase();
      if (bState && cState && bState !== cState) {
        resolvedTaxMode = 'IGST';
      } else {
        resolvedTaxMode = 'CGST_SGST';
      }
    }

    taxAmount = round2((taxableAmount * rate) / 100);
    if (resolvedTaxMode === 'CGST_SGST') {
      cgstAmount = round2(taxAmount / 2);
      sgstAmount = round2(taxAmount - cgstAmount);
    } else {
      igstAmount = taxAmount;
    }
  }

  const grandTotal = round2(taxableAmount + taxAmount);

  return {
    items: normalizedItems,
    subtotal,
    discount_type: discountType === 'percent' ? 'percent' : 'flat',
    discount_value: rawDiscVal,
    discount_amount: discountAmount,
    tax_enabled: taxEnabled && rate > 0 ? 1 : 0,
    tax_mode: resolvedTaxMode,
    tax_rate: rate,
    cgst_amount: cgstAmount,
    sgst_amount: sgstAmount,
    igst_amount: igstAmount,
    tax_amount: taxAmount,
    grand_total: grandTotal,
  };
}

/**
 * Updates Sent invoices past due_date to Overdue (does not overwrite Paid / Partially Paid / Draft / Cancelled).
 */
export async function refreshOverdueInvoices(agencyId) {
  const today = todayISO();
  await db.prepare(
    `UPDATE invoices
     SET status = 'Overdue', updated_at = adnexa_now()
     WHERE agency_id = ?
       AND status = 'Sent'
       AND balance_due > 0
       AND due_date < ?`
  ).run(agencyId, today);
}

/**
 * Recalculates an invoice's amount_paid, balance_due, status from actual payments,
 * AND recalculates any associated project's amount_received without double-counting.
 */
export async function recalculateInvoiceAndProject(agencyId, invoiceId, explicitProjectId = null) {
  const inv = await db
    .prepare('SELECT * FROM invoices WHERE id = ? AND agency_id = ?')
    .get(invoiceId, agencyId);

  if (inv) {
    const payRow = await db
      .prepare('SELECT COALESCE(SUM(amount), 0) AS total_paid FROM payments WHERE invoice_id = ? AND agency_id = ?')
      .get(invoiceId, agencyId);

    const amountPaid = round2(payRow?.total_paid || 0);
    let balanceDue = round2(Math.max(0, Number(inv.grand_total) - amountPaid));
    let nextStatus = inv.status;

    if (inv.status !== 'Draft' && inv.status !== 'Cancelled') {
      if (balanceDue <= 0.005) {
        balanceDue = 0;
        nextStatus = 'Paid';
      } else if (amountPaid > 0) {
        nextStatus = 'Partially Paid';
      } else if (inv.due_date && inv.due_date < todayISO()) {
        nextStatus = 'Overdue';
      } else {
        nextStatus = 'Sent';
      }
    }

    await db.prepare(
      `UPDATE invoices
       SET amount_paid = ?, balance_due = ?, status = ?, updated_at = adnexa_now()
       WHERE id = ? AND agency_id = ?`
    ).run(amountPaid, balanceDue, nextStatus, invoiceId, agencyId);
  }

  const projectId = explicitProjectId || inv?.project_id;
  if (projectId) {
    await recalculateProjectReceived(agencyId, projectId);
  }
}

/**
 * Computes exact collected amount for a project across distinct payment rows
 * (linked directly via payments.project_id OR indirectly via invoices.project_id).
 * Prevents any double-counting!
 */
export async function recalculateProjectReceived(agencyId, projectId) {
  const row = await db
    .prepare(
      `SELECT COALESCE(SUM(amount), 0) AS total_received
       FROM (
         SELECT DISTINCT p.id, p.amount
         FROM payments p
         LEFT JOIN invoices i ON i.id = p.invoice_id
         WHERE p.agency_id = ?
           AND (p.project_id = ? OR i.project_id = ?)
       ) AS linked`
    )
    .get(agencyId, projectId, projectId);

  const received = round2(row?.total_received || 0);
  await db.prepare(
    `UPDATE projects SET amount_received = ?, updated_at = adnexa_now() WHERE id = ? AND agency_id = ?`
  ).run(received, projectId, agencyId);
  return received;
}

export async function logActivity(agencyId, userId, entityType, entityId, action, title, metadata = {}) {
  await db.prepare(
    `INSERT INTO activity_logs (id, agency_id, user_id, entity_type, entity_id, action, title, metadata_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    crypto.randomUUID(),
    agencyId,
    userId || null,
    entityType,
    entityId || '',
    action,
    title,
    JSON.stringify(metadata)
  );
}

const ALLOWED_CODE_TARGETS = {
  clients: 'client_code',
  projects: 'project_code',
  payments: 'payment_code',
  expenses: 'expense_code',
};

export async function generateNextCode(table, column, prefix, agencyId, pad = 3) {
  if (ALLOWED_CODE_TARGETS[table] !== column) {
    throw new Error('Invalid code target');
  }
  const rows = await db
    .prepare(`SELECT ${column} AS code FROM ${table} WHERE agency_id = ?`)
    .all(agencyId);
  let maxNum = 0;
  for (const r of rows) {
    const match = String(r.code || '').match(/(\d+)$/);
    if (match) {
      const n = parseInt(match[1], 10);
      if (n > maxNum) maxNum = n;
    }
  }
  return `${prefix}-${String(maxNum + 1).padStart(pad, '0')}`;
}

/**
 * Date range resolver for Dashboard filters
 */
export function resolveDateFilter(range = 'all_time', customStart = '', customEnd = '') {
  const now = new Date();
  const fmt = (d) => {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };

  if (range === 'this_week') {
    const day = now.getDay(); // 0 = Sun
    const diffToMon = day === 0 ? 6 : day - 1;
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - diffToMon);
    const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
    return { startDate: fmt(start), endDate: fmt(end) };
  }
  if (range === 'this_month') {
    const start = new Date(now.getFullYear(), now.getMonth(), 1);
    const end = new Date(now.getFullYear(), now.getMonth() + 1, 0);
    return { startDate: fmt(start), endDate: fmt(end) };
  }
  if (range === 'last_month') {
    const start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const end = new Date(now.getFullYear(), now.getMonth(), 0);
    return { startDate: fmt(start), endDate: fmt(end) };
  }
  if (range === 'last_3_months') {
    const start = new Date(now.getFullYear(), now.getMonth() - 2, 1);
    const end = new Date(now.getFullYear(), now.getMonth() + 1, 0);
    return { startDate: fmt(start), endDate: fmt(end) };
  }
  if (range === 'this_year') {
    const start = new Date(now.getFullYear(), 0, 1);
    const end = new Date(now.getFullYear(), 11, 31);
    return { startDate: fmt(start), endDate: fmt(end) };
  }
  if (range === 'custom' && customStart && customEnd) {
    return { startDate: customStart, endDate: customEnd };
  }
  return { startDate: null, endDate: null };
}
