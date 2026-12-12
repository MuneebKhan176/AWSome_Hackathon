import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, fetchPresignedView, fetchPresignedViews, uploadMedia } from './api';
import OrdersPage from './OrdersPage';
import ExpensesPage from './ExpensesPage';
import TransactionsPage from './TransactionsPage';
import AnalyticsPage from './AnalyticsPage';
import OverviewPage from './OverviewPage';
import BusinessProfilePage from './BusinessProfilePage';
import { Seg } from './ui';
import { WALLET_PROVIDERS, formatLabel, formatMoney } from './txUtils';
import LiveChat from '../../Live Chat/frontend/LiveChat';
import OrganizationSupport from './OrganizationSupport';
import DiscoverPage from './DiscoverPage';

const FINANCE_PAGES = ['expenses', 'transactions'];
const CATALOG_PAGES = ['products', 'categories', 'units', 'stock-locations', 'suppliers'];

const NAV = [
  {
    group: '',
    items: [
      { id: 'overview', label: 'Overview', icon: '⌂' },
      { id: 'analytics', label: 'Analytics', icon: '◈' },
      { id: 'orders', label: 'Orders', icon: '🧾' },
      { id: 'expenses', label: 'Finance', icon: '₨', match: FINANCE_PAGES },
      { id: 'products', label: 'Catalog', icon: '▤', match: CATALOG_PAGES },
      { id: 'discover', label: 'Discover', icon: '⌕' },
      { id: 'live-chat', label: 'Messages', icon: '✉' },
      { id: 'customer-support', label: 'Customer Support', icon: '🎧' },
    ],
  },
];

const WORKSPACE_MENU_ITEMS = [
  { id: 'business', label: 'Business profile', desc: 'Name, logo & website', icon: '▦' },
  { id: 'branches', label: 'Branches', desc: 'Store locations', icon: '⌖' },
  { id: 'payment-accounts', label: 'Wallets & accounts', desc: 'Receiving accounts & approvers', icon: '▣' },
  { id: 'members', label: 'Team & access', desc: 'Staff and roles', icon: '♙' },
  { id: 'settings', label: 'Settings', desc: 'Timezone & stock rules', icon: '⚙' },
  { id: 'audit-logs', label: 'Activity log', desc: 'Recent changes', icon: '≋' },
];

const CATALOG_TABS = [
  { id: 'products', label: 'Products' },
  { id: 'categories', label: 'Categories' },
  { id: 'units', label: 'Units' },
  { id: 'stock-locations', label: 'Stock locations' },
  { id: 'suppliers', label: 'Suppliers' },
];

// Old links ("dashboard-earnings", "product-insights") now all land on the single Analytics page.
const resolvePage = (id) => (id.startsWith('dashboard-') || id === 'product-insights' ? 'analytics' : id);

const RESOURCES = {
  products: {
    title: 'Products', path: 'catalog/products', singular: 'product', search: true,
    fields: [
      f('sku', 'SKU', { required: true }), f('barcode', 'Barcode'), f('name', 'Product name', { required: true }), f('description', 'Description', { type: 'textarea' }),
      f('category_id', 'Category', { type: 'select', lookup: 'categories' }), f('unit_id', 'Unit', { required: true, type: 'select', lookup: 'units' }), f('track_inventory', 'Track inventory', { type: 'boolean' }),
      f('default_selling_price', 'Selling price', { required: true }), f('default_cost_price', 'Cost price'), f('current_stock', 'Opening stock'), f('low_stock_threshold', 'Low stock threshold'), f('reorder_quantity', 'Reorder quantity'), f('is_active', 'Active', { type: 'boolean' }),
    ],
    columns: ['name', 'sku', 'default_selling_price', 'current_stock', 'is_active'],
  },
  categories: {
    title: 'Categories', path: 'catalog/categories', singular: 'category',
    fields: [f('name', 'Category name', { required: true }), f('code', 'Code'), f('parent_id', 'Parent category', { type: 'select', lookup: 'categories' }), f('is_active', 'Active', { type: 'boolean' })],
    columns: ['name', 'code', 'parent_id', 'is_active'],
  },
  units: {
    title: 'Units of measure', path: 'catalog/units', singular: 'unit',
    fields: [f('code', 'Code', { required: true }), f('name', 'Unit name', { required: true }), f('decimal_places', 'Decimal places', { type: 'number' }), f('is_active', 'Active', { type: 'boolean' })],
    columns: ['code', 'name', 'decimal_places', 'is_active'],
  },
  'stock-locations': {
    title: 'Stock locations', path: 'catalog/stock-locations', singular: 'stock location',
    fields: [
      f('branch_id', 'Branch', { required: true, type: 'select', lookup: 'branches' }), f('code', 'Location code', { required: true }), f('name', 'Location name', { required: true }),
      f('location_type', 'Location type', { type: 'select', options: ['SHOP_FLOOR', 'STORAGE', 'WAREHOUSE', 'OTHER'] }), f('is_default', 'Default location', { type: 'boolean' }), f('is_active', 'Active', { type: 'boolean' }),
    ],
    columns: ['name', 'code', 'location_type', 'branch_id', 'is_default', 'is_active'],
  },
  customers: {
    title: 'Customers', path: 'parties/customers', singular: 'customer',
    fields: [f('customer_code', 'Customer code'), f('display_name', 'Customer name', { required: true }), f('phone', 'Phone'), f('email', 'Email', { type: 'email' }), f('address', 'Address', { type: 'textarea' }), f('marketing_consent', 'Marketing consent', { type: 'boolean' }), f('preferred_language', 'Preferred language'), f('notes', 'Notes', { type: 'textarea' }), f('status', 'Status', { type: 'select', options: ['ACTIVE', 'INACTIVE'] })],
    columns: ['display_name', 'customer_code', 'phone', 'email', 'status'],
  },
  suppliers: {
    title: 'Suppliers', path: 'parties/suppliers', singular: 'supplier',
    fields: [f('supplier_code', 'Supplier code'), f('name', 'Supplier name', { required: true }), f('contact_name', 'Contact person'), f('phone', 'Phone'), f('email', 'Email', { type: 'email' }), f('address', 'Address', { type: 'textarea' }), f('payment_terms_days', 'Payment terms (days)', { type: 'number' }), f('notes', 'Notes', { type: 'textarea' }), f('status', 'Status', { type: 'select', options: ['ACTIVE', 'INACTIVE'] })],
    columns: ['name', 'supplier_code', 'contact_name', 'phone', 'payment_terms_days', 'status'],
  },
  branches: {
    title: 'Branches', path: 'business/branches', singular: 'branch',
    fields: [f('branch_code', 'Branch code', { required: true }), f('name', 'Branch name', { required: true }), f('address_line_1', 'Address'), f('address_line_2', 'Address line 2'), f('city', 'City'), f('province', 'Province'), f('postal_code', 'Postal code'), f('phone', 'Phone'), f('timezone', 'Timezone'), f('is_primary', 'Primary branch', { type: 'boolean' }), f('status', 'Status', { type: 'select', options: ['ACTIVE', 'INACTIVE'] })],
    columns: ['name', 'branch_code', 'city', 'province', 'is_primary', 'status'],
  },
};

function f(key, label, extra = {}) { return { key, label, ...extra }; }
const TITLES = {
  ...Object.fromEntries(NAV.flatMap((g) => g.items.map((i) => [i.id, i.label]))),
  ...Object.fromEntries(FINANCE_PAGES.map((id) => [id, 'Finance'])),
  ...Object.fromEntries(CATALOG_PAGES.map((id) => [id, 'Catalog'])),
  ...Object.fromEntries(WORKSPACE_MENU_ITEMS.map((i) => [i.id, i.label])),
};
const money = (value, currency = 'PKR') => formatMoney(value, currency);
const nice = (value) => (value == null || value === '' ? '—' : typeof value === 'boolean' ? (value ? 'Yes' : 'No') : typeof value === 'object' ? JSON.stringify(value) : String(value));
const date = (value) => (value ? new Date(value).toLocaleString() : '—');

