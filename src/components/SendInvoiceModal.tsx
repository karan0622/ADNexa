import React, { useEffect, useMemo, useState } from 'react';
import { Copy, Mail, MessageCircle, Share2 } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { Modal } from '@/components/ui/Modal';
import { createInvoicePDF } from '@/lib/pdf';
import { invoiceMessage, isOverdue, whatsappNumber } from '@/lib/share';
import type { Invoice } from '@/types';

export function SendInvoiceModal({
  invoice,
  open,
  onClose,
}: {
  invoice: Invoice;
  open: boolean;
  onClose: () => void;
}) {
  const { settings, toast } = useAuth();
  const [message, setMessage] = useState('');
  const [pdf, setPdf] = useState<File | null>(null);

  const reminder = isOverdue(invoice);
  const phone = whatsappNumber(invoice.client_phone_snapshot);
  const email = invoice.client_email_snapshot;
  const subject = `${reminder ? 'Payment reminder: invoice' : 'Invoice'} ${invoice.invoice_number}`;

  // Build the PDF on open: sharing must start directly from the tap, without waiting on it.
  useEffect(() => {
    if (!open) return;
    let active = true;
    setMessage(invoiceMessage(invoice, settings));
    setPdf(null);
    createInvoicePDF(invoice, settings)
      .then(({ doc, filename }) => {
        if (active) setPdf(new File([doc.output('blob')], filename, { type: 'application/pdf' }));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [open, invoice, settings]);

  const canSharePdf = useMemo(
    () => Boolean(pdf && navigator.canShare?.({ files: [pdf] })),
    [pdf]
  );

  const sharePdf = async () => {
    if (!pdf) return;
    try {
      await navigator.share({ files: [pdf], text: message, title: subject });
      onClose();
    } catch (err: any) {
      if (err?.name !== 'AbortError') toast('Could not open sharing. Download the PDF instead.', 'error');
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(message);
      toast('Message copied', 'success');
    } catch {
      toast('Could not copy. Select the message and copy it.', 'error');
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={reminder ? 'Send payment reminder' : 'Send invoice'}
      subtitle={`${invoice.invoice_number} to ${invoice.client_company_snapshot || invoice.client_name_snapshot}`}
    >
      <label htmlFor="send-message" className="block text-sm font-medium mb-1.5">
        Message
      </label>
      <textarea
        id="send-message"
        rows={13}
        value={message}
        onChange={(e) => setMessage(e.target.value)}
        className="input-field"
      />

      <div className="grid sm:grid-cols-2 gap-2.5 mt-4">
        {canSharePdf && (
          <button type="button" onClick={sharePdf} className="btn-primary sm:col-span-2 !py-2.5">
            <Share2 className="w-4 h-4" />
            Share with PDF attached
          </button>
        )}
        <a
          href={`https://wa.me/${phone || ''}?text=${encodeURIComponent(message)}`}
          target="_blank"
          rel="noreferrer"
          className={`${canSharePdf ? 'btn-secondary' : 'btn-primary'} !py-2.5`}
        >
          <MessageCircle className="w-4 h-4" />
          Open in WhatsApp
        </a>
        <a
          href={`mailto:${encodeURIComponent(email || '')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(message)}`}
          className="btn-secondary !py-2.5"
        >
          <Mail className="w-4 h-4" />
          Open in email
        </a>
      </div>
      <div className="flex items-start justify-between gap-4 mt-4">
        <p className="text-xs text-[var(--text-secondary)]">
          {!phone && 'No usable phone number is saved on this invoice, so WhatsApp will ask you to pick a chat. '}
          WhatsApp and email open with the message only. Download the PDF and attach it yourself.
        </p>
        <button type="button" onClick={copy} className="btn-secondary shrink-0">
          <Copy className="w-4 h-4" />
          Copy
        </button>
      </div>
    </Modal>
  );
}
