import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from './api';

const date = (value) => value ? new Date(value).toLocaleString() : '';
const title = (value) => String(value || '').replaceAll('_', ' ').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());

function isHumanRequest(message) {
  const text = String(message || '').toLowerCase();
  return [
    /\b(?:real person|human(?: agent| support)?|live agent|support agent|representative|customer service)\b/,
    /\b(?:talk|speak|chat)\s+(?:to|with)\s+(?:a|an|the)?\s*(?:real person|person|human|agent|representative|someone)\b/,
    /\b(?:connect|transfer|put)\s+me\s+(?:to|through|with)\s+(?:a|an|the)?\s*(?:real person|person|human|agent|representative|someone)\b/,
    /\b(?:need|want|prefer|request)\s+(?:to\s+)?(?:talk|speak|chat)\s+(?:to|with)\s+(?:a|an|the)?\s*(?:real person|person|human|agent|representative|someone)\b/,
    /\b(?:i wanna|i want|i would like|i'd like|let me)\s+(?:to\s+)?(?:talk|speak|chat)\s+(?:to|with)\s+(?:a|an|the)?\s*(?:real person|person|human|agent|representative|someone)\b/,
    /\b(?:human|real person|live agent|representative)\s+(?:please|now)\b/,
  ].some((pattern) => pattern.test(text));
}

export default function CustomerSupportPanel({ store, token, orders = [], onBack }) {
  const [conversations, setConversations] = useState([]);
  const [conversation, setConversation] = useState(null);
  const [messages, setMessages] = useState([]);
  const [mode, setMode] = useState('POLICY');
  const [orderId, setOrderId] = useState('');
  const [draft, setDraft] = useState('');
  const [assessment, setAssessment] = useState(null);
  const [humanIntentDetected, setHumanIntentDetected] = useState(false);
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
    const rows = result.data || [];
    setMessages(rows);
    return rows;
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
      const rows = await loadMessages(item.id);
      setConversation(item);
      setHumanIntentDetected(rows.some((message) => message.sender_type === 'CUSTOMER' && isHumanRequest(message.body)));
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
    const initialMessage = draft.trim();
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
          message: initialMessage,
        },
      });
      const item = result.data.conversation;
      setConversation(item);
      setDraft('');
      setAssessment(result.data.assessment || null);
      setHumanIntentDetected(isHumanRequest(initialMessage));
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
    const submittedMessage = draft.trim();
    setBusy(true);
    setError('');
    try {
      const result = await api('customer-support/conversations/' + conversation.id + '/messages', {
        method: 'POST',
        token,
        body: { message: submittedMessage },
      });
      setDraft('');
      if (isHumanRequest(submittedMessage)) setHumanIntentDetected(true);
      if (result.data?.assessment) {
        setAssessment(result.data.assessment);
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
    if (conversation && conversation.status !== 'AI_HANDLED') return;
    if (!conversation && !store?.id) return;
    setBusy(true);
    setError('');
    try {
      let target = conversation;
      if (!target) {
        const created = await api('customer-support/conversations', {
          method: 'POST',
          token,
          body: {
            business_id: store.id,
            mode,
            order_id: orderId || undefined,
            message: 'I would like to speak with a member of the store team.',
          },
        });
        target = created.data.conversation;
        if (!target?.id) throw new Error('The support conversation could not be created.');
        setConversation(target);
        setAssessment(created.data.assessment || null);
        await loadMessages(target.id);
      }

      const result = await api('customer-support/conversations/' + target.id + '/request-human', {
        method: 'POST',
        token,
        body: {},
      });
      setConversation((old) => ({ ...(old || target), ...result.data }));
      setHumanIntentDetected(true);
      await loadConversations();
      await loadMessages(target.id);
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
    setHumanIntentDetected(false);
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
            <div className="mb-5 rounded-xl border border-amber-900/50 bg-amber-950/15 p-4">
              <p className="text-sm font-bold text-amber-100">Prefer a person?</p>
              <p className="mt-1 text-xs leading-5 text-neutral-400">Send a request directly to the store team whenever you need a person.</p>
              <button type="button" onClick={requestHuman} disabled={busy} className="btn-secondary mt-3 w-full border-amber-800 text-amber-100 hover:bg-amber-950/40">
                Talk to a person →
              </button>
            </div>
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
            {humanIntentDetected && conversation.status === 'AI_HANDLED' && (
              <div role="status" className="mx-4 mb-3 rounded-xl border border-amber-900/60 bg-amber-950/20 p-4">
                <p className="text-sm font-semibold text-amber-100">Would you prefer to speak with a person?</p>
                <p className="mt-1 text-xs leading-5 text-neutral-400">I noticed your message. Use the “Talk to a person” option beside the conversation to notify the store team.</p>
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
            {conversation.status === 'AI_HANDLED' && (
              <div className="mb-5 rounded-xl border border-amber-900/50 bg-amber-950/15 p-4">
                <p className="text-sm font-bold text-amber-100">Talk to a person</p>
                <p className="mt-1 text-xs leading-5 text-neutral-400">
                  {humanIntentDetected || assessment?.human_option
                    ? 'You can ask the store team to take over this conversation.'
                    : 'A store team member can help when you need assistance beyond the bot.'}
                </p>
                <button type="button" onClick={requestHuman} disabled={busy} className="btn-secondary mt-3 w-full border-amber-800 text-amber-100 hover:bg-amber-950/40">
                  {busy ? 'Sending request…' : 'Request a person →'}
                </button>
              </div>
            )}
            {['WAITING_HUMAN', 'IN_PROGRESS'].includes(conversation.status) && (
              <div className="mb-5 rounded-xl border border-emerald-900/50 bg-emerald-950/20 p-4">
                <p className="text-sm font-semibold text-emerald-200">Human support requested</p>
                <p className="mt-1 text-xs leading-5 text-neutral-400">The store team has been notified and can reply in this conversation.</p>
              </div>
            )}
            <h3 className="font-bold">Assessment</h3>
            <p className="mt-1 text-xs text-neutral-500">You decide when to involve the store team. The assistant’s recommendation is shown separately.</p>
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
