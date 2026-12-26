import React, { useEffect, useState } from 'react';
import { Save, Upload, ShieldCheck, Database, Trash2, CheckCircle2 } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { INDIAN_STATES, todayISO } from '@/lib/format';
import { BrandMark } from '@/components/BrandMark';
import { ConfirmDialog } from '@/components/ui/Modal';
import { PageHeader } from '@/components/ui/PageHeader';
import { PageLoader } from '@/components/ui/EmptyState';
import type { BusinessSettings } from '@/types';

export function SettingsPage() {
  const { user, refreshUser, refreshSettings, toast } = useAuth();
  const [form, setForm] = useState<BusinessSettings | null>(null);
  const [profileName, setProfileName] = useState(user?.full_name || '');
  const [savingProfile, setSavingProfile] = useState(false);
  const [hasSample, setHasSample] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [sampleBusy, setSampleBusy] = useState(false);
  const [backupBusy, setBackupBusy] = useState(false);
  const [confirmClearSample, setConfirmClearSample] = useState(false);

  const loadSettings = async () => {
    setLoading(true);
    try {
      const res = await api.get<{ settings: BusinessSettings; has_sample_data: boolean }>(
        '/api/settings'
      );
      setForm(res.settings);
      setHasSample(res.has_sample_data);
    } catch (err: any) {
      toast(err.message || 'Failed to load settings', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSettings();
  }, []);

  useEffect(() => {
    if (user?.full_name) setProfileName(user.full_name);
  }, [user?.full_name]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      await api.patch('/api/auth/profile', { full_name: profileName });
      await refreshUser();
      toast('Name saved', 'success');
    } catch (err: any) {
      toast(err.message || 'Could not update profile', 'error');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    setSaving(true);
    try {
      await api.put('/api/settings', form);
      await refreshSettings();
      toast('Settings saved', 'success');
    } catch (err: any) {
      toast(err.message || 'Failed to save settings', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleLogoUpload = async (file: File) => {
    setUploadingLogo(true);
    try {
      const res = await api.upload(file);
      setForm((prev) => (prev ? { ...prev, logo_url: res.url } : prev));
      toast('Logo uploaded. Save settings to use it.', 'info');
    } catch (err: any) {
      toast(err.message || 'Logo upload failed', 'error');
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleLoadSample = async () => {
    setSampleBusy(true);
    try {
      await api.post('/api/sample-data/load');
      toast('Sample data loaded', 'success');
      await loadSettings();
    } catch (err: any) {
      toast(err.message || 'Could not load sample records', 'error');
    } finally {
      setSampleBusy(false);
    }
  };

  const handleClearSample = async () => {
    setSampleBusy(true);
    try {
      await api.delete('/api/sample-data');
      toast('Sample data removed', 'success');
      setConfirmClearSample(false);
      await loadSettings();
    } catch (err: any) {
      toast(err.message || 'Could not remove sample records', 'error');
    } finally {
      setSampleBusy(false);
    }
  };

  const handleCreateBackup = async () => {
    setBackupBusy(true);
    try {
      const res = await fetch('/api/backup', { credentials: 'include' });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || 'Could not create backup');
      const url = URL.createObjectURL(await res.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = `adnexa-backup-${todayISO()}.json`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      toast('Backup downloaded', 'success');
    } catch (err: any) {
      toast(err.message || 'Could not create backup', 'error');
    } finally {
      setBackupBusy(false);
    }
  };

  if (loading || !form) return <PageLoader label="Loading settings..." />;

  return (
    <div className="space-y-6 max-w-3xl">
      <PageHeader title="Settings" />

      <form onSubmit={handleSave} className="space-y-6">
        {/* Brand Identity */}
        <div className="surface-card p-6 space-y-4">
          <h2>Your business</h2>
          <div className="flex flex-col sm:flex-row sm:items-center gap-4 pb-3 border-b border-[var(--border-subtle)]">
            {form.logo_url ? (
              <img
                src={form.logo_url}
                alt={form.business_name}
                className="w-16 h-16 rounded-2xl object-contain border border-[var(--border-subtle)]"
              />
            ) : (
              <BrandMark className="w-16 h-16" />
            )}
            <div className="space-y-1.5">
              <div className="text-xs font-medium">Logo</div>
              <div className="flex items-center gap-2">
                <label className="btn-secondary cursor-pointer">
                  <Upload className="w-4 h-4" />
                  {uploadingLogo ? 'Uploading...' : 'Upload logo'}
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleLogoUpload(f);
                    }}
                  />
                </label>
                {form.logo_url && (
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, logo_url: '' })}
                    className="text-xs text-negative hover:underline cursor-pointer"
                  >
                    Remove
                  </button>
                )}
              </div>
              <p className="text-[12px] text-[var(--text-muted)]">
                Shown in this app and on your invoices.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block">
              <span className="field-label">
                Business name *
              </span>
              <input
                required
                value={form.business_name}
                onChange={(e) => setForm({ ...form, business_name: e.target.value })}
                className="input-field"
              />
            </label>
            <label className="block">
              <span className="field-label">
                Tagline
              </span>
              <input
                value={form.tagline}
                onChange={(e) => setForm({ ...form, tagline: e.target.value })}
                className="input-field"
              />
            </label>
            <label className="block">
              <span className="field-label">
                Email
              </span>
              <input
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="input-field"
              />
            </label>
            <label className="block">
              <span className="field-label">
                Phone
              </span>
              <input
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className="input-field"
              />
            </label>
            <label className="block">
              <span className="field-label">
                Website
              </span>
              <input
                value={form.website}
                onChange={(e) => setForm({ ...form, website: e.target.value })}
                placeholder="https://adnexa.studio"
                className="input-field"
              />
            </label>
            <label className="block">
              <span className="field-label">
                State
              </span>
              <select
                value={form.state}
                onChange={(e) => setForm({ ...form, state: e.target.value })}
                className="input-field"
              >
                <option value="">Select state</option>
                {INDIAN_STATES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </label>
            <label className="block sm:col-span-2">
              <span className="field-label">
                Address
              </span>
              <textarea
                rows={2}
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                className="input-field"
              />
            </label>
          </div>
        </div>

        {/* Bank & UPI Details */}
        <div className="surface-card p-6 space-y-4">
          <h2>How clients pay you</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block">
              <span className="field-label">
                Account holder
              </span>
              <input
                value={form.bank_account_name}
                onChange={(e) => setForm({ ...form, bank_account_name: e.target.value })}
                placeholder="ADNEXA Creative Studio"
                className="input-field"
              />
            </label>
            <label className="block">
              <span className="field-label">
                Bank
              </span>
              <input
                value={form.bank_name}
                onChange={(e) => setForm({ ...form, bank_name: e.target.value })}
                placeholder="HDFC Bank / ICICI Bank"
                className="input-field"
              />
            </label>
            <label className="block">
              <span className="field-label">
                Account number
              </span>
              <input
                value={form.bank_account_number}
                onChange={(e) => setForm({ ...form, bank_account_number: e.target.value })}
                className="input-field font-mono-num"
              />
            </label>
            <label className="block">
              <span className="field-label">
                IFSC code
              </span>
              <input
                value={form.bank_ifsc}
                onChange={(e) => setForm({ ...form, bank_ifsc: e.target.value.toUpperCase() })}
                placeholder="HDFC0001234"
                className="input-field font-mono-num uppercase"
              />
            </label>
            <label className="block sm:col-span-2">
              <span className="field-label">
                UPI ID
              </span>
              <input
                value={form.upi_id}
                onChange={(e) => setForm({ ...form, upi_id: e.target.value })}
                placeholder="adnexa@hdfcbank"
                className="input-field font-mono-num"
              />
            </label>
          </div>
        </div>

        {/* Invoice Numbering & Currency */}
        <div className="surface-card p-6 space-y-4">
          <h2>Invoice numbering</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <label className="block">
              <span className="field-label">
                Prefix
              </span>
              <input
                value={form.invoice_prefix}
                onChange={(e) => setForm({ ...form, invoice_prefix: e.target.value.toUpperCase() })}
                className="input-field font-mono-num uppercase"
              />
            </label>
            <label className="block">
              <span className="field-label">
                Format
              </span>
              <input
                value={form.invoice_format}
                onChange={(e) => setForm({ ...form, invoice_format: e.target.value })}
                className="input-field font-mono-num"
              />
            </label>
            <label className="block">
              <span className="field-label">
                Currency
              </span>
              <select
                value={form.currency}
                onChange={(e) => {
                  const map: Record<string, string> = { INR: '₹', USD: '$', EUR: '€', GBP: '£' };
                  setForm({
                    ...form,
                    currency: e.target.value,
                    currency_symbol: map[e.target.value] || '₹',
                  });
                }}
                className="input-field"
              >
                <option value="INR">INR (₹)</option>
                <option value="USD">USD ($)</option>
                <option value="EUR">EUR (€)</option>
                <option value="GBP">GBP (£)</option>
              </select>
            </label>
            <label className="block">
              <span className="field-label">
                Financial year
              </span>
              <select
                value={form.fy_start_month}
                onChange={(e) => setForm({ ...form, fy_start_month: Number(e.target.value) })}
                className="input-field"
              >
                <option value={4}>April – March (India)</option>
                <option value={1}>January – December</option>
              </select>
            </label>
          </div>

          <label className="block">
            <span className="field-label">
              Payment terms
            </span>
            <textarea
              rows={2}
              value={form.payment_terms}
              onChange={(e) => setForm({ ...form, payment_terms: e.target.value })}
              className="input-field"
            />
          </label>
        </div>

        <div className="flex justify-end">
          <button type="submit" disabled={saving} className="btn-primary !px-6">
            <Save className="w-4 h-4" />
            {saving ? 'Saving...' : 'Save settings'}
          </button>
        </div>
      </form>

      {/* Account Settings */}
      <form onSubmit={handleSaveProfile} className="surface-card p-6 space-y-4">
        <h2>Your account</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="block">
            <span className="field-label">
              Your name
            </span>
            <input
              required
              value={profileName}
              onChange={(e) => setProfileName(e.target.value)}
              className="input-field"
            />
          </label>
          <label className="block">
            <span className="field-label">
              Email
            </span>
            <input disabled value={user?.email || ''} className="input-field opacity-65" />
          </label>
        </div>
        <div className="flex justify-end">
          <button type="submit" disabled={savingProfile} className="btn-secondary">
            {savingProfile ? 'Saving...' : 'Save name'}
          </button>
        </div>
      </form>

      {/* Your data */}
      <div className="surface-card p-6 space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <h2>Your data</h2>
            <p className="text-sm text-[var(--text-secondary)] mt-1">
              Download a copy of all your records and keep it somewhere safe. Uploaded files are not included.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={backupBusy}
              onClick={handleCreateBackup}
              className="btn-secondary"
            >
              <ShieldCheck className="w-4 h-4" />
              {backupBusy ? 'Backing up...' : 'Download backup'}
            </button>
            {!hasSample ? (
              <button
                type="button"
                disabled={sampleBusy}
                onClick={handleLoadSample}
                className="btn-secondary"
              >
                <Database className="w-4 h-4" />
                {sampleBusy ? 'Loading...' : 'Load sample data'}
              </button>
            ) : (
              <button
                type="button"
                disabled={sampleBusy}
                onClick={() => setConfirmClearSample(true)}
                className="btn-secondary"
              >
                <Trash2 className="w-4 h-4" />
                Remove sample data
              </button>
            )}
          </div>
        </div>

        <div className="pt-3 border-t border-[var(--border-subtle)] flex items-center gap-2 text-sm text-[var(--text-secondary)]">
          <CheckCircle2 className="w-4 h-4 text-positive shrink-0" />
          <span>
            Records and uploaded files are kept in your database, not on this device.
          </span>
        </div>
      </div>

      <ConfirmDialog
        open={confirmClearSample}
        onClose={() => setConfirmClearSample(false)}
        onConfirm={handleClearSample}
        loading={sampleBusy}
        title="Remove sample data?"
        confirmLabel="Remove"
        message="Only the records marked as samples are deleted. Your own records stay."
      />
    </div>
  );
}
