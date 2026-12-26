import crypto from 'node:crypto';
import path from 'node:path';
import multer from 'multer';
import { db, withTransaction } from '../db.js';
import {
  allocateNextInvoiceNumber,
  computeInvoiceTotals,
  logActivity,
  recalculateInvoiceAndProject,
  todayISO,
} from '../financials.js';
import { exportBackup } from '../backup.js';

const ALLOWED_UPLOAD_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.pdf']);
const ALLOWED_UPLOAD_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/pdf',
]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 4 * 1024 * 1024 }, // Vercel accepts requests up to 4.5 MB
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (!ALLOWED_UPLOAD_EXTS.has(ext) || !ALLOWED_UPLOAD_MIMES.has(file.mimetype)) {
      const err = new Error('Only PNG, JPEG, WEBP, and PDF files are allowed.');
      err.status = 400;
      return cb(err);
    }
    cb(null, true);
  },
});

export function registerSettingsRoutes(app, requireAuth) {
  app.get('/api/settings', requireAuth, async (req, res) => {
    const agencyId = req.user.agency_id;
    let settings = await db.prepare('SELECT * FROM business_settings WHERE agency_id = ?').get(agencyId);
    if (!settings) {
      const id = crypto.randomUUID();
      await db.prepare(
        `INSERT INTO business_settings (id, agency_id, business_name, tagline, email)
         VALUES (?, ?, 'ADNEXA®', 'Turning Ideas Into Impactful Ads.', ?)`
      ).run(id, agencyId, req.user.email);
      settings = await db.prepare('SELECT * FROM business_settings WHERE agency_id = ?').get(agencyId);
    }

    const sampleCounts = {
      clients: (await db.prepare('SELECT COUNT(*) AS c FROM clients WHERE agency_id = ? AND is_sample = 1').get(agencyId))?.c || 0,
      projects: (await db.prepare('SELECT COUNT(*) AS c FROM projects WHERE agency_id = ? AND is_sample = 1').get(agencyId))?.c || 0,
      invoices: (await db.prepare('SELECT COUNT(*) AS c FROM invoices WHERE agency_id = ? AND is_sample = 1').get(agencyId))?.c || 0,
      expenses: (await db.prepare('SELECT COUNT(*) AS c FROM expenses WHERE agency_id = ? AND is_sample = 1').get(agencyId))?.c || 0,
    };

    res.json({
      settings: {
        ...settings,
        gst_registered: Boolean(settings.gst_registered),
      },
      has_sample_data: Object.values(sampleCounts).some((n) => n > 0),
      sample_counts: sampleCounts,
    });
  });

  app.put('/api/settings', requireAuth, async (req, res) => {
    const agencyId = req.user.agency_id;
    const existing = await db.prepare('SELECT * FROM business_settings WHERE agency_id = ?').get(agencyId);
    if (!existing) {
      return res.status(404).json({ error: 'Settings not found' });
    }

    const b = req.body || {};
    const gstReg = b.gst_registered !== undefined ? (b.gst_registered ? 1 : 0) : existing.gst_registered;
    const defaultTax = gstReg ? Math.max(0, Math.min(100, Number(b.default_tax_rate ?? existing.default_tax_rate) || 0)) : 0;

    await db.prepare(
      `UPDATE business_settings SET
         business_name = ?, tagline = ?, logo_url = ?, email = ?, phone = ?,
         website = ?, address = ?, state = ?, gst_registered = ?, gstin = ?,
         default_tax_rate = ?, invoice_prefix = ?, invoice_format = ?,
         bank_name = ?, bank_account_name = ?, bank_account_number = ?,
         bank_ifsc = ?, upi_id = ?, payment_terms = ?, currency = ?,
         currency_symbol = ?, fy_start_month = ?, updated_at = adnexa_now()
       WHERE agency_id = ?`
    ).run(
      String(b.business_name ?? existing.business_name).trim() || 'ADNEXA®',
      String(b.tagline ?? existing.tagline).trim(),
      String(b.logo_url ?? existing.logo_url).trim(),
      String(b.email ?? existing.email).trim(),
      String(b.phone ?? existing.phone).trim(),
      String(b.website ?? existing.website).trim(),
      String(b.address ?? existing.address).trim(),
      String(b.state ?? existing.state).trim(),
      gstReg,
      String(b.gstin ?? existing.gstin).trim().toUpperCase(),
      defaultTax,
      String(b.invoice_prefix ?? existing.invoice_prefix).trim().toUpperCase() || 'ADNEXA',
      String(b.invoice_format ?? existing.invoice_format).trim() || '{PREFIX}/{FY}/{SEQ}',
      String(b.bank_name ?? existing.bank_name).trim(),
      String(b.bank_account_name ?? existing.bank_account_name).trim(),
      String(b.bank_account_number ?? existing.bank_account_number).trim(),
      String(b.bank_ifsc ?? existing.bank_ifsc).trim().toUpperCase(),
      String(b.upi_id ?? existing.upi_id).trim(),
      String(b.payment_terms ?? existing.payment_terms).trim(),
      String(b.currency ?? existing.currency).trim() || 'INR',
      String(b.currency_symbol ?? existing.currency_symbol).trim() || '₹',
      parseInt(b.fy_start_month ?? existing.fy_start_month, 10) || 4,
      agencyId
    );

    await logActivity(agencyId, req.user.id, 'settings', existing.id, 'updated', 'Updated business settings & billing preferences');

    const updated = await db.prepare('SELECT * FROM business_settings WHERE agency_id = ?').get(agencyId);
    res.json({ settings: { ...updated, gst_registered: Boolean(updated.gst_registered) } });
  });

  // Upload endpoint for logo, receipts, project attachments
  app.post('/api/uploads', requireAuth, upload.single('file'), async (req, res) => {
    if (!req.file) {
      return res.status(400).json({ error: 'No file uploaded.' });
    }
    const ext = path.extname(req.file.originalname || '').toLowerCase();
    const name = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`;
    await db
      .prepare('INSERT INTO files (name, agency_id, original_name, mime, data) VALUES (?, ?, ?, ?, ?)')
      .run(name, req.user.agency_id, req.file.originalname || '', req.file.mimetype, req.file.buffer);
    const url = `/uploads/${name}`;
    res.status(201).json({
      url,
      filename: req.file.originalname,
      size: req.file.size,
      mimetype: req.file.mimetype,
    });
  });

  app.get('/uploads/:name', requireAuth, async (req, res) => {
    const file = await db
      .prepare('SELECT mime, data FROM files WHERE name = ? AND agency_id = ?')
      .get(req.params.name, req.user.agency_id);
    if (!file) return res.status(404).json({ error: 'File not found.' });
    res.setHeader('Content-Type', file.mime);
    res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
    res.send(Buffer.from(file.data));
  });

  app.get('/api/backup', requireAuth, async (_req, res) => {
    const backup = await exportBackup();
    res.setHeader('Content-Disposition', `attachment; filename="adnexa-backup-${todayISO()}.json"`);
    res.json(backup);
  });

  // Optional clearly-labelled Sample Data generator (only runs if user clicks it; 1-click removable!)
  app.post('/api/sample-data/load', requireAuth, async (req, res) => {
    const agencyId = req.user.agency_id;
    const existingSamples = (await db
      .prepare('SELECT COUNT(*) AS c FROM clients WHERE agency_id = ? AND is_sample = 1')
      .get(agencyId))?.c;
    if (existingSamples > 0) {
      return res.status(409).json({ error: 'Sample records are already loaded. Clear them first if you want to reload.' });
    }

    const now = new Date();
    const ym = (monthsAgo, day = 12) => {
      const d = new Date(now.getFullYear(), now.getMonth() - monthsAgo, day);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    };

    await withTransaction(async () => {
      const settings = await db.prepare('SELECT * FROM business_settings WHERE agency_id = ?').get(agencyId);
      const bizSnap = JSON.stringify({
        business_name: settings?.business_name || 'ADNEXA®',
        tagline: settings?.tagline || 'Turning Ideas Into Impactful Ads.',
        email: settings?.email || '',
        phone: settings?.phone || '',
        address: settings?.address || '',
        state: settings?.state || '',
        gst_registered: Boolean(settings?.gst_registered),
        gstin: settings?.gstin || '',
        bank_name: settings?.bank_name || '',
        bank_account_name: settings?.bank_account_name || '',
        bank_account_number: settings?.bank_account_number || '',
        bank_ifsc: settings?.bank_ifsc || '',
        upi_id: settings?.upi_id || '',
        currency_symbol: settings?.currency_symbol || '₹',
      });

      // 3 clearly-labelled sample clients
      const c1 = crypto.randomUUID();
      const c2 = crypto.randomUUID();
      const c3 = crypto.randomUUID();

      const insertClient = db.prepare(
        `INSERT INTO clients (id, agency_id, client_code, full_name, company_name, email, phone, website, instagram, billing_address, state, gstin, client_type, notes, is_sample)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
      );
      await insertClient.run(c1, agencyId, 'CL-S01', 'Aarav Mehta', '[Sample] Lumina Skincare', 'sample.lumina@example.com', '+91 98201 11223', 'https://luminaskincare.example', '@luminaskincare', 'Bandra West, Mumbai 400050', 'Maharashtra', '', 'D2C', 'Sample D2C skincare brand — safe to delete anytime.');
      await insertClient.run(c2, agencyId, 'CL-S02', 'Priya Nair', '[Sample] VoltRide Mobility', 'sample.voltride@example.com', '+91 98450 22334', 'https://voltride.example', '@voltride.ev', 'Indiranagar, Bengaluru 560038', 'Karnataka', '', 'Startup', 'Sample EV startup client.');
      await insertClient.run(c3, agencyId, 'CL-S03', 'Rohan Kapoor', '[Sample] BrewCraft Coffee', 'sample.brewcraft@example.com', '+91 98111 33445', 'https://brewcraft.example', '@brewcraftindia', 'Cyber Hub, Gurugram 122002', 'Haryana', '', 'Brand', 'Sample F&B brand.');

      // 4 sample projects
      const p1 = crypto.randomUUID();
      const p2 = crypto.randomUUID();
      const p3 = crypto.randomUUID();
      const p4 = crypto.randomUUID();

      const insertProj = db.prepare(
        `INSERT INTO projects (id, agency_id, project_code, name, client_id, category, description, budget, amount_received, start_date, deadline, completion_date, status, priority, assigned_to, progress, notes, is_sample)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
      );
      await insertProj.run(p1, agencyId, 'PRJ-S01', '[Sample] Summer Glow 3D Product Film', c1, '3D Advertisement', 'CGI hero product reveal + 3 vertical cutdowns for Meta & YouTube.', 185000, ym(2, 3), ym(1, 20), ym(1, 18), 'Completed', 'High', 'Creative Direction', 100, 'Delivered in 4K ProRes & 9:16 Reels.');
      await insertProj.run(p2, agencyId, 'PRJ-S02', '[Sample] VoltRide S1 Launch Commercial', c2, 'Startup Commercial', '60-second flagship brand film + performance hooks.', 260000, ym(1, 5), ym(0, 28), '', 'In Progress', 'Urgent', 'Production Lead', 72, 'Final color grade & sound mix underway.');
      await insertProj.run(p3, agencyId, 'PRJ-S03', '[Sample] BrewCraft Cold Brew UGC Pack', c3, 'UGC Advertisement', '12 creator-led performance ads for Q4 scale.', 95000, ym(0, 2), ym(0, 25), '', 'Under Review', 'Medium', 'UGC Studio', 85, 'Client reviewing V2 edits.');
      await insertProj.run(p4, agencyId, 'PRJ-S04', '[Sample] Lumina Festive Reels Retainer', c1, 'Social Media Reels', 'Monthly 8-reel performance retainer.', 120000, ym(0, 5), ym(-1, 5), '', 'Confirmed', 'Medium', 'Editing Team', 25, 'Kickoff script approved.');

      // 3 sample invoices
      const createSampleInvoice = async (clientId, clientSnap, projectId, issueDate, dueDate, items, paidSplits = []) => {
        const invId = crypto.randomUUID();
        const alloc = await allocateNextInvoiceNumber(agencyId, issueDate);
        const totals = computeInvoiceTotals({ items, taxEnabled: false, taxRate: 0 });
        await db.prepare(
          `INSERT INTO invoices (
             id, agency_id, invoice_number, fy_label, sequence_number, issue_date, due_date,
             client_id, project_id, client_name_snapshot, client_company_snapshot, client_email_snapshot,
             client_address_snapshot, client_state_snapshot, business_snapshot_json,
             subtotal, discount_type, discount_value, discount_amount,
             tax_enabled, tax_mode, tax_rate, cgst_amount, sgst_amount, igst_amount, tax_amount,
             grand_total, amount_paid, balance_due, status, payment_terms, notes, finalized_at, is_sample
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'flat', 0, 0, 0, 'NONE', 0, 0, 0, 0, 0, ?, 0, ?, 'Sent', ?, 'Sample invoice record', adnexa_now(), 1)`
        ).run(
          invId, agencyId, alloc.invoiceNumber, alloc.fyLabel, alloc.sequenceNumber, issueDate, dueDate,
          clientId, projectId, clientSnap.name, clientSnap.company, clientSnap.email, clientSnap.address, clientSnap.state, bizSnap,
          totals.subtotal, totals.grand_total, totals.grand_total, settings?.payment_terms || 'Due in 14 days'
        );

        for (const item of totals.items) {
          await db.prepare(
            `INSERT INTO invoice_items (id, invoice_id, description, quantity, unit_price, line_total, sort_order)
             VALUES (?, ?, ?, ?, ?, ?, ?)`
          ).run(crypto.randomUUID(), invId, item.description, item.quantity, item.unit_price, item.line_total, item.sort_order);
        }

        let payIdx = 1;
        for (const split of paidSplits) {
          await db.prepare(
            `INSERT INTO payments (id, agency_id, payment_code, client_id, invoice_id, project_id, amount, payment_date, payment_method, reference_number, notes, is_sample)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Sample payment record', 1)`
          ).run(
            crypto.randomUUID(),
            agencyId,
            `PAY-S${alloc.sequenceNumber}${payIdx++}`,
            clientId,
            invId,
            projectId,
            split.amount,
            split.date,
            split.method,
            split.ref
          );
        }

        await recalculateInvoiceAndProject(agencyId, invId, projectId);
      };

      await createSampleInvoice(
        c1,
        { name: 'Aarav Mehta', company: '[Sample] Lumina Skincare', email: 'sample.lumina@example.com', address: 'Bandra West, Mumbai 400050', state: 'Maharashtra' },
        p1,
        ym(2, 5),
        ym(2, 19),
        [
          { description: '3D CGI Product Hero Film (30s, 4K)', quantity: 1, unit_price: 140000 },
          { description: 'Social Media Vertical Cutdowns (3x 9:16)', quantity: 3, unit_price: 15000 },
        ],
        [
          { amount: 92500, date: ym(2, 8), method: 'Bank Transfer', ref: 'NEFT-LUM-001' },
          { amount: 92500, date: ym(1, 19), method: 'Bank Transfer', ref: 'NEFT-LUM-002' },
        ]
      );

      await createSampleInvoice(
        c2,
        { name: 'Priya Nair', company: '[Sample] VoltRide Mobility', email: 'sample.voltride@example.com', address: 'Indiranagar, Bengaluru 560038', state: 'Karnataka' },
        p2,
        ym(1, 8),
        ym(0, 15),
        [
          { description: 'Flagship Brand Commercial Production (60s)', quantity: 1, unit_price: 210000 },
          { description: 'Performance Ad Hooks & Color Grading', quantity: 1, unit_price: 50000 },
        ],
        [{ amount: 130000, date: ym(0, 4), method: 'Bank Transfer', ref: 'IMPS-VOLT-442' }]
      );

      await createSampleInvoice(
        c3,
        { name: 'Rohan Kapoor', company: '[Sample] BrewCraft Coffee', email: 'sample.brewcraft@example.com', address: 'Cyber Hub, Gurugram 122002', state: 'Haryana' },
        p3,
        ym(0, 3),
        todayISO(),
        [{ description: 'UGC Creator Performance Ad Pack (12 Videos)', quantity: 12, unit_price: 7916.67 }],
        []
      );

      // Sample expenses
      const insertExp = db.prepare(
        `INSERT INTO expenses (id, agency_id, expense_code, title, category, amount, expense_date, payment_method, vendor, description, project_id, is_recurring, recurring_interval, is_sample)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
      );
      await insertExp.run(crypto.randomUUID(), agencyId, 'EXP-S001', '[Sample] Adobe Creative Cloud & Cinema 4D', 'Software subscriptions', 14800, ym(0, 2), 'Card', 'Adobe / Maxon', 'Monthly studio creative software licenses', null, 1, 'Monthly');
      await insertExp.run(crypto.randomUUID(), agencyId, 'EXP-S002', '[Sample] Freelance 3D Houdini Artist', 'Freelancers', 42000, ym(1, 14), 'Bank Transfer', 'Karan VFX Studio', 'Fluid simulation shots for Lumina film', p1, 0, '');
      await insertExp.run(crypto.randomUUID(), agencyId, 'EXP-S003', '[Sample] Camera & Lighting Rental', 'Equipment', 28500, ym(0, 6), 'UPI', 'CineGear Rentals', 'ARRI SkyPanel + lens kit for VoltRide shoot', p2, 0, '');
      await insertExp.run(crypto.randomUUID(), agencyId, 'EXP-S004', '[Sample] Meta Lead Generation Ads', 'Advertising', 18000, ym(2, 10), 'Card', 'Meta Platforms', 'Agency inbound client acquisition campaign', null, 1, 'Monthly');

      await logActivity(agencyId, req.user.id, 'system', agencyId, 'sample_loaded', 'Loaded clearly-labelled sample agency records');
    });

    res.json({ ok: true });
  });

  // 1-click delete all clearly-labelled sample records
  app.delete('/api/sample-data', requireAuth, async (req, res) => {
    const agencyId = req.user.agency_id;
    await withTransaction(async () => {
      await db.prepare('DELETE FROM payments WHERE agency_id = ? AND is_sample = 1').run(agencyId);
      await db.prepare('DELETE FROM invoices WHERE agency_id = ? AND is_sample = 1').run(agencyId);
      await db.prepare('DELETE FROM expenses WHERE agency_id = ? AND is_sample = 1').run(agencyId);
      await db.prepare('DELETE FROM projects WHERE agency_id = ? AND is_sample = 1').run(agencyId);
      await db.prepare('DELETE FROM clients WHERE agency_id = ? AND is_sample = 1').run(agencyId);
      // Give back the numbers the samples used. Issued invoices are never deleted, so the
      // highest one left is the last number really in use.
      await db.prepare(
        `UPDATE invoice_sequences SET last_seq = COALESCE((
           SELECT MAX(i.sequence_number) FROM invoices i
           WHERE i.agency_id = invoice_sequences.agency_id AND i.fy_label = invoice_sequences.fy_label
         ), 0) WHERE agency_id = ?`
      ).run(agencyId);
      await logActivity(agencyId, req.user.id, 'system', agencyId, 'sample_cleared', 'Removed all sample records');
    });
    res.json({ ok: true });
  });
}
