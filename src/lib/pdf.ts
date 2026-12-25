import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { upiQrDataUrl } from '@/lib/share';
import type { BusinessSettings, Invoice } from '@/types';

const ACCENT: [number, number, number] = [255, 106, 43];
const INK: [number, number, number] = [26, 13, 6];

/** Re-encodes the uploaded logo as PNG, since jsPDF can't read every upload format. */
async function loadLogo(url?: string): Promise<{ data: string; ratio: number } | null> {
  if (!url) return null;
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1, 600 / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
    return { data: canvas.toDataURL('image/png'), ratio: canvas.width / canvas.height };
  } catch {
    return null; // an unreadable logo must never block the invoice itself
  }
}

function money(val: number, symbol = 'Rs. '): string {
  const num = Number(val || 0);
  const formatted = Math.abs(num).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${num < 0 ? '-' : ''}${symbol}${formatted}`;
}

function formatLongUpperDate(dateStr?: string | null): string {
  if (!dateStr) return '—';
  const d = new Date(`${dateStr.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(d.getTime())) return String(dateStr).toUpperCase();
  const day = d.getDate();
  const month = d.toLocaleString('en-US', { month: 'long' }).toUpperCase();
  const year = d.getFullYear();
  return `${day} ${month} ${year}`;
}

