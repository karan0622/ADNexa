export const PROJECT_CATEGORIES = [
  'Product Advertisement',
  'UGC Advertisement',
  '3D Advertisement',
  'Brand Film',
  'Startup Commercial',
  'Social Media Reels',
  'Video Editing',
  'Other',
] as const;

export const PROJECT_STATUSES = [
  'Lead',
  'Proposal Sent',
  'Confirmed',
  'In Progress',
  'Under Review',
  'Completed',
  'On Hold',
  'Cancelled',
] as const;

export const PROJECT_PRIORITIES = ['Low', 'Medium', 'High', 'Urgent'] as const;

export const CLIENT_TYPES = [
  'Brand',
  'Startup',
  'D2C',
  'Agency Partner',
  'Enterprise',
  'Creator',
  'Other',
] as const;

export const INVOICE_STATUSES = [
  'Draft',
  'Sent',
  'Partially Paid',
  'Paid',
  'Overdue',
  'Cancelled',
] as const;

export const PAYMENT_METHODS = ['UPI', 'Bank Transfer', 'Cash', 'Card', 'Other'] as const;

export const EXPENSE_CATEGORIES = [
  'Software subscriptions',
  'Advertising',
  'Equipment',
  'Freelancers',
  'Marketing',
  'Travel',
  'Operations',
  'Other',
] as const;

export const INDIAN_STATES = [
  'Andhra Pradesh',
  'Arunachal Pradesh',
  'Assam',
  'Bihar',
  'Chhattisgarh',
  'Delhi',
  'Goa',
  'Gujarat',
  'Haryana',
  'Himachal Pradesh',
  'Jammu & Kashmir',
  'Jharkhand',
  'Karnataka',
  'Kerala',
  'Madhya Pradesh',
  'Maharashtra',
  'Manipur',
  'Meghalaya',
  'Mizoram',
  'Nagaland',
  'Odisha',
  'Punjab',
  'Rajasthan',
  'Sikkim',
  'Tamil Nadu',
  'Telangana',
  'Tripura',
  'Uttar Pradesh',
  'Uttarakhand',
  'West Bengal',
  'Chandigarh',
  'Puducherry',
];

export function formatCurrency(amount: number | undefined | null, symbol = '₹'): string {
  const num = Number(amount || 0);
  const abs = Math.abs(num);
  const formatted = abs.toLocaleString('en-IN', {
    minimumFractionDigits: abs % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return `${num < 0 ? '-' : ''}${symbol}${formatted}`;
}

export function formatCompactCurrency(amount: number, symbol = '₹'): string {
  const num = Number(amount || 0);
  const abs = Math.abs(num);
  const sign = num < 0 ? '-' : '';
  if (abs >= 10000000) return `${sign}${symbol}${(abs / 10000000).toFixed(2)}Cr`;
  if (abs >= 100000) return `${sign}${symbol}${(abs / 100000).toFixed(2)}L`;
  if (abs >= 1000) return `${sign}${symbol}${(abs / 1000).toFixed(1)}k`;
  return `${sign}${symbol}${abs.toFixed(0)}`;
}

export function formatDate(dateStr?: string | null): string {
  if (!dateStr) return '—';
  const clean = dateStr.slice(0, 10);
  const d = new Date(`${clean}T00:00:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

/** Server-written reminders carry ISO dates; show them the way the rest of the app does. */
export function humanizeDates(text: string): string {
  return text.replace(/\b\d{4}-\d{2}-\d{2}\b/g, (iso) => formatDate(iso));
}

export function todayISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysISO(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T00:00:00`);
  d.setDate(d.getDate() + days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
