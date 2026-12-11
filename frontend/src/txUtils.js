export const PAYMENT_METHODS = ['CASH', 'CARD', 'BANK_TRANSFER', 'MOBILE_WALLET', 'CREDIT', 'OTHER'];
export const DIGITAL_WALLET_METHODS = ['MOBILE_WALLET', 'BANK_TRANSFER', 'CARD'];
export const PAYMENT_APPROVAL_STATUSES = ['NOT_REQUIRED', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED'];
export const WALLET_PROVIDERS = [
  'JAZZCASH',
  'EASYPAISA',
  'NAYAPAY',
  'SADAPAY',
  'BANK_ACCOUNT',
  'RAST_ID',
  'POS_CARD',
  'OTHER',
];

export const SALE_STATUSES = ['COMPLETED', 'PENDING', 'CANCELLED'];
export const SALE_PAYMENT_STATUSES = ['PAID', 'UNPAID', 'PARTIAL', 'REFUNDED'];

export const EXPENSE_CATEGORIES = [
  'RENT',
  'UTILITIES',
  'SALARIES',
  'SUPPLIES',
  'TRANSPORT',
  'MARKETING',
  'MAINTENANCE',
  'TAXES_FEES',
  'OTHER',
];
export const EXPENSE_STATUSES = ['RECORDED', 'CANCELLED'];
export const EXPENSE_PAYMENT_STATUSES = ['PAID', 'UNPAID'];

export function formatMoney(value, currency = 'PKR') {
  if (value == null || value === '') return '—';
  const n = Number(value);
  if (!Number.isFinite(n)) return String(value);
  try {
    return new Intl.NumberFormat('en-PK', {
      style: 'currency',
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(n);
  } catch {
    return `${currency} ${n.toFixed(2)}`;
  }
}

export function formatDateTime(value) {
  if (!value) return '—';
  return new Date(value).toLocaleString();
}

export function formatLabel(value) {
  return value ? String(value).replaceAll('_', ' ') : '—';
}

export function todayInputDate(timezone = 'Asia/Karachi') {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone || 'Asia/Karachi',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

export function newIdempotencyKey(prefix = 'tx') {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function statusBadgeClass(status) {
  switch (status) {
    case 'COMPLETED':
    case 'RECORDED':
    case 'PAID':
    case 'APPROVED':
      return 'border-emerald-900/80 bg-emerald-950/40 text-emerald-300';
    case 'PENDING':
    case 'PENDING_APPROVAL':
    case 'PARTIAL':
      return 'border-amber-900/80 bg-[#251a0b] text-saffron';
    case 'UNPAID':
      return 'border-orange-900/80 bg-orange-950/40 text-orange-300';
    case 'CANCELLED':
    case 'REFUNDED':
    case 'REJECTED':
      return 'border-red-900/70 bg-red-950/30 text-red-300';
    default:
      return 'border-neutral-800 bg-neutral-900 text-neutral-300';
  }
}