function Field({ field, value, onChange, lookups = {} }) {
  const rawOptions = field.lookup ? (lookups[field.lookup] || []) : (field.options || []);
  const options = rawOptions.map((o) => (typeof o === 'string' ? { value: o, label: o } : o));
  const common = { className: 'field', value: value ?? '', onChange: (e) => onChange(field.key, e.target.value), required: field.required, placeholder: field.label };
  return (
    <label className="block min-w-0">
      <span className="field-label">{field.label}{field.required ? ' *' : ''}</span>
      {field.type === 'boolean' ? (
        <span className="flex h-11 items-center gap-3 rounded-xl border border-neutral-800 bg-neutral-950 px-3">
          <input type="checkbox" checked={Boolean(value)} onChange={(e) => onChange(field.key, e.target.checked)} className="h-4 w-4 accent-[#ff9900]" />
          <span className="text-sm text-neutral-300">{value ? 'Enabled' : 'Disabled'}</span>
        </span>
      ) : field.type === 'textarea' ? (
        <textarea {...common} rows="3" />
      ) : field.type === 'select' ? (
        <select {...common}>
          <option value="">Select…</option>
          {options.map((opt) => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
        </select>
      ) : (
        <input {...common} type={field.type || 'text'} step={field.type === 'number' ? 'any' : undefined} />
      )}
    </label>
  );
}

function Modal({ title, children, onClose }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <section className="panel max-h-[90vh] w-full max-w-2xl overflow-y-auto p-5 sm:p-7">
        <div className="mb-6 flex items-center justify-between"><h2 className="text-xl font-bold">{title}</h2><button type="button" onClick={onClose} className="rounded-lg px-3 py-1 text-xl text-neutral-400 hover:bg-neutral-800">×</button></div>
        {children}
      </section>
    </div>
  );
}

export default function Dashboard({ token, signOut }) {
  const [businesses, setBusinesses] = useState([]);
  const [businessId, setBusinessId] = useState(localStorage.getItem('businessId') || '');
  const [business, setBusiness] = useState(null);
  const [settings, setSettings] = useState(null);
  const [user, setUser] = useState(null);
  const [page, setPage] = useState('overview');
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [search, setSearch] = useState('');
  const [includeInactive, setIncludeInactive] = useState(false);
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [modal, setModal] = useState(null);
  const [form, setForm] = useState({});
  const [saving, setSaving] = useState(false);
  const [detail, setDetail] = useState(null);
  const [stockForm, setStockForm] = useState({ adjustment_type: 'ADD', quantity: '', reason: '' });
  const [onboard, setOnboard] = useState({ display_name: '', business_type: 'RETAIL', default_currency: 'PKR', timezone: 'Asia/Karachi', branch_name: 'Main Branch', city: '', province: '' });
  const [lookups, setLookups] = useState({ categories: [], units: [], branches: [], unitsById: {} });
  const [logoUrl, setLogoUrl] = useState('');
  const [overviewRefreshKey, setOverviewRefreshKey] = useState(0);
  const [profileMenuAnchor, setProfileMenuAnchor] = useState(null); // 'header' | 'sidebar' | null
  const headerProfileRef = useRef(null);
  const sidebarProfileRef = useRef(null);
  const [autoOpenCreate, setAutoOpenCreate] = useState(false);
  const [drillFilters, setDrillFilters] = useState(null);
  const [productThumbs, setProductThumbs] = useState({});
  const [uploadingImage, setUploadingImage] = useState(false);
  const [productPreviewUrl, setProductPreviewUrl] = useState('');
  const [imagePreview, setImagePreview] = useState(null);

  const request = useCallback((path, options = {}) => api(path, { ...options, token, businessId: options.businessId === null ? undefined : businessId }), [token, businessId]);

  const loadBusinesses = useCallback(async () => {
    const [me, list] = await Promise.all([api('me', { token }), api('businesses', { token })]);
    setUser(me.user);
    setBusinesses(list.data || []);
    const saved = (list.data || []).find((b) => b.id === businessId);
    const selected = saved || (list.data || [])[0];
    if (selected) {
      setBusinessId(selected.id);
      localStorage.setItem('businessId', selected.id);
    } else {
      setBusinessId('');
      localStorage.removeItem('businessId');
    }
  }, [token, businessId]);

  useEffect(() => {
    loadBusinesses().catch((e) => {
      if (e.status === 401) signOut('login');
      else setError(e.message);
    }).finally(() => setLoading(false));
  }, [loadBusinesses, signOut]);

  const loadBusinessInfo = useCallback(async () => {
    if (!businessId) return;
    try {
      const [b, s, br, cat, unit] = await Promise.all([
        request('business'),
        request('business/settings'),
        request('business/branches', { query: { limit: 100 } }),
        request('catalog/categories', { query: { limit: 100 } }),
        request('catalog/units', { query: { limit: 100 } }),
      ]);
      setBusiness(b.data);
      setSettings(s.data);
      setLookups({
        branches: (br.data || []).map((x) => ({ value: x.id, label: `${x.name} (${x.branch_code})` })),
        categories: (cat.data || []).map((x) => ({ value: x.id, label: x.name })),
        units: (unit.data || []).map((x) => ({ value: x.id, label: `${x.name} (${x.code})` })),
        unitsById: Object.fromEntries((unit.data || []).map((x) => [x.id, x])),
      });
    } catch (e) { setError(e.message); }
  }, [businessId, request]);

  useEffect(() => { loadBusinessInfo(); }, [loadBusinessInfo]);

  useEffect(() => {
    const logoKey = settings?.preferences?.logo_s3_key || business?.logo_s3_key;
    if (!logoKey || !token || !businessId) {
      setLogoUrl('');
      return;
    }
    let active = true;
    fetchPresignedView(logoKey, { token, businessId })
      .then((url) => { if (active) setLogoUrl(url || ''); })
      .catch(() => { if (active) setLogoUrl(''); });
    return () => { active = false; };
  }, [settings?.preferences?.logo_s3_key, business?.logo_s3_key, token, businessId]);

  useEffect(() => {
    if (!profileMenuAnchor) return;
    const onDown = (e) => {
      const container = profileMenuAnchor === 'header' ? headerProfileRef.current : sidebarProfileRef.current;
      if (container && !container.contains(e.target)) {
        setProfileMenuAnchor(null);
      }
    };
    const onKey = (e) => {
      if (e.key === 'Escape') setProfileMenuAnchor(null);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [profileMenuAnchor]);

  const config = RESOURCES[page];
  const loadRows = useCallback(async () => {
    if (!businessId || !config) return;
    setLoading(true); setError('');
    try {
      const result = await request(config.path, {
        query: {
          q: search,
          limit: 50,
          offset: 0,
          include_inactive: includeInactive ? 'true' : undefined,
          ...(page === 'products' && lowStockOnly ? { low_stock: 'true' } : {}),
        },
      });
      setRows(result.data || []);
      if (page === 'products' && result.data?.length && token && businessId) {
        const keys = result.data.map((r) => r.image_s3_key).filter(Boolean);
        if (keys.length) {
          fetchPresignedViews(keys, { token, businessId })
            .then((urls) => setProductThumbs(urls))
            .catch(() => {});
        } else {
          setProductThumbs({});
        }
      }
    } catch (e) { setError(e.message); setRows([]); } finally { setLoading(false); }
  }, [businessId, config, page, request, search, includeInactive, lowStockOnly, token]);

  useEffect(() => { if (config) loadRows(); }, [config, loadRows]);

  const refresh = async () => {
    setNotice('');
    if (config) await loadRows();
    else {
      await loadBusinessInfo();
      setOverviewRefreshKey((k) => k + 1);
    }
  };
  const openCreate = () => {
    const defaults = Object.fromEntries((config?.fields || []).map((x) => {
      if (x.type === 'boolean') return [x.key, x.key === 'is_active' || x.key === 'track_inventory'];
      if (x.key === 'status') return [x.key, 'ACTIVE'];
      if (x.key === 'location_type') return [x.key, 'SHOP_FLOOR'];
      return [x.key, ''];
    }));
    setProductPreviewUrl('');
    setForm(defaults);
    setModal('create');
  };
  const openEdit = (row) => {
    setForm({ ...row });
    setDetail(row);
    setProductPreviewUrl(row.image_s3_key ? (productThumbs[row.image_s3_key] || '') : '');
    setModal('edit');
  };

  const handleProductImageUpload = async (file) => {
    if (!file) return;
    setUploadingImage(true);
    setError('');
    try {
      setProductPreviewUrl(URL.createObjectURL(file));
      const uploaded = await uploadMedia({
        file,
        purpose: 'PRODUCT_IMAGE',
        token,
        businessId,
      });
      setForm((prev) => ({ ...prev, image_s3_key: uploaded.key }));
      setNotice('Product image uploaded to S3.');
    } catch (e) {
      setProductPreviewUrl('');
      setError(e.message);
    } finally {
      setUploadingImage(false);
    }
  };

  const submitResource = async (e) => {
    e.preventDefault(); if (!config) return; setSaving(true); setError('');
    try {
      const payload = {};
      for (const field of config.fields) {
        const v = form[field.key];
        if (v !== undefined && v !== '' && v !== null) payload[field.key] = field.type === 'number' ? Number(v) : v;
        else if (field.type === 'boolean' && v === false) payload[field.key] = false;
      }
      if (page === 'products') {
        if (form.image_s3_key) payload.image_s3_key = form.image_s3_key;
        else if (modal === 'edit') payload.image_s3_key = null;
      }
      if (modal === 'edit' && page === 'units') { delete payload.code; delete payload.decimal_places; }
      if (modal === 'edit' && page === 'products') { delete payload.current_stock; }
      await request(config.path + (modal === 'edit' ? `/${detail.id}` : ''), { method: modal === 'edit' ? 'PATCH' : 'POST', body: payload });
      setModal(null); setDetail(null); setProductPreviewUrl('');
      setNotice(modal === 'edit' ? 'Changes saved successfully.' : `${config.singular} created successfully.`);
      await Promise.all([loadRows(), loadBusinessInfo()]);
    } catch (e) { setError(e.message); } finally { setSaving(false); }
  };

  const openAdjustStock = (row) => {
    setDetail(row);
    setStockForm({ adjustment_type: 'ADD', quantity: '', reason: '' });
    setModal('adjust-stock');
  };

  const submitAdjustStock = async (e) => {
    e.preventDefault();
    if (!detail) return;
    setSaving(true);
    setError('');
    try {
      const res = await request(`catalog/products/${detail.id}/adjust-stock`, {
        method: 'POST',
        body: {
          adjustment_type: stockForm.adjustment_type,
          quantity: String(stockForm.quantity).trim(),
          reason: stockForm.reason.trim(),
        },
      });
      setModal(null);
      setDetail(null);
      setNotice(`Stock updated for ${res.data.name}: ${res.data.current_stock}`);
      await loadRows();
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  const createBusiness = async (e) => {
    e.preventDefault(); setSaving(true); setError('');
    try {
      const result = await api('businesses', { method: 'POST', body: onboard, token });
      const id = result.data.id; setBusinesses((v) => [...v, result.data]); setBusinessId(id); localStorage.setItem('businessId', id); setPage('overview'); setNotice('Your business workspace is ready.');
    } catch (e) { setError(e.message); } finally { setSaving(false); }
  };

  const switchBusiness = (id) => { setBusinessId(id); localStorage.setItem('businessId', id); setPage('overview'); setError(''); setNotice('Business workspace changed.'); };
  const loadPriceHistory = async (row) => {
    try { const result = await request(`catalog/products/${row.id}/price-history`); setDetail({ ...row, history: result.data || [] }); setModal('history'); } catch (e) { setError(e.message); }
  };

  const canManageExpenses = ['OWNER', 'MANAGER'].includes(business?.my_role);
  const canWriteOrders = ['OWNER', 'MANAGER', 'CASHIER'].includes(business?.my_role);

  const navTo = (rawId, openCreateDrawer = false) => {
    const id = resolvePage(rawId);
    setPage(id);
    setError('');
    setNotice('');
    setSearch('');
    setIncludeInactive(false);
    setLowStockOnly(false);
    setAutoOpenCreate(openCreateDrawer);
    setDrillFilters(null);
    setProfileMenuAnchor(null);
  };
  const drillDown = (targetPage, filters) => {
    setPage(resolvePage(targetPage));
    setError('');
    setNotice('');
    setAutoOpenCreate(false);
    setDrillFilters({ ...filters, _ts: Date.now() });
  };
  const isActive = (item) => (item.match ? item.match.includes(page) : page === item.id);
  // "Finance" opens Expenses for managers, Transactions for everyone else.
  const navTarget = (item) => (item.id === 'expenses' && !canManageExpenses ? 'transactions' : item.id);
  const visibleNav = useMemo(() => NAV.map((g) => ({
    ...g,
    items: g.items.filter((i) => !(['live-chat', 'discover'].includes(i.id) && business?.my_role !== 'OWNER')),
  })), [business?.my_role]);
  const activeNavItem = visibleNav.flatMap((g) => g.items).find(isActive);
  const activeWorkspaceItem = WORKSPACE_MENU_ITEMS.find((item) => item.id === page);
  const isWorkspacePage = Boolean(activeWorkspaceItem);
  const financeTabs = [
    ...(canManageExpenses ? [{ id: 'expenses', label: 'Expenses' }] : []),
    { id: 'transactions', label: 'All transactions' },
  ];

  const displayColumns = config?.columns || [];
  const canCreateResource = useMemo(() => {
    const r = business?.my_role;
    if (!r || page === 'customers') return false;
    if (page === 'branches') return r === 'OWNER';
    return ['OWNER', 'MANAGER'].includes(r);
  }, [business?.my_role, page]);

  if (loading && !user) return <div className="flex min-h-screen items-center justify-center text-neutral-400"><span className="mr-3 h-5 w-5 animate-spin rounded-full border-2 border-neutral-700 border-t-saffron" />Loading your workspace…</div>;

  if (!businessId) return (
    <div className="min-h-screen bg-black px-5 py-10">
      <div className="mx-auto max-w-xl"><div className="mb-10 text-2xl font-extrabold">Karobar<span className="text-saffron">.</span></div>
        <div className="panel p-6 sm:p-8"><p className="mb-2 text-xs font-bold uppercase tracking-[.2em] text-saffron">Let&apos;s get started</p><h1 className="text-3xl font-extrabold">Create your business</h1><p className="mt-2 text-sm text-neutral-400">Set up your workspace. Your account will become its owner.</p>
          {error && <p role="alert" className="mt-4 rounded-xl border border-red-900 bg-red-950/40 p-3 text-sm text-red-300">{error}</p>}
          <form onSubmit={createBusiness} className="mt-6 grid gap-4 sm:grid-cols-2">
            <label className="sm:col-span-2"><span className="field-label">Business name *</span><input className="field" required minLength="2" maxLength="160" value={onboard.display_name} onChange={(e) => setOnboard({ ...onboard, display_name: e.target.value })} placeholder="e.g. Khan Traders" /></label>
            <label><span className="field-label">Business type</span><select className="field" value={onboard.business_type} onChange={(e) => setOnboard({ ...onboard, business_type: e.target.value })}>{['RETAIL', 'WHOLESALE', 'RETAIL_WHOLESALE', 'SERVICES', 'OTHER'].map((v) => <option key={v}>{v}</option>)}</select></label>
            <label><span className="field-label">Currency</span><input className="field" maxLength="3" value={onboard.default_currency} onChange={(e) => setOnboard({ ...onboard, default_currency: e.target.value.toUpperCase() })} /></label>
            <label><span className="field-label">Primary branch</span><input className="field" minLength="2" value={onboard.branch_name} onChange={(e) => setOnboard({ ...onboard, branch_name: e.target.value })} /></label>
            <label><span className="field-label">Timezone</span><input className="field" value={onboard.timezone} onChange={(e) => setOnboard({ ...onboard, timezone: e.target.value })} /></label>
            <label><span className="field-label">City</span><input className="field" value={onboard.city} onChange={(e) => setOnboard({ ...onboard, city: e.target.value })} /></label>
            <label><span className="field-label">Province</span><input className="field" value={onboard.province} onChange={(e) => setOnboard({ ...onboard, province: e.target.value })} /></label>
            <button className="btn mt-2 w-full sm:col-span-2" disabled={saving}>{saving ? 'Creating workspace…' : 'Create workspace →'}</button>
          </form>
          <button type="button" className="mt-5 text-sm text-neutral-500 hover:text-white" onClick={() => signOut()}>Sign out</button>
        </div>
      </div>
    </div>
  );

  const renderProfileMenu = (placement) => (
    <div
      className={`absolute z-40 w-80 rounded-2xl border border-neutral-800 bg-[#0d0d0d] p-3 shadow-2xl shadow-black/80 ${
        placement === 'header' ? 'right-0 top-full mt-2' : 'bottom-full left-0 mb-2'
      }`}
    >
      <div className="flex items-center gap-3 rounded-xl border border-neutral-800/80 bg-neutral-950 p-3">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-neutral-700 bg-neutral-900">
          {logoUrl ? (
            <img src={logoUrl} alt={business?.display_name || 'Business logo'} className="h-full w-full object-cover" />
          ) : (
            <span className="text-base font-black text-saffron">{business?.display_name?.[0]?.toUpperCase() || user?.name?.[0]?.toUpperCase() || 'K'}</span>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-bold text-white">{business?.display_name || 'Workspace'}</p>
          <p className="truncate text-xs text-neutral-400">{user?.name} · {business?.my_role || 'Member'}</p>
          <p className="truncate text-[11px] text-neutral-500">{user?.email}</p>
        </div>
      </div>

      {businesses.length > 1 && (
        <div className="mt-2.5 rounded-xl border border-neutral-800/80 bg-neutral-950 px-3 py-2">
          <p className="text-[10px] font-bold uppercase tracking-wider text-neutral-500">Switch workspace</p>
          <select
            className="mt-1 w-full bg-transparent text-xs font-semibold text-white outline-none"
            value={businessId}
            onChange={(e) => {
              switchBusiness(e.target.value);
              setProfileMenuAnchor(null);
            }}
          >
            {businesses.map((b) => (
              <option className="bg-neutral-900" key={b.id} value={b.id}>{b.display_name}</option>
            ))}
          </select>
        </div>
      )}

      <div className="mt-3">
        <p className="mb-1.5 px-2 text-[10px] font-bold uppercase tracking-[.18em] text-neutral-500">Workspace options</p>
        <div className="space-y-1">
          {WORKSPACE_MENU_ITEMS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => navTo(item.id)}
              className={`flex w-full items-start gap-3 rounded-xl px-3 py-2 text-left transition ${
                page === item.id
                  ? 'bg-[#251a0b] text-saffron'
                  : 'text-neutral-200 hover:bg-neutral-900'
              }`}
            >
              <span className="mt-0.5 w-4 shrink-0 text-center text-sm text-saffron">{item.icon}</span>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold">{item.label}</p>
                <p className="text-[11px] text-neutral-500">{item.desc}</p>
              </div>
            </button>
          ))}
        </div>
      </div>

      <div className="mt-3 border-t border-neutral-800 pt-2">
        <button
          type="button"
          onClick={() => { setProfileMenuAnchor(null); signOut(); }}
          className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold text-red-300 transition hover:bg-red-950/40"
        >
          <span>↪</span>
          <span>Sign out</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#080808]">
      <div className="flex min-h-screen">
        <aside className="hidden w-64 shrink-0 border-r border-neutral-900 bg-[#0b0b0b] p-4 lg:flex lg:flex-col">
          <div className="mb-6 flex items-center gap-3 px-2 pt-2">
            <div className="grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-xl bg-saffron text-lg font-black text-black">
              {logoUrl ? (
                <img src={logoUrl} alt={business?.display_name || 'Logo'} className="h-full w-full object-cover" />
              ) : (
                <span>K</span>
              )}
            </div>
            <div className="min-w-0">
              <p className="truncate text-base font-extrabold leading-none">
                {business?.display_name || <>Karobar<span className="text-saffron">.</span></>}
              </p>
              <p className="mt-1 text-[10px] uppercase tracking-[.18em] text-neutral-500">
                {business?.my_role || 'Workspace'}
              </p>
            </div>
          </div>

          {isWorkspacePage ? (
            <div className="workspace-sidebar-nav flex min-h-0 flex-1 flex-col">
              <div className="mb-4 px-2">
                <p className="text-[10px] font-extrabold uppercase tracking-[.2em] text-saffron">Workspace</p>
                <p className="mt-1 text-xs leading-5 text-neutral-500">Manage your business setup</p>
              </div>
              <button type="button" className="workspace-sidebar-back mb-4" onClick={() => navTo('overview')}>
                <span aria-hidden="true">←</span><span>Back to overview</span>
              </button>
              <nav className="min-h-0 flex-1 space-y-1 overflow-y-auto" aria-label="Workspace modules">
                {WORKSPACE_MENU_ITEMS.map((item, index) => (
                  <button
                    key={item.id}
                    type="button"
                    aria-current={page === item.id ? 'page' : undefined}
                    onClick={() => navTo(item.id)}
                    className={`workspace-sidebar-item ${page === item.id ? 'workspace-sidebar-item-active' : ''}`}
                    style={{ '--workspace-item-index': index }}
                  >
                    <span className="workspace-sidebar-icon" aria-hidden="true">{item.icon}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-bold">{item.label}</span>
                      <span className="mt-0.5 block truncate text-[10px] text-neutral-500">{item.desc}</span>
                    </span>
                    <span className="workspace-sidebar-arrow" aria-hidden="true">›</span>
                  </button>
                ))}
              </nav>
              <div className="workspace-sidebar-note mt-4">
                <span className="workspace-sidebar-note-dot" />
                <span>Workspace controls</span>
                <span className="ml-auto text-neutral-600">{business?.my_role || 'Member'}</span>
              </div>
            </div>
          ) : (
            <nav className="flex-1 space-y-1 overflow-y-auto" aria-label="Main navigation">
              {visibleNav.flatMap((g) => g.items).map((item) => (
                <button
                  type="button"
                  key={item.id}
                  onClick={() => navTo(navTarget(item))}
                  className={`nav-item ${isActive(item) ? 'active' : ''}`}
                >
                  <span className="w-5 text-center text-base">{item.icon}</span>{item.label}
                </button>
              ))}
            </nav>
          )}

          <div ref={sidebarProfileRef} className="relative mt-5 border-t border-neutral-900 pt-4">
            <button
              type="button"
              onClick={() => setProfileMenuAnchor((prev) => (prev === 'sidebar' ? null : 'sidebar'))}
              aria-expanded={profileMenuAnchor === 'sidebar'}
              aria-label="Open workspace and profile menu"
              className="flex w-full items-center gap-3 rounded-xl border border-neutral-800/80 bg-neutral-950 p-2.5 text-left transition hover:border-saffron/60"
            >
              <div className="grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-full border border-neutral-700 bg-neutral-900 text-xs font-bold text-saffron">
                {logoUrl ? (
                  <img src={logoUrl} alt="Profile logo" className="h-full w-full object-cover" />
                ) : (
                  <span>{user?.name?.[0]?.toUpperCase() || 'U'}</span>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-bold text-white">{user?.name}</p>
                <p className="truncate text-[11px] text-neutral-500">Workspace &amp; profile</p>
              </div>
              <span className="text-xs text-neutral-500">⋮</span>
            </button>
            {profileMenuAnchor === 'sidebar' && renderProfileMenu('sidebar')}
          </div>
        </aside>

        <main className="min-w-0 flex-1">
          <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 border-b border-neutral-900 bg-[#080808]/95 px-4 py-3 backdrop-blur sm:px-7">
            <div className="flex items-center gap-3">
              <span className="grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-xl bg-saffron font-black text-black lg:hidden">
                {logoUrl ? (
                  <img src={logoUrl} alt="Business logo" className="h-full w-full object-cover" />
                ) : (
                  'K'
                )}
              </span>
              <div>
                <p className="text-sm font-bold">{TITLES[page] || 'Overview'}</p>
                <p className="text-xs text-neutral-500">{business?.display_name || 'Your business'}</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {!isWorkspacePage && (
                <select
                  className="max-w-[160px] rounded-lg border border-neutral-800 bg-neutral-950 px-2 py-2 text-xs lg:hidden"
                  value={activeNavItem ? activeNavItem.id : ''}
                  onChange={(e) => navTo(navTarget(visibleNav.flatMap((g) => g.items).find((i) => i.id === e.target.value) || { id: e.target.value }))}
                  aria-label="Main navigation"
                >
                  {!activeNavItem && <option value="">{TITLES[page] || 'Menu'}</option>}
                  {visibleNav.flatMap((g) => g.items).map((i) => <option key={i.id} value={i.id}>{i.label}</option>)}
                </select>
              )}
              <button type="button" className="btn-secondary px-3 py-2 text-xs" onClick={refresh}>
                ↻ <span className="hidden sm:inline">Refresh</span>
              </button>
              <div ref={headerProfileRef} className="relative">
                <button
                  type="button"
                  onClick={() => setProfileMenuAnchor((prev) => (prev === 'header' ? null : 'header'))}
                  aria-expanded={profileMenuAnchor === 'header'}
                  aria-label="Open profile and workspace options"
                  title="Profile & workspace options"
                  className={`flex items-center gap-2 rounded-full border p-1 pr-2.5 transition ${
                    profileMenuAnchor === 'header' || WORKSPACE_MENU_ITEMS.some((i) => i.id === page)
                      ? 'border-saffron bg-[#251a0b]'
                      : 'border-neutral-700 bg-neutral-900 hover:border-saffron/70'
                  }`}
                >
                  <span className="grid h-8 w-8 shrink-0 place-items-center overflow-hidden rounded-full bg-neutral-950 text-xs font-bold text-saffron">
                    {logoUrl ? (
                      <img src={logoUrl} alt="Business logo" className="h-full w-full object-cover" />
                    ) : (
                      <span>{business?.display_name?.[0]?.toUpperCase() || user?.name?.[0]?.toUpperCase() || 'U'}</span>
                    )}
                  </span>
                  <span className="hidden text-xs font-semibold text-neutral-200 sm:inline">
                    {user?.name?.split(' ')[0] || 'Profile'}
                  </span>
                  <span className="text-[10px] text-neutral-400">▾</span>
                </button>
                {profileMenuAnchor === 'header' && renderProfileMenu('header')}
              </div>
            </div>
          </header>

          {isWorkspacePage && (
            <nav className="workspace-mobile-nav lg:hidden" aria-label="Workspace modules">
              {WORKSPACE_MENU_ITEMS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-current={page === item.id ? 'page' : undefined}
                  onClick={() => navTo(item.id)}
                  className={`workspace-mobile-item ${page === item.id ? 'workspace-mobile-item-active' : ''}`}
                >
                  <span aria-hidden="true">{item.icon}</span><span>{item.label}</span>
                </button>
              ))}
            </nav>
          )}

          <div className="mx-auto max-w-[1500px] p-4 sm:p-7">
            {error && <div role="alert" className="mb-5 flex items-start justify-between gap-3 rounded-xl border border-red-900/70 bg-red-950/30 p-3 text-sm text-red-300"><span>{error}</span><button type="button" onClick={() => setError('')} className="text-red-200">×</button></div>}
            {notice && <div className="mb-5 flex items-center justify-between rounded-xl border border-emerald-900/60 bg-emerald-950/20 p-3 text-sm text-emerald-300"><span>{notice}</span><button type="button" onClick={() => setNotice('')}>×</button></div>}

            {page === 'discover' && <DiscoverPage request={request} business={business} onError={setError} onNotice={setNotice} onOpenMessages={() => navTo('live-chat')} />}
            {page === 'live-chat' && <LiveChat token={token} businessId={businessId} business={business} user={user} role={business?.my_role} onError={setError} onNotice={setNotice} />}
            {page === 'customer-support' && <OrganizationSupport token={token} businessId={businessId} business={business} role={business?.my_role} request={request} onError={setError} onNotice={setNotice} />}

            {page === 'overview' && (
              <OverviewPage
                request={request}
                token={token}
                business={business}
                user={user}
                logoUrl={logoUrl}
                canManageExpenses={canManageExpenses}
                canWriteOrders={canWriteOrders}
                onNavigate={navTo}
                onDrillDown={drillDown}
                refreshSignal={overviewRefreshKey}
              />
            )}

            {page === 'analytics' && (
              <AnalyticsPage
                request={request}
                token={token}
                business={business}
                onDrillDown={drillDown}
                onNavigate={navTo}
                onError={setError}
                onNotice={setNotice}
              />
            )}

            {page === 'orders' && (
              <OrdersPage
                request={request}
                token={token}
                business={business}
                settings={settings}
                onError={setError}
                onNotice={setNotice}
                autoOpenCreate={autoOpenCreate}
                onClearAutoOpen={() => setAutoOpenCreate(false)}
                onStockChanged={() => setOverviewRefreshKey((k) => k + 1)}
                initialFilters={drillFilters}
              />
            )}

            {FINANCE_PAGES.includes(page) && financeTabs.length > 1 && <div className="mb-4"><Seg options={financeTabs} value={page} onChange={(id) => navTo(id)} /></div>}

            {page === 'expenses' && (
              <ExpensesPage
                request={request}
                token={token}
                business={business}
                onError={setError}
                onNotice={setNotice}
                autoOpenCreate={autoOpenCreate}
                onClearAutoOpen={() => setAutoOpenCreate(false)}
                initialFilters={drillFilters}
              />
            )}

            {page === 'transactions' && (
              <TransactionsPage
                request={request}
                token={token}
                business={business}
                onError={setError}
                initialFilters={drillFilters}
              />
            )}

            {config && (
              <section>
                {CATALOG_PAGES.includes(page) && <div className="mb-4 overflow-x-auto"><Seg options={CATALOG_TABS} value={page} onChange={(id) => navTo(id)} /></div>}
                <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
                  <h1 className="text-2xl font-extrabold sm:text-3xl">{config.title}</h1>
                  {canCreateResource && <button type="button" className="btn" onClick={openCreate}>＋ Add {config.singular}</button>}
                </div>
                <div className="panel overflow-hidden">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-800 p-4">
                    <div className="relative min-w-[220px] flex-1 sm:max-w-sm"><input className="field pl-9" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={`Search ${config.title.toLowerCase()}…`} /><span className="absolute left-3 top-3 text-neutral-500">⌕</span></div>
                    <div className="flex flex-wrap items-center gap-4">
                      {page === 'products' && (
                        <label className="flex items-center gap-2 text-xs text-amber-300"><input type="checkbox" checked={lowStockOnly} onChange={(e) => setLowStockOnly(e.target.checked)} className="accent-[#ff9900]" /> Low stock only</label>
                      )}
                      <label className="flex items-center gap-2 text-xs text-neutral-400"><input type="checkbox" checked={includeInactive} onChange={(e) => setIncludeInactive(e.target.checked)} className="accent-[#ff9900]" /> Include inactive</label>
                      <span className="text-xs text-neutral-500">{rows.length} records</span>
                    </div>
                  </div>
                  {loading ? <div className="p-12 text-center text-sm text-neutral-500">Loading records…</div> : rows.length === 0 ? <div className="p-12 text-center"><p className="font-semibold">Nothing here yet</p><p className="mt-1 text-sm text-neutral-500">Add your first {config.singular} to get started.</p></div> : page === "products" ? (
                    <div className="product-catalog-grid">
                      {rows.map((row) => {
                        const imageUrl = row.image_s3_key ? productThumbs[row.image_s3_key] : "";
                        const unit = lookups.unitsById?.[row.unit_id];
                        const quantity = Number(row.current_stock || 0);
                        const low = row.track_inventory && quantity <= Number(row.low_stock_threshold || 0);
                        const out = row.track_inventory && quantity <= 0;
                        return (
                          <article key={row.id} className="product-catalog-card">
                            <div className="product-catalog-image-wrap">
                              {imageUrl ? <button type="button" className="product-catalog-image-button" onClick={() => setImagePreview({ url: imageUrl, name: row.name })} aria-label={`Open image of ${row.name}`}><img src={imageUrl} alt={row.name} className="product-catalog-image" /><span className="product-image-open-hint">View image ↗</span></button> : <div className="product-catalog-image-placeholder"><span>▤</span><small>No product image</small></div>}
                              <span className={`product-status-pill ${row.is_active ? "is-active" : "is-inactive"}`}>{row.is_active ? "Active" : "Inactive"}</span>
                            </div>
                            <div className="product-catalog-content">
                              <div className="flex items-start justify-between gap-3"><div className="min-w-0"><h3 className="product-catalog-name">{row.name}</h3><p className="mt-1 text-xs text-neutral-500">SKU · {row.sku || "Not assigned"}</p></div><span className="product-catalog-price">{money(row.default_selling_price, business?.default_currency)}</span></div>
                              {row.description && <p className="product-catalog-description">{row.description}</p>}
                              <div className="product-catalog-meta"><div><span>Cost price</span><strong>{money(row.default_cost_price, business?.default_currency)}</strong></div><div><span>Stock on hand</span><strong className={out ? "text-red-400" : low ? "text-amber-300" : "text-emerald-400"}>{row.track_inventory ? `${nice(row.current_stock)} ${unit?.code || ""}` : "Not tracked"}</strong></div></div>
                              {row.track_inventory && <p className={`product-stock-note ${out ? "text-red-400" : low ? "text-amber-300" : "text-neutral-500"}`}>{out ? "Out of stock" : low ? "Low stock · Reorder may be needed" : "Inventory available"}</p>}
                              <div className="product-catalog-actions">{canCreateResource && <button type="button" className="product-edit-button" onClick={() => openEdit(row)}>✎ Edit details</button>}{canCreateResource && row.track_inventory && <button type="button" className="product-secondary-action" onClick={() => openAdjustStock(row)}>Adjust stock</button>}<button type="button" className="product-secondary-action" onClick={() => loadPriceHistory(row)}>Price history</button></div>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="table-wrap"><table className="data-table"><thead><tr>{displayColumns.map((c) => <th key={c}>{c.replaceAll("_", " ")}</th>)}<th>Actions</th></tr></thead><tbody>{rows.map((row) => <tr key={row.id}>{displayColumns.map((c) => <td key={c}><span className={c === "is_active" || c === "status" ? (row[c] === true || row[c] === "ACTIVE" ? "text-emerald-400" : "text-neutral-500") : ""}>{nice(row[c])}</span></td>)}<td>{canCreateResource && <button type="button" className="text-xs font-semibold text-saffron hover:underline" onClick={() => openEdit(row)}>Edit</button>}</td></tr>)}</tbody></table></div>
                  )}
                </div>
              </section>
            )}

            {page === 'business' && (
              <BusinessProfilePage
                business={business}
                settings={settings}
                user={user}
                logoUrl={logoUrl}
                token={token}
                request={request}
                onSaved={async (res) => {
                  if (res?.business) setBusiness(res.business);
                  if (res?.settings) setSettings(res.settings);
                  if (res?.refresh) await loadBusinessInfo();
                }}
                onError={setError}
                onNotice={setNotice}
                onNavigate={navTo}
              />
            )}

            {page === 'payment-accounts' && (
              <PaymentAccountsPage
                request={request}
                business={business}
                settings={settings}
                onRefreshBusiness={loadBusinessInfo}
                onError={setError}
                onNotice={setNotice}
              />
            )}

            {page === 'members' && <Members request={request} role={business?.my_role} settings={settings} branches={lookups.branches} onRefreshBusiness={loadBusinessInfo} onError={setError} onNotice={setNotice} />}

            {page === 'settings' && (
              <SettingsPage
                business={business}
                settings={settings}
                request={request}
                onSaved={(s) => { setSettings(s); setNotice('Settings saved.'); }}
                onError={setError}
              />
            )}

            {page === 'audit-logs' && <Audit request={request} />}
          </div>
        </main>
      </div>

      {modal === 'create' || modal === 'edit' ? (
        <Modal title={`${modal === 'edit' ? 'Edit' : 'Add'} ${config?.singular || 'record'}`} onClose={() => setModal(null)}>
          <form onSubmit={submitResource} className="grid gap-4 sm:grid-cols-2">
            {(config?.fields || []).filter((field) => modal !== 'edit' || !(page === 'units' && ['code', 'decimal_places'].includes(field.key)) && !(page === 'products' && field.key === 'current_stock')).map((field) => (
              <div key={field.key} className={field.type === 'textarea' ? 'sm:col-span-2' : ''}>
                <Field field={field} value={form[field.key]} lookups={lookups} onChange={(k, v) => setForm({ ...form, [k]: v })} />
              </div>
            ))}
            {page === 'products' && (
              <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4 sm:col-span-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="field-label">Product image (optional · stored privately in S3)</span>
                    <p className="text-xs text-neutral-500">PNG, JPEG, or WebP up to 10 MB.</p>
                  </div>
                  {form.image_s3_key && (
                    <button
                      type="button"
                      className="text-xs text-red-400 hover:underline"
                      onClick={() => { setForm((prev) => ({ ...prev, image_s3_key: '' })); setProductPreviewUrl(''); }}
                    >
                      Remove image
                    </button>
                  )}
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-4">
                  {(productPreviewUrl || (form.image_s3_key && productThumbs[form.image_s3_key])) && (
                    <img
                      src={productPreviewUrl || productThumbs[form.image_s3_key]}
                      alt="Product preview"
                      className="h-16 w-16 rounded-lg border border-neutral-800 object-cover"
                    />
                  )}
                  <div className="min-w-0 flex-1 space-y-1">
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      disabled={uploadingImage}
                      className="block w-full text-xs text-neutral-300 file:mr-3 file:rounded-lg file:border file:border-neutral-700 file:bg-neutral-900 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-saffron hover:file:border-saffron"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleProductImageUpload(f);
                      }}
                    />
                    {uploadingImage && <p className="text-xs text-saffron">Uploading product image…</p>}
                    {form.image_s3_key && (
                      <p className="truncate font-mono text-[11px] text-neutral-500">{form.image_s3_key}</p>
                    )}
                  </div>
                </div>
              </div>
            )}
            <div className="mt-2 flex justify-end gap-2 sm:col-span-2"><button type="button" className="btn-secondary" onClick={() => setModal(null)}>Cancel</button><button className="btn" disabled={saving || uploadingImage}>{saving ? 'Saving…' : modal === 'edit' ? 'Save changes' : 'Create record'}</button></div>
          </form>
        </Modal>
      ) : null}

      {imagePreview && (
        <div className="product-image-lightbox" role="dialog" aria-modal="true" aria-label={`${imagePreview.name} image preview`} onMouseDown={(e) => { if (e.target === e.currentTarget) setImagePreview(null); }}>
          <div className="product-image-lightbox-panel">
            <div className="flex items-center justify-between gap-4 border-b border-neutral-800 px-4 py-3 sm:px-5"><div className="min-w-0"><p className="text-xs uppercase tracking-widest text-neutral-500">Product image</p><h2 className="truncate font-semibold text-white">{imagePreview.name}</h2></div><button type="button" className="product-lightbox-close" onClick={() => setImagePreview(null)} aria-label="Close image preview">×</button></div>
            <div className="grid min-h-0 flex-1 place-items-center bg-black/50 p-3 sm:p-6"><img src={imagePreview.url} alt={imagePreview.name} className="max-h-[75vh] max-w-full rounded-xl object-contain" /></div>
          </div>
        </div>
      )}
      {modal === 'adjust-stock' && detail && (
        <Modal title="Adjust product stock" onClose={() => setModal(null)}>
          <div className="mb-4 rounded-xl border border-neutral-800 bg-neutral-950 p-4 text-sm">
            <p className="font-bold text-white">{detail.name} <span className="text-xs font-normal text-neutral-500">({detail.sku})</span></p>
            <p className="mt-1 text-neutral-400">
              Current stock: <strong className="text-saffron">{detail.current_stock} {lookups.unitsById?.[detail.unit_id]?.code || ''}</strong>
              {' · '}Low stock threshold: <strong className="text-white">{detail.low_stock_threshold}</strong>
            </p>
          </div>
          <form onSubmit={submitAdjustStock} className="space-y-4">
            <div className="flex flex-wrap gap-2">
              {[['ADD', '＋ Add stock'], ['SUBTRACT', '− Subtract stock'], ['SET', '= Set exact stock']].map(([mode, lbl]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setStockForm({ ...stockForm, adjustment_type: mode })}
                  className={`rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
                    stockForm.adjustment_type === mode
                      ? 'border-saffron bg-[#251a0b] text-saffron'
                      : 'border-neutral-800 bg-neutral-950 text-neutral-400 hover:border-neutral-600'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
            {(() => {
              const unit = lookups.unitsById?.[detail.unit_id];
              const dp = unit?.decimal_places ?? 3;
              const step = dp === 0 ? '1' : `0.${'0'.repeat(dp - 1)}1`;
              const curr = Number(detail.current_stock || 0);
              const q = Number(stockForm.quantity || 0);
              const preview = stockForm.quantity === '' ? curr : (
                stockForm.adjustment_type === 'ADD' ? curr + q
                  : stockForm.adjustment_type === 'SUBTRACT' ? curr - q
                    : q
              );
              return (
                <>
                  <label className="block">
                    <span className="field-label">Quantity ({unit?.code || 'units'}, {dp}dp) *</span>
                    <input
                      required
                      type="number"
                      min={stockForm.adjustment_type === 'SET' ? '0' : step}
                      step={step}
                      className="field"
                      placeholder="0"
                      value={stockForm.quantity}
                      onChange={(e) => setStockForm({ ...stockForm, quantity: e.target.value })}
                    />
                  </label>
                  <p className="text-xs text-neutral-400">
                    New stock preview: <strong className={preview < 0 && !settings?.allow_negative_stock ? 'text-red-400' : 'text-emerald-400'}>{Number.isFinite(preview) ? preview.toFixed(dp) : '—'} {unit?.code || ''}</strong>
                  </p>
                </>
              );
            })()}
            <label className="block">
              <span className="field-label">Reason *</span>
              <input
                required
                minLength={2}
                maxLength={240}
                className="field"
                placeholder="e.g. Supplier delivery, stocktake correction, damaged goods"
                value={stockForm.reason}
                onChange={(e) => setStockForm({ ...stockForm, reason: e.target.value })}
              />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className="btn-secondary" onClick={() => setModal(null)}>Cancel</button>
              <button className="btn" disabled={saving}>{saving ? 'Updating…' : 'Apply adjustment'}</button>
            </div>
          </form>
        </Modal>
      )}

      {modal === 'history' && (
        <Modal title="Product price history" onClose={() => setModal(null)}>
          <p className="mb-4 text-sm text-neutral-400">{detail?.name} · SKU {detail?.sku}</p>
          {!detail?.history?.length ? <p className="py-8 text-center text-sm text-neutral-500">No price changes recorded yet.</p> : (
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>Old price</th><th>New price</th><th>Reason</th><th>Changed</th></tr></thead>
                <tbody>{detail.history.map((item) => <tr key={item.id}><td>{money(item.old_selling_price, business?.default_currency)}</td><td>{money(item.new_selling_price, business?.default_currency)}</td><td>{nice(item.reason)}</td><td>{date(item.effective_at)}</td></tr>)}</tbody>
              </table>
            </div>
          )}
        </Modal>
      )}
    </div>
  );
}

function SettingsPage({ business, settings, request, onSaved, onError }) {
  const [form, setForm] = useState({});
  const [saving, setSaving] = useState(false);

  const prefs = settings?.preferences || {};
  const val = (k) => (Object.hasOwn(form, k) ? form[k] : settings?.[k] ?? '');
  const prefVal = (k) => (Object.hasOwn(form, `pref_${k}`) ? form[`pref_${k}`] : prefs?.[k] ?? (k === 'public_profile_enabled' ? false : ''));

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    onError('');
    try {
      const body = {};
      for (const key of ['timezone', 'locale', 'daily_close_time', 'default_credit_days', 'default_low_stock_threshold', 'allow_negative_stock']) {
        const value = Object.hasOwn(form, key) ? form[key] : settings?.[key];
        if (value !== undefined && value !== null && value !== '') {
          body[key] = key === 'default_credit_days' ? Number(value) : key === 'default_low_stock_threshold' ? String(value) : value;
        }
      }
      const nextPrefs = { ...prefs };
      nextPrefs.public_profile_enabled = Boolean(prefVal('public_profile_enabled'));
      for (const pk of ['public_city', 'public_phone', 'public_email', 'public_whatsapp', 'public_website', 'public_address', 'public_description']) {
        const raw = prefVal(pk);
        if (raw && String(raw).trim() !== '') nextPrefs[pk] = String(raw).trim();
        else delete nextPrefs[pk];
      }
      body.preferences = nextPrefs;

      const r = await request('business/settings', { method: 'PATCH', body });
      onSaved(r.data);
    } catch (err) {
      onError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="max-w-3xl space-y-6">
      <div><p className="text-xs font-bold uppercase tracking-[.18em] text-saffron">Administration</p><h1 className="mt-1 text-3xl font-extrabold">Business settings</h1></div>
      <form onSubmit={submit} className="space-y-6">
        <div className="panel grid gap-4 p-5 sm:grid-cols-2">
          <h2 className="text-sm font-bold text-neutral-200 sm:col-span-2">Operations &amp; defaults</h2>
          {[
            f('timezone', 'Timezone'),
            f('locale', 'Locale (e.g. en-PK)'),
            f('daily_close_time', 'Daily close time'),
            f('default_credit_days', 'Default credit days', { type: 'number' }),
            f('default_low_stock_threshold', 'Default low stock threshold', { type: 'number' }),
            f('allow_negative_stock', 'Allow negative stock', { type: 'boolean' }),
          ].map((field) => (
            <Field key={field.key} field={field} value={val(field.key)} onChange={(k, v) => setForm({ ...form, [k]: v })} />
          ))}
        </div>

        <div className="panel grid gap-4 p-5 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <h2 className="text-sm font-bold text-neutral-200">Public discovery profile (opt-in)</h2>
            <p className="mt-1 text-xs text-neutral-500">Stored in <code className="text-neutral-400">business_settings.preferences</code> for business directory &amp; QR visibility.</p>
          </div>
          <div className="sm:col-span-2">
            <Field field={f('pref_public_profile_enabled', 'Show in public directory', { type: 'boolean' })} value={prefVal('public_profile_enabled')} onChange={(k, v) => setForm({ ...form, [k]: v })} />
          </div>
          {[
            f('pref_public_city', 'Public city'),
            f('pref_public_phone', 'Public phone'),
            f('pref_public_email', 'Public email', { type: 'email' }),
            f('pref_public_whatsapp', 'Public WhatsApp'),
            f('pref_public_website', 'Public website (https://...)'),
            f('pref_public_address', 'Public address'),
          ].map((field) => (
            <Field key={field.key} field={field} value={prefVal(field.key.replace('pref_', ''))} onChange={(k, v) => setForm({ ...form, [k]: v })} />
          ))}
          <div className="sm:col-span-2">
            <Field field={f('pref_public_description', 'Public description', { type: 'textarea' })} value={prefVal('public_description')} onChange={(k, v) => setForm({ ...form, [k]: v })} />
          </div>
          <button className="btn sm:col-span-2" disabled={saving || business?.my_role !== 'OWNER'}>{saving ? 'Saving…' : 'Save settings'}</button>
          {business?.my_role !== 'OWNER' && <p className="text-xs text-neutral-500 sm:col-span-2">Only the business owner can change settings.</p>}
        </div>
      </form>
    </section>
  );
}

function PaymentAccountsPage({ request, business, onRefreshBusiness, onError, onNotice }) {
  const isOwner = business?.my_role === 'OWNER';
  const [accounts, setAccounts] = useState([]);
  const [focals, setFocals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState('');
  const [form, setForm] = useState({
    label: '',
    provider: 'JAZZCASH',
    account_title: '',
    account_number: '',
    instructions: '',
    is_active: true,
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [accRes, focRes] = await Promise.all([
        request('business/payment-accounts'),
        request('business/payment-focals'),
      ]);
      setAccounts(accRes.data || []);
      const focalList = Array.isArray(focRes.data?.focal_users)
        ? focRes.data.focal_users
        : Array.isArray(focRes.data)
          ? focRes.data
          : [];
      setFocals(focalList);
    } catch (e) {
      onError(e.message);
    } finally {
      setLoading(false);
    }
  }, [request, onError]);

  useEffect(() => { load(); }, [load]);

  const resetForm = () => {
    setEditingId('');
    setForm({
      label: '',
      provider: 'JAZZCASH',
      account_title: '',
      account_number: '',
      instructions: '',
      is_active: true,
    });
  };

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    onError('');
    try {
      const body = {
        label: form.label.trim(),
        provider: form.provider,
        account_title: form.account_title.trim(),
        account_number: form.account_number.trim(),
        ...(form.instructions.trim() ? { instructions: form.instructions.trim() } : { instructions: null }),
        is_active: Boolean(form.is_active),
      };
      if (editingId) {
        await request(`business/payment-accounts/${editingId}`, { method: 'PATCH', body });
        onNotice('Wallet account updated.');
      } else {
        await request('business/payment-accounts', { method: 'POST', body });
        onNotice('Wallet / bank account added.');
      }
      resetForm();
      await Promise.all([load(), onRefreshBusiness?.()]);
    } catch (err) {
      onError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (acc) => {
    onError('');
    try {
      await request(`business/payment-accounts/${acc.id}`, {
        method: 'PATCH',
        body: { is_active: !(acc.is_active !== false) },
      });
      onNotice(`Account ${acc.label} ${acc.is_active !== false ? 'deactivated' : 'activated'}.`);
      await Promise.all([load(), onRefreshBusiness?.()]);
    } catch (err) {
      onError(err.message);
    }
  };

  return (
    <section className="space-y-6">
      <div>
        <p className="text-xs font-bold uppercase tracking-[.18em] text-saffron">Workspace · Phase 06</p>
        <h1 className="mt-1 text-3xl font-extrabold">Wallets &amp; payment accounts</h1>
        <p className="mt-2 text-sm text-neutral-500">
          Add store wallet or bank numbers that customers pay into. Orders paid digitally require selecting one of these accounts plus a payment screenshot and wait for Owner or Focal Person verification.
        </p>
      </div>

      {isOwner && (
        <form onSubmit={submit} className="panel grid gap-4 p-5 sm:grid-cols-2">
          <div className="flex items-center justify-between sm:col-span-2">
            <h2 className="text-sm font-bold text-neutral-200">
              {editingId ? 'Edit store payment account' : 'Add store payment account'}
            </h2>
            {editingId && (
              <button type="button" className="text-xs text-neutral-400 hover:text-white" onClick={resetForm}>
                Cancel edit
              </button>
            )}
          </div>
          <label>
            <span className="field-label">Account label *</span>
            <input
              required
              minLength={2}
              maxLength={80}
              className="field"
              placeholder="e.g. Main JazzCash Counter 1"
              value={form.label}
              onChange={(e) => setForm({ ...form, label: e.target.value })}
            />
          </label>
          <label>
            <span className="field-label">Provider *</span>
            <select
              className="field"
              value={form.provider}
              onChange={(e) => setForm({ ...form, provider: e.target.value })}
            >
              {WALLET_PROVIDERS.map((p) => <option key={p} value={p}>{formatLabel(p)}</option>)}
            </select>
          </label>
          <label>
            <span className="field-label">Account title *</span>
            <input
              required
              minLength={2}
              maxLength={120}
              className="field"
              placeholder="e.g. Khan Traders Pvt Ltd"
              value={form.account_title}
              onChange={(e) => setForm({ ...form, account_title: e.target.value })}
            />
          </label>
          <label>
            <span className="field-label">Account number / IBAN / Till ID *</span>
            <input
              required
              minLength={4}
              maxLength={64}
              className="field"
              placeholder="e.g. 0300-1234567"
              value={form.account_number}
              onChange={(e) => setForm({ ...form, account_number: e.target.value })}
            />
          </label>
          <label className="sm:col-span-2">
            <span className="field-label">Customer payment instructions (optional)</span>
            <input
              maxLength={300}
              className="field"
              placeholder="e.g. Send screenshot on POS before leaving counter"
              value={form.instructions}
              onChange={(e) => setForm({ ...form, instructions: e.target.value })}
            />
          </label>
          <div className="flex flex-wrap items-center justify-between gap-3 sm:col-span-2">
            <label className="flex items-center gap-2 text-xs text-neutral-300">
              <input
                type="checkbox"
                checked={form.is_active}
                onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
                className="h-4 w-4 accent-[#ff9900]"
              />
              Account active for new orders
            </label>
            <button className="btn" disabled={saving}>
              {saving ? 'Saving…' : editingId ? 'Save account changes' : '＋ Add wallet account'}
            </button>
          </div>
        </form>
      )}

      <div className="panel overflow-hidden">
        <div className="border-b border-neutral-800 px-5 py-4">
          <h2 className="font-bold">Configured receiving accounts ({accounts.length})</h2>
        </div>
        {loading ? (
          <p className="p-8 text-center text-sm text-neutral-500">Loading payment accounts…</p>
        ) : accounts.length === 0 ? (
          <p className="p-8 text-center text-sm text-neutral-500">
            No store wallet or bank accounts added yet.
          </p>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Label</th>
                  <th>Provider</th>
                  <th>Account title</th>
                  <th>Number / IBAN</th>
                  <th>Status</th>
                  {isOwner && <th>Actions</th>}
                </tr>
              </thead>
              <tbody>
                {accounts.map((acc) => (
                  <tr key={acc.id}>
                    <td>
                      <div className="font-semibold text-white">{acc.label}</div>
                      {acc.instructions && <div className="text-xs text-neutral-500">{acc.instructions}</div>}
                    </td>
                    <td>{formatLabel(acc.provider)}</td>
                    <td>{acc.account_title}</td>
                    <td className="font-mono text-xs text-saffron">{acc.account_number}</td>
                    <td>
                      <span className={acc.is_active !== false ? 'text-emerald-400' : 'text-neutral-500'}>
                        {acc.is_active !== false ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    {isOwner && (
                      <td>
                        <div className="flex gap-3">
                          <button
                            type="button"
                            className="text-xs font-semibold text-saffron hover:underline"
                            onClick={() => {
                              setEditingId(acc.id);
                              setForm({
                                label: acc.label,
                                provider: acc.provider,
                                account_title: acc.account_title,
                                account_number: acc.account_number,
                                instructions: acc.instructions || '',
                                is_active: acc.is_active !== false,
                              });
                            }}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            className="text-xs text-neutral-400 hover:text-white"
                            onClick={() => toggleActive(acc)}
                          >
                            {acc.is_active !== false ? 'Deactivate' : 'Activate'}
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="panel p-5">
        <h2 className="font-bold">Authorized payment approvers</h2>
        <p className="mt-1 text-xs text-neutral-500">
          The Business Owner can always verify payments. Owners can also designate specific Focal Persons under Team &amp; Access.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <span className="rounded-full border border-saffron/50 bg-[#251a0b] px-3 py-1 text-xs font-semibold text-saffron">
            Business Owner (Always authorized)
          </span>
          {focals.map((fMem) => (
            <span key={fMem.user_id} className="rounded-full border border-emerald-900/70 bg-emerald-950/30 px-3 py-1 text-xs font-semibold text-emerald-300">
              Focal: {fMem.full_name} ({fMem.role_code})
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}

function Members({ request, role, settings, branches = [], onRefreshBusiness, onError, onNotice }) {
  const [members, setMembers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState('');
  const [roleCode, setRoleCode] = useState('STAFF');
  const [branchId, setBranchId] = useState('');
  const [saving, setSaving] = useState(false);
  const [savingFocal, setSavingFocal] = useState(false);

  const focalIds = useMemo(
    () => (Array.isArray(settings?.preferences?.payment_focal_user_ids) ? settings.preferences.payment_focal_user_ids : []),
    [settings]
  );

  const load = useCallback(async () => {
    setLoading(true);
    try { const r = await request('business/members'); setMembers(r.data || []); } catch (e) { onError(e.message); } finally { setLoading(false); }
  }, [request, onError]);
  useEffect(() => { load(); }, [load]);

  const add = async (e) => {
    e.preventDefault(); setSaving(true);
    try {
      await request('business/members', { method: 'POST', body: { email, role_code: roleCode, ...(branchId ? { branch_id: branchId } : {}) } });
      setEmail(''); setBranchId(''); onNotice('Team member added.'); await load();
    } catch (e) { onError(e.message); } finally { setSaving(false); }
  };
  const update = async (m, patch) => {
    try {
      await request(`business/members/${m.id}`, { method: 'PATCH', body: patch });
      onNotice('Membership updated.');
      await Promise.all([load(), onRefreshBusiness?.()]);
    } catch (e) { onError(e.message); }
  };

  const toggleFocal = async (m) => {
    setSavingFocal(true);
    onError('');
    try {
      const uid = m.user_id;
      const next = focalIds.includes(uid)
        ? focalIds.filter((id) => id !== uid)
        : [...focalIds, uid];
      await request('business/payment-focals', { method: 'PUT', body: { user_ids: next } });
      onNotice(
        focalIds.includes(uid)
          ? `${m.full_name} removed from payment focal persons.`
          : `${m.full_name} designated as payment focal person.`
      );
      await onRefreshBusiness?.();
    } catch (e) {
      onError(e.message);
    } finally {
      setSavingFocal(false);
    }
  };

  return (
    <section>
      <div className="mb-5"><p className="text-xs font-bold uppercase tracking-[.18em] text-saffron">Workspace</p><h1 className="mt-1 text-3xl font-extrabold">Team &amp; access</h1><p className="mt-2 text-sm text-neutral-500">Invite existing Karobar accounts, assign roles, and designate Payment Focal Persons who can approve digital/wallet orders.</p></div>
      {role === 'OWNER' && (
        <form onSubmit={add} className="panel mb-5 flex flex-wrap items-end gap-3 p-4">
          <label className="min-w-[220px] flex-1"><span className="field-label">Registered user email</span><input className="field" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="person@example.com" /></label>
          <label><span className="field-label">Role</span><select className="field" value={roleCode} onChange={(e) => setRoleCode(e.target.value)}>{['MANAGER', 'CASHIER', 'STAFF'].map((v) => <option key={v}>{v}</option>)}</select></label>
          <label><span className="field-label">Branch (optional)</span><select className="field" value={branchId} onChange={(e) => setBranchId(e.target.value)}><option value="">All branches</option>{branches.map((b) => <option key={b.value} value={b.value}>{b.label}</option>)}</select></label>
          <button className="btn" disabled={saving}>{saving ? 'Adding…' : '＋ Add member'}</button>
          <p className="w-full text-xs text-neutral-500">The person must already have registered for Karobar before you can add them.</p>
        </form>
      )}
      <div className="panel overflow-hidden">
        {loading ? <p className="p-8 text-center text-sm text-neutral-500">Loading team…</p> : (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Payment Approver</th><th>Status</th><th>Actions</th></tr></thead>
              <tbody>
                {members.map((m) => {
                  const isOwnerRow = m.role_code === 'OWNER';
                  const isFocal = focalIds.includes(m.user_id);
                  return (
                    <tr key={m.id}>
                      <td className="font-semibold text-white">{m.full_name}</td>
                      <td>{m.email}</td>
                      <td>{role === 'OWNER' && !isOwnerRow ? <select className="rounded-lg border border-neutral-800 bg-neutral-950 p-2 text-xs" value={m.role_code} onChange={(e) => update(m, { role_code: e.target.value })}>{['MANAGER', 'CASHIER', 'STAFF'].map((v) => <option key={v}>{v}</option>)}</select> : m.role_code}</td>
                      <td>
                        {isOwnerRow ? (
                          <span className="rounded-full border border-saffron/50 bg-[#251a0b] px-2.5 py-0.5 text-[11px] font-semibold text-saffron">Owner (Auto)</span>
                        ) : m.status === 'ACTIVE' && role === 'OWNER' ? (
                          <button
                            type="button"
                            disabled={savingFocal}
                            onClick={() => toggleFocal(m)}
                            className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition ${
                              isFocal
                                ? 'border-emerald-800 bg-emerald-950/40 text-emerald-300 hover:border-red-700'
                                : 'border-neutral-800 bg-neutral-950 text-neutral-400 hover:border-saffron/60 hover:text-white'
                            }`}
                          >
                            {isFocal ? '✓ Focal Person' : 'Set Focal'}
                          </button>
                        ) : (
                          <span className="text-xs text-neutral-400">{isFocal ? 'Focal Person' : '—'}</span>
                        )}
                      </td>
                      <td>{m.status}</td>
                      <td>{role === 'OWNER' && !isOwnerRow && m.status !== 'REMOVED' ? <button type="button" className="text-xs text-red-400 hover:underline" onClick={() => update(m, { status: 'REMOVED' })}>Remove</button> : <span className="text-xs text-neutral-600">—</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}

function Audit({ request }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [entity, setEntity] = useState('');
  useEffect(() => {
    let active = true; setLoading(true);
    request('audit-logs', { query: { limit: 100, offset: 0, entity_type: entity.trim().toLowerCase() || undefined } })
      .then((r) => { if (active) setRows(r.data || []); })
      .catch(() => { if (active) setRows([]); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [request, entity]);
  return (
    <section>
      <div className="mb-5"><p className="text-xs font-bold uppercase tracking-[.18em] text-saffron">Administration</p><h1 className="mt-1 text-3xl font-extrabold">Activity log</h1><p className="mt-2 text-sm text-neutral-500">A record of changes made across this business.</p></div>
      <div className="panel overflow-hidden">
        <div className="border-b border-neutral-800 p-4"><input className="field max-w-xs" value={entity} onChange={(e) => setEntity(e.target.value)} placeholder="Filter by entity type (e.g. business_transaction)…" /></div>
        {loading ? <p className="p-8 text-center text-sm text-neutral-500">Loading activity…</p> : rows.length === 0 ? <p className="p-8 text-center text-sm text-neutral-500">No activity found.</p> : (
          <div className="divide-y divide-neutral-900">
            {rows.map((row) => (
              <div key={row.id} className="flex flex-wrap items-start justify-between gap-3 p-4">
                <div><p className="font-semibold text-white">{row.action_key || row.action}</p><p className="mt-1 text-xs text-neutral-500">{row.actor_name || 'System'} · {row.entity_type} · {row.entity_id}{row.reason ? ` · ${row.reason}` : ''}</p></div>
                <time className="text-xs text-neutral-500">{date(row.occurred_at)}</time>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
