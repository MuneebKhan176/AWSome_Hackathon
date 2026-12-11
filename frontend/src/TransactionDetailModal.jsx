import { useEffect, useState } from 'react';
import { fetchPresignedView } from './api';
import { formatDateTime, formatLabel, formatMoney, statusBadgeClass } from './txUtils';

export default function TransactionDetailModal({ tx, currency = 'PKR', token = null, businessId = null, onClose, actions = null }) {
  const [proofUrl, setProofUrl] = useState(null);
  const [proofLoading, setProofLoading] = useState(false);
  const [proofErr, setProofErr] = useState('');

  const mediaKey = tx?.type === 'SALE' ? tx?.payment_proof_s3_key : tx?.receipt_s3_key;

  useEffect(() => {
    let cancelled = false;
    setProofUrl(null);
    setProofErr('');
    if (!mediaKey || !token || !businessId) return undefined;
    setProofLoading(true);
    fetchPresignedView(mediaKey, { token, businessId })
      .then((url) => { if (!cancelled) setProofUrl(url); })
      .catch((e) => { if (!cancelled) setProofErr(e.message || 'Could not load image'); })
      .finally(() => { if (!cancelled) setProofLoading(false); });
    return () => { cancelled = true; };
  }, [mediaKey, token, businessId]);

  if (!tx) return null;
  const isSale = tx.type === 'SALE';
  const showApprovalBadge = isSale && tx.payment_approval_status && tx.payment_approval_status !== 'NOT_REQUIRED';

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
          {showApprovalBadge && (
            <span className={`rounded-full border px-3 py-1 text-xs font-bold ${statusBadgeClass(tx.payment_approval_status)}`}>
              Verification: {formatLabel(tx.payment_approval_status)}
            </span>
          )}
          {isSale && (
            <span className={`rounded-full border border-neutral-800 bg-neutral-950 px-3 py-1 text-xs font-semibold text-neutral-300 ${statusBadgeClass(tx.fulfillment_status || 'NOT_STARTED')}`}>
              Fulfillment: {formatLabel(tx.fulfillment_status || 'NOT_STARTED')}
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

            <div className="mt-4 rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <p className="text-[11px] font-bold uppercase tracking-[.16em] text-saffron">Fulfillment & delivery</p>
              <p className="mt-2 text-sm text-neutral-200">{formatLabel(tx.fulfillment_status || 'NOT_STARTED')}</p>
              {tx.fulfillment_tracking_no && <p className="mt-1 text-xs text-neutral-400">Tracking reference: <strong className="text-white">{tx.fulfillment_tracking_no}</strong></p>}
              {tx.fulfillment_note && <p className="mt-2 text-xs text-neutral-400">{tx.fulfillment_note}</p>}
              {tx.fulfillment_updated_at && <p className="mt-2 text-[11px] text-neutral-500">Updated {formatDateTime(tx.fulfillment_updated_at)}</p>}
            </div>

            {(tx.payment_account_id || tx.payment_proof_s3_key || showApprovalBadge) && (
              <div className="mt-4 grid gap-4 rounded-xl border border-neutral-800 bg-neutral-950 p-4 sm:grid-cols-[1.2fr_1fr]">
                <div className="space-y-2.5 text-sm">
                  <p className="text-[11px] font-bold uppercase tracking-[.16em] text-saffron">
                    Wallet & Payment Verification
                  </p>
                  <div>
                    <span className="text-xs text-neutral-500">Receiving account: </span>
                    <span className="font-semibold text-white">
                      {tx.payment_account_label || tx.payment_account_id || '—'}
                    </span>
                    {tx.payment_account_provider && (
                      <span className="ml-2 rounded border border-neutral-700 bg-neutral-900 px-1.5 py-0.5 text-[10px] text-neutral-300">
                        {formatLabel(tx.payment_account_provider)}
                      </span>
                    )}
                  </div>
                  <div>
                    <span className="text-xs text-neutral-500">Approval status: </span>
                    <span className={`inline-block rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${statusBadgeClass(tx.payment_approval_status)}`}>
                      {formatLabel(tx.payment_approval_status)}
                    </span>
                  </div>
                  {tx.payment_approved_at && (
                    <div className="text-xs text-neutral-400">
                      Reviewed by <span className="text-neutral-200">{tx.payment_approved_by_name || 'Authorized approver'}</span> on {formatDateTime(tx.payment_approved_at)}
                    </div>
                  )}
                  {tx.payment_approval_note && (
                    <div className="rounded-lg border border-neutral-800 bg-neutral-900/70 px-3 py-2 text-xs text-neutral-300">
                      Note: {tx.payment_approval_note}
                    </div>
                  )}
                  {tx.payment_approval_status === 'PENDING_APPROVAL' && (
                    <p className="text-xs text-amber-300/90">
                      Payment is not counted toward verified revenue until approved by the Owner or a Focal Person.
                    </p>
                  )}
                </div>

                <div className="flex flex-col items-center justify-center rounded-xl border border-neutral-800 bg-[#080808] p-2">
                  {proofLoading && <p className="text-xs text-neutral-500">Loading payment screenshot...</p>}
                  {proofErr && <p className="text-xs text-red-400">{proofErr}</p>}
                  {!proofLoading && !proofErr && proofUrl && (
                    <a href={proofUrl} target="_blank" rel="noreferrer" className="group block w-full text-center">
                      <img
                        src={proofUrl}
                        alt="Payment screenshot proof"
                        className="mx-auto max-h-48 rounded-lg object-contain transition group-hover:opacity-90"
                      />
                      <span className="mt-1.5 inline-block text-[11px] text-saffron underline">
                        Open full screenshot
                      </span>
                    </a>
                  )}
                  {!proofLoading && !proofErr && !proofUrl && (
                    <p className="text-xs text-neutral-500">
                      {tx.payment_proof_s3_key ? 'Screenshot preview unavailable' : 'No payment screenshot attached'}
                    </p>
                  )}
                </div>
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
              <div className="space-y-2 sm:col-span-2">
                <p className="text-[11px] uppercase tracking-wider text-neutral-500">Expense receipt</p>
                {proofLoading && <p className="text-xs text-neutral-500">Loading receipt image...</p>}
                {proofErr && <p className="text-xs text-red-400">{proofErr}</p>}
                {!proofLoading && !proofErr && proofUrl && (
                  <a href={proofUrl} target="_blank" rel="noreferrer" className="inline-block">
                    <img src={proofUrl} alt="Expense receipt" className="max-h-48 rounded-lg border border-neutral-800 object-contain" />
                    <span className="mt-1 block text-[11px] text-saffron underline">Open full receipt</span>
                  </a>
                )}
                <p className="truncate font-mono text-xs text-neutral-400">{tx.receipt_s3_key}</p>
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
