import { formatDateTime, formatLabel, formatMoney, statusBadgeClass } from './txUtils';

export default function TransactionDetailModal({ tx, currency = 'PKR', onClose, actions = null }) {
  if (!tx) return null;
  const isSale = tx.type === 'SALE';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <section className="panel max-h-[90vh] w-full max-w-3xl overflow-y-auto p-5 sm:p-7">
        <div className="mb-5 flex items-start justify-between gap-4 border-b border-neutral-800 pb-4">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[.18em] text-saffron">
              {isSale ? 'Sales order' : 'Business expense'}
            </p>
            <h2 className="mt-1 text-2xl font-extrabold">{tx.reference_no}</h2>
            <p className="mt-1 text-xs text-neutral-500">
              {tx.branch_name || 'Primary branch'} · Recorded {formatDateTime(tx.occurred_at)} by {tx.created_by_name || 'Team member'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-3 py-1 text-xl text-neutral-400 hover:bg-neutral-800 hover:text-white"
            aria-label="Close"
          >
            ×
          </button>
        </div>

        <div className="mb-5 flex flex-wrap items-center gap-2">
          <span className={`rounded-full border px-3 py-1 text-xs font-bold ${statusBadgeClass(tx.transaction_status)}`}>
            {tx.transaction_status}
          </span>
          <span className={`rounded-full border px-3 py-1 text-xs font-semibold ${statusBadgeClass(tx.payment_status)}`}>
            Payment: {tx.payment_status}
          </span>
          {tx.payment_method && (
            <span className="rounded-full border border-neutral-800 bg-neutral-950 px-3 py-1 text-xs text-neutral-300">
              {formatLabel(tx.payment_method)}
            </span>
          )}
          {isSale && tx.has_incomplete_cost && (
            <span className="rounded-full border border-amber-900/70 bg-[#251a0b] px-3 py-1 text-xs text-saffron">
              Incomplete cost estimate
            </span>
          )}
          {isSale && tx.transaction_status === 'CANCELLED' && tx.stock_restored && (
            <span className="rounded-full border border-emerald-900/80 bg-emerald-950/40 px-3 py-1 text-xs font-semibold text-emerald-300">
              Stock restored
            </span>
          )}
        </div>

        {isSale ? (
          <>
            <div className="mb-5 grid gap-3 rounded-xl border border-neutral-800 bg-neutral-950 p-4 sm:grid-cols-3">
              <div>
                <p className="text-[11px] uppercase tracking-wider text-neutral-500">Customer</p>
                <p className="mt-1 font-semibold text-white">{tx.customer_name || 'Walk-in customer'}</p>
              </div>
              <div>
                <p className="text-[11px] uppercase tracking-wider text-neutral-500">Email</p>
                <p className="mt-1 text-sm text-neutral-300">{tx.customer_email || '—'}</p>
              </div>
              <div>
                <p className="text-[11px] uppercase tracking-wider text-neutral-500">Phone</p>
                <p className="mt-1 text-sm text-neutral-300">{tx.customer_phone || '—'}</p>
              </div>
            </div>

            <div className="mb-5 overflow-hidden rounded-xl border border-neutral-800">
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Product</th>
                      <th>Qty</th>
                      <th>Unit price</th>
                      <th>Cost snapshot</th>
                      <th className="text-right">Line total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(tx.items || []).map((item, idx) => (
                      <tr key={`${item.product_id}-${idx}`}>
                        <td>
                          <div className="font-semibold text-white">{item.product_name}</div>
                          <div className="text-xs text-neutral-500">{item.sku}</div>
                        </td>
                        <td>{item.quantity} {item.unit_code}</td>
                        <td>{formatMoney(item.selling_price, currency)}</td>
                        <td>
                          {item.has_cost_price
                            ? formatMoney(item.cost_price, currency)
                            : <span className="text-xs text-amber-400">Missing</span>}
                        </td>
                        <td className="text-right font-semibold text-white">{formatMoney(item.line_total, currency)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="grid gap-3 rounded-xl border border-neutral-800 bg-neutral-950 p-4 sm:grid-cols-4">
              <div>
                <p className="text-[11px] uppercase tracking-wider text-neutral-500">Subtotal</p>
                <p className="mt-1 text-base font-bold text-white">{formatMoney(tx.subtotal, currency)}</p>
              </div>
              <div>
                <p className="text-[11px] uppercase tracking-wider text-neutral-500">Discount</p>
                <p className="mt-1 text-base font-bold text-neutral-300">{formatMoney(tx.discount, currency)}</p>
              </div>
              <div>
                <p className="text-[11px] uppercase tracking-wider text-neutral-500">Captured COGS</p>
                <p className="mt-1 text-base font-bold text-neutral-300">{formatMoney(tx.cost_total, currency)}</p>
              </div>
              <div>
                <p className="text-[11px] uppercase tracking-wider text-neutral-500">Order total</p>
                <p className="mt-1 text-lg font-extrabold text-saffron">{formatMoney(tx.amount, currency)}</p>
              </div>
            </div>

            {tx.description && (
              <div className="mt-4 rounded-xl border border-neutral-800 bg-neutral-950 p-3.5 text-sm text-neutral-300">
                <span className="text-xs font-semibold uppercase tracking-wider text-neutral-500">Order note: </span>
                {tx.description}
              </div>
            )}
          </>
        ) : (
          <div className="grid gap-4 rounded-xl border border-neutral-800 bg-neutral-950 p-4 sm:grid-cols-2">
            <div>
              <p className="text-[11px] uppercase tracking-wider text-neutral-500">Category</p>
              <p className="mt-1 font-semibold text-white">{formatLabel(tx.category)}</p>
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-wider text-neutral-500">Expense amount</p>
              <p className="mt-1 text-xl font-extrabold text-saffron">{formatMoney(tx.amount, currency)}</p>
            </div>
            <div className="sm:col-span-2">
              <p className="text-[11px] uppercase tracking-wider text-neutral-500">Description</p>
              <p className="mt-1 text-sm text-neutral-200">{tx.description}</p>
            </div>
            {tx.receipt_s3_key && (
              <div className="sm:col-span-2">
                <p className="text-[11px] uppercase tracking-wider text-neutral-500">Receipt key</p>
                <p className="mt-1 truncate font-mono text-xs text-neutral-400">{tx.receipt_s3_key}</p>
              </div>
            )}
          </div>
        )}

        {tx.transaction_status === 'CANCELLED' && (
          <div className="mt-4 rounded-xl border border-red-900/70 bg-red-950/30 p-4 text-sm text-red-200">
            <p className="font-bold">Cancelled {formatDateTime(tx.cancelled_at)}</p>
            <p className="mt-1 text-red-300">Reason: {tx.cancellation_reason || '—'}</p>
            {isSale && tx.stock_restored && (
              <p className="mt-1 text-xs text-emerald-300">Tracked product quantities were restored to stock.</p>
            )}
          </div>
        )}

        <div className="mt-6 flex flex-wrap items-center justify-end gap-2 border-t border-neutral-800 pt-4">
          {actions}
          <button type="button" className="btn-secondary" onClick={onClose}>Close</button>
        </div>
      </section>
    </div>
  );
}
