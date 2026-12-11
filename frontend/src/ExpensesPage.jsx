import { useCallback, useEffect, useMemo, useState } from 'react';
import { uploadMedia } from './api';
import TransactionDetailModal from './TransactionDetailModal';
import {
  EXPENSE_CATEGORIES,
  EXPENSE_PAYMENT_STATUSES,
  EXPENSE_STATUSES,
  PAYMENT_METHODS,
  formatDateTime,
  formatLabel,
  formatMoney,
  newIdempotencyKey,
  statusBadgeClass,
  todayInputDate,
} from './txUtils';

export default function ExpensesPage({ request, token = null, business, onError, onNotice, autoOpenCreate, onClearAutoOpen, initialFilters = null }) {
  const role = business?.my_role;
  const branchRestricted = business?.my_branch_id;
  const currency = business?.default_currency || 'PKR';
  const canManage = ['OWNER', 'MANAGER'].includes(role);

  const [categories, setCategories] = useState(EXPENSE_CATEGORIES);
  const [expenses, setExpenses] = useState([]);
  const [branches, setBranches] = useState([]);
  const [hasMore, setHasMore] = useState(false);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState(initialFilters?.category || '');
  const [statusFilter, setStatusFilter] = useState(initialFilters?.status || '');
  const [paymentFilter, setPaymentFilter] = useState(initialFilters?.payment_status || '');
  const [branchFilter, setBranchFilter] = useState(initialFilters?.branch_id || '');
  const [fromDate, setFromDate] = useState(initialFilters?.from || '');
  const [toDate, setToDate] = useState(initialFilters?.to || '');

  useEffect(() => {
    if (!initialFilters) return;
    setCategoryFilter(initialFilters.category || '');
    setStatusFilter(initialFilters.status || '');
    setPaymentFilter(initialFilters.payment_status || '');
    setBranchFilter(initialFilters.branch_id || '');
    setFromDate(initialFilters.from || '');
    setToDate(initialFilters.to || '');
    setOffset(0);
  }, [initialFilters]);

  const [detailExpense, setDetailExpense] = useState(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [actionModal, setActionModal] = useState(null); // { kind: 'mark-paid' | 'cancel', expense }
  const [actionForm, setActionForm] = useState({});
  const [uploadingReceipt, setUploadingReceipt] = useState(false);
  const [saving, setSaving] = useState(false);

  const [idempotencyKey, setIdempotencyKey] = useState(() => newIdempotencyKey('exp'));
  const [form, setForm] = useState({
    branch_id: '',
    category: 'SUPPLIES',
    description: '',
    amount: '',
    payment_method: 'CASH',
    payment_status: 'PAID',
    occurred_at: todayInputDate(business?.timezone),
    receipt_s3_key: '',
  });

  const loadExpenses = useCallback(async () => {
    if (!canManage) { setLoading(false); return; }
    setLoading(true);
    try {
      const res = await request('expenses', {
        query: {
          limit: 25,
          offset,
          q: search || undefined,
          category: categoryFilter || undefined,
          status: statusFilter || undefined,
          payment_status: paymentFilter || undefined,
          branch_id: branchFilter || undefined,
          from: fromDate || undefined,
          to: toDate || undefined,
        },
      });
      setExpenses(res.data || []);
      setHasMore(Boolean(res.page?.hasMore));
    } catch (err) {
      onError(err.message);
      setExpenses([]);
    } finally {
      setLoading(false);
    }
  }, [canManage, request, offset, search, categoryFilter, statusFilter, paymentFilter, branchFilter, fromDate, toDate, onError]);

  useEffect(() => { loadExpenses(); }, [loadExpenses]);

  useEffect(() => {
    if (!canManage) return;
    Promise.all([
      request('expenses/categories'),
      request('business/branches', { query: { limit: 100 } }),
    ]).then(([catRes, brRes]) => {
      if (catRes.data?.length) setCategories(catRes.data);
      setBranches(brRes.data || []);
    }).catch(() => {});
  }, [canManage, request]);

  const openCreateModal = useCallback(() => {
    const primary = branches.find((b) => b.is_primary) || branches[0];
    setIdempotencyKey(newIdempotencyKey('exp'));
    setForm({
      branch_id: branchRestricted || primary?.id || '',
      category: categories[0] || 'RENT',
      description: '',
      amount: '',
      payment_method: 'CASH',
      payment_status: 'PAID',
      occurred_at: todayInputDate(business?.timezone),
      receipt_s3_key: '',
    });
    setCreateOpen(true);
  }, [branches, branchRestricted, categories, business?.timezone]);

  useEffect(() => {
    if (autoOpenCreate && canManage) {
      openCreateModal();
      onClearAutoOpen?.();
    }
  }, [autoOpenCreate, canManage, openCreateModal, onClearAutoOpen]);

  const visibleSummary = useMemo(() => {
    let recordedTotal = 0;
    let unpaidCount = 0;
    for (const e of expenses) {
      if (e.transaction_status === 'RECORDED') {
        recordedTotal += Number(e.amount || 0);
        if (e.payment_status === 'UNPAID') unpaidCount += 1;
      }
    }
    return { recordedTotal, unpaidCount };
  }, [expenses]);

  const submitExpense = async (e) => {
    e.preventDefault();
    setSaving(true);
    onError('');
    try {
      const payload = {
        ...(form.branch_id && !branchRestricted ? { branch_id: form.branch_id } : {}),
        category: form.category,
        description: form.description.trim(),
        amount: String(form.amount).trim(),
        payment_method: form.payment_method,
        payment_status: form.payment_status,
        ...(form.occurred_at ? { occurred_at: form.occurred_at } : {}),
        ...(form.receipt_s3_key.trim() ? { receipt_s3_key: form.receipt_s3_key.trim() } : {}),
      };
      const res = await request('expenses', {
        method: 'POST',
        body: payload,
        headers: { 'Idempotency-Key': idempotencyKey },
      });
      setCreateOpen(false);
      onNotice(`Expense ${res.data.reference_no} recorded.`);
      await loadExpenses();
    } catch (err) {
      onError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const openAction = (kind, expense) => {
    setActionModal({ kind, expense });
    setActionForm(kind === 'mark-paid' ? { payment_method: expense.payment_method || 'CASH' } : { reason: '' });
  };

  const submitAction = async (e) => {
    e.preventDefault();
    if (!actionModal) return;
    setSaving(true);
    onError('');
    try {
      const { kind, expense } = actionModal;
      const body = kind === 'mark-paid'
        ? { payment_method: actionForm.payment_method }
        : { reason: actionForm.reason.trim() };
      const res = await request(`expenses/${expense.id}/${kind}`, { method: 'POST', body });
      setActionModal(null);
      if (detailExpense?.id === expense.id) setDetailExpense(res.data);
      onNotice(kind === 'mark-paid' ? `Expense ${expense.reference_no} marked paid.` : `Expense ${expense.reference_no} cancelled.`);
      await loadExpenses();
    } catch (err) {
      onError(err.message);
    } finally {
      setSaving(false);
    }
  };

  if (!canManage) {
    return (
      <section className="panel p-8 text-center">
        <p className="text-xs font-bold uppercase tracking-[.18em] text-saffron">Restricted</p>
        <h1 className="mt-2 text-2xl font-extrabold">Expenses require manager access</h1>
        <p className="mt-2 text-sm text-neutral-400">
          Only business owners and managers can view or record expenses.
        </p>
      </section>
    );
  }

  return (
    <section>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="mb-1 text-xs font-bold uppercase tracking-[.18em] text-saffron">Operations · Phase 03</p>
          <h1 className="text-3xl font-extrabold">Expenses</h1>
          <p className="mt-1 text-sm text-neutral-500">
            Track operating spend by fixed category with branch scoping and explicit payment/cancellation actions.
          </p>
        </div>
        <button type="button" className="btn" onClick={openCreateModal}>
          ＋ Record expense
        </button>
      </div>

      <div className="mb-5 grid gap-3 sm:grid-cols-2">
        <div className="panel p-4">
          <p className="text-xs uppercase tracking-wider text-neutral-500">Recorded total (current view)</p>
          <p className="mt-2 text-2xl font-extrabold text-saffron">{formatMoney(visibleSummary.recordedTotal, currency)}</p>
        </div>
        <div className="panel p-4">
          <p className="text-xs uppercase tracking-wider text-neutral-500">Unpaid recorded expenses (current view)</p>
          <p className="mt-2 text-2xl font-extrabold text-white">{visibleSummary.unpaidCount}</p>
        </div>
      </div>

      <div className="panel overflow-hidden">
        <div className="space-y-3 border-b border-neutral-800 p-4">
          <div className="flex flex-wrap items-center gap-2">
            {[['', 'All'], ...EXPENSE_STATUSES.map((s) => [s, formatLabel(s)])].map(([val, label]) => (
              <button
                key={val || 'ALL'}
                type="button"
                onClick={() => { setStatusFilter(val); setOffset(0); }}
                className={`rounded-full border px-3.5 py-1.5 text-xs font-semibold transition ${
                  statusFilter === val
                    ? 'border-saffron bg-[#251a0b] text-saffron'
                    : 'border-neutral-800 bg-neutral-950 text-neutral-400 hover:border-neutral-600 hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
            <input
              className="field"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setOffset(0); }}
              placeholder="Search ref # or description…"
            />
            <select
              className="field"
              value={categoryFilter}
              onChange={(e) => { setCategoryFilter(e.target.value); setOffset(0); }}
            >
              <option value="">All categories</option>
              {categories.map((c) => <option key={c} value={c}>{formatLabel(c)}</option>)}
            </select>
            <select
              className="field"
              value={paymentFilter}
              onChange={(e) => { setPaymentFilter(e.target.value); setOffset(0); }}
            >
              <option value="">All payments</option>
              {EXPENSE_PAYMENT_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
            {!branchRestricted && (
              <select
                className="field"
                value={branchFilter}
                onChange={(e) => { setBranchFilter(e.target.value); setOffset(0); }}
              >
                <option value="">All branches</option>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            )}
            <input
              type="date"
              className="field"
              value={fromDate}
              onChange={(e) => { setFromDate(e.target.value); setOffset(0); }}
              aria-label="From date"
            />
            <div className="flex gap-2">
              <input
                type="date"
                className="field"
                value={toDate}
                onChange={(e) => { setToDate(e.target.value); setOffset(0); }}
                aria-label="To date"
              />
              {(search || categoryFilter || statusFilter || paymentFilter || branchFilter || fromDate || toDate) && (
                <button
                  type="button"
                  className="btn-secondary shrink-0 px-3 text-xs"
                  onClick={() => {
                    setSearch(''); setCategoryFilter(''); setStatusFilter('');
                    setPaymentFilter(''); setBranchFilter(''); setFromDate(''); setToDate(''); setOffset(0);
                  }}
                >
                  Clear
                </button>
              )}
            </div>
          </div>
        </div>

        {loading ? (
          <div className="p-12 text-center text-sm text-neutral-500">Loading expenses…</div>
        ) : expenses.length === 0 ? (
          <div className="p-12 text-center">
            <p className="font-semibold">No expenses match these filters</p>
            <p className="mt-1 text-sm text-neutral-500">Record rent, utilities, supplies, or other business spend.</p>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Reference</th>
                  <th>Category</th>
                  <th>Description</th>
                  <th>Branch</th>
                  <th>Amount</th>
                  <th>Payment</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {expenses.map((exp) => (
                  <tr key={exp.id}>
                    <td>
                      <button
                        type="button"
                        onClick={() => setDetailExpense(exp)}
                        className="font-bold text-white hover:text-saffron"
                      >
                        {exp.reference_no}
                      </button>
                      <div className="text-xs text-neutral-500">{formatDateTime(exp.occurred_at)}</div>
                    </td>
                    <td>
                      <span className="rounded-lg border border-neutral-800 bg-neutral-950 px-2.5 py-1 text-xs font-semibold text-neutral-200">
                        {formatLabel(exp.category)}
                      </span>
                    </td>
                    <td className="max-w-xs truncate text-neutral-200">{exp.description}</td>
                    <td>{exp.branch_name}</td>
                    <td className="font-bold text-white">{formatMoney(exp.amount, currency)}</td>
                    <td>
                      <span className={`inline-block rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${statusBadgeClass(exp.payment_status)}`}>
                        {exp.payment_status}
                      </span>
                      <div className="mt-1 text-[11px] text-neutral-500">{formatLabel(exp.payment_method)}</div>
                    </td>
                    <td>
                      <span className={`inline-block rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${statusBadgeClass(exp.transaction_status)}`}>
                        {exp.transaction_status}
                      </span>
                    </td>
                    <td>
                      <div className="flex flex-wrap gap-2">
                        <button type="button" className="text-xs font-semibold text-saffron hover:underline" onClick={() => setDetailExpense(exp)}>
                          View
                        </button>
                        {exp.transaction_status === 'RECORDED' && exp.payment_status === 'UNPAID' && (
                          <button type="button" className="text-xs text-emerald-400 hover:underline" onClick={() => openAction('mark-paid', exp)}>
                            Mark paid
                          </button>
                        )}
                        {exp.transaction_status === 'RECORDED' && (
                          <button type="button" className="text-xs text-red-400 hover:underline" onClick={() => openAction('cancel', exp)}>
                            Cancel
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex items-center justify-between border-t border-neutral-800 px-4 py-3 text-xs text-neutral-500">
          <span>Showing {expenses.length} expense(s) (offset {offset})</span>
          <div className="flex gap-2">
            <button type="button" className="btn-secondary px-3 py-1.5 text-xs" disabled={offset === 0} onClick={() => setOffset((o) => Math.max(0, o - 25))}>
              ← Previous
            </button>
            <button type="button" className="btn-secondary px-3 py-1.5 text-xs" disabled={!hasMore} onClick={() => setOffset((o) => o + 25)}>
              Next →
            </button>
          </div>
        </div>
      </div>

      {detailExpense && (
        <TransactionDetailModal
          tx={detailExpense}
          currency={currency}
          token={token}
          businessId={business?.id}
          onClose={() => setDetailExpense(null)}
          actions={(
            <>
              {detailExpense.transaction_status === 'RECORDED' && detailExpense.payment_status === 'UNPAID' && (
                <button type="button" className="btn" onClick={() => openAction('mark-paid', detailExpense)}>Mark paid</button>
              )}
              {detailExpense.transaction_status === 'RECORDED' && (
                <button type="button" className="btn-secondary border-red-900/70 text-red-300 hover:border-red-700" onClick={() => openAction('cancel', detailExpense)}>Cancel expense</button>
              )}
            </>
          )}
        />
      )}

      {createOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          onMouseDown={(e) => { if (e.target === e.currentTarget) setCreateOpen(false); }}
        >
          <section className="panel max-h-[90vh] w-full max-w-xl overflow-y-auto p-5 sm:p-7">
            <div className="mb-5 flex items-center justify-between">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[.18em] text-saffron">New expense</p>
                <h2 className="text-xl font-bold">Record expense</h2>
              </div>
              <button type="button" onClick={() => setCreateOpen(false)} className="rounded-lg px-3 py-1 text-xl text-neutral-400 hover:bg-neutral-800">×</button>
            </div>
            <form onSubmit={submitExpense} className="grid gap-4 sm:grid-cols-2">
              {!branchRestricted && (
                <label>
                  <span className="field-label">Branch</span>
                  <select className="field" value={form.branch_id} onChange={(e) => setForm({ ...form, branch_id: e.target.value })}>
                    {branches.map((b) => <option key={b.id} value={b.id}>{b.name} ({b.branch_code})</option>)}
                  </select>
                </label>
              )}
              <label>
                <span className="field-label">Category *</span>
                <select required className="field" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                  {categories.map((c) => <option key={c} value={c}>{formatLabel(c)}</option>)}
                </select>
              </label>
              <label>
                <span className="field-label">Amount ({currency}) *</span>
                <input
                  required
                  type="number"
                  min="0.01"
                  step="0.01"
                  className="field"
                  placeholder="0.00"
                  value={form.amount}
                  onChange={(e) => setForm({ ...form, amount: e.target.value })}
                />
              </label>
              <label>
                <span className="field-label">Expense date</span>
                <input
                  type="date"
                  className="field"
                  value={form.occurred_at}
                  onChange={(e) => setForm({ ...form, occurred_at: e.target.value })}
                />
              </label>
              <label>
                <span className="field-label">Payment method</span>
                <select className="field" value={form.payment_method} onChange={(e) => setForm({ ...form, payment_method: e.target.value })}>
                  {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{formatLabel(m)}</option>)}
                </select>
              </label>
              <label>
                <span className="field-label">Payment status</span>
                <select className="field" value={form.payment_status} onChange={(e) => setForm({ ...form, payment_status: e.target.value })}>
                  {EXPENSE_PAYMENT_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </label>
              <label className="sm:col-span-2">
                <span className="field-label">Description *</span>
                <textarea
                  required
                  minLength={2}
                  maxLength={1000}
                  rows={3}
                  className="field"
                  placeholder="e.g. Monthly electricity bill for main store"
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                />
              </label>
              <label className="sm:col-span-2">
                <span className="field-label">Receipt image (optional · S3)</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  disabled={uploadingReceipt}
                  className="block w-full text-xs text-neutral-300 file:mr-3 file:rounded-lg file:border file:border-neutral-700 file:bg-neutral-900 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-saffron"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    setUploadingReceipt(true);
                    onError('');
                    try {
                      const uploaded = await uploadMedia({
                        file: f,
                        purpose: 'EXPENSE_RECEIPT',
                        token,
                        businessId: business?.id,
                      });
                      setForm((prev) => ({ ...prev, receipt_s3_key: uploaded.key }));
                      onNotice('Expense receipt uploaded to S3.');
                    } catch (err) {
                      onError(err.message);
                    } finally {
                      setUploadingReceipt(false);
                    }
                  }}
                />
                {uploadingReceipt && <p className="mt-1 text-xs text-saffron">Uploading receipt…</p>}
                {form.receipt_s3_key && (
                  <p className="mt-1 truncate font-mono text-[11px] text-emerald-400">{form.receipt_s3_key}</p>
                )}
              </label>
              <div className="mt-2 flex justify-end gap-2 sm:col-span-2">
                <button type="button" className="btn-secondary" onClick={() => setCreateOpen(false)}>Cancel</button>
                <button className="btn" disabled={saving || uploadingReceipt}>{saving ? 'Recording…' : 'Record expense'}</button>
              </div>
            </form>
          </section>
        </div>
      )}

      {actionModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          onMouseDown={(e) => { if (e.target === e.currentTarget) setActionModal(null); }}
        >
          <section className="panel w-full max-w-md p-6">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-bold">{actionModal.kind === 'mark-paid' ? 'Mark expense paid' : 'Cancel expense'}</h2>
              <button type="button" onClick={() => setActionModal(null)} className="rounded-lg px-2 py-1 text-xl text-neutral-400 hover:bg-neutral-800">×</button>
            </div>
            <p className="mb-4 text-xs text-neutral-400">Reference: {actionModal.expense.reference_no}</p>
            <form onSubmit={submitAction} className="space-y-4">
              {actionModal.kind === 'mark-paid' ? (
                <label className="block">
                  <span className="field-label">Payment method</span>
                  <select
                    className="field"
                    value={actionForm.payment_method || 'CASH'}
                    onChange={(e) => setActionForm({ ...actionForm, payment_method: e.target.value })}
                  >
                    {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{formatLabel(m)}</option>)}
                  </select>
                </label>
              ) : (
                <label className="block">
                  <span className="field-label">Cancellation reason *</span>
                  <textarea
                    required
                    minLength={2}
                    maxLength={240}
                    rows={3}
                    className="field"
                    placeholder="Why is this expense being cancelled?"
                    value={actionForm.reason || ''}
                    onChange={(e) => setActionForm({ ...actionForm, reason: e.target.value })}
                  />
                </label>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" className="btn-secondary" onClick={() => setActionModal(null)}>Close</button>
                <button className="btn" disabled={saving}>{saving ? 'Updating…' : 'Confirm'}</button>
              </div>
            </form>
          </section>
        </div>
      )}
    </section>
  );
}
