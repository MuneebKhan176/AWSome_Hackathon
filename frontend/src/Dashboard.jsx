import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from './api';

const NAV = [
  { group: 'WORKSPACE', items: [{ id: 'overview', label: 'Overview', icon: '⌂' }, { id: 'business', label: 'Business profile', icon: '▦' }, { id: 'branches', label: 'Branches', icon: '⌖' }, { id: 'members', label: 'Team & access', icon: '♙' }] },
  { group: 'MANAGEMENT', items: [{ id: 'products', label: 'Products', icon: '▤' }, { id: 'categories', label: 'Categories', icon: '▧' }, { id: 'units', label: 'Units', icon: '◫' }, { id: 'stock-locations', label: 'Stock locations', icon: '⌗' }, { id: 'customers', label: 'Customers', icon: '♧' }, { id: 'suppliers', label: 'Suppliers', icon: '♜' }] },
  { group: 'ADMINISTRATION', items: [{ id: 'settings', label: 'Settings', icon: '⚙' }, { id: 'audit-logs', label: 'Activity log', icon: '≋' }] },
];

const RESOURCES = {
  products: { title: 'Products', path: 'catalog/products', singular: 'product', search: true, fields: [
    f('sku','SKU',{required:true}), f('barcode','Barcode'), f('name','Product name',{required:true}), f('description','Description',{type:'textarea'}),
    f('category_id','Category ID'), f('unit_id','Unit ID',{required:true}), f('track_inventory','Track inventory',{type:'boolean'}),
    f('default_selling_price','Selling price',{required:true}), f('default_cost_price','Cost price'), f('low_stock_threshold','Low stock threshold'), f('reorder_quantity','Reorder quantity'), f('is_active','Active',{type:'boolean'})
  ], columns:['name','sku','default_selling_price','track_inventory','is_active'] },
  categories: { title: 'Categories', path: 'catalog/categories', singular: 'category', fields: [f('name','Category name',{required:true}),f('code','Code'),f('parent_id','Parent category ID'),f('is_active','Active',{type:'boolean'})], columns:['name','code','parent_id','is_active'] },
  units: { title: 'Units of measure', path: 'catalog/units', singular: 'unit', fields: [f('code','Code',{required:true}),f('name','Unit name',{required:true}),f('decimal_places','Decimal places',{type:'number'}),f('is_active','Active',{type:'boolean'})], columns:['code','name','decimal_places','is_active'] },
  'stock-locations': { title: 'Stock locations', path: 'catalog/stock-locations', singular: 'stock location', fields: [f('branch_id','Branch ID',{required:true}),f('code','Location code',{required:true}),f('name','Location name',{required:true}),f('location_type','Location type',{type:'select',options:['SHOP_FLOOR','STORAGE','WAREHOUSE','OTHER']}),f('is_default','Default location',{type:'boolean'}),f('is_active','Active',{type:'boolean'})], columns:['name','code','location_type','branch_id','is_default','is_active'] },
  customers: { title: 'Customers', path: 'parties/customers', singular: 'customer', fields: [f('customer_code','Customer code'),f('display_name','Customer name',{required:true}),f('phone','Phone'),f('email','Email',{type:'email'}),f('address','Address',{type:'textarea'}),f('marketing_consent','Marketing consent',{type:'boolean'}),f('preferred_language','Preferred language'),f('notes','Notes',{type:'textarea'}),f('status','Status',{type:'select',options:['ACTIVE','INACTIVE']})], columns:['display_name','customer_code','phone','email','status'] },
  suppliers: { title: 'Suppliers', path: 'parties/suppliers', singular: 'supplier', fields: [f('supplier_code','Supplier code'),f('name','Supplier name',{required:true}),f('contact_name','Contact person'),f('phone','Phone'),f('email','Email',{type:'email'}),f('address','Address',{type:'textarea'}),f('payment_terms_days','Payment terms (days)',{type:'number'}),f('notes','Notes',{type:'textarea'}),f('status','Status',{type:'select',options:['ACTIVE','INACTIVE']})], columns:['name','supplier_code','contact_name','phone','payment_terms_days','status'] },
  branches: { title: 'Branches', path: 'business/branches', singular: 'branch', fields: [f('branch_code','Branch code',{required:true}),f('name','Branch name',{required:true}),f('address_line_1','Address'),f('address_line_2','Address line 2'),f('city','City'),f('province','Province'),f('postal_code','Postal code'),f('phone','Phone'),f('timezone','Timezone'),f('is_primary','Primary branch',{type:'boolean'}),f('status','Status',{type:'select',options:['ACTIVE','INACTIVE']})], columns:['name','branch_code','city','province','is_primary','status'] },
};