export async function createInvoicePDF(
  invoice: Invoice,
  fallbackSettings?: BusinessSettings | null
): Promise<{ doc: jsPDF; filename: string }> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 18;
  const contentWidth = pageWidth - margin * 2;

  const biz = {
    business_name: invoice.business_snapshot?.business_name || fallbackSettings?.business_name || 'ADNEXA®',
    tagline: invoice.business_snapshot?.tagline || fallbackSettings?.tagline || 'Creative & Advertising Studio',
    email: invoice.business_snapshot?.email || fallbackSettings?.email || '',
    phone: invoice.business_snapshot?.phone || fallbackSettings?.phone || '',
    website: invoice.business_snapshot?.website || fallbackSettings?.website || '',
    address: invoice.business_snapshot?.address || fallbackSettings?.address || '',
    state: invoice.business_snapshot?.state || fallbackSettings?.state || '',
    bank_name: invoice.business_snapshot?.bank_name || fallbackSettings?.bank_name || '',
    bank_account_name: invoice.business_snapshot?.bank_account_name || fallbackSettings?.bank_account_name || '',
    bank_account_number: invoice.business_snapshot?.bank_account_number || fallbackSettings?.bank_account_number || '',
    bank_ifsc: invoice.business_snapshot?.bank_ifsc || fallbackSettings?.bank_ifsc || '',
    upi_id: invoice.business_snapshot?.upi_id || fallbackSettings?.upi_id || '',
    currency: invoice.business_snapshot?.currency || fallbackSettings?.currency || 'INR',
  };

  const currPrefix = biz.currency === 'INR' ? 'Rs. ' : `${biz.currency} `;

  // Crisp pure white background
  doc.setFillColor(255, 255, 255);
  doc.rect(0, 0, pageWidth, pageHeight, 'F');

  const [logo, qr] = await Promise.all([
    loadLogo(invoice.business_snapshot?.logo_url || fallbackSettings?.logo_url),
    upiQrDataUrl(invoice, fallbackSettings),
  ]);

  // Top Header Row: optional logo, then large bold INVOICE on left, NO. & DUE on right
  let y = 26;
  if (logo) {
    const w = Math.min(50, 14 * logo.ratio);
    doc.addImage(logo.data, 'PNG', margin, 14, w, w / logo.ratio);
    y = 42;
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(26);
  doc.setTextColor(24, 24, 27);
  doc.text('INVOICE', margin, y);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(63, 63, 70);
  doc.text(`NO. ${invoice.invoice_number}`, pageWidth - margin, y - 5.5, { align: 'right' });
  doc.text(`DUE ${formatLongUpperDate(invoice.due_date)}`, pageWidth - margin, y - 0.5, { align: 'right' });

  // Solid horizontal divider line
  y += 8;
  doc.setDrawColor(39, 39, 42);
  doc.setLineWidth(0.45);
  doc.line(margin, y, pageWidth - margin, y);

  // Two-column sender (left) & client (right) contact details
  y += 10;
  const leftStartY = y;

  // Sender (ADNEXA)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(24, 24, 27);
  doc.text(biz.business_name.toUpperCase(), margin, y);

  let ly = y + 4.8;
  if (biz.tagline) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(82, 82, 91);
    doc.text(biz.tagline.toUpperCase(), margin, ly);
    ly += 6.5;
  } else {
    ly += 2.5;
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(82, 82, 91);
  if (biz.phone) {
    doc.text(biz.phone, margin, ly);
    ly += 4.3;
  }
  if (biz.email) {
    doc.text(biz.email, margin, ly);
    ly += 4.3;
  }
  const bizAddr = [biz.address, biz.state].filter(Boolean).join(', ');
  if (bizAddr) {
    const lines = doc.splitTextToSize(bizAddr, contentWidth * 0.45);
    doc.text(lines, margin, ly);
    ly += lines.length * 4.2;
  }

  // Client (Right-aligned)
  const clientHeadline = (invoice.client_company_snapshot || invoice.client_name_snapshot || 'CLIENT').toUpperCase();
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(24, 24, 27);
  doc.text(clientHeadline, pageWidth - margin, leftStartY, { align: 'right' });

  let ry = leftStartY + 4.8;
  if (invoice.client_company_snapshot && invoice.client_name_snapshot) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(82, 82, 91);
    doc.text(invoice.client_name_snapshot.toUpperCase(), pageWidth - margin, ry, { align: 'right' });
    ry += 6.5;
  } else {
    ry += 2.5;
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(82, 82, 91);
  if (invoice.client_phone_snapshot) {
    doc.text(invoice.client_phone_snapshot, pageWidth - margin, ry, { align: 'right' });
    ry += 4.3;
  }
  if (invoice.client_email_snapshot) {
    doc.text(invoice.client_email_snapshot, pageWidth - margin, ry, { align: 'right' });
    ry += 4.3;
  }
  const clientAddr = [invoice.client_address_snapshot, invoice.client_state_snapshot]
    .filter(Boolean)
    .join(', ');
  if (clientAddr) {
    const lines = doc.splitTextToSize(clientAddr, contentWidth * 0.45);
    for (const line of lines) {
      doc.text(line, pageWidth - margin, ry, { align: 'right' });
      ry += 4.2;
    }
  }

  // Minimalist Line Items Table (matching pale ice-slate header + top/bottom dark lines)
  const tableStartY = Math.max(ly, ry) + 10;
  const items = invoice.items || [];

  autoTable(doc, {
    startY: tableStartY,
    margin: { left: margin, right: margin },
    head: [['Item', 'Description', 'Price', 'Amount']],
    body: items.map((item) => [
      String(item.quantity),
      item.description,
      money(item.unit_price, currPrefix),
      money(item.line_total, currPrefix),
    ]),
    theme: 'plain',
    headStyles: {
      fillColor: [244, 240, 237],
      textColor: [24, 24, 27],
      fontStyle: 'bold',
      fontSize: 9,
      cellPadding: { top: 4.5, bottom: 4.5, left: 3, right: 3 },
    },
    bodyStyles: {
      fontSize: 9,
      textColor: [63, 63, 70],
      cellPadding: { top: 5.5, bottom: 5.5, left: 3, right: 3 },
    },
    columnStyles: {
      0: { cellWidth: 18, halign: 'left' },
      1: { cellWidth: 'auto', halign: 'left' },
      2: { cellWidth: 36, halign: 'right' },
      3: { cellWidth: 38, halign: 'right' },
    },
    didParseCell: (hookData) => {
      // columnStyles only reach body cells, so align the money headings here
      if (hookData.section === 'head' && hookData.column.index >= 2) hookData.cell.styles.halign = 'right';
    },
    didDrawCell: (hookData) => {
      // Dark hairline under header row
      if (hookData.section === 'head' && hookData.column.index === 0) {
        const lineY = hookData.cell.y + hookData.cell.height;
        doc.setDrawColor(39, 39, 42);
        doc.setLineWidth(0.45);
        doc.line(margin, lineY, pageWidth - margin, lineY);
      }
    },
  });

  const tableEndY = (doc as any).lastAutoTable.finalY + 1;
  doc.setDrawColor(39, 39, 42);
  doc.setLineWidth(0.45);
  doc.line(margin, tableEndY, pageWidth - margin, tableEndY);

  let bottomY = tableEndY + 12;
  if (bottomY > pageHeight - (qr ? 125 : 100)) {
    doc.addPage();
    bottomY = 24;
  }

  // Left: PAYMENT METHOD
  let py = bottomY;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.8);
  doc.setTextColor(24, 24, 27);
  doc.text('PAYMENT METHOD', margin, py);
  py += 6.5;

  const drawBankField = (label: string, value: string) => {
    if (!value) return;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(39, 39, 42);
    doc.text(label, margin, py);
    py += 4.3;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(82, 82, 91);
    doc.text(value, margin, py);
    py += 5.5;
  };

  drawBankField('BANK:', biz.bank_name);
  drawBankField('ACCOUNT NAME:', biz.bank_account_name);
  drawBankField('ACCOUNT NO:', biz.bank_account_number);
  drawBankField('IFSC CODE:', biz.bank_ifsc);
  drawBankField('UPI ID:', biz.upi_id);

  if (!biz.bank_name && !biz.bank_account_number && !biz.upi_id) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(113, 113, 122);
    doc.text('Bank Transfer / UPI', margin, py);
  }

  if (qr) {
    doc.addImage(qr, 'PNG', margin - 1, py - 2, 28, 28);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(82, 82, 91);
    doc.text(['Scan to pay the balance', 'with any UPI app'], margin + 30, py + 10);
    py += 28;
  }

  // Right: SUBTOTAL, optional DISCOUNT, TOTAL (NO GST / NO TAX!)
  const totalsX = pageWidth - margin - 74;
  const totalsW = 74;
  let ty = bottomY;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.8);
  doc.setTextColor(39, 39, 42);
  doc.text('SUBTOTAL', totalsX + 2, ty);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(63, 63, 70);
  doc.text(money(invoice.subtotal, currPrefix), totalsX + totalsW - 2, ty, { align: 'right' });
  ty += 7;

  if (invoice.discount_amount > 0) {
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(39, 39, 42);
    const discLbl =
      invoice.discount_type === 'percent' ? `DISCOUNT (${invoice.discount_value}%)` : 'DISCOUNT';
    doc.text(discLbl, totalsX + 2, ty);
    doc.setFont('helvetica', 'normal');
    doc.text(`- ${money(invoice.discount_amount, currPrefix)}`, totalsX + totalsW - 2, ty, {
      align: 'right',
    });
    ty += 7;
  }

  // Accent TOTAL box
  const totalBoxY = ty - 3.5;
  doc.setFillColor(...ACCENT);
  doc.rect(totalsX, totalBoxY, totalsW, 11, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(...INK);
  doc.text('TOTAL', totalsX + 3, totalBoxY + 7.2);
  doc.text(money(invoice.grand_total, currPrefix), totalsX + totalsW - 3, totalBoxY + 7.2, {
    align: 'right',
  });
  ty = totalBoxY + 17;

  if (invoice.amount_paid > 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(82, 82, 91);
    doc.text('PAID', totalsX + 2, ty);
    doc.text(money(invoice.amount_paid, currPrefix), totalsX + totalsW - 2, ty, { align: 'right' });
    ty += 5.5;

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(24, 24, 27);
    doc.text('BALANCE DUE', totalsX + 2, ty);
    doc.text(money(invoice.balance_due, currPrefix), totalsX + totalsW - 2, ty, { align: 'right' });
  }

  // Optional Notes / Terms neatly placed above signature if present
  let footerAnchorY = pageHeight - 30;
  if (invoice.notes && Math.max(py, ty) < footerAnchorY - 18) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(113, 113, 122);
    const noteLines = doc.splitTextToSize(invoice.notes, contentWidth);
    doc.text(noteLines.slice(0, 2), margin, footerAnchorY - 16);
  }

  // Bottom Footer: Signature (left) & Website (right)
  doc.setDrawColor(39, 39, 42);
  doc.setLineWidth(0.35);
  doc.line(margin, footerAnchorY - 2, margin + 40, footerAnchorY - 2);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(24, 24, 27);
  doc.text('SIGNATURE', margin, footerAnchorY + 4);

  const siteText = (biz.website || 'ADNEXA STUDIO').replace(/^https?:\/\//i, '').toUpperCase();
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(82, 82, 91);
  doc.text(siteText, pageWidth - margin, footerAnchorY + 4, { align: 'right' });

  const safeNum = invoice.invoice_number.replace(/[^a-zA-Z0-9_-]/g, '_');
  return { doc, filename: `${safeNum}.pdf` };
}

export async function generateInvoicePDF(
  invoice: Invoice,
  fallbackSettings?: BusinessSettings | null
): Promise<void> {
  const { doc, filename } = await createInvoicePDF(invoice, fallbackSettings);
  doc.save(filename);
}
