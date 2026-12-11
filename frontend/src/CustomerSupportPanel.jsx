import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from './api';

const date = (value) => value ? new Date(value).toLocaleString() : '';
const title = (value) => String(value || '').replaceAll('_', ' ').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());

export default function CustomerSupportPanel({ store, token, orders = [], onBack }) {
  const [conversations, setConversations] = useState([]);
  const [conversation, setConversation] = useState(null);
  const [messages, setMessages] = useState([]);
  const [mode, setMode] = useState('POLICY');
  const [orderId, setOrderId] = useState('');
  const [draft, setDraft] = useState('');
  const [assessment, setAssessment] = useState(null);
  const [humanOption, setHumanOption] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const storeOrders = useMemo(
    () => (orders || []).filter((order) => order.business_id === store?.id),
    [orders, store?.id]
  );

  const loadConversations = useCallback(async () => {
    const result = await api('customer-support/conversations', { token });
    const rows = (result.data || []).filter((item) => item.business_id === store?.id);
    setConversations(rows);
    return rows;
  }, [token, store?.id]);

  const loadMessages = useCallback(async (id) => {
    const result = await api('customer-support/conversations/' + id + '/messages', { token });
    setMessages(result.data || []);
  }, [token]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    loadConversations()
      .catch((e) => { if (active) setError(e.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [loadConversations]);

  useEffect(() => {
    if (!conversation?.id) return undefined;
    const timer = window.setInterval(() => {
      loadMessages(conversation.id).catch(() => {});
    }, 7000);
    return () => window.clearInterval(timer);
  }, [conversation?.id, loadMessages]);

  const openConversation = async (item) => {
    setBusy(true);
    setError('');
    try {
      await loadMessages(item.id);
      setConversation(item);
      setHumanOption(Boolean(item.escalation_recommended));
      setAssessment({
        resolution_score: Number(item.resolution_score) || 0,
        escalation_score: Number(item.escalation_score) || 0,
        human_option: Boolean(item.escalation_recommended),
      });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const startConversation = async (event) => {
    event.preventDefault();
    if (!draft.trim()) return;
    setBusy(true);
    setError('');
    try {
      const result = await api('customer-support/conversations', {
        method: 'POST',
        token,
        body: {
          business_id: store.id,
          mode,
          order_id: orderId || undefined,
          message: draft.trim(),
        },
      });
      const item = result.data.conversation;
      setConversation(item);
      setDraft('');
      setAssessment(result.data.assessment || null);
      setHumanOption(Boolean(result.data.assessment?.human_option));
      setMessages([...(result.data.answer ? [result.data.answer] : [])]);
      await loadMessages(item.id);
      await loadConversations();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const sendMessage = async (event) => {
    event.preventDefault();
    if (!conversation || !draft.trim()) return;
    setBusy(true);
    setError('');
    try {
      const result = await api('customer-support/conversations/' + conversation.id + '/messages', {
        method: 'POST',
        token,
        body: { message: draft.trim() },
      });
      setDraft('');
      if (result.data?.assessment) {
        setAssessment(result.data.assessment);
        setHumanOption(Boolean(result.data.assessment.human_option));
      }
      if (result.data?.conversation) setConversation(result.data.conversation);
      await loadMessages(conversation.id);
      await loadConversations();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const requestHuman = async () => {
    if (!conversation) return;
    setBusy(true);
    setError('');
    try {
      const result = await api('customer-support/conversations/' + conversation.id + '/request-human', {
        method: 'POST',
        token,
        body: {},
      });
      setConversation((old) => ({ ...old, ...result.data }));
      setHumanOption(false);
      await loadConversations();
      await loadMessages(conversation.id);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const goBackToList = () => {
    setConversation(null);
    setMessages([]);
    setAssessment(null);
    setHumanOption(false);
    loadConversations().catch(() => {});
  };

  return (
    <section className="space-y-5 fade-in">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <button type="button" onClick={onBack} className="text-xs font-semibold text-saffron hover:underline">← Back to store</button>
          <p className="mt-3 text-xs font-bold uppercase tracking-[.18em] text-saffron">Private store support</p>
          <h1 className="mt-1 text-3xl font-extrabold">{store?.display_name || 'Customer support'}</h1>
          <p className="mt-1 text-sm text-neutral-500">Ask about this organization’s uploaded policy. The assistant will not invent rules.</p>
        </div>
        {conversation && <button type="button" className="btn-secondary" onClick={goBackToList}>All conversations</button>}
      </div>

      {error && <div role="alert" className="rounded-xl border border-red-900 bg-red-950/40 p-3 text-sm text-red-300">{error}<button type="button" className="float-right" onClick={() => setError('')}>×</button></div>}

      {!conversation ? (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
          <section className="panel p-5 sm:p-6">
            <div className="flex items-center justify-between gap-3">
              <div><h2 className="text-lg font-bold">Ask a question</h2><p className="mt-1 text-xs text-neutral-500">The response is based on the selected knowledge source.</p></div>
              <span className="rounded-full border border-emerald-900 bg-emerald-950/30 px-3 py-1 text-[10px] font-bold text-emerald-300">Bot enabled</span>
            </div>
            <form onSubmit={startConversation} className="mt-5 space-y-4">
              <label className="block">
                <span className="field-label">Knowledge source</span>
                <select className="field" value={mode} onChange={(e) => setMode(e.target.value)}>
                  <option value="POLICY">This store’s policy</option>
                  <option value="GENERAL">Karobar platform help</option>
                </select>
              </label>
              {storeOrders.length > 0 && (
                <label className="block">
                  <span className="field-label">Related order (optional)</span>
                  <select className="field" value={orderId} onChange={(e) => setOrderId(e.target.value)}>
                    <option value="">No order selected</option>
                    {storeOrders.map((order) => <option key={order.id} value={order.id}>{order.reference_no} · {title(order.fulfillment_status || order.transaction_status)}</option>)}
                  </select>
                </label>
              )}
              <label className="block">
                <span className="field-label">Your question</span>
                <textarea className="field min-h-32 resize-y" value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={4000} required placeholder={mode === 'POLICY' ? 'Ask about this store’s returns, delivery, warranty, cancellations, or other written policy…' : 'Ask how to use Karobar…'} />
              </label>
              <button className="btn" type="submit" disabled={busy || !draft.trim()}>{busy ? 'Checking…' : 'Ask support assistant →'}</button>
            </form>
          </section>
          <aside className="panel p-5">
            <h2 className="font-bold">Your previous conversations</h2>
            <p className="mt-1 text-xs text-neutral-500">Only conversations with this organization appear here.</p>
            {loading ? <p className="py-8 text-center text-sm text-neutral-500">Loading…</p> : conversations.length === 0 ? (
              <p className="py-8 text-center text-sm text-neutral-500">No support conversations yet.</p>
            ) : (
              <div className="mt-4 space-y-2">
                {conversations.map((item) => (
                  <button type="button" key={item.id} disabled={busy} onClick={() => openConversation(item)} className="w-full rounded-xl border border-neutral-800 bg-neutral-950 p-3 text-left transition hover:border-saffron/50">
                    <div className="flex items-center justify-between gap-2"><span className="text-xs font-bold text-white">{title(item.status)}</span><span className="text-[10px] text-neutral-500">{date(item.updated_at)}</span></div>
                    <p className="mt-2 line-clamp-2 text-sm text-neutral-300">{item.subject}</p>
                    <p className="mt-1 truncate text-xs text-neutral-500">{item.last_message || 'Open conversation'}</p>
                  </button>
                ))}
              </div>
            )}
          </aside>
        </div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
          <section className="panel flex min-h-[560px] flex-col overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-800 p-4">
              <div><h2 className="font-bold">{store?.display_name}</h2><p className="mt-1 text-xs text-neutral-500">{title(conversation.status)} · {title(conversation.support_mode || mode)}</p></div>
              {conversation.status === 'WAITING_HUMAN' || conversation.status === 'IN_PROGRESS'
                ? <span className="rounded-full border border-amber-900 bg-amber-950/30 px-3 py-1 text-[10px] font-bold text-amber-200">Human support requested</span>
                : <span className="rounded-full border border-neutral-700 bg-neutral-900 px-3 py-1 text-[10px] text-neutral-400">AI support</span>}
            </div>
            <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
              {messages.map((message) => {
                const mine = message.sender_type === 'CUSTOMER';
                const ai = message.sender_type === 'AI';
                return (
                  <div key={message.id} className={mine ? 'flex justify-end' : 'flex justify-start'}>
                    <div className={(mine ? 'max-w-[88%] rounded-2xl rounded-br-sm border border-saffron/30 bg-[#251a0b]' : 'max-w-[88%] rounded-2xl rounded-bl-sm border border-neutral-800 bg-neutral-950') + ' p-4'}>
                      <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-neutral-500">{mine ? 'You' : ai ? 'Store policy assistant' : 'Store team'}</p>
                      <p className="whitespace-pre-wrap text-sm leading-6 text-neutral-200">{message.body}</p>
                      {ai && Number(message.metadata?.resolution_score) > 0 && (
                        <p className="mt-3 border-t border-neutral-800 pt-2 text-[10px] text-neutral-500">Retrieved policy match: {Math.round(Number(message.metadata.resolution_score) * 100)}%</p>
                      )}
                      <p className="mt-2 text-right text-[10px] text-neutral-600">{date(message.created_at)}</p>
                    </div>
                  </div>
                );
              })}
            </div>
            {humanOption && conversation.status === 'AI_HANDLED' && (
              <div className="mx-4 mb-3 rounded-xl border border-amber-900/60 bg-amber-950/20 p-4">
                <p className="text-sm font-semibold text-amber-100">This issue may need the store team.</p>
                <p className="mt-1 text-xs leading-5 text-neutral-400">The assistant identified a serious issue using your message and the verified order record. Did the answer resolve it? Request a person only if you still need help.</p>
                <button type="button" onClick={requestHuman} disabled={busy} className="btn-secondary mt-3 border-amber-800 text-amber-100 hover:bg-amber-950/40">I still need help — request a person</button>
              </div>
            )}
            {conversation.status === 'WAITING_HUMAN' && (
              <p className="mx-4 mb-3 rounded-xl border border-emerald-900/50 bg-emerald-950/20 p-3 text-xs text-emerald-200">Your request has been sent to {store?.display_name}. A team member will reply here.</p>
            )}
            <form onSubmit={sendMessage} className="flex gap-2 border-t border-neutral-800 p-3 sm:p-4">
              <textarea className="field min-h-12 flex-1 resize-y" rows="2" value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={4000} placeholder={conversation.status === 'WAITING_HUMAN' || conversation.status === 'IN_PROGRESS' ? 'Reply to the store team…' : 'Ask a follow-up…'} />
              <button type="submit" disabled={busy || !draft.trim()} className="btn self-end">{busy ? 'Sending…' : 'Send'}</button>
            </form>
          </section>
          <aside className="panel h-fit p-5">
            <h3 className="font-bold">Assessment</h3>
            <p className="mt-1 text-xs text-neutral-500">A human alert is never created unless the issue qualifies and you accept the handoff.</p>
            <div className="mt-4 rounded-xl bg-neutral-950 p-3">
              <p className="text-[10px] uppercase tracking-wider text-neutral-500">Policy match score</p>
              <p className="mt-1 text-2xl font-extrabold text-saffron">{Math.round(Number(assessment?.resolution_score || conversation.resolution_score || 0) * 100)}%</p>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-neutral-800"><div className="h-full rounded-full bg-saffron" style={{ width: (Math.max(0, Math.min(1, Number(assessment?.resolution_score || conversation.resolution_score || 0))) * 100) + '%' }} /></div>
            </div>
            {conversation.order_id && <p className="mt-3 text-xs text-neutral-500">Linked to a verified order in your account.</p>}
            <p className="mt-3 text-xs leading-5 text-neutral-500">Store-specific questions use only the policy document provided by this organization. If the document does not state a rule, the assistant will say so instead of making one up.</p>
          </aside>
        </div>
      )}
    </section>
  );
}
