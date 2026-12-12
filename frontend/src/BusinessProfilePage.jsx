import { useEffect, useState } from 'react';
import { uploadMedia } from './api';

const BUSINESS_TYPES = ['RETAIL', 'WHOLESALE', 'RETAIL_WHOLESALE', 'SERVICES', 'OTHER'];

export default function BusinessProfilePage({
  business,
  settings,
  user,
  logoUrl,
  token,
  request,
  onSaved,
  onError,
  onNotice,
  onNavigate,
}) {
  const isOwner = business?.my_role === 'OWNER';
  const prefs = settings?.preferences || {};

  const [form, setForm] = useState({});
  const [saving, setSaving] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [localPreview, setLocalPreview] = useState('');

  useEffect(() => {
    setForm({});
    setLocalPreview('');
  }, [business?.id]);

  const val = (k) => (Object.hasOwn(form, k) ? form[k] : business?.[k] ?? '');
  const prefVal = (k) => (
    Object.hasOwn(form, `pref_${k}`)
      ? form[`pref_${k}`]
      : prefs?.[k] ?? (k === 'public_profile_enabled' ? false : '')
  );

  const activeLogoSrc = localPreview || logoUrl || '';

  const handleLogoSelect = async (file) => {
    if (!file || !isOwner) return;
    const mime = file.type === 'image/jpg' ? 'image/jpeg' : file.type;
    if (!['image/png', 'image/jpeg'].includes(mime)) {
      onError('Business logo must be a PNG or JPEG image.');
      return;
    }
    setUploadingLogo(true);
    onError('');
    const preview = URL.createObjectURL(file);
    setLocalPreview(preview);
    try {
      const uploaded = await uploadMedia({
        file,
        purpose: 'BUSINESS_LOGO',
        token,
        businessId: business.id,
      });
      const nextPrefs = { ...prefs, logo_s3_key: uploaded.key };
      const settingsRes = await request('business/settings', {
        method: 'PATCH',
        body: { preferences: nextPrefs },
      });
      await onSaved?.({ settings: settingsRes.data, refresh: true });
      onNotice('Profile picture updated and applied as your Business Logo.');
    } catch (err) {
      setLocalPreview('');
      onError(err.message);
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleRemoveLogo = async () => {
    if (!isOwner) return;
    setUploadingLogo(true);
    onError('');
    try {
      const nextPrefs = { ...prefs };
      delete nextPrefs.logo_s3_key;
      const settingsRes = await request('business/settings', {
        method: 'PATCH',
        body: { preferences: nextPrefs },
      });
      setLocalPreview('');
      await onSaved?.({ settings: settingsRes.data, refresh: true });
      onNotice('Business logo removed.');
    } catch (err) {
      onError(err.message);
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!isOwner) return;
    setSaving(true);
    onError('');
    try {
      const bizBody = {
        display_name: String(val('display_name') || '').trim(),
        legal_name: val('legal_name') ? String(val('legal_name')).trim() : null,
        business_type: val('business_type') || 'RETAIL',
        timezone: String(val('timezone') || 'Asia/Karachi').trim(),
      };

      const nextPrefs = { ...prefs };
      nextPrefs.public_profile_enabled = Boolean(prefVal('public_profile_enabled'));
      for (const pk of [
        'public_website',
        'public_email',
        'public_phone',
        'public_whatsapp',
        'public_city',
        'public_address',
        'public_description',
      ]) {
        const raw = prefVal(pk);
        if (raw !== undefined && raw !== null && String(raw).trim() !== '') {
          nextPrefs[pk] = String(raw).trim();
        } else {
          delete nextPrefs[pk];
        }
      }

      const [bizRes, settingsRes] = await Promise.all([
        request('business', { method: 'PATCH', body: bizBody }),
        request('business/settings', { method: 'PATCH', body: { preferences: nextPrefs } }),
      ]);

      setForm({});
      await onSaved?.({ business: bizRes.data, settings: settingsRes.data, refresh: true });
      onNotice('Business profile and website details updated.');
    } catch (err) {
      onError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="workspace-profile-page w-full space-y-6">
      <div className="workspace-profile-heading flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="text-[10px] font-extrabold uppercase tracking-[.22em] text-saffron">Workspace / Business profile</p>
          <h1 className="mt-2 text-2xl font-extrabold tracking-tight text-white sm:text-3xl">Business identity</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-neutral-400">
            Keep your business details, brand image, and customer-facing information accurate in one place.
          </p>
        </div>
        <span className={isOwner ? 'workspace-access-pill workspace-access-owner' : 'workspace-access-pill'}>
          <span className="workspace-access-dot" />
          {isOwner ? 'Owner access' : 'View only'}
        </span>
      </div>

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.55fr)_minmax(280px,.78fr)]">
        <form onSubmit={handleSubmit} className="min-w-0 space-y-5">
          <section className="workspace-profile-card">
            <div className="workspace-section-heading">
              <div className="workspace-section-index">01</div>
              <div className="min-w-0">
                <h2 className="text-base font-extrabold text-white">Business information</h2>
                <p className="mt-1 text-xs leading-5 text-neutral-500">The core details used across your workspace.</p>
              </div>
            </div>

            <div className="mt-6 grid gap-x-4 gap-y-5 sm:grid-cols-2">
              <label className="block min-w-0">
                <span className="field-label">Business display name *</span>
                <input
                  required minLength={2} maxLength={160} disabled={!isOwner}
                  className="field" value={val('display_name')}
                  onChange={(e) => setForm({ ...form, display_name: e.target.value })}
                  placeholder="Your business name"
                />
              </label>

              <label className="block min-w-0">
                <span className="field-label">Registered legal name</span>
                <input
                  maxLength={200} disabled={!isOwner} className="field"
                  placeholder="Legal name (optional)" value={val('legal_name')}
                  onChange={(e) => setForm({ ...form, legal_name: e.target.value })}
                />
              </label>

              <label className="block min-w-0">
                <span className="field-label">Business type</span>
                <select disabled={!isOwner} className="field" value={val('business_type')} onChange={(e) => setForm({ ...form, business_type: e.target.value })}>
                  {BUSINESS_TYPES.map((bt) => <option key={bt} value={bt}>{bt.replaceAll('_', ' ')}</option>)}
                </select>
              </label>

              <label className="block min-w-0">
                <span className="field-label">Business timezone</span>
                <input
                  disabled={!isOwner} className="field" value={val('timezone')}
                  onChange={(e) => setForm({ ...form, timezone: e.target.value })}
                  placeholder="Asia/Karachi"
                />
              </label>
            </div>

            <div className="workspace-detail-strip mt-6">
              <span><span className="text-neutral-500">Currency</span><strong>{business?.default_currency || 'PKR'}</strong></span>
              <span><span className="text-neutral-500">Business ID</span><strong>{business?.slug || '—'}</strong></span>
            </div>
          </section>

          <section className="workspace-profile-card">
            <div className="workspace-section-heading">
              <div className="workspace-section-index">02</div>
              <div className="min-w-0">
                <h2 className="text-base font-extrabold text-white">Public storefront</h2>
                <p className="mt-1 text-xs leading-5 text-neutral-500">The details customers see when they discover your business.</p>
              </div>
            </div>

            <label className="workspace-visibility-control mt-6">
              <input
                type="checkbox" disabled={!isOwner}
                checked={Boolean(prefVal('public_profile_enabled'))}
                onChange={(e) => setForm({ ...form, pref_public_profile_enabled: e.target.checked })}
                className="workspace-toggle-input"
              />
              <span className="workspace-toggle-track" aria-hidden="true"><span /></span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-bold text-white">Show in customer marketplace</span>
                <span className="mt-1 block text-xs leading-5 text-neutral-500">Allow customers to find your business and browse its public listings.</span>
              </span>
              <span className={prefVal('public_profile_enabled') ? 'workspace-visibility-state is-visible' : 'workspace-visibility-state'}>
                {prefVal('public_profile_enabled') ? 'Visible' : 'Hidden'}
              </span>
            </label>

            <div className="mt-6 grid gap-x-4 gap-y-5 sm:grid-cols-2">
              <label className="block min-w-0">
                <span className="field-label">Website URL</span>
                <input disabled={!isOwner} className="field" placeholder="https://yourstore.com" value={prefVal('public_website')} onChange={(e) => setForm({ ...form, pref_public_website: e.target.value })} />
              </label>

              <label className="block min-w-0">
                <span className="field-label">Public email</span>
                <input type="email" disabled={!isOwner} className="field" placeholder="contact@yourstore.com" value={prefVal('public_email')} onChange={(e) => setForm({ ...form, pref_public_email: e.target.value })} />
              </label>

              <label className="block min-w-0">
                <span className="field-label">Public phone</span>
                <input disabled={!isOwner} className="field" placeholder="+92 300 1234567" value={prefVal('public_phone')} onChange={(e) => setForm({ ...form, pref_public_phone: e.target.value })} />
              </label>

              <label className="block min-w-0">
                <span className="field-label">WhatsApp number</span>
                <input disabled={!isOwner} className="field" placeholder="+92 300 1234567" value={prefVal('public_whatsapp')} onChange={(e) => setForm({ ...form, pref_public_whatsapp: e.target.value })} />
              </label>

              <label className="block min-w-0">
                <span className="field-label">City</span>
                <input disabled={!isOwner} className="field" placeholder="Lahore" value={prefVal('public_city')} onChange={(e) => setForm({ ...form, pref_public_city: e.target.value })} />
              </label>

              <label className="block min-w-0">
                <span className="field-label">Street address</span>
                <input disabled={!isOwner} className="field" placeholder="Shop #12, Main Market" value={prefVal('public_address')} onChange={(e) => setForm({ ...form, pref_public_address: e.target.value })} />
              </label>

              <label className="block min-w-0 sm:col-span-2">
                <span className="field-label">About your business</span>
                <textarea
                  rows={4} disabled={!isOwner} className="field resize-y"
                  placeholder="What you offer, what makes your store useful, and any pickup or delivery details…"
                  value={prefVal('public_description')}
                  onChange={(e) => setForm({ ...form, pref_public_description: e.target.value })}
                />
              </label>
            </div>
          </section>

          <div className="workspace-save-row">
            <div className="min-w-0">
              <p className="text-sm font-bold text-white">{isOwner ? 'Ready to update your profile?' : 'Profile access is read-only'}</p>
              <p className="mt-1 text-xs leading-5 text-neutral-500">
                {isOwner ? 'Your changes are applied to the workspace and public storefront.' : 'Ask the business owner to make changes to these details.'}
              </p>
            </div>
            <button className="btn shrink-0" disabled={saving || !isOwner}>
              {saving ? 'Saving changes…' : 'Save changes'}
              {!saving && <span aria-hidden="true">→</span>}
            </button>
          </div>
        </form>

        <aside className="min-w-0 space-y-5">
          <section className="workspace-profile-card workspace-brand-card">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-[10px] font-extrabold uppercase tracking-[.18em] text-saffron">Brand assets</p>
                <h2 className="mt-1 text-base font-extrabold text-white">Business logo</h2>
              </div>
              <span className="rounded-full border border-neutral-800 bg-[#0b0b0b] px-2.5 py-1 text-[10px] font-semibold text-neutral-400">PNG / JPEG</span>
            </div>

            <div className="workspace-logo-preview mt-5">
              <div className="workspace-logo-frame">
                {activeLogoSrc ? (
                  <img src={activeLogoSrc} alt={\`\${business?.display_name || 'Business'} logo\`} className="h-full w-full object-cover" />
                ) : (
                  <span>{business?.display_name?.[0]?.toUpperCase() || user?.name?.[0]?.toUpperCase() || 'K'}</span>
                )}
              </div>
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-white">{business?.display_name || 'Your business'}</p>
                <p className="mt-1 text-xs leading-5 text-neutral-500">Used across your workspace and public storefront.</p>
              </div>
            </div>

            <div className="mt-5 flex flex-col gap-2">
              {isOwner ? (
                <>
                  <label className="btn w-full cursor-pointer">
                    {uploadingLogo ? 'Uploading logo…' : activeLogoSrc ? 'Replace logo' : 'Upload logo'}
                    <input
                      type="file" accept="image/png,image/jpeg,.png,.jpg,.jpeg"
                      disabled={uploadingLogo} className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) handleLogoSelect(file);
                        e.target.value = '';
                      }}
                    />
                  </label>
                  {(activeLogoSrc || prefs.logo_s3_key) && (
                    <button type="button" disabled={uploadingLogo} onClick={handleRemoveLogo} className="workspace-remove-logo">
                      Remove logo
                    </button>
                  )}
                </>
              ) : (
                <p className="rounded-xl border border-neutral-800 bg-[#0a0a0a] p-3 text-xs leading-5 text-neutral-500">Only the business owner can replace the logo.</p>
              )}
            </div>
            <p className="mt-4 text-[10px] leading-5 text-neutral-600">Use a clear square image. Maximum file size: 10 MB.</p>
          </section>

          <section className="workspace-profile-card">
            <p className="text-[10px] font-extrabold uppercase tracking-[.18em] text-saffron">Profile at a glance</p>
            <h2 className="mt-1 text-base font-extrabold text-white">Workspace details</h2>
            <div className="mt-5 divide-y divide-neutral-800">
              <div className="workspace-summary-row"><span>Business type</span><strong>{String(business?.business_type || '—').replaceAll('_', ' ')}</strong></div>
              <div className="workspace-summary-row"><span>Your role</span><strong>{business?.my_role || 'Member'}</strong></div>
              <div className="workspace-summary-row"><span>Public listing</span><strong className={prefVal('public_profile_enabled') ? 'text-emerald-300' : 'text-neutral-400'}>{prefVal('public_profile_enabled') ? 'Enabled' : 'Disabled'}</strong></div>
            </div>
          </section>
        </aside>
      </div>
    </section>
  );
}
