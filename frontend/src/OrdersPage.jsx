import { useCallback, useEffect, useMemo, useState } from 'react';
import { fetchPresignedView, uploadMedia } from './api';
import TransactionDetailModal from './TransactionDetailModal';
import {
  DIGITAL_WALLET_METHODS,
  PAYMENT_APPROVAL_STATUSES,
  PAYMENT_METHODS,
  SALE_PAYMENT_STATUSES,
  SALE_STATUSES,
  formatDateTime,
  formatLabel,
  formatMoney,
  newIdempotencyKey,
  statusBadgeClass,
} from './txUtils';

export default function OrdersPage({ request, token, business, settings, onError, onNotice, autoOpenCreate, onClearAutoOpen, onStockChanged, initialFilters = null }) {
  const role = business?.my_role;
  const branchRestricted = business?.my_branch_id;
  const currency = business?.default_currency || 'PKR';
  const allowNegativeStock = Boolean(settings?.allow_negative_stock);
  const canCreate = ['OWNER', 'MANAGER', 'CASHIER'].includes(role);
  const canCancelCompleted = ['OWNER', 'MANAGER'].includes(role);
  const canApprovePayments = Boolean(business?.my_can_approve_payments) || role === 'OWNER';

  const [orders, setOrders] = useState([]);
  const [hasMore, setHasMore] = useState(false);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState(initialFilters?.status || '');
  const [paymentFilter, setPaymentFilter] = useState(initialFilters?.payment_status || '');
  const [approvalFilter, setApprovalFilter] = useState(initialFilters?.payment_approval_status || '');
  const [branchFilter, setBranchFilter] = useState(initialFilters?.branch_id || '');
  const [fromDate, setFromDate] = useState(initialFilters?.from || '');
  const [toDate, setToDate] = useState(initialFilters?.to || '');

  useEffect(() => {
    if (!initialFilters) return;
    setStatusFilter(initialFilters.status || '');
    setPaymentFilter(initialFilters.payment_status || '');
    setApprovalFilter(initialFilters.payment_approval_status || '');
    setBranchFilter(initialFilters.branch_id || '');
    setFromDate(initialFilters.from || '');
    setToDate(initialFilters.to || '');
    setOffset(0);
  }, [initialFilters]);

  const [branches, setBranches] = useState([]);
  const [products, setProducts] = useState([]);
  const [unitsMap, setUnitsMap] = useState({});
  const [customers, setCustomers] = useState([]);
  const [paymentAccounts, setPaymentAccounts] = useState([]);

  const [detailOrder, setDetailOrder] = useState(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [actionModal, setActionModal] = useState(null); // { kind: 'complete' | 'payment' | 'cancel' | 'approve' | 'reject' | 'resubmit', order }
  const [actionForm, setActionForm] = useState({});
  const [actionProofUrl, setActionProofUrl] = useState(null);
  const [uploadingProof, setUploadingProof] = useState(false);
  const [proofPreviewUrl, setProofPreviewUrl] = useState('');
  const [saving, setSaving] = useState(false);

  const [idempotencyKey, setIdempotencyKey] = useState(() => newIdempotencyKey('ord'));
  const [orderForm, setOrderForm] = useState({
    branch_id: '',
    customerMode: 'walkin',
    customer_id: '',
    customer_name: '',
    customer_email: '',
    customer_phone: '',
    discount: '0',
    payment_method: 'CASH',
    payment_status: 'PAID',
    transaction_status: 'COMPLETED',
    payment_account_id: '',
    payment_proof_s3_key: '',
    description: '',
    items: [{ product_id: '', quantity: '1', unit_price: '' }],
  });

  const loadOrders = useCallback(async () => {
    setLoading(true);
    try {
      const res = await request('orders', {
        query: {
          limit: 25,
          offset,
          q: search || undefined,
          status: statusFilter || undefined,
          payment_status: paymentFilter || undefined,
          payment_approval_status: approvalFilter || undefined,
          branch_id: branchFilter || undefined,
          from: fromDate || undefined,
          to: toDate || undefined,
        },
      });
      setOrders(res.data || []);
      setHasMore(Boolean(res.page?.hasMore));
    } catch (err) {
      onError(err.message);
      setOrders([]);
    } finally {
      setLoading(false);
    }
  }, [request, offset, search, statusFilter, paymentFilter, approvalFilter, branchFilter, fromDate, toDate, onError]);

  const loadLookups = useCallback(async () => {
    try {
      const [brRes, prodRes, unitRes, custRes, accRes] = await Promise.all([
        request('business/branches', { query: { limit: 100 } }),
        request('catalog/products', { query: { limit: 100 } }),
        request('catalog/units', { query: { limit: 100 } }),
        request('parties/customers', { query: { limit: 100 } }),
        request('business/payment-accounts'),
      ]);
      setBranches(brRes.data || []);
      setProducts(prodRes.data || []);
      setUnitsMap(Object.fromEntries((unitRes.data || []).map((u) => [u.id, u])));
      setCustomers(custRes.data || []);
      setPaymentAccounts(accRes.data || settings?.preferences?.payment_accounts || []);
    } catch {
      // Non-fatal; individual lists still surface errors on submit if needed
    }
  }, [request, settings]);

  useEffect(() => { loadOrders(); }, [loadOrders]);
  useEffect(() => { loadLookups(); }, [loadLookups]);

  const activePaymentAccounts = useMemo(
    () => (paymentAccounts || []).filter((a) => a.is_active !== false),
    [paymentAccounts]
  );

  const openCreateModal = useCallback(() => {
    const primary = branches.find((b) => b.is_primary) || branches[0];
    setIdempotencyKey(newIdempotencyKey('ord'));
    setProofPreviewUrl('');
    setOrderForm({
      branch_id: branchRestricted || primary?.id || '',
      customerMode: 'walkin',
      customer_id: '',
      customer_name: '',
      customer_email: '',
      customer_phone: '',
      discount: '0',
      payment_method: 'CASH',
      payment_status: 'PAID',
      transaction_status: 'COMPLETED',
      payment_account_id: activePaymentAccounts[0]?.id || '',
      payment_proof_s3_key: '',
      description: '',
      items: [{ product_id: products[0]?.id || '', quantity: '1', unit_price: products[0]?.default_selling_price || '' }],
    });
    setCreateOpen(true);
  }, [branches, branchRestricted, products, activePaymentAccounts]);

  useEffect(() => {
    if (autoOpenCreate && canCreate) {
      openCreateModal();
      onClearAutoOpen?.();
    }
  }, [autoOpenCreate, canCreate, openCreateModal, onClearAutoOpen]);

  const productById = useMemo(() => Object.fromEntries(products.map((p) => [p.id, p])), [products]);

  const updateItem = (idx, patch) => {
    setOrderForm((prev) => ({
      ...prev,
      items: prev.items.map((row, i) => (i === idx ? { ...row, ...patch } : row)),
    }));
  };

  const selectProduct = (idx, productId) => {
    const p = productById[productId];
    updateItem(idx, {
      product_id: productId,
      unit_price: p ? p.default_selling_price : '',
    });
  };

  const addItemRow = () => {
    setOrderForm((prev) => ({
      ...prev,
      items: [...prev.items, { product_id: '', quantity: '1', unit_price: '' }],
    }));
  };

  const removeItemRow = (idx) => {
    setOrderForm((prev) => ({
      ...prev,
      items: prev.items.length > 1 ? prev.items.filter((_, i) => i !== idx) : prev.items,
    }));
  };

  const previewTotals = useMemo(() => {
    let subtotal = 0;
    for (const row of orderForm.items) {
      const p = productById[row.product_id];
      const qty = Number(row.quantity || 0);
      const price = Number(row.unit_price !== '' ? row.unit_price : (p?.default_selling_price || 0));
      if (Number.isFinite(qty) && Number.isFinite(price)) subtotal += qty * price;
    }
    const discount = Number(orderForm.discount || 0);
    const total = Math.max(0, subtotal - (Number.isFinite(discount) ? discount : 0));
    return { subtotal, discount: Number.isFinite(discount) ? discount : 0, total };
  }, [orderForm.items, orderForm.discount, productById]);

  const isDigitalOrder = DIGITAL_WALLET_METHODS.includes(orderForm.payment_method);

  const handleProofUpload = async (file, onUploaded) => {
    if (!file) return;
    setUploadingProof(true);
    onError('');
    try {
      const localUrl = URL.createObjectURL(file);
      setProofPreviewUrl(localUrl);
      const uploaded = await uploadMedia({
        file,
        purpose: 'PAYMENT_PROOF',
        token,
        businessId: business?.id,
      });
      onUploaded(uploaded.key);
      onNotice('Payment screenshot uploaded to secure storage.');
    } catch (err) {
      setProofPreviewUrl('');
      onError(err.message);
    } finally {
      setUploadingProof(false);
    }
  };

  const submitOrder = async (e) => {
    e.preventDefault();
    if (isDigitalOrder) {
      if (!orderForm.payment_account_id) {
        onError('Select a store wallet or bank account before submitting this order.');
        return;
      }
      if (!orderForm.payment_proof_s3_key) {
        onError('Attach a payment screenshot before submitting a digital/wallet order.');
        return;
      }
    }
    setSaving(true);
    onError('');
    try {
      const payload = {
        ...(orderForm.branch_id && !branchRestricted ? { branch_id: orderForm.branch_id } : {}),
        ...(orderForm.customerMode === 'existing'
          ? { customer_id: orderForm.customer_id || null }
          : {
              ...(orderForm.customer_name.trim() ? { customer_name: orderForm.customer_name.trim() } : {}),
              ...(orderForm.customer_email.trim() ? { customer_email: orderForm.customer_email.trim() } : {}),
              ...(orderForm.customer_phone.trim() ? { customer_phone: orderForm.customer_phone.trim() } : {}),
            }),
        items: orderForm.items.map((row) => ({
          product_id: row.product_id,
          quantity: String(row.quantity).trim(),
          ...(row.unit_price !== '' ? { unit_price: String(row.unit_price).trim() } : {}),
        })),
        discount: String(orderForm.discount || '0').trim(),
        payment_method: orderForm.payment_method,
        payment_status: isDigitalOrder ? 'UNPAID' : orderForm.payment_status,
        transaction_status: isDigitalOrder ? 'PENDING' : orderForm.transaction_status,
        ...(isDigitalOrder
          ? {
              payment_account_id: orderForm.payment_account_id,
              payment_proof_s3_key: orderForm.payment_proof_s3_key,
            }
          : {}),
        ...(orderForm.description.trim() ? { description: orderForm.description.trim() } : {}),
      };
      const res = await request('orders', {
        method: 'POST',
        body: payload,
        headers: { 'Idempotency-Key': idempotencyKey },
      });
      setCreateOpen(false);
      setProofPreviewUrl('');
      onNotice(
        isDigitalOrder
          ? `Order ${res.data.reference_no} saved as PENDING awaiting owner/focal person payment verification.`
          : `Order ${res.data.reference_no} saved.`
      );
      await Promise.all([loadOrders(), loadLookups()]);
      onStockChanged?.();
    } catch (err) {
      onError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const openAction = (kind, order) => {
    setActionModal({ kind, order });
    setActionProofUrl(null);
    setProofPreviewUrl('');
    if (kind === 'complete') {
      setActionForm({ payment_method: order.payment_method || 'CASH', payment_status: order.payment_status === 'UNPAID' ? 'PAID' : order.payment_status });
    } else if (kind === 'payment') {
      setActionForm({ payment_method: order.payment_method || 'CASH', payment_status: order.payment_status });
    } else if (kind === 'approve') {
      setActionForm({ note: '' });
      if (order.payment_proof_s3_key && token && business?.id) {
        fetchPresignedView(order.payment_proof_s3_key, { token, businessId: business.id })
          .then((u) => setActionProofUrl(u))
          .catch(() => {});
      }
    } else if (kind === 'reject') {
      setActionForm({ reason: '' });
      if (order.payment_proof_s3_key && token && business?.id) {
        fetchPresignedView(order.payment_proof_s3_key, { token, businessId: business.id })
          .then((u) => setActionProofUrl(u))
          .catch(() => {});
      }
    } else if (kind === 'resubmit') {
      setActionForm({
        payment_account_id: order.payment_account_id || activePaymentAccounts[0]?.id || '',
        payment_proof_s3_key: '',
      });
    } else if (kind === 'fulfillment') {
      setActionForm({
        fulfillment_status: order.fulfillment_status || 'PROCESSING',
        fulfillment_tracking_no: order.fulfillment_tracking_no || '',
        fulfillment_note: order.fulfillment_note || '',
      });
    } else {
      setActionForm({ reason: '', payment_status: order.payment_status === 'PAID' ? 'REFUNDED' : order.payment_status });
    }
  };

  const submitAction = async (e) => {
    e.preventDefault();
    if (!actionModal) return;
    if (actionModal.kind === 'resubmit' && (!actionForm.payment_account_id || !actionForm.payment_proof_s3_key)) {
      onError('Select a wallet account and upload a payment screenshot.');
      return;
    }
    setSaving(true);
    onError('');
    try {
      const { kind, order } = actionModal;
      const endpointMap = {
        complete: 'complete',
        payment: 'payment',
        cancel: 'cancel',
        approve: 'approve-payment',
        reject: 'reject-payment',
        resubmit: 'resubmit-payment',
        fulfillment: 'fulfillment',
      };
      const endpoint = endpointMap[kind];
      let body = {};
      if (kind === 'cancel') {
        body = { reason: actionForm.reason.trim(), payment_status: actionForm.payment_status };
      } else if (kind === 'approve') {
        body = actionForm.note?.trim() ? { note: actionForm.note.trim() } : {};
      } else if (kind === 'reject') {
        body = { reason: actionForm.reason.trim() };
      } else if (kind === 'resubmit') {
        body = {
          payment_account_id: actionForm.payment_account_id,
          payment_proof_s3_key: actionForm.payment_proof_s3_key,
        };
      } else if (kind === 'fulfillment') {
        body = {
          fulfillment_status: actionForm.fulfillment_status,
          fulfillment_tracking_no: actionForm.fulfillment_tracking_no?.trim() || null,
          fulfillment_note: actionForm.fulfillment_note?.trim() || null,
        };
      } else {
        body = { payment_method: actionForm.payment_method, payment_status: actionForm.payment_status };
      }
      const res = await request(`orders/${order.id}/${endpoint}`, { method: 'POST', body });
      setActionModal(null);
      if (detailOrder?.id === order.id) setDetailOrder(res.data);
      const noticeMap = {
        complete: `Order ${order.reference_no} marked completed.`,
        payment: `Payment updated for ${order.reference_no}.`,
        cancel: `Order ${order.reference_no} cancelled and stock restored.`,
        approve: `Payment verified and order ${order.reference_no} marked COMPLETED.`,
        reject: `Payment rejected for ${order.reference_no}; order remains PENDING.`,
        resubmit: `Updated payment screenshot submitted for ${order.reference_no}.`,
        fulfillment: `Fulfillment updated for ${order.reference_no}.`,
      };
      onNotice(noticeMap[kind]);
      await Promise.all([loadOrders(), ...(kind === 'cancel' ? [loadLookups()] : [])]);
      if (kind === 'cancel') onStockChanged?.();
    } catch (err) {
      onError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const canCancelOrder = (order) => {
    if (order.transaction_status === 'CANCELLED') return false;
    if (order.transaction_status === 'COMPLETED') return canCancelCompleted;
    return canCreate;
  };

  return (
    <section>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="mb-1 text-xs font-bold uppercase tracking-[.18em] text-saffron">Operations · Phase 03</p>
          <h1 className="text-3xl font-extrabold">Orders</h1>
          <p className="mt-1 text-sm text-neutral-500">
            Create customer sales with item price &amp; cost snapshots, payment states, and explicit actions.
          </p>
        </div>
        {canCreate && (
          <button type="button" className="btn" onClick={openCreateModal}>
            ＋ New order
          </button>
        )}
      </div>

      <div className="panel overflow-hidden">
        <div className="space-y-3 border-b border-neutral-800 p-4">
          <div className="flex flex-wrap items-center gap-2">
            {[['', 'All'], ...SALE_STATUSES.map((s) => [s, formatLabel(s)])].map(([val, label]) => (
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
              placeholder="Search ref #, customer, note…"
            />
            <select
              className="field"
              value={paymentFilter}
              onChange={(e) => { setPaymentFilter(e.target.value); setOffset(0); }}
            >
              <option value="">All payments</option>
              {SALE_PAYMENT_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
            <select
              className="field"
              value={approvalFilter}
              onChange={(e) => { setApprovalFilter(e.target.value); setOffset(0); }}
            >
              <option value="">All verifications</option>
              {PAYMENT_APPROVAL_STATUSES.map((s) => <option key={s} value={s}>{formatLabel(s)}</option>)}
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
              {(search || statusFilter || paymentFilter || approvalFilter || branchFilter || fromDate || toDate) && (
                <button
                  type="button"
                  className="btn-secondary shrink-0 px-3 text-xs"
                  onClick={() => {
                    setSearch(''); setStatusFilter(''); setPaymentFilter(''); setApprovalFilter('');
                    setBranchFilter(''); setFromDate(''); setToDate(''); setOffset(0);
                  }}
                >
                  Clear
                </button>
              )}
            </div>
          </div>
        </div>

        {loading ? (
          <div className="p-12 text-center text-sm text-neutral-500">Loading orders…</div>
        ) : orders.length === 0 ? (
          <div className="p-12 text-center">
            <p className="font-semibold">No orders match these filters</p>
            <p className="mt-1 text-sm text-neutral-500">
              {canCreate ? 'Create your first sale order to see snapshots and status actions here.' : 'No orders recorded yet.'}
            </p>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Reference</th>
                  <th>Customer</th>
                  <th>Branch</th>
                  <th>Items</th>
                  <th>Total</th>
                  <th>Payment</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((order) => (
                  <tr key={order.id}>
                    <td>
                      <button
                        type="button"
                        onClick={() => setDetailOrder(order)}
                        className="font-bold text-white hover:text-saffron"
                      >
                        {order.reference_no}
                      </button>
                      <div className="text-xs text-neutral-500">{formatDateTime(order.occurred_at)}</div>
                    </td>
                    <td>
                      <div className="font-medium text-neutral-200">{order.customer_name || 'Walk-in'}</div>
                      {order.customer_phone && <div className="text-xs text-neutral-500">{order.customer_phone}</div>}
                    </td>
                    <td>{order.branch_name}</td>
                    <td>
                      <span>{order.items?.length || 0} line(s)</span>
                      {order.has_incomplete_cost && (
                        <div className="text-[11px] text-amber-400">Incomplete cost</div>
                      )}
                    </td>
                    <td className="font-bold text-white">{formatMoney(order.amount, currency)}</td>
                    <td>
                      <span className={`inline-block rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${statusBadgeClass(order.payment_status)}`}>
                        {order.payment_status}
                      </span>
                      <div className="mt-1 text-[11px] text-neutral-500">
                        {formatLabel(order.payment_method)}
                        {order.payment_account_label ? ` · ${order.payment_account_label}` : ''}
                      </div>
                    </td>
                    <td>
                      <span className={`inline-block rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${statusBadgeClass(order.transaction_status)}`}>
                        {order.transaction_status}
                      </span>
                      {order.payment_approval_status && order.payment_approval_status !== 'NOT_REQUIRED' && (
                        <div className="mt-1">
                          <span className={`inline-block rounded-full border px-2 py-0.5 text-[10px] font-semibold ${statusBadgeClass(order.payment_approval_status)}`}>
                            {formatLabel(order.payment_approval_status)}
                          </span>
                        </div>
                      )}
                    </td>
                    <td>
                      <div className="flex flex-wrap gap-2">
                        <button type="button" className="text-xs font-semibold text-saffron hover:underline" onClick={() => setDetailOrder(order)}>
                          View
                        </button>
                        {canApprovePayments && order.transaction_status === 'PENDING' && ['PENDING_APPROVAL', 'REJECTED'].includes(order.payment_approval_status) && (
                          <button type="button" className="text-xs font-semibold text-emerald-400 hover:underline" onClick={() => openAction('approve', order)}>
                            Approve
                          </button>
                        )}
                        {canApprovePayments && order.transaction_status === 'PENDING' && order.payment_approval_status === 'PENDING_APPROVAL' && (
                          <button type="button" className="text-xs text-amber-400 hover:underline" onClick={() => openAction('reject', order)}>
                            Reject
                          </button>
                        )}
                        {canCreate && order.transaction_status === 'PENDING' && ['PENDING_APPROVAL', 'REJECTED'].includes(order.payment_approval_status) && (
                          <button type="button" className="text-xs text-neutral-300 hover:underline" onClick={() => openAction('resubmit', order)}>
                            Resubmit
                          </button>
                        )}
                        {canCreate && order.transaction_status === 'PENDING' && order.payment_approval_status === 'NOT_REQUIRED' && !DIGITAL_WALLET_METHODS.includes(order.payment_method) && (
                          <button type="button" className="text-xs text-emerald-400 hover:underline" onClick={() => openAction('complete', order)}>
                            Complete
                          </button>
                        )}
                        {canCreate && order.transaction_status !== 'CANCELLED' && !DIGITAL_WALLET_METHODS.includes(order.payment_method) && (
                          <button type="button" className="text-xs text-neutral-300 hover:underline" onClick={() => openAction('payment', order)}>
                            Payment
                          </button>
                        )}
                        {canCancelOrder(order) && (
                          <button type="button" className="text-xs text-red-400 hover:underline" onClick={() => openAction('cancel', order)}>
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
          <span>Showing {orders.length} order(s) (offset {offset})</span>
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

      {detailOrder && (
        <TransactionDetailModal
          tx={detailOrder}
          currency={currency}
          token={token}
          businessId={business?.id}
          onClose={() => setDetailOrder(null)}
          actions={(
            <>
              {canCreate && detailOrder.transaction_status === 'COMPLETED' && detailOrder.payment_status === 'PAID' && detailOrder.fulfillment_status !== 'DELIVERED' && (
                <button type="button" className="btn-secondary" onClick={() => openAction('fulfillment', detailOrder)}>Update fulfillment</button>
              )}
              {canApprovePayments && detailOrder.transaction_status === 'PENDING' && ['PENDING_APPROVAL', 'REJECTED'].includes(detailOrder.payment_approval_status) && (
                <button type="button" className="btn" onClick={() => openAction('approve', detailOrder)}>Approve payment</button>
              )}
              {canApprovePayments && detailOrder.transaction_status === 'PENDING' && detailOrder.payment_approval_status === 'PENDING_APPROVAL' && (
                <button type="button" className="btn-secondary border-amber-900/70 text-amber-300" onClick={() => openAction('reject', detailOrder)}>Reject proof</button>
              )}
              {canCreate && detailOrder.transaction_status === 'PENDING' && ['PENDING_APPROVAL', 'REJECTED'].includes(detailOrder.payment_approval_status) && (
                <button type="button" className="btn-secondary" onClick={() => openAction('resubmit', detailOrder)}>Resubmit proof</button>
              )}
              {canCreate && detailOrder.transaction_status === 'PENDING' && detailOrder.payment_approval_status === 'NOT_REQUIRED' && !DIGITAL_WALLET_METHODS.includes(detailOrder.payment_method) && (
                <button type="button" className="btn" onClick={() => openAction('complete', detailOrder)}>Complete order</button>
              )}
              {canCreate && detailOrder.transaction_status !== 'CANCELLED' && !DIGITAL_WALLET_METHODS.includes(detailOrder.payment_method) && (
                <button type="button" className="btn-secondary" onClick={() => openAction('payment', detailOrder)}>Update payment</button>
              )}
              {canCancelOrder(detailOrder) && (
                <button type="button" className="btn-secondary border-red-900/70 text-red-300 hover:border-red-700" onClick={() => openAction('cancel', detailOrder)}>Cancel order</button>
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
          <section className="panel max-h-[92vh] w-full max-w-3xl overflow-y-auto p-5 sm:p-7">
            <div className="mb-5 flex items-center justify-between">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[.18em] text-saffron">New sale</p>
                <h2 className="text-xl font-bold">Create order</h2>
              </div>
              <button type="button" onClick={() => setCreateOpen(false)} className="rounded-lg px-3 py-1 text-xl text-neutral-400 hover:bg-neutral-800">×</button>
            </div>

            {products.length === 0 ? (
              <p className="rounded-xl border border-amber-900/60 bg-[#251a0b] p-4 text-sm text-saffron">
                Add at least one active product in the Products section before creating an order.
              </p>
            ) : (
              <form onSubmit={submitOrder} className="space-y-5">
                <div className="grid gap-4 sm:grid-cols-2">
                  {!branchRestricted && (
                    <label>
                      <span className="field-label">Branch</span>
                      <select
                        className="field"
                        value={orderForm.branch_id}
                        onChange={(e) => setOrderForm({ ...orderForm, branch_id: e.target.value })}
                      >
                        {branches.map((b) => <option key={b.id} value={b.id}>{b.name} ({b.branch_code})</option>)}
                      </select>
                    </label>
                  )}
                  <label>
                    <span className="field-label">Order status</span>
                    <select
                      className="field"
                      disabled={isDigitalOrder}
                      value={isDigitalOrder ? 'PENDING' : orderForm.transaction_status}
                      onChange={(e) => setOrderForm({ ...orderForm, transaction_status: e.target.value })}
                    >
                      <option value="COMPLETED">COMPLETED</option>
                      <option value="PENDING">PENDING</option>
                    </select>
                  </label>
                </div>

                <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-4">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-neutral-400">Customer snapshot</span>
                    <div className="flex gap-2">
                      {[['walkin', 'Walk-in'], ['existing', 'Saved customer']].map(([mode, lbl]) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => setOrderForm({ ...orderForm, customerMode: mode, customer_id: '', customer_name: '', customer_email: '', customer_phone: '' })}
                          className={`rounded-lg border px-3 py-1 text-xs font-semibold ${
                            orderForm.customerMode === mode ? 'border-saffron bg-[#251a0b] text-saffron' : 'border-neutral-800 text-neutral-400'
                          }`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                  </div>
                  {orderForm.customerMode === 'existing' ? (
                    <select
                      className="field"
                      value={orderForm.customer_id}
                      onChange={(e) => setOrderForm({ ...orderForm, customer_id: e.target.value })}
                    >
                      <option value="">Select customer…</option>
                      {customers.map((c) => (
                        <option key={c.id} value={c.id}>{c.display_name}{c.phone ? ` · ${c.phone}` : ''}</option>
                      ))}
                    </select>
                  ) : (
                    <div className="grid gap-3 sm:grid-cols-3">
                      <input
                        className="field"
                        placeholder="Walk-in name (optional)"
                        value={orderForm.customer_name}
                        onChange={(e) => setOrderForm({ ...orderForm, customer_name: e.target.value })}
                      />
                      <input
                        type="email"
                        className="field"
                        placeholder="Email (optional)"
                        value={orderForm.customer_email}
                        onChange={(e) => setOrderForm({ ...orderForm, customer_email: e.target.value })}
                      />
                      <input
                        className="field"
                        placeholder="Phone (optional)"
                        value={orderForm.customer_phone}
                        onChange={(e) => setOrderForm({ ...orderForm, customer_phone: e.target.value })}
                      />
                    </div>
                  )}
                </div>

                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-neutral-400">Order items *</span>
                    <button type="button" className="text-xs font-bold text-saffron hover:underline" onClick={addItemRow}>
                      ＋ Add item
                    </button>
                  </div>

                  {orderForm.items.map((row, idx) => {
                    const p = productById[row.product_id];
                    const unit = p ? unitsMap[p.unit_id] : null;
                    const dp = unit?.decimal_places ?? 3;
                    const step = dp === 0 ? '1' : `0.${'0'.repeat(dp - 1)}1`;
                    const linePreview = (Number(row.quantity || 0) * Number(row.unit_price || 0)) || 0;
                    const oversell = p?.track_inventory && !allowNegativeStock && Number(row.quantity || 0) > Number(p.current_stock || 0);
                    return (
                      <div key={idx} className="rounded-xl border border-neutral-800 bg-neutral-950 p-3">
                        <div className="grid items-end gap-2 sm:grid-cols-[1.8fr_0.8fr_1fr_auto]">
                          <label>
                            <span className="field-label">Product</span>
                            <select
                              required
                              className="field"
                              value={row.product_id}
                              onChange={(e) => selectProduct(idx, e.target.value)}
                            >
                              <option value="">Select product…</option>
                              {products.map((prod) => (
                                <option key={prod.id} value={prod.id}>
                                  {prod.name} ({prod.sku}) — {formatMoney(prod.default_selling_price, currency)} · {prod.track_inventory ? `Stock: ${prod.current_stock}` : 'Untracked'}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label>
                            <span className="field-label">Qty {unit ? `(${unit.code}, ${dp}dp)` : ''}</span>
                            <input
                              required
                              type="number"
                              min={step}
                              step={step}
                              className="field"
                              value={row.quantity}
                              onChange={(e) => updateItem(idx, { quantity: e.target.value })}
                            />
                          </label>
                          <label>
                            <span className="field-label">Unit price</span>
                            <input
                              required
                              type="number"
                              min="0"
                              step="0.01"
                              className="field"
                              value={row.unit_price}
                              onChange={(e) => updateItem(idx, { unit_price: e.target.value })}
                            />
                          </label>
                          <div className="flex items-center justify-between gap-2 pb-2 sm:justify-end">
                            <span className="text-xs font-bold text-neutral-300">{formatMoney(linePreview, currency)}</span>
                            {orderForm.items.length > 1 && (
                              <button
                                type="button"
                                onClick={() => removeItemRow(idx)}
                                className="rounded-lg px-2 py-1 text-sm text-red-400 hover:bg-neutral-800"
                                title="Remove line"
                              >
                                ×
                              </button>
                            )}
                          </div>
                        </div>
                        {p && (
                          <p className={`mt-2 text-xs ${oversell ? 'font-semibold text-red-400' : 'text-neutral-500'}`}>
                            {p.track_inventory
                              ? oversell
                                ? `Insufficient stock: available ${p.current_stock} ${unit?.code || ''}, requested ${row.quantity || 0}.`
                                : `Available stock: ${p.current_stock} ${unit?.code || ''}`
                              : 'Inventory tracking disabled for this product.'}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="grid gap-4 sm:grid-cols-3">
                  <label>
                    <span className="field-label">Payment method</span>
                    <select
                      className="field"
                      value={orderForm.payment_method}
                      onChange={(e) => {
                        const pm = e.target.value;
                        const digital = DIGITAL_WALLET_METHODS.includes(pm);
                        setOrderForm((prev) => ({
                          ...prev,
                          payment_method: pm,
                          transaction_status: digital ? 'PENDING' : prev.transaction_status,
                          payment_status: digital ? 'UNPAID' : pm === 'CREDIT' ? 'UNPAID' : prev.payment_status,
                          payment_account_id: digital ? (prev.payment_account_id || activePaymentAccounts[0]?.id || '') : '',
                          payment_proof_s3_key: digital ? prev.payment_proof_s3_key : '',
                        }));
                      }}
                    >
                      {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{formatLabel(m)}</option>)}
                    </select>
                  </label>
                  <label>
                    <span className="field-label">Payment status</span>
                    <select
                      className="field"
                      disabled={isDigitalOrder}
                      value={isDigitalOrder ? 'UNPAID' : orderForm.payment_status}
                      onChange={(e) => setOrderForm({ ...orderForm, payment_status: e.target.value })}
                    >
                      {['PAID', 'UNPAID', 'PARTIAL'].map((s) => <option key={s} value={s}>{s}</option>)}
                    </select>
                  </label>
                  <label>
                    <span className="field-label">Discount</span>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      className="field"
                      value={orderForm.discount}
                      onChange={(e) => setOrderForm({ ...orderForm, discount: e.target.value })}
                    />
                  </label>
                </div>

                {isDigitalOrder && (
                  <div className="space-y-4 rounded-xl border border-amber-900/60 bg-[#1a1308] p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="text-xs font-bold uppercase tracking-wider text-saffron">
                          Wallet / Digital Payment Verification Required
                        </p>
                        <p className="mt-1 text-xs text-amber-200/80">
                          Order stays <strong>PENDING</strong> and payment stays <strong>UNPAID</strong> until verified by the Owner or a Focal Person.
                        </p>
                      </div>
                    </div>

                    {activePaymentAccounts.length === 0 ? (
                      <p className="rounded-lg border border-red-900/70 bg-red-950/30 p-3 text-xs text-red-300">
                        No active store wallet/bank accounts configured yet. Ask the Owner to add one under Workspace → Wallets & Accounts.
                      </p>
                    ) : (
                      <>
                        <label className="block">
                          <span className="field-label">Select receiving store account *</span>
                          <select
                            required
                            className="field"
                            value={orderForm.payment_account_id}
                            onChange={(e) => setOrderForm({ ...orderForm, payment_account_id: e.target.value })}
                          >
                            <option value="">Choose store wallet or bank account…</option>
                            {activePaymentAccounts.map((acc) => (
                              <option key={acc.id} value={acc.id}>
                                {acc.label} ({formatLabel(acc.provider)} · {acc.account_number})
                              </option>
                            ))}
                          </select>
                        </label>

                        {(() => {
                          const selectedAcc = activePaymentAccounts.find((a) => a.id === orderForm.payment_account_id);
                          if (!selectedAcc) return null;
                          return (
                            <div className="rounded-lg border border-neutral-800 bg-neutral-950 p-3 text-xs text-neutral-300">
                              <div className="font-semibold text-white">
                                {selectedAcc.account_title} · <span className="text-saffron">{selectedAcc.account_number}</span>
                              </div>
                              {selectedAcc.instructions && (
                                <p className="mt-1 text-neutral-400">{selectedAcc.instructions}</p>
                              )}
                            </div>
                          );
                        })()}
                      </>
                    )}

                    <div className="space-y-2">
                      <label className="block">
                        <span className="field-label">Upload payment screenshot * (PNG / JPEG / WebP, max 10 MB)</span>
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          className="block w-full text-xs text-neutral-300 file:mr-3 file:rounded-lg file:border file:border-neutral-700 file:bg-neutral-900 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-saffron hover:file:border-saffron"
                          disabled={uploadingProof}
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) {
                              handleProofUpload(f, (key) => setOrderForm((prev) => ({ ...prev, payment_proof_s3_key: key })));
                            }
                          }}
                        />
                      </label>
                      {uploadingProof && <p className="text-xs text-saffron">Uploading screenshot to S3…</p>}
                      {orderForm.payment_proof_s3_key && (
                        <div className="flex items-center gap-3 rounded-lg border border-emerald-900/70 bg-emerald-950/30 p-2.5 text-xs text-emerald-300">
                          {proofPreviewUrl && (
                            <img src={proofPreviewUrl} alt="Uploaded proof" className="h-12 w-12 rounded object-cover" />
                          )}
                          <div className="min-w-0">
                            <p className="font-semibold">Screenshot attached</p>
                            <p className="truncate font-mono text-[11px] text-emerald-400/80">{orderForm.payment_proof_s3_key}</p>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                <label className="block">
                  <span className="field-label">Order note (optional)</span>
                  <input
                    className="field"
                    maxLength={1000}
                    placeholder="Delivery instructions or counter note"
                    value={orderForm.description}
                    onChange={(e) => setOrderForm({ ...orderForm, description: e.target.value })}
                  />
                </label>

                <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-neutral-800 bg-neutral-950 p-4">
                  <div className="text-sm text-neutral-400">
                    Subtotal: <strong className="text-white">{formatMoney(previewTotals.subtotal, currency)}</strong>
                    {' · '}Discount: <strong className="text-white">{formatMoney(previewTotals.discount, currency)}</strong>
                  </div>
                  <div className="text-lg font-extrabold text-saffron">
                    Total: {formatMoney(previewTotals.total, currency)}
                  </div>
                </div>

                <div className="flex justify-end gap-2">
                  <button type="button" className="btn-secondary" onClick={() => setCreateOpen(false)}>Cancel</button>
                  <button className="btn" disabled={saving || uploadingProof || (isDigitalOrder && !orderForm.payment_proof_s3_key)}>
                    {saving ? 'Saving order…' : isDigitalOrder ? 'Submit pending order' : 'Create order'}
                  </button>
                </div>
              </form>
            )}
          </section>
        </div>
      )}

      {actionModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          onMouseDown={(e) => { if (e.target === e.currentTarget) setActionModal(null); }}
        >
          <section className="panel max-h-[90vh] w-full max-w-md overflow-y-auto p-6">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-bold">
                {actionModal.kind === 'complete' ? 'Complete order'
                  : actionModal.kind === 'payment' ? 'Update payment'
                    : actionModal.kind === 'approve' ? 'Approve wallet payment'
                      : actionModal.kind === 'reject' ? 'Reject payment proof'
                        : actionModal.kind === 'resubmit' ? 'Resubmit payment screenshot'
                          : actionModal.kind === 'fulfillment' ? 'Update fulfillment'
                            : 'Cancel order'}
              </h2>
              <button type="button" onClick={() => setActionModal(null)} className="rounded-lg px-2 py-1 text-xl text-neutral-400 hover:bg-neutral-800">×</button>
            </div>
            <p className="mb-4 text-xs text-neutral-400">
              Reference: {actionModal.order.reference_no} · Amount: <strong className="text-saffron">{formatMoney(actionModal.order.amount, currency)}</strong>
            </p>
            <form onSubmit={submitAction} className="space-y-4">
              {actionModal.kind === 'approve' || actionModal.kind === 'reject' ? (
                <>
                  <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-3 text-xs text-neutral-300">
                    <div>
                      Target wallet: <strong className="text-white">{actionModal.order.payment_account_label || actionModal.order.payment_account_id}</strong>
                    </div>
                    {actionProofUrl ? (
                      <a href={actionProofUrl} target="_blank" rel="noreferrer" className="mt-3 block text-center">
                        <img src={actionProofUrl} alt="Payment proof" className="mx-auto max-h-56 rounded-lg border border-neutral-800 object-contain" />
                        <span className="mt-1 inline-block text-[11px] text-saffron underline">Open full screenshot</span>
                      </a>
                    ) : (
                      <p className="mt-2 text-neutral-500">Loading payment screenshot…</p>
                    )}
                  </div>
                  {actionModal.kind === 'approve' ? (
                    <label className="block">
                      <span className="field-label">Verification note (optional)</span>
                      <input
                        className="field"
                        maxLength={240}
                        placeholder="e.g. Received in JazzCash #112"
                        value={actionForm.note || ''}
                        onChange={(e) => setActionForm({ ...actionForm, note: e.target.value })}
                      />
                    </label>
                  ) : (
                    <label className="block">
                      <span className="field-label">Rejection reason *</span>
                      <textarea
                        required
                        minLength={2}
                        maxLength={240}
                        rows={3}
                        className="field"
                        placeholder="e.g. Screenshot amount mismatched or unclear"
                        value={actionForm.reason || ''}
                        onChange={(e) => setActionForm({ ...actionForm, reason: e.target.value })}
                      />
                    </label>
                  )}
                </>
              ) : actionModal.kind === 'resubmit' ? (
                <>
                  <label className="block">
                    <span className="field-label">Store wallet / bank account *</span>
                    <select
                      required
                      className="field"
                      value={actionForm.payment_account_id || ''}
                      onChange={(e) => setActionForm({ ...actionForm, payment_account_id: e.target.value })}
                    >
                      <option value="">Choose store account…</option>
                      {activePaymentAccounts.map((acc) => (
                        <option key={acc.id} value={acc.id}>
                          {acc.label} ({formatLabel(acc.provider)} · {acc.account_number})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block">
                    <span className="field-label">New payment screenshot *</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="block w-full text-xs text-neutral-300 file:mr-3 file:rounded-lg file:border file:border-neutral-700 file:bg-neutral-900 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-saffron"
                      disabled={uploadingProof}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) {
                          handleProofUpload(f, (key) => setActionForm((prev) => ({ ...prev, payment_proof_s3_key: key })));
                        }
                      }}
                    />
                  </label>
                  {proofPreviewUrl && (
                    <img src={proofPreviewUrl} alt="New proof preview" className="mx-auto max-h-40 rounded-lg border border-neutral-800 object-contain" />
                  )}
                </>
              ) : actionModal.kind === 'fulfillment' ? (
                <>
                  <label className="block">
                    <span className="field-label">Fulfillment status *</span>
                    <select required className="field" value={actionForm.fulfillment_status || 'PROCESSING'} onChange={(e) => setActionForm({ ...actionForm, fulfillment_status: e.target.value })}>
                      {['PROCESSING', 'SHIPPED', 'DELIVERED'].map((s) => <option key={s} value={s}>{s}</option>)}
                    </select>
                  </label>
                  <label className="block">
                    <span className="field-label">Tracking number</span>
                    <input className="field" maxLength={100} value={actionForm.fulfillment_tracking_no || ''} onChange={(e) => setActionForm({ ...actionForm, fulfillment_tracking_no: e.target.value })} placeholder="Courier / tracking reference" />
                  </label>
                  <label className="block">
                    <span className="field-label">Fulfillment note</span>
                    <textarea className="field" maxLength={240} rows={2} value={actionForm.fulfillment_note || ''} onChange={(e) => setActionForm({ ...actionForm, fulfillment_note: e.target.value })} placeholder="Optional delivery update" />
                  </label>
                </>
              ) : actionModal.kind === 'cancel' ? (
                <>
                  <p className="rounded-xl border border-neutral-800 bg-neutral-950 p-3 text-xs text-neutral-400">
                    Cancelling this order will restore tracked item quantities back to product stock once.
                  </p>
                  <label className="block">
                    <span className="field-label">Cancellation reason *</span>
                    <textarea
                      required
                      minLength={2}
                      maxLength={240}
                      rows={3}
                      className="field"
                      placeholder="Why is this order being cancelled?"
                      value={actionForm.reason || ''}
                      onChange={(e) => setActionForm({ ...actionForm, reason: e.target.value })}
                    />
                  </label>
                  <label className="block">
                    <span className="field-label">Payment status after cancel</span>
                    <select
                      className="field"
                      value={actionForm.payment_status || 'UNPAID'}
                      onChange={(e) => setActionForm({ ...actionForm, payment_status: e.target.value })}
                    >
                      {SALE_PAYMENT_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                    </select>
                  </label>
                </>
              ) : (
                <>
                  <label className="block">
                    <span className="field-label">Payment status</span>
                    <select
                      className="field"
                      value={actionForm.payment_status || 'PAID'}
                      onChange={(e) => setActionForm({ ...actionForm, payment_status: e.target.value })}
                    >
                      {(actionModal.kind === 'complete' ? ['PAID', 'UNPAID', 'PARTIAL'] : SALE_PAYMENT_STATUSES).map((s) => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </select>
                  </label>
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
                </>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" className="btn-secondary" onClick={() => setActionModal(null)}>Close</button>
                <button className="btn" disabled={saving || uploadingProof}>{saving ? 'Updating…' : 'Confirm'}</button>
              </div>
            </form>
          </section>
        </div>
      )}
    </section>
  );
}