function f(key,label,extra={}) { return { key,label,...extra }; }
const TITLES = Object.fromEntries(NAV.flatMap(g=>g.items.map(i=>[i.id,i.label])));
const money = (value, currency='PKR') => value == null ? '—' : new Intl.NumberFormat('en-PK',{style:'currency',currency,maximumFractionDigits:2}).format(Number(value));
const nice = (value) => value == null || value === '' ? '—' : typeof value === 'boolean' ? (value ? 'Yes' : 'No') : typeof value === 'object' ? JSON.stringify(value) : String(value);
const date = (value) => value ? new Date(value).toLocaleString() : '—';

function Field({ field, value, onChange }) {
  const common = { className:'field', value:value ?? '', onChange:e=>onChange(field.key,e.target.value), required:field.required, placeholder:field.label };
  return <label className="block min-w-0">
    <span className="field-label">{field.label}{field.required ? ' *' : ''}</span>
    {field.type === 'boolean' ? <span className="flex h-11 items-center gap-3 rounded-xl border border-neutral-800 bg-neutral-950 px-3"><input type="checkbox" checked={Boolean(value)} onChange={e=>onChange(field.key,e.target.checked)} className="h-4 w-4 accent-[#ff9900]"/><span className="text-sm text-neutral-300">{value ? 'Enabled' : 'Disabled'}</span></span>
    : field.type === 'textarea' ? <textarea {...common} rows="3"/>
    : field.type === 'select' ? <select {...common}><option value="">Select…</option>{field.options.map(v=><option key={v} value={v}>{v}</option>)}</select>
    : <input {...common} type={field.type || 'text'} step={field.type === 'number' ? 'any' : undefined}/>}
  </label>;
}

function Modal({ title, children, onClose }) {
  return <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm" onMouseDown={e=>{if(e.target===e.currentTarget)onClose();}}>
    <section className="panel max-h-[90vh] w-full max-w-2xl overflow-y-auto p-5 sm:p-7">
      <div className="mb-6 flex items-center justify-between"><h2 className="text-xl font-bold">{title}</h2><button onClick={onClose} className="rounded-lg px-3 py-1 text-xl text-neutral-400 hover:bg-neutral-800">×</button></div>{children}
    </section>
  </div>;
}

