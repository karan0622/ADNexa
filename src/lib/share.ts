import QRCode from 'qrcode';
import { formatCurrency, formatDate, todayISO } from '@/lib/format';
import type { BusinessSettings, Invoice } from '@/types';

/** Issued, INR, still owed: the only case where a payment QR or a reminder makes sense. */
export function isPayable(invoice: Invoice): boolean {
  return !['Draft', 'Cancelled', 'Paid'].includes(invoice.status) && invoice.balance_due > 0;
}

export function isOverdue(invoice: Invoice): boolean {
  return isPayable(invoice) && invoice.due_date < todayISO();
}

function payee(invoice: Invoice, settings?: BusinessSettings | null) {
  const snap = invoice.business_snapshot || {};
  return {
    name: snap.business_name || settings?.business_name || 'ADNEXA',
    upi: (snap.upi_id || settings?.upi_id || '').trim(),
    currency: snap.currency || settings?.currency || 'INR',
    symbol: snap.currency_symbol || settings?.currency_symbol || '₹',
  };
}

/** UPI payment intent for the outstanding balance, or null when UPI can't be used. */
export function upiLink(invoice: Invoice, settings?: BusinessSettings | null): string | null {
  const { name, upi, currency } = payee(invoice, settings);
  if (!isPayable(invoice) || currency !== 'INR' || !/^[\w.-]+@[\w.-]+$/.test(upi)) return null;
  const query = [
    ['pn', name.replace(/[^\w\s.&-]/g, '').trim()],
    ['am', invoice.balance_due.toFixed(2)],
    ['cu', 'INR'],
    ['tn', `Invoice ${invoice.invoice_number}`],
  ]
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join('&');
  return `upi://pay?pa=${upi}&${query}`;
}

export async function upiQrDataUrl(
  invoice: Invoice,
  settings?: BusinessSettings | null
): Promise<string | null> {
  const link = upiLink(invoice, settings);
  if (!link) return null;
  return QRCode.toDataURL(link, { margin: 1, width: 360, color: { dark: '#1a0d06', light: '#ffffff' } });
}

/** Digits for wa.me. Bare 10-digit numbers are treated as Indian mobiles. Null if unusable. */
export function whatsappNumber(phone?: string): string | null {
  const raw = (phone || '').trim();
  let digits = raw.replace(/\D/g, '');
  if (!raw.startsWith('+')) {
    if (digits.startsWith('00')) digits = digits.slice(2);
    else if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
    if (digits.length === 10) digits = `91${digits}`;
  }
  return digits.length >= 11 && digits.length <= 15 ? digits : null;
}

export function invoiceMessage(invoice: Invoice, settings?: BusinessSettings | null): string {
  const { name, upi, currency, symbol } = payee(invoice, settings);
  const hello = `Hi ${invoice.client_name_snapshot || invoice.client_company_snapshot || 'there'},`;
  const work = invoice.project_name ? ` for ${invoice.project_name}` : '';
  const due = formatCurrency(invoice.balance_due, symbol);

  if (!isPayable(invoice)) {
    return [
      hello,
      '',
      `Here is invoice ${invoice.invoice_number}${work}, total ${formatCurrency(invoice.grand_total, symbol)}.`,
      ...(invoice.status === 'Paid' ? ['It is paid in full. Thank you!'] : []),
      '',
      name,
    ].join('\n');
  }

  const opening = isOverdue(invoice)
    ? `A quick reminder that invoice ${invoice.invoice_number}${work} was due on ${formatDate(invoice.due_date)}. The balance is ${due}.`
    : `Here is invoice ${invoice.invoice_number}${work}. The balance of ${due} is due by ${formatDate(invoice.due_date)}.`;

  return [
    hello,
    '',
    opening,
    ...(upi && currency === 'INR' ? ['', `UPI: ${upi}`] : []),
    `Please use ${invoice.invoice_number} as the payment reference.`,
    ...(isOverdue(invoice) ? ['', 'If you have already paid, please share the transaction reference.'] : []),
    '',
    'Thank you,',
    name,
  ].join('\n');
}
