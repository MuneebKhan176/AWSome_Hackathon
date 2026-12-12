import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../frontend/src/api';

const stamp = (value) => value ? new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
const dateLabel = (value) => value ? new Date(value).toLocaleDateString([], { month: 'short', day: 'numeric' }) : '';
const prettySize = (n) => n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`;

export default function LiveChat({ token, businessId, business, user, role, onError, onNotice }) {
  const [conversations, setConversations] = useState([]);
  const [activeId, setActiveId] = useState('');
  const [messages, setMessages] = useState([]);
  const [currentUserId, setCurrentUserId] = useState('');
  const [owners, setOwners] = useState([]);
  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState('');
  const [file, setFile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [starting, setStarting] = useState(false);
  const [mobileList, setMobileList] = useState(true);
  const bottomRef = useRef(null);
  const request = useCallback((path, options = {}) => api(path, { ...options, token, businessId }), [token, businessId]);

  const loadConversations = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      const result = await request('live-chat/conversations');
      const rows = result.data || [];
      setConversations(rows);
      setActiveId((current) => current && rows.some((r) => r.id === current) ? current : (rows[0]?.id || ''));
    } catch (e) { onError?.(e.message); }
    finally { if (!quiet) setLoading(false); }
  }, [request, onError]);

  const loadMessages = useCallback(async (id, quiet = false) => {
    if (!id) { setMessages([]); return; }
    try {
      const result = await request(`live-chat/conversations/${id}/messages`);
      setMessages(result.data || []);
      if (!quiet) await loadConversations(true);
    } catch (e) { if (!quiet) onError?.(e.message); }
  }, [request, loadConversations, onError]);

  useEffect(() => {
    request('live-chat/me').then((r) => setCurrentUserId(r.data?.user_id || '')).catch((e) => onError?.(e.message));
    loadConversations();
  }, [request, loadConversations, onError]);
  useEffect(() => {
    if (!activeId) { setMessages([]); return undefined; }
    loadMessages(activeId);
    const timer = setInterval(() => { loadMessages(activeId, true); loadConversations(true); }, 4000);
    return () => clearInterval(timer);
  }, [activeId, loadMessages, loadConversations]);

  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [messages]);

  const findOwners = async (value = search) => {
    setSearch(value);
    try {
      const result = await request('live-chat/owners', { query: { search: value } });
      setOwners(result.data || []);
    } catch (e) { onError?.(e.message); }
  };

  const begin = async (owner) => {
    setStarting(true);
    try {
      const result = await request('live-chat/conversations', { method: 'POST', body: { business_id: owner.business_id, owner_user_id: owner.owner_user_id } });
      await loadConversations(true);
      setActiveId(result.data.id);
      setMobileList(false);
      setOwners([]);
      setSearch('');
    } catch (e) { onError?.(e.message); }
    finally { setStarting(false); }
  };

  const send = async (event) => {
    event.preventDefault();
    if ((!draft.trim() && !file) || !activeId || sending) return;
    setSending(true);
    try {
      let attachment = {};
      if (file) {
        const presign = await request(`live-chat/conversations/${activeId}/media/presign`, {
          method: 'POST', body: { file_name: file.name, content_type: file.type, file_size: file.size },
        });
        const target = presign.data;
        const uploaded = await fetch(target.upload_url, {
          method: 'PUT', headers: { 'Content-Type': file.type }, body: file,
        });
        if (!uploaded.ok) throw new Error('S3 upload failed. Check the bucket CORS and IAM permissions.');
        attachment = { media_key: target.object_key, media_name: target.media_name, media_size: target.media_size };
      }
      await request(`live-chat/conversations/${activeId}/messages`, {
        method: 'POST', body: { body: draft, ...attachment },
      });
      setDraft(''); setFile(null);
      const picker = document.getElementById('live-chat-file');
      if (picker) picker.value = '';
      await loadMessages(activeId);
    } catch (e) { onError?.(e.message); }
    finally { setSending(false); }
  };

  const mediaUrl = async (message) => {
    try {
      const result = await request(`live-chat/conversations/${activeId}/media`, { query: { key: message.media_key } });
      window.open(result.data.view_url, '_blank', 'noopener,noreferrer');
    } catch (e) { onError?.(e.message); }
  };

  const active = useMemo(() => conversations.find((c) => c.id === activeId), [conversations, activeId]);

  if (role !== 'OWNER') return (
    <section className="panel mx-auto max-w-2xl p-8 text-center">
      <div className="text-3xl">🔒</div><h2 className="mt-3 text-xl font-bold">Owner access only</h2>
      <p className="mt-2 text-sm text-neutral-400">B2B messaging is available exclusively to active owners of different organizations.</p>
    </section>
  );

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><p className="text-xs font-bold uppercase tracking-[.18em] text-saffron">Business network</p><h1 className="mt-1 text-3xl font-extrabold">Messages</h1><p className="mt-1 text-sm text-neutral-500">Private conversations between verified business owners.</p></div>
        <div className="rounded-xl border border-neutral-800 bg-neutral-950 px-3 py-2 text-xs text-neutral-400">Signed in as <b className="text-white">{user?.name || 'Owner'}</b> · {business?.display_name}</div>
      </div>
      <div className="live-chat-shell grid h-[min(760px,calc(100dvh-190px))] min-h-[420px] min-w-0 grid-rows-[minmax(0,1fr)] overflow-hidden rounded-2xl border border-neutral-800 bg-[#0c0c0c] md:grid-cols-[280px_minmax(0,1fr)]">
        <aside className={`live-chat-sidebar ${mobileList ? 'flex' : 'hidden'} min-h-0 min-w-0 flex-col overflow-hidden border-r border-neutral-800 md:flex`}>
          <div className="live-chat-sidebar-header border-b border-neutral-800 p-4">
            <div className="flex items-center justify-between"><h2 className="font-bold">Inbox</h2><button className="rounded-lg border border-neutral-700 px-2.5 py-1.5 text-xs text-saffron hover:bg-neutral-900" onClick={() => findOwners('')}>＋ New chat</button></div>
            <input className="field live-chat-search mt-3" value={search} onChange={(e) => findOwners(e.target.value)} placeholder="Find an organization or owner…" />
            {owners.length > 0 && <div className="mt-2 max-h-48 overflow-y-auto rounded-xl border border-neutral-800 bg-neutral-950">{owners.map((o) => <button key={o.business_id + o.owner_user_id} disabled={starting} onClick={() => begin(o)} className="block w-full border-b border-neutral-900 p-3 text-left last:border-0 hover:bg-neutral-900"><p className="text-sm font-semibold">{o.business_name}</p><p className="mt-0.5 text-xs text-neutral-500">{o.owner_name} · {o.business_type}</p></button>)}</div>}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {loading ? <p className="p-6 text-center text-sm text-neutral-500">Loading inbox…</p> : conversations.length === 0 ? <div className="p-6 text-center"><p className="text-sm font-semibold">No conversations yet</p><p className="mt-1 text-xs text-neutral-500">Start a chat with another organization.</p></div> : conversations.map((c) => <button key={c.id} onClick={() => { setActiveId(c.id); setMobileList(false); }} className={`flex w-full items-start gap-3 border-b border-neutral-900 p-4 text-left transition hover:bg-neutral-900 ${activeId === c.id ? 'bg-[#211708]' : ''}`}><span className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-neutral-700 bg-neutral-900 font-bold text-saffron">{c.other_business_name?.[0]?.toUpperCase() || 'B'}</span><span className="min-w-0 flex-1"><span className="flex items-center justify-between gap-2"><b className="truncate text-sm">{c.other_business_name}</b><small className="shrink-0 text-neutral-600">{dateLabel(c.last_message_at || c.updated_at)}</small></span><span className="mt-1 block truncate text-xs text-neutral-500">{c.last_message || (c.last_media_kind ? `Shared a ${c.last_media_kind.toLowerCase()}` : c.other_owner_name)}</span></span>{c.unread_count > 0 && <span className="grid h-5 min-w-5 place-items-center rounded-full bg-saffron px-1 text-[10px] font-black text-black">{c.unread_count}</span>}</button>)}
          </div>
        </aside>
        <div className={`live-chat-thread ${mobileList ? 'hidden' : 'flex'} h-full min-h-0 min-w-0 flex-col overflow-hidden md:flex`}>
          {active ? <>
            <div className="live-chat-thread-header flex shrink-0 items-center gap-3 border-b border-neutral-800 p-4"><button className="rounded-lg border border-neutral-700 px-2 py-1 text-sm lg:hidden" onClick={() => setMobileList(true)}>←</button><span className="grid h-10 w-10 place-items-center rounded-full bg-neutral-900 font-bold text-saffron">{active.other_business_name?.[0]?.toUpperCase() || 'B'}</span><div className="min-w-0"><p className="truncate font-bold">{active.other_business_name}</p><p className="text-xs text-neutral-500">{active.other_owner_name} · Verified business owner</p></div><span className="ml-auto rounded-full border border-emerald-900/70 bg-emerald-950/30 px-2 py-1 text-[10px] font-semibold text-emerald-300">OWNER CHAT</span></div>
            <div className="min-h-0 flex-1 space-y-3 overflow-x-hidden overflow-y-auto overscroll-contain p-4 sm:p-6">
              {messages.length === 0 && <div className="grid h-full min-h-64 place-items-center text-center"><div><p className="text-lg font-semibold">Start the conversation</p><p className="mt-1 text-sm text-neutral-500">Discuss partnerships, supply, pricing and business opportunities.</p></div></div>}
              {messages.map((m) => <div key={m.id} className={`flex ${m.sender_user_id === currentUserId ? 'justify-end' : 'justify-start'}`}><div className={`live-chat-bubble max-w-[85%] rounded-2xl px-4 py-3 sm:max-w-[72%] ${m.sender_user_id === currentUserId ? 'live-chat-bubble-own rounded-br-md text-white' : 'rounded-bl-md border border-neutral-800 bg-neutral-900 text-neutral-100'}`}><p className="mb-1 text-[10px] font-semibold text-neutral-400">{m.sender_name || (m.sender_user_id === user?.id ? 'You' : active.other_owner_name)} · {stamp(m.created_at)}</p>{m.body && <p className="whitespace-pre-wrap break-words text-sm">{m.body}</p>}{m.media_key && <button onClick={() => mediaUrl(m)} className="mt-2 flex items-center gap-2 rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-left text-xs hover:bg-black/30"><span>{m.media_kind === 'VIDEO' ? '▶' : '▧'}</span><span className="min-w-0"><b className="block max-w-56 truncate">{m.media_name}</b><small className="text-neutral-400">{m.media_type} · {prettySize(m.media_size || 0)} · Open</small></span></button>}</div></div>)}
              <div ref={bottomRef} />
            </div>
            <form onSubmit={send} className="live-chat-composer sticky bottom-0 z-10 shrink-0 border-t border-neutral-800 bg-[#0c0c0c] p-3 shadow-[0_-8px_24px_rgba(0,0,0,0.25)] sm:p-4">
              {file && <div className="mb-2 flex items-center justify-between rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-xs"><span className="truncate">{file.name} · {prettySize(file.size)}</span><button type="button" onClick={() => setFile(null)} className="ml-3 text-red-300">Remove</button></div>}
              <div className="flex items-end gap-2"><label title="Attach image or video" className="live-chat-attachment grid h-11 w-11 shrink-0 cursor-pointer place-items-center rounded-xl border border-neutral-700 text-lg text-neutral-300 hover:border-saffron"><input id="live-chat-file" type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime" className="hidden" onChange={(e) => { const next = e.target.files?.[0]; if (!next) return; if (next.size > 25 * 1024 * 1024) { onError?.('Maximum media size is 25 MB'); e.target.value = ''; return; } setFile(next); }} />＋</label><textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows="1" maxLength="5000" placeholder="Write a message…" className="field min-h-11 max-h-28 min-w-0 flex-1 resize-none overflow-y-auto py-3" /><button disabled={sending || (!draft.trim() && !file)} className="btn live-chat-send h-11 px-4">{sending ? 'Sending…' : 'Send ↗'}</button></div>
              <p className="mt-2 text-[10px] text-neutral-600">Private owner-to-owner chat · Images and videos up to 25 MB · Stored in private S3</p>
            </form>
          </> : <div className="grid flex-1 place-items-center p-8 text-center"><div><div className="text-4xl">✉</div><h2 className="mt-3 text-lg font-bold">Your business inbox</h2><p className="mt-1 max-w-sm text-sm text-neutral-500">Choose a conversation or start a new chat with another business owner.</p><button className="btn mt-5 lg:hidden" onClick={() => { setMobileList(true); findOwners(''); }}>New chat</button></div></div>}
        </div>
      </div>
    </section>
  );
}
