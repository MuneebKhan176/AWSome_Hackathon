import { useCallback, useEffect, useState } from 'react';
import TransactionDetailModal from './TransactionDetailModal';
import {
  formatDateTime,
  formatLabel,
  formatMoney,
  statusBadgeClass,
} from './txUtils';

export default function TransactionsPage({ request, token = null, business, onError, initialFilters = null }) {
  const role = business?.my_role;
  const branchRestricted = business?.my_branch_id;
  const currency = business?.default_currency || 'PKR';
  const canViewExpenses = ['OWNER', 'MANAGER'].includes(role);

  const [rows, setRows] = useState([]);
  const [branches, setBranches] = useState([]);
  const [hasMore, setHasMore] = useState(false);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);

  const [typeFilter, setTypeFilter] = useState(initialFilters?.type || '');
  const [statusFilter, setStatusFilter] = useState(initialFilters?.status || '');
  const [branchFilter, setBranchFilter] = useState(initialFilters?.branch_id || '');
  const [fromDate, setFromDate] = useState(initialFilters?.from || '');
  const [toDate, setToDate] = useState(initialFilters?.to || '');
  const [search, setSearch] = useState('');
  const [detail, setDetail] = useState(null);

  useEffect(() => {
    if (!initialFilters) return;
    setTypeFilter(initialFilters.type || '');
    setStatusFilter(initialFilters.status || '');
    setBranchFilter(initialFilters.branch_id || '');
    setFromDate(initialFilters.from || '');
    setToDate(initialFilters.to || '');
    setOffset(0);
  }, [initialFilters]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await request('transactions', {
        query: {
          limit: 25,
          offset,
          type: typeFilter || undefined,
          status: statusFilter || undefined,
          branch_id: branchFilter || undefined,
          from: fromDate || undefined,
          to: toDate || undefined,
          q: search || undefined,
        },
      });
      setRows(res.data || []);
      setHasMore(Boolean(res.page?.hasMore));
    } catch (err) {
      onError(err.message);
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [request, offset, typeFilter, statusFilter, branchFilter, fromDate, toDate, search, onError]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (branchRestricted) return;
    request('business/branches', { query: { limit: 100 } })
      .then((res) => setBranches(res.data || []))
      .catch(() => {});
  }, [branchRestricted, request]);

  return (
    <section>
      <div className="mb-5">
        <p className="mb-1 text-xs font-bold uppercase tracking-[.18em] text-saffron">Operations · Ledger</p>
        <h1 className="text-3xl font-extrabold">Transactions</h1>
        <p className="mt-1 text-sm text-neutral-500">
          Unified timeline of {canViewExpenses ? 'sales orders and business expenses' : 'sales orders'} stored in <code className="text-neutral-300">business_transactions</code>.
        </p>
      </div>

      <div className="panel overflow-hidden">
        <div className="space-y-3 border-b border-neutral-800 p-4">
          {canViewExpenses && (
            <div className="flex flex-wrap gap-2">
              {[['', 'All types'], ['SALE', 'Sales'], ['EXPENSE', 'Expenses']].map(([val, lbl]) => (
                <button
                  key={val || 'ALL'}
                  type="button"
                  onClick={() => { setTypeFilter(val); setOffset(0); }}
                  className={`rounded-full border px-3.5 py-1.5 text-xs font-semibold transition ${
                    typeFilter === val
                      ? 'border-saffron bg-[#251a0b] text-saffron'
                      : 'border-neutral-800 bg-neutral-950 text-neutral-400 hover:border-neutral-600 hover:text-white'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <input
              className="field"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setOffset(0); }}
              placeholder="Search ref #, customer, description…"
            />
            <select
              className="field"
              value={statusFilter}
              onChange={(e) => { setStatusFilter(e.target.value); setOffset(0); }}
            >
              <option value="">All statuses</option>
              {['COMPLETED', 'PENDING', 'RECORDED', 'CANCELLED'].map((s) => <option key={s} value={s}>{s}</option>)}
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
              {(typeFilter || statusFilter || branchFilter || fromDate || toDate || search) && (
                <button
                  type="button"
                  className="btn-secondary shrink-0 px-3 text-xs"
                  onClick={() => {
                    setTypeFilter(''); setStatusFilter(''); setBranchFilter('');
                    setFromDate(''); setToDate(''); setSearch(''); setOffset(0);
                  }}
                >
                  Clear
                </button>
              )}
            </div>
          </div>
        </div>

        {loading ? (
          <div className="p-12 text-center text-sm text-neutral-500">Loading transactions…</div>
        ) : rows.length === 0 ? (
          <div className="p-12 text-center">
            <p className="font-semibold">No transactions found</p>
            <p className="mt-1 text-sm text-neutral-500">Create an order or expense to see unified transaction history.</p>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Type</th>
                  <th>Reference</th>
                  <th>Summary</th>
                  <th>Branch</th>
                  <th>Amount</th>
                  <th>Payment</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((tx) => (
                  <tr key={tx.id}>
                    <td>
                      <span className={`inline-block rounded-lg border px-2 py-0.5 text-[11px] font-bold ${
                        tx.type === 'SALE'
                          ? 'border-saffron/40 bg-[#251a0b] text-saffron'
                          : 'border-neutral-700 bg-neutral-900 text-neutral-300'
                      }`}>
                        {tx.type}
                      </span>
                    </td>
                    <td>
                      <button
                        type="button"
                        onClick={() => setDetail(tx)}
                        className="font-bold text-white hover:text-saffron"
                      >
                        {tx.reference_no}
                      </button>
                      <div className="text-xs text-neutral-500">{formatDateTime(tx.occurred_at)}</div>
                    </td>
                    <td className="max-w-xs truncate text-neutral-200">
                      {tx.type === 'SALE'
                        ? `${tx.customer_name || 'Walk-in'} · ${tx.items?.length || 0} item(s)`
                        : `${formatLabel(tx.category)} · ${tx.description}`}
                    </td>
                    <td>{tx.branch_name}</td>
                    <td className="font-bold text-white">{formatMoney(tx.amount, currency)}</td>
                    <td>
                      <span className={`inline-block rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${statusBadgeClass(tx.payment_status)}`}>
                        {tx.payment_status}
                      </span>
                    </td>
                    <td>
                      <span className={`inline-block rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${statusBadgeClass(tx.transaction_status)}`}>
                        {tx.transaction_status}
                      </span>
                      {tx.payment_approval_status && tx.payment_approval_status !== 'NOT_REQUIRED' && (
                        <div className="mt-1">
                          <span className={`inline-block rounded-full border px-2 py-0.5 text-[10px] font-semibold ${statusBadgeClass(tx.payment_approval_status)}`}>
                            {formatLabel(tx.payment_approval_status)}
                          </span>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex items-center justify-between border-t border-neutral-800 px-4 py-3 text-xs text-neutral-500">
          <span>Showing {rows.length} record(s) (offset {offset})</span>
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

      <TransactionDetailModal tx={detail} currency={currency} token={token} businessId={business?.id} onClose={() => setDetail(null)} />
    </section>
  );
}
