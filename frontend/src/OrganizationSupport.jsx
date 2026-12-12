import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from './api';

const date = (value) => value ? new Date(value).toLocaleString() : '';
const label = (value) => String(value || '').replaceAll('_', ' ').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());

export default function OrganizationSupport({ token, businessId, business, role, request, onError, onNotice }) {
  const [tab, setTab] = useState('inbox');
  const [settings, setSettings] = useState({
    bot_enabled: false, policy_source_type: 'NONE', policy_text: '',
    policy_document_name: null, updated_at: null,
  });
  const [conversations, setConversations] = useState([]);
  const [selected, setSelected] = useState(null);
  const [messages, setMessages] = useState([]);
  const [draftPolicy, setDraftPolicy] = useState('');
  const [filter, setFilter] = useState('WAITING_HUMAN');
  const [reply, setReply] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [connected, setConnected] = useState(false);
  const [uploading, setUploading] = useState(false);

  const canManagePolicy = ['OWNER', 'MANAGER'].includes(role);
  const hasSavedPolicy = ['TEXT', 'PDF'].includes(settings.policy_source_type)
    && Boolean(String(settings.policy_text || '').trim());
  const openTickets = useMemo(
    () => conversations.filter((item) => item.status === 'WAITING_HUMAN').length,
    [conversations]
  );

  const loadSettings = useCallback(async () => {
    const result = await request('support/settings');
    const next = result.data || {};
    setSettings(next);
    setDraftPolicy(next.policy_text || '');
  }, [request]);

  const loadConversations = useCallback(async () => {
    const result = await request('support/conversations');
    setConversations(result.data || []);
  }, [request]);

  const loadMessages = useCallback(async (id) => {
    const result = await request('support/conversations/' + id + '/messages');
    setMessages(result.data || []);
  }, [request]);

  const refresh = useCallback(async () => {
    await Promise.all([loadSettings(), loadConversations()]);
  }, [loadSettings, loadConversations]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    refresh()
      .catch((error) => { if (active) onError(error.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [refresh, onError]);

  useEffect(() => {
    if (!token || !businessId) return undefined;
    let active = true;
    const protocol = window.location.protocol === 'https:' ? 'wss://' : 'ws://';
    const url = protocol + window.location.host + '/api/support/events?business_id=' + encodeURIComponent(businessId);
    let socket;
    try {
      socket = new WebSocket(url, ['karobar-support-v1', 'auth.' + token]);
      socket.onopen = () => { if (active) setConnected(true); };
      socket.onclose = () => { if (active) setConnected(false); };
      socket.onerror = () => { if (active) setConnected(false); };
      socket.onmessage = (event) => {
        try {
          const message = JSON.parse(event.data);
          if (message.type === 'support.ticket.created') {
            loadConversations().catch(() => {});
            onNotice('A customer requested human support. Open the support queue to reply.');
          } else if (message.type === 'support.ticket.message') {
            loadConversations().catch(() => {});
            if (selected?.id === message.payload?.conversation_id) {
              loadMessages(selected.id).catch(() => {});
            }
          }
        } catch { /* Ignore malformed notification payloads. */ }
      };
    } catch {
      setConnected(false);
    }

    // Polling is a fallback so staff still see tickets when WebSocket connectivity drops.
    const timer = window.setInterval(() => {
      if (active) loadConversations().catch(() => {});
    }, 15000);
    return () => {
      active = false;
      window.clearInterval(timer);
      if (socket && socket.readyState < WebSocket.CLOSING) socket.close();
    };
  }, [token, businessId, loadConversations, loadMessages, onNotice, selected?.id]);

  const openConversation = async (item) => {
    setBusy(true);
    try {
      await loadMessages(item.id);
      setSelected(item);
    } catch (error) {
      onError(error.message);
    } finally {
      setBusy(false);
    }
  };

  const saveTextPolicy = async (event) => {
    event.preventDefault();
    if (!draftPolicy.trim()) {
      onError('Add the policy text before saving.');
      return;
    }
    if (draftPolicy.length > 5000) {
      onError('Policy text cannot exceed 5,000 characters.');
      return;
    }
    setBusy(true);
    try {
      const result = await request('support/settings', {
        method: 'PUT',
        body: { bot_enabled: Boolean(settings.bot_enabled), policy_text: draftPolicy },
      });
      // Reflect the value returned by PostgreSQL, rather than assuming the draft was saved unchanged.
      const persistedPolicy = String(result.data?.policy_text ?? draftPolicy);
      setDraftPolicy(persistedPolicy);
      setSettings((old) => ({ ...old, ...result.data, policy_text: persistedPolicy, policy_source_type: 'TEXT' }));
      onNotice('Organization policy saved and indexed.');
    } catch (error) {
      onError(error.message);
    } finally {
      setBusy(false);
    }
  };

  const uploadPdf = async (file) => {
    if (!file) return;
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      onError('Choose a PDF document.');
      return;
    }
    if (file.size < 1 || file.size > 10 * 1024 * 1024) {
      onError('Policy PDF must be 10 MB or smaller.');
      return;
    }

    try {
      const signature = new TextDecoder().decode(await file.slice(0, 5).arrayBuffer());
      if (signature !== '%PDF-') {
        onError('This file does not contain a valid PDF signature. Export or save it as a real PDF, then try again.');
        return;
      }
    } catch {
      onError('The selected PDF could not be read by your browser. Please select it again.');
      return;
    }

    setUploading(true);
    const readJson = async (response, fallbackMessage) => {
      const text = await response.text();
      let data = {};
      try { data = text ? JSON.parse(text) : {}; } catch { data = { error: text || fallbackMessage }; }
      if (!response.ok) {
        const error = new Error(data.error || fallbackMessage + ' (' + response.status + ')');
        error.status = response.status;
        throw error;
      }
      return data;
    };

    try {
      const authHeaders = {
        Authorization: 'Bearer ' + token,
        'X-Business-Id': businessId,
      };
      const intentResponse = await fetch('/api/support/policy-pdf/presign', {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          file_size: file.size,
          file_name: (file.name || 'organization-policy.pdf').slice(0, 180),
        }),
      });
      const intent = (await readJson(intentResponse, 'Could not prepare the PDF upload')).data;
      if (!intent?.upload_url || !intent?.object_key) {
        throw new Error('The server returned an incomplete PDF upload instruction. Please retry.');
      }

      let directUploaded = false;
      try {
        const putResponse = await fetch(intent.upload_url, {
          method: 'PUT',
          headers: intent.required_headers || {
            'Content-Type': 'application/pdf',
            'x-amz-server-side-encryption': 'AES256',
          },
          body: file,
          signal: AbortSignal.timeout(90000),
        });
        if (!putResponse.ok) {
          throw new Error('Direct S3 upload returned HTTP ' + putResponse.status);
        }
        directUploaded = true;
      } catch {
        // CORS/network failures use the authenticated same-origin proxy. It writes
        // to the exact same staging key, so a PUT that succeeded but whose response
        // was hidden by CORS does not create a second object.
      }

      if (directUploaded) {
        try {
          const completeResponse = await fetch('/api/support/policy-pdf/complete', {
            method: 'POST',
            headers: { ...authHeaders, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              object_key: intent.object_key,
              file_name: (file.name || 'organization-policy.pdf').slice(0, 180),
              file_size: file.size,
            }),
          });
          await readJson(completeResponse, 'The uploaded PDF could not be verified and indexed');
        } catch (completeError) {
          // If finalization failed transiently, retry through the API proxy using
          // the same key. The server verifies and processes the bytes before saving.
          if ([400, 413, 415, 422].includes(completeError.status)) {
            throw completeError;
          }
          const fallbackResponse = await fetch('/api/support/policy-pdf', {
            method: 'POST',
            headers: {
              ...authHeaders,
              'Content-Type': 'application/pdf',
              'X-Policy-Filename': (file.name || 'organization-policy.pdf').slice(0, 180),
              'X-Policy-Object-Key': intent.object_key,
            },
            body: file,
            signal: AbortSignal.timeout(90000),
          });
          await readJson(fallbackResponse, 'The PDF upload fallback failed');
        }
      } else {
        const fallbackResponse = await fetch('/api/support/policy-pdf', {
          method: 'POST',
          headers: {
            ...authHeaders,
            'Content-Type': 'application/pdf',
            'X-Policy-Filename': (file.name || 'organization-policy.pdf').slice(0, 180),
            'X-Policy-Object-Key': intent.object_key,
          },
          body: file,
          signal: AbortSignal.timeout(90000),
        });
        await readJson(fallbackResponse, 'The PDF upload fallback failed');
      }

      await loadSettings();
      onNotice('PDF uploaded, verified, readable text extracted and policy chunks indexed. Review the extracted text before enabling the bot.');
    } catch (error) {
      onError(error.message || 'The policy PDF upload failed. Please retry.');
    } finally {
      setUploading(false);
    }
  };

  const toggleBot = async () => {
    if (!settings.bot_enabled && !hasSavedPolicy) {
      onError('Save and index the policy text or PDF before enabling the support bot.');
      return;
    }
    setBusy(true);
    try {
      const result = await request('support/bot', {
        method: 'PATCH',
        body: { enabled: !settings.bot_enabled },
      });
      setSettings((old) => ({ ...old, ...result.data }));
      onNotice(result.data.bot_enabled ? 'Customer policy bot enabled for this organization.' : 'Customer policy bot disabled.');
    } catch (error) {
      onError(error.message);
    } finally {
      setBusy(false);
    }
  };

  const sendReply = async (event) => {
    event.preventDefault();
    if (!selected || !reply.trim()) return;
    setBusy(true);
    try {
      await request('support/conversations/' + selected.id + '/messages', {
        method: 'POST', body: { message: reply.trim() },
      });
      setReply('');
      await Promise.all([loadMessages(selected.id), loadConversations()]);
      onNotice('Reply sent to the customer.');
    } catch (error) {
      onError(error.message);
    } finally {
      setBusy(false);
    }
  };

  const resolve = async () => {
    if (!selected) return;
    setBusy(true);
    try {
      const result = await request('support/conversations/' + selected.id + '/resolve', { method: 'POST', body: {} });
      setSelected((old) => ({ ...old, ...result.data }));
      await loadConversations();
      onNotice('Support conversation marked as resolved.');
    } catch (error) {
      onError(error.message);
    } finally {
      setBusy(false);
    }
  };

  const filtered = conversations.filter((item) => filter === 'ALL' || item.status === filter);

  if (loading) return <div className="panel p-10 text-center text-sm text-neutral-500">Loading customer support…</div>;

  return (
    <section className="space-y-5 fade-in">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><p className="text-xs font-bold uppercase tracking-[.18em] text-saffron">Customer experience</p><h1 className="mt-1 text-3xl font-extrabold">Customer support</h1><p className="mt-1 text-sm text-neutral-500">One shared inbox for every active member of {business?.display_name || 'this organization'}.</p></div>
        <div className="flex items-center gap-2">
          <span className={connected ? 'rounded-full border border-emerald-900 bg-emerald-950/30 px-3 py-1.5 text-[10px] font-semibold text-emerald-300' : 'rounded-full border border-neutral-800 bg-neutral-950 px-3 py-1.5 text-[10px] text-neutral-500'}>{connected ? 'Live notifications connected' : 'Live notifications offline · polling'}</span>
          <button type="button" className="btn-secondary px-3 py-2 text-xs" onClick={() => refresh().catch((e) => onError(e.message))}>↻ Refresh</button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => setTab('inbox')} className={tab === 'inbox' ? 'rounded-xl bg-[#251a0b] px-4 py-2 text-sm font-semibold text-saffron' : 'rounded-xl border border-neutral-800 px-4 py-2 text-sm text-neutral-400'}>Inbox <span className="ml-1 text-xs">{openTickets}</span></button>
        {canManagePolicy && <button type="button" onClick={() => setTab('setup')} className={tab === 'setup' ? 'rounded-xl bg-[#251a0b] px-4 py-2 text-sm font-semibold text-saffron' : 'rounded-xl border border-neutral-800 px-4 py-2 text-sm text-neutral-400'}>Bot & policy setup</button>}
      </div>

      {tab === 'setup' && canManagePolicy && (
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
          <section className="panel p-5 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div><h2 className="text-lg font-bold">Organization policy knowledge</h2><p className="mt-1 text-sm text-neutral-500">Upload only the rules your organization actually follows.</p></div>
              <span className={settings.bot_enabled ? 'rounded-full border border-emerald-900 bg-emerald-950/30 px-3 py-1 text-xs font-bold text-emerald-300' : 'rounded-full border border-neutral-700 bg-neutral-950 px-3 py-1 text-xs text-neutral-400'}>{settings.bot_enabled ? 'Bot ON' : 'Bot OFF'}</span>
            </div>

            <form onSubmit={saveTextPolicy} className="mt-5 space-y-3">
              <label className="block"><span className="field-label">Policy text</span><textarea className="field min-h-64 resize-y" maxLength={5000} value={draftPolicy} onChange={(e) => setDraftPolicy(e.target.value)} placeholder={'Example: Returns are accepted within 7 days only when the item is unused and in its original packaging.\n\nAdd your actual delivery, refund, warranty, exchange and cancellation conditions. Leave out anything your organization has not decided.'} /></label>
              <div className="flex flex-wrap items-center justify-between gap-3"><span className="text-xs text-neutral-500">{draftPolicy.length.toLocaleString()} / 5,000 characters · saving text replaces the current PDF source</span><button className="btn" type="submit" disabled={busy || !draftPolicy.trim()}>{busy ? 'Saving…' : 'Save & index policy text'}</button></div>
            </form>

            <div className="my-6 flex items-center gap-3"><div className="h-px flex-1 bg-neutral-800" /><span className="text-[10px] font-bold uppercase tracking-widest text-neutral-600">or upload a PDF</span><div className="h-px flex-1 bg-neutral-800" /></div>
            <label className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed border-neutral-700 bg-neutral-950 p-7 text-center transition hover:border-saffron/60">
              <span className="text-2xl text-saffron">⇧</span><span className="mt-2 text-sm font-semibold text-white">{uploading ? 'Reading policy PDF…' : 'Choose policy PDF'}</span><span className="mt-1 text-xs text-neutral-500">PDF only · maximum 10 MB · selectable text required</span>
              <input type="file" accept="application/pdf,.pdf" className="sr-only" disabled={uploading} onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) uploadPdf(file); }} />
            </label>
            {settings.policy_document_name && <p className="mt-3 text-xs text-neutral-400">Current source file: <strong className="text-white">{settings.policy_document_name}</strong></p>}
          </section>

          <aside className="panel h-fit p-5">
            <h3 className="font-bold">Bot availability</h3>
            <p className="mt-2 text-xs leading-5 text-neutral-500">This is a binary organization setting. When ON, customers viewing your public store can open its policy assistant. When OFF, the bot is hidden from that storefront.</p>
            <div className="mt-4 rounded-xl border border-neutral-800 bg-neutral-950 p-4">
              <p className="text-[10px] font-bold uppercase tracking-wider text-neutral-500">Current state</p>
              <p className="mt-1 text-2xl font-extrabold">{settings.bot_enabled ? 'Enabled' : 'Disabled'}</p>
              <p className="mt-1 text-xs text-neutral-500">Knowledge source: {label(settings.policy_source_type || 'NONE')}</p>
              <button type="button" onClick={toggleBot} disabled={busy || (!settings.bot_enabled && !hasSavedPolicy)} className={settings.bot_enabled ? 'btn-secondary mt-4 w-full' : 'btn mt-4 w-full'}>{settings.bot_enabled ? 'Turn bot OFF' : 'Turn bot ON'}</button>
              {!settings.bot_enabled && !hasSavedPolicy && <p className="mt-2 text-xs text-amber-300">Save & index the policy first. Unsaved text is not available to the assistant.</p>}
            </div>
            <div className="mt-4 space-y-2 text-xs leading-5 text-neutral-500">
              <p>• Store-specific answers use only this organization’s indexed policy text.</p>
              <p>• When a rule is missing, the assistant says it cannot find the answer. It does not create a default refund or delivery policy.</p>
              <p>• PDF originals are stored in private S3. Extracted text is indexed for retrieval. Scanned PDFs without selectable text are not supported.</p>
              <p>• Only Owners and Managers can change the bot or its policy. All active organization roles can reply to support tickets.</p>
            </div>
          </aside>
        </div>
      )}

      {tab === 'inbox' && (
        <div className="grid gap-5 xl:grid-cols-[390px_minmax(0,1fr)]">
          <section className="panel overflow-hidden">
            <div className="border-b border-neutral-800 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-bold">Support queue</h2><span className="text-xs text-neutral-500">{conversations.length} conversations</span></div>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {['WAITING_HUMAN', 'IN_PROGRESS', 'AI_HANDLED', 'RESOLVED', 'ALL'].map((value) => <button type="button" key={value} onClick={() => setFilter(value)} className={filter === value ? 'rounded-lg bg-[#251a0b] px-2.5 py-1.5 text-[10px] font-bold text-saffron' : 'rounded-lg bg-neutral-950 px-2.5 py-1.5 text-[10px] text-neutral-500 hover:text-white'}>{label(value)}</button>)}
              </div>
            </div>
            <div className="max-h-[680px] divide-y divide-neutral-900 overflow-y-auto">
              {filtered.length === 0 ? <p className="p-8 text-center text-sm text-neutral-500">No conversations in this view.</p> : filtered.map((item) => (
                <button type="button" key={item.id} onClick={() => openConversation(item)} className={'w-full p-4 text-left transition hover:bg-neutral-950 ' + (selected?.id === item.id ? 'bg-neutral-950' : '')}>
                  <div className="flex items-center justify-between gap-2"><span className="truncate text-sm font-bold text-white">{item.customer_name}</span><span className="shrink-0 text-[10px] text-neutral-500">{date(item.updated_at)}</span></div>
                  <p className="mt-1 line-clamp-2 text-xs text-neutral-400">{item.subject}</p>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <span className="rounded-md border border-neutral-800 px-2 py-0.5 text-[10px] text-neutral-400">{label(item.status)}</span>
                    <span className={item.priority === 'URGENT' ? 'text-[10px] font-bold text-red-300' : item.priority === 'HIGH' ? 'text-[10px] font-bold text-amber-300' : 'text-[10px] text-neutral-500'}>{label(item.priority)}</span>
                    {item.order_id && <span className="text-[10px] text-neutral-600">Order linked</span>}
                  </div>
                  {item.last_message && <p className="mt-2 truncate text-[11px] text-neutral-600">{item.last_sender_type === 'CUSTOMER' ? 'Customer: ' : 'Last reply: '}{item.last_message}</p>}
                </button>
              ))}
            </div>
          </section>

          <section className="panel flex min-h-[600px] flex-col overflow-hidden">
            {!selected ? (
              <div className="flex flex-1 flex-col items-center justify-center p-8 text-center"><span className="text-4xl text-neutral-700">✉</span><h2 className="mt-4 font-bold">Select a conversation</h2><p className="mt-1 max-w-sm text-sm text-neutral-500">Customer requests appear here after someone chooses “Talk to a person” or accepts the assistant’s handoff prompt.</p></div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-800 p-4">
                  <div><h2 className="font-bold">{selected.customer_name}</h2><p className="mt-1 text-xs text-neutral-500">{selected.subject} · {label(selected.category)}</p><p className="mt-1 text-[10px] text-neutral-600">{selected.customer_email}</p></div>
                  {['WAITING_HUMAN', 'IN_PROGRESS'].includes(selected.status) && <button type="button" onClick={resolve} disabled={busy} className="btn-secondary px-3 py-2 text-xs">Mark resolved</button>}
                </div>
                <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
                  {messages.map((message) => {
                    const fromBusiness = message.sender_type === 'BUSINESS';
                    return <div key={message.id} className={fromBusiness ? 'flex justify-end' : 'flex justify-start'}>
                      <div className={(fromBusiness ? 'rounded-br-sm border-saffron/30 bg-[#251a0b]' : 'rounded-bl-sm border-neutral-800 bg-neutral-950') + ' max-w-[88%] rounded-2xl border p-4'}>
                        <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-neutral-500">{fromBusiness ? message.sender_user_id === selected.assigned_user_id ? 'Assigned support member' : 'Organization team' : message.sender_type === 'AI' ? 'AI assistant' : message.sender_type === 'SYSTEM' ? 'System' : 'Customer'}</p>
                        <p className="whitespace-pre-wrap text-sm leading-6 text-neutral-200">{message.body}</p>
                        <p className="mt-2 text-right text-[10px] text-neutral-600">{date(message.created_at)}</p>
                      </div>
                    </div>;
                  })}
                </div>
                {selected.status !== 'RESOLVED' && selected.status !== 'CLOSED' ? (
                  <form onSubmit={sendReply} className="flex gap-2 border-t border-neutral-800 p-3 sm:p-4">
                    <textarea className="field min-h-12 flex-1 resize-y" rows="2" value={reply} onChange={(e) => setReply(e.target.value)} maxLength={4000} placeholder="Write a reply to the customer…" />
                    <button type="submit" className="btn self-end" disabled={busy || !reply.trim()}>{busy ? 'Sending…' : 'Reply'}</button>
                  </form>
                ) : <p className="border-t border-neutral-800 p-4 text-center text-xs text-neutral-500">This conversation is resolved. The customer can reopen it by sending another message.</p>}
              </>
            )}
          </section>
        </div>
      )}
    </section>
  );
}