export default function Dashboard({ token, signOut }) {
  const [businesses,setBusinesses] = useState([]);
  const [businessId,setBusinessId] = useState(localStorage.getItem('businessId') || '');
  const [business,setBusiness] = useState(null);
  const [settings,setSettings] = useState(null);
  const [user,setUser] = useState(null);
  const [page,setPage] = useState('overview');
  const [rows,setRows] = useState([]);
  const [loading,setLoading] = useState(true);
  const [error,setError] = useState('');
  const [notice,setNotice] = useState('');
  const [search,setSearch] = useState('');
  const [includeInactive,setIncludeInactive] = useState(false);
  const [modal,setModal] = useState(null);
  const [form,setForm] = useState({});
  const [saving,setSaving] = useState(false);
  const [detail,setDetail] = useState(null);
  const [onboard,setOnboard] = useState({display_name:'',business_type:'RETAIL',default_currency:'PKR',timezone:'Asia/Karachi',branch_name:'Main Branch',city:'',province:''});

  const request = useCallback((path,options={})=>api(path,{...options,token,businessId:options.businessId === null ? undefined : businessId}),[token,businessId]);
  const loadBusinesses = useCallback(async()=>{
    const [me,list] = await Promise.all([api('me',{token}),api('businesses',{token})]);
    setUser(me.user); setBusinesses(list.data || []);
    const saved = (list.data || []).find(b=>b.id===businessId);
    const selected = saved || (list.data || [])[0];
    if(selected){setBusinessId(selected.id);localStorage.setItem('businessId',selected.id);}
    else {setBusinessId('');localStorage.removeItem('businessId');}
  },[token,businessId]);

  useEffect(()=>{loadBusinesses().catch(e=>{if(e.status===401)signOut('login');else setError(e.message);}).finally(()=>setLoading(false));},[loadBusinesses,signOut]);

  const loadBusinessInfo = useCallback(async()=>{
    if(!businessId)return;
    try {
      const [b,s] = await Promise.all([request('business'),request('business/settings')]);
      setBusiness(b.data);setSettings(s.data);
    } catch(e){setError(e.message);}
  },[businessId,request]);

  useEffect(()=>{loadBusinessInfo();},[loadBusinessInfo]);

  const config = RESOURCES[page];
  const loadRows = useCallback(async()=>{
    if(!businessId || !config)return;
    setLoading(true);setError('');
    try {
      const result = await request(config.path,{query:{q:search,limit:50,offset:0,include_inactive:includeInactive?'true':undefined}});
      setRows(result.data || []);
    } catch(e){setError(e.message);setRows([]);}
    finally{setLoading(false);}
  },[businessId,config,request,search,includeInactive]);

  useEffect(()=>{if(config)loadRows();},[config,loadRows]);

  const refresh = async()=>{setNotice(''); if(config)await loadRows();else await loadBusinessInfo();};
  const openCreate = ()=>{setForm(Object.fromEntries((config?.fields || []).map(x=>[x.key,x.type==='boolean'?false:''])));setModal('create');};
  const openEdit = row=>{setForm({...row});setDetail(row);setModal('edit');};
  const submitResource = async e=>{
    e.preventDefault();if(!config)return;setSaving(true);setError('');
    try {
      const payload={};
      for(const field of config.fields){const v=form[field.key];if(v!==undefined && v!=='' && v!==null)payload[field.key]=field.type==='number'?Number(v):v;else if(field.type==='boolean' && v===false)payload[field.key]=false;}
      if(modal==='edit' && page==='units'){delete payload.code;delete payload.decimal_places;}
      const result=await request(config.path+(modal==='edit'?'/'+detail.id:''),{method:modal==='edit'?'PATCH':'POST',body:payload});
      setModal(null);setDetail(null);setNotice(modal==='edit'?'Changes saved successfully.':`${config.singular} created successfully.`);
      await loadRows();
    }catch(e){setError(e.message);}finally{setSaving(false);}
  };

  const createBusiness = async e=>{
    e.preventDefault();setSaving(true);setError('');
    try{
      const result=await api('businesses',{method:'POST',body:onboard,token});
      const id=result.data.id;setBusinesses(v=>[...v,result.data]);setBusinessId(id);localStorage.setItem('businessId',id);setPage('overview');setNotice('Your business workspace is ready.');
    }catch(e){setError(e.message);}finally{setSaving(false);}
  };

  const switchBusiness = id=>{setBusinessId(id);localStorage.setItem('businessId',id);setPage('overview');setError('');setNotice('Business workspace changed.');};
  const loadPriceHistory = async row=>{
    try{const result=await request(`catalog/products/${row.id}/price-history`);setDetail({...row,history:result.data||[]});setModal('history');}
    catch(e){setError(e.message);}
  };

  const stats = useMemo(()=>[
    {label:'Products',value:page==='products'?rows.length:'Manage catalogue',icon:'▤'},
    {label:'Customers',value:page==='customers'?rows.length:'Customer records',icon:'♧'},
    {label:'Suppliers',value:page==='suppliers'?rows.length:'Supplier records',icon:'♜'},
    {label:'Your access',value:business?.my_role || '—',icon:'♙'},
  ],[rows.length,page,business]);

  const navTo = id=>{setPage(id);setError('');setNotice('');setSearch('');setIncludeInactive(false);};
  const canWrite = ['OWNER','MANAGER','CASHIER'].includes(business?.my_role);
  const displayColumns = config?.columns || [];

  if(loading && !user) return <div className="flex min-h-screen items-center justify-center text-neutral-400"><span className="mr-3 h-5 w-5 animate-spin rounded-full border-2 border-neutral-700 border-t-saffron"/>Loading your workspace…</div>;

  if(!businessId) return <div className="min-h-screen bg-black px-5 py-10">
    <div className="mx-auto max-w-xl"><div className="mb-10 text-2xl font-extrabold">Karobar<span className="text-saffron">.</span></div>
      <div className="panel p-6 sm:p-8"><p className="mb-2 text-xs font-bold uppercase tracking-[.2em] text-saffron">Let's get started</p><h1 className="text-3xl font-extrabold">Create your business</h1><p className="mt-2 text-sm text-neutral-400">Set up your workspace. Your account will become its owner.</p>
        {error&&<p role="alert" className="mt-4 rounded-xl border border-red-900 bg-red-950/40 p-3 text-sm text-red-300">{error}</p>}
        <form onSubmit={createBusiness} className="mt-6 grid gap-4 sm:grid-cols-2">
          <label className="sm:col-span-2"><span className="field-label">Business name *</span><input className="field" required minLength="2" maxLength="160" value={onboard.display_name} onChange={e=>setOnboard({...onboard,display_name:e.target.value})} placeholder="e.g. Khan Traders"/></label>
          <label><span className="field-label">Business type</span><select className="field" value={onboard.business_type} onChange={e=>setOnboard({...onboard,business_type:e.target.value})}>{['RETAIL','WHOLESALE','RETAIL_WHOLESALE','SERVICES','OTHER'].map(v=><option key={v}>{v}</option>)}</select></label>
          <label><span className="field-label">Currency</span><input className="field" maxLength="3" value={onboard.default_currency} onChange={e=>setOnboard({...onboard,default_currency:e.target.value.toUpperCase()})}/></label>
          <label><span className="field-label">Primary branch</span><input className="field" value={onboard.branch_name} onChange={e=>setOnboard({...onboard,branch_name:e.target.value})}/></label>
          <label><span className="field-label">Timezone</span><input className="field" value={onboard.timezone} onChange={e=>setOnboard({...onboard,timezone:e.target.value})}/></label>
          <label><span className="field-label">City</span><input className="field" value={onboard.city} onChange={e=>setOnboard({...onboard,city:e.target.value})}/></label>
          <label><span className="field-label">Province</span><input className="field" value={onboard.province} onChange={e=>setOnboard({...onboard,province:e.target.value})}/></label>
          <button className="btn mt-2 w-full sm:col-span-2" disabled={saving}>{saving?'Creating workspace…':'Create workspace →'}</button>
        </form>
        <button className="mt-5 text-sm text-neutral-500 hover:text-white" onClick={()=>signOut()}>Sign out</button>
      </div>
    </div>
  </div>;

  return <div className="min-h-screen bg-[#080808]">
    <div className="flex min-h-screen">
      <aside className="hidden w-64 shrink-0 border-r border-neutral-900 bg-[#0b0b0b] p-4 lg:flex lg:flex-col">
        <div className="mb-8 flex items-center gap-2 px-2 pt-2"><span className="grid h-9 w-9 place-items-center rounded-xl bg-saffron text-lg font-black text-black">K</span><div><p className="text-lg font-extrabold leading-none">Karobar<span className="text-saffron">.</span></p><p className="mt-1 text-[10px] uppercase tracking-[.2em] text-neutral-500">Business workspace</p></div></div>
        <div className="mb-5 rounded-xl border border-neutral-800 bg-neutral-950 p-3"><p className="text-[10px] font-bold uppercase tracking-wider text-neutral-500">Current business</p><select className="mt-2 w-full truncate bg-transparent text-sm font-semibold outline-none" value={businessId} onChange={e=>switchBusiness(e.target.value)}>{businesses.map(b=><option className="bg-neutral-900" key={b.id} value={b.id}>{b.display_name}</option>)}</select><p className="mt-1 text-xs text-saffron">{business?.my_role || businesses.find(b=>b.id===businessId)?.my_role || 'Member'}</p></div>
        <nav className="flex-1 space-y-6 overflow-y-auto">{NAV.map(group=><div key={group.group}><p className="mb-2 px-3 text-[10px] font-bold tracking-[.18em] text-neutral-600">{group.group}</p><div className="space-y-1">{group.items.map(item=><button key={item.id} onClick={()=>navTo(item.id)} className={`nav-item ${page===item.id?'active':''}`}><span className="w-5 text-center text-base">{item.icon}</span>{item.label}</button>)}</div></div>)}</nav>
        <div className="mt-5 border-t border-neutral-900 pt-4"><div className="truncate px-2 text-sm font-semibold">{user?.name}</div><div className="truncate px-2 text-xs text-neutral-500">{user?.email}</div><button onClick={()=>signOut()} className="nav-item mt-3">↪ <span>Sign out</span></button></div>
      </aside>

      <main className="min-w-0 flex-1">
        <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 border-b border-neutral-900 bg-[#080808]/95 px-4 py-3 backdrop-blur sm:px-7">
          <div className="flex items-center gap-3"><span className="grid h-9 w-9 place-items-center rounded-xl bg-saffron font-black text-black lg:hidden">K</span><div><p className="text-sm font-bold">{TITLES[page] || 'Overview'}</p><p className="text-xs text-neutral-500">{business?.display_name || 'Your business'}</p></div></div>
          <div className="flex items-center gap-2"><select className="max-w-[170px] rounded-lg border border-neutral-800 bg-neutral-950 px-2 py-2 text-xs lg:hidden" value={page} onChange={e=>navTo(e.target.value)}>{NAV.flatMap(g=>g.items).map(i=><option key={i.id} value={i.id}>{i.label}</option>)}</select><button className="btn-secondary px-3 py-2 text-xs" onClick={refresh}>↻ <span className="hidden sm:inline">Refresh</span></button><div className="hidden h-9 w-9 place-items-center rounded-full border border-neutral-700 bg-neutral-900 text-sm font-bold text-saffron sm:grid">{user?.name?.[0]?.toUpperCase()||'U'}</div></div>
        </header>

        <div className="mx-auto max-w-[1500px] p-4 sm:p-7">
          {error&&<div role="alert" className="mb-5 flex items-start justify-between gap-3 rounded-xl border border-red-900/70 bg-red-950/30 p-3 text-sm text-red-300"><span>{error}</span><button onClick={()=>setError('')} className="text-red-200">×</button></div>}
          {notice&&<div className="mb-5 flex items-center justify-between rounded-xl border border-emerald-900/60 bg-emerald-950/20 p-3 text-sm text-emerald-300"><span>{notice}</span><button onClick={()=>setNotice('')}>×</button></div>}

          {page==='overview'&&<div>
            <div className="mb-7 flex flex-wrap items-end justify-between gap-4"><div><p className="mb-2 text-xs font-bold uppercase tracking-[.2em] text-saffron">Your command centre</p><h1 className="text-3xl font-extrabold sm:text-4xl">Good to see you, {user?.name?.split(' ')[0] || 'there'}.</h1><p className="mt-2 text-sm text-neutral-400">Here's your business workspace at a glance.</p></div><span className="rounded-full border border-neutral-800 px-3 py-1.5 text-xs text-neutral-400">{business?.business_type?.replaceAll('_',' ') || 'Business'} · {business?.default_currency || 'PKR'}</span></div>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{stats.map((s,i)=><div className="panel p-5" key={s.label}><div className="flex items-center justify-between"><p className="text-sm text-neutral-400">{s.label}</p><span className="text-xl text-saffron">{s.icon}</span></div><p className="mt-4 text-2xl font-extrabold">{s.value}</p></div>)}</div>
            <div className="mt-6 grid gap-4 xl:grid-cols-[1.4fr_1fr]"><section className="panel p-5"><div className="flex items-center justify-between"><div><h2 className="font-bold">Workspace modules</h2><p className="mt-1 text-xs text-neutral-500">Available backend functionality</p></div><span className="rounded-full bg-[#251a0b] px-3 py-1 text-xs text-saffron">Phase 02</span></div><div className="mt-5 grid gap-2 sm:grid-cols-2">{[['Products','products','Product catalogue and pricing'],['Customers','customers','Customer records and consent'],['Suppliers','suppliers','Supplier contacts and payment terms'],['Branches','branches','Branch and location management'],['Team access','members','Memberships and role controls'],['Activity log','audit-logs','Auditable business changes']].map(([title,id,desc])=><button key={id} onClick={()=>navTo(id)} className="rounded-xl border border-neutral-800 bg-neutral-950 p-4 text-left transition hover:border-saffron/50"><p className="font-semibold">{title}<span className="float-right text-saffron">↗</span></p><p className="mt-1 text-xs text-neutral-500">{desc}</p></button>)}</div></section><section className="panel p-5"><h2 className="font-bold">Business details</h2><div className="mt-4 space-y-4 text-sm">{[['Business',business?.display_name],['Business type',business?.business_type],['Currency',business?.default_currency],['Timezone',business?.timezone],['Your role',business?.my_role]].map(([k,v])=><div className="flex justify-between gap-3 border-b border-neutral-900 pb-3" key={k}><span className="text-neutral-500">{k}</span><span className="text-right font-medium">{nice(v)}</span></div>)}</div><button onClick={()=>navTo('business')} className="btn-secondary mt-5 w-full">Manage business profile</button></section></div>
            <p className="mt-6 text-xs text-neutral-600">Orders, sales, purchases and inventory movements are not exposed by the current backend phase yet. This dashboard only presents implemented API functionality.</p>
          </div>}

          {config&&<section>
            <div className="mb-5 flex flex-wrap items-end justify-between gap-4"><div><p className="mb-1 text-xs font-bold uppercase tracking-[.18em] text-saffron">Manage your business</p><h1 className="text-3xl font-extrabold">{config.title}</h1><p className="mt-1 text-sm text-neutral-500">Create, search, review and update {config.title.toLowerCase()}.</p></div>{(page!=='units'||business?.my_role==='OWNER'||business?.my_role==='MANAGER')&&<button className="btn" onClick={openCreate}>＋ Add {config.singular}</button>}</div>
            <div className="panel overflow-hidden"><div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-800 p-4"><div className="relative min-w-[220px] flex-1 sm:max-w-sm"><input className="field pl-9" value={search} onChange={e=>setSearch(e.target.value)} placeholder={`Search ${config.title.toLowerCase()}…`}/><span className="absolute left-3 top-3 text-neutral-500">⌕</span></div><label className="flex items-center gap-2 text-xs text-neutral-400"><input type="checkbox" checked={includeInactive} onChange={e=>setIncludeInactive(e.target.checked)} className="accent-[#ff9900]"/> Include inactive</label><span className="text-xs text-neutral-500">{rows.length} records</span></div>
              {loading?<div className="p-12 text-center text-sm text-neutral-500">Loading records…</div>:rows.length===0?<div className="p-12 text-center"><p className="font-semibold">Nothing here yet</p><p className="mt-1 text-sm text-neutral-500">Add your first {config.singular} to get started.</p></div>:<div className="table-wrap"><table className="data-table"><thead><tr>{displayColumns.map(c=><th key={c}>{c.replaceAll('_',' ')}</th>)}<th>Actions</th></tr></thead><tbody>{rows.map(row=><tr key={row.id}>{displayColumns.map(c=><td key={c}><span className={c==='is_active'||c==='status'?(row[c]===true||row[c]==='ACTIVE'?'text-emerald-400':'text-neutral-500'):''}>{nice(row[c])}</span></td>)}<td><div className="flex gap-2"><button className="text-xs font-semibold text-saffron hover:underline" onClick={()=>openEdit(row)}>Edit</button>{page==='products'&&<button className="text-xs text-neutral-400 hover:text-white" onClick={()=>loadPriceHistory(row)}>Price history</button>}</div></td></tr>)}</tbody></table></div>}
            </div>
          </section>}

          {page==='business'&&<section className="max-w-3xl"><div className="mb-5"><p className="text-xs font-bold uppercase tracking-[.18em] text-saffron">Workspace</p><h1 className="mt-1 text-3xl font-extrabold">Business profile</h1><p className="mt-2 text-sm text-neutral-500">Update the public identity and core settings of this business.</p></div><div className="panel p-5"><form onSubmit={async e=>{e.preventDefault();setSaving(true);try{const body={display_name:form.display_name??business.display_name,legal_name:form.legal_name??business.legal_name??null,business_type:form.business_type??business.business_type,timezone:form.timezone??business.timezone};const r=await request('business',{method:'PATCH',body});setBusiness(r.data);setNotice('Business profile updated.');}catch(err){setError(err.message);}finally{setSaving(false);}}} className="grid gap-4 sm:grid-cols-2">{[f('display_name','Display name',{required:true}),f('legal_name','Legal name'),f('business_type','Business type',{type:'select',options:['RETAIL','WHOLESALE','RETAIL_WHOLESALE','SERVICES','OTHER']}),f('timezone','Timezone')].map(field=><Field key={field.key} field={field} value={form[field.key]??business?.[field.key]??''} onChange={(k,v)=>setForm({...form,[k]:v})}/>)}<button className="btn sm:col-span-2" disabled={saving||business?.my_role!=='OWNER'}>{saving?'Saving…':'Save profile'}</button>{business?.my_role!=='OWNER'&&<p className="text-xs text-neutral-500 sm:col-span-2">Only the business owner can change these details.</p>}</form></div></section>}

          {page==='members'&&<Members request={request} role={business?.my_role} branches={[]} onError={setError} onNotice={setNotice}/>}
          {page==='settings'&&<section className="max-w-3xl"><div className="mb-5"><p className="text-xs font-bold uppercase tracking-[.18em] text-saffron">Administration</p><h1 className="mt-1 text-3xl font-extrabold">Business settings</h1></div><div className="panel p-5"><form onSubmit={async e=>{e.preventDefault();setSaving(true);try{const body={};for(const key of ['timezone','locale','daily_close_time','default_credit_days','default_low_stock_threshold','allow_negative_stock']){const value=Object.hasOwn(form,key)?form[key]:settings[key];if(value!==undefined&&value!==null&&value!=='')body[key]=key==='default_credit_days'?Number(value):key==='default_low_stock_threshold'?String(value):value;}const r=await request('business/settings',{method:'PATCH',body});setSettings(r.data);setNotice('Settings saved.');}catch(err){setError(err.message);}finally{setSaving(false);}}} className="grid gap-4 sm:grid-cols-2">{[f('timezone','Timezone'),f('locale','Locale (e.g. en-PK)'),f('daily_close_time','Daily close time'),f('default_credit_days','Default credit days',{type:'number'}),f('default_low_stock_threshold','Default low stock threshold',{type:'number'}),f('allow_negative_stock','Allow negative stock',{type:'boolean'})].map(field=><Field key={field.key} field={field} value={form[field.key]??settings?.[field.key]??''} onChange={(k,v)=>setForm({...form,[k]:v})}/>)}<button className="btn sm:col-span-2" disabled={saving||business?.my_role!=='OWNER'}>{saving?'Saving…':'Save settings'}</button>{business?.my_role!=='OWNER'&&<p className="text-xs text-neutral-500 sm:col-span-2">Only the business owner can change settings.</p>}</form></div></section>}

          {page==='audit-logs'&&<Audit request={request}/>}
        </div>
      </main>
    </div>

    {modal==='create'||modal==='edit'?<Modal title={`${modal==='edit'?'Edit':'Add'} ${config?.singular||'record'}`} onClose={()=>setModal(null)}><form onSubmit={submitResource} className="grid gap-4 sm:grid-cols-2">{(config?.fields||[]).filter(field=>modal!=='edit'||!(page==='units'&&['code','decimal_places'].includes(field.key))).map(field=><div key={field.key} className={field.type==='textarea'?'sm:col-span-2':''}><Field field={field} value={form[field.key]} onChange={(k,v)=>setForm({...form,[k]:v})}/></div>)}<div className="mt-2 flex justify-end gap-2 sm:col-span-2"><button type="button" className="btn-secondary" onClick={()=>setModal(null)}>Cancel</button><button className="btn" disabled={saving}>{saving?'Saving…':modal==='edit'?'Save changes':'Create record'}</button></div></form></Modal>:null}
    {modal==='history'&&<Modal title="Product price history" onClose={()=>setModal(null)}><p className="mb-4 text-sm text-neutral-400">{detail?.name} · SKU {detail?.sku}</p>{!detail?.history?.length?<p className="py-8 text-center text-sm text-neutral-500">No price changes recorded yet.</p>:<div className="table-wrap"><table className="data-table"><thead><tr><th>Old price</th><th>New price</th><th>Reason</th><th>Changed</th></tr></thead><tbody>{detail.history.map(item=><tr key={item.id}><td>{money(item.old_selling_price,business?.default_currency)}</td><td>{money(item.new_selling_price,business?.default_currency)}</td><td>{nice(item.reason)}</td><td>{date(item.effective_at)}</td></tr>)}</tbody></table></div>}</Modal>}
  </div>;
}

function Members({request,role,onError,onNotice}){
  const [members,setMembers]=useState([]);const [loading,setLoading]=useState(true);const [email,setEmail]=useState('');const [roleCode,setRoleCode]=useState('STAFF');const [saving,setSaving]=useState(false);
  const load=useCallback(async()=>{setLoading(true);try{const r=await request('business/members');setMembers(r.data||[]);}catch(e){onError(e.message);}finally{setLoading(false);}},[request,onError]);
  useEffect(()=>{load();},[load]);
  const add=async e=>{e.preventDefault();setSaving(true);try{await request('business/members',{method:'POST',body:{email,role_code:roleCode}});setEmail('');onNotice('Team member added.');await load();}catch(e){onError(e.message);}finally{setSaving(false);}};
  const update=async(m,patch)=>{try{await request('business/members/'+m.id,{method:'PATCH',body:patch});onNotice('Membership updated.');await load();}catch(e){onError(e.message);}};
  return <section><div className="mb-5"><p className="text-xs font-bold uppercase tracking-[.18em] text-saffron">Workspace</p><h1 className="mt-1 text-3xl font-extrabold">Team & access</h1><p className="mt-2 text-sm text-neutral-500">Invite existing Karobar accounts and manage their business roles.</p></div>{role==='OWNER'&&<form onSubmit={add} className="panel mb-5 flex flex-wrap items-end gap-3 p-4"><label className="min-w-[220px] flex-1"><span className="field-label">Registered user email</span><input className="field" type="email" required value={email} onChange={e=>setEmail(e.target.value)} placeholder="person@example.com"/></label><label><span className="field-label">Role</span><select className="field" value={roleCode} onChange={e=>setRoleCode(e.target.value)}>{['MANAGER','CASHIER','STAFF'].map(v=><option key={v}>{v}</option>)}</select></label><button className="btn" disabled={saving}>{saving?'Adding…':'＋ Add member'}</button><p className="w-full text-xs text-neutral-500">The person must already have registered for Karobar before you can add them.</p></form>}<div className="panel overflow-hidden">{loading?<p className="p-8 text-center text-sm text-neutral-500">Loading team…</p>:<div className="table-wrap"><table className="data-table"><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th>Actions</th></tr></thead><tbody>{members.map(m=><tr key={m.id}><td className="font-semibold text-white">{m.full_name}</td><td>{m.email}</td><td>{role==='OWNER'&&m.role_code!=='OWNER'?<select className="rounded-lg border border-neutral-800 bg-neutral-950 p-2 text-xs" value={m.role_code} onChange={e=>update(m,{role_code:e.target.value})}>{['MANAGER','CASHIER','STAFF'].map(v=><option key={v}>{v}</option>)}</select>:m.role_code}</td><td>{m.status}</td><td>{role==='OWNER'&&m.role_code!=='OWNER'&&m.status!=='REMOVED'?<button className="text-xs text-red-400 hover:underline" onClick={()=>update(m,{status:'REMOVED'})}>Remove</button>:<span className="text-xs text-neutral-600">—</span>}</td></tr>)}</tbody></table></div>}</div></section>;
}

function Audit({request}){
  const [rows,setRows]=useState([]);const [loading,setLoading]=useState(true);const [entity,setEntity]=useState('');
  useEffect(()=>{let active=true;setLoading(true);request('audit-logs',{query:{limit:100,offset:0,entity_type:entity}}).then(r=>{if(active)setRows(r.data||[]);}).catch(()=>{if(active)setRows([]);}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};},[request,entity]);
  return <section><div className="mb-5"><p className="text-xs font-bold uppercase tracking-[.18em] text-saffron">Administration</p><h1 className="mt-1 text-3xl font-extrabold">Activity log</h1><p className="mt-2 text-sm text-neutral-500">A record of changes made across this business.</p></div><div className="panel overflow-hidden"><div className="border-b border-neutral-800 p-4"><input className="field max-w-xs" value={entity} onChange={e=>setEntity(e.target.value)} placeholder="Filter by entity type…"/></div>{loading?<p className="p-8 text-center text-sm text-neutral-500">Loading activity…</p>:rows.length===0?<p className="p-8 text-center text-sm text-neutral-500">No activity found.</p>:<div className="divide-y divide-neutral-900">{rows.map(row=><div key={row.id} className="flex flex-wrap items-start justify-between gap-3 p-4"><div><p className="font-semibold">{row.action}</p><p className="mt-1 text-xs text-neutral-500">{row.actor_name||'System'} · {row.entity_type} · {row.entity_id}</p></div><time className="text-xs text-neutral-500">{date(row.occurred_at)}</time></div>)}</div>}</div></section>;
}
