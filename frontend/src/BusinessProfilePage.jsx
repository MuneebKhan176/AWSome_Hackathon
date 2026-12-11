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
    <section className="max-w-4xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-[.18em] text-saffron">Workspace · Profile &amp; Branding</p>
          <h1 className="mt-1 text-3xl font-extrabold">Business profile &amp; logo</h1>
          <p className="mt-2 text-sm text-neutral-400">
            Update your profile picture (used as your Business Logo across the workspace and storefront) and edit your business &amp; website details.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-secondary text-xs" onClick={() => onNavigate?.('branches')}>
            Branches
          </button>
          <button type="button" className="btn-secondary text-xs" onClick={() => onNavigate?.('payment-accounts')}>
            Wallets &amp; accounts
          </button>
          <button type="button" className="btn-secondary text-xs" onClick={() => onNavigate?.('members')}>
            Team &amp; access
          </button>
          <button type="button" className="btn-secondary text-xs" onClick={() => onNavigate?.('settings')}>
            Settings
          </button>
        </div>
      </div>

      {/* Business Logo / Profile Picture Card */}
      <div className="panel p-5 sm:p-6">
        <div className="flex flex-wrap items-center gap-6">
          <div className="relative flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-2xl border-2 border-neutral-800 bg-neutral-950">
            {activeLogoSrc ? (
              <img
                src={activeLogoSrc}
                alt={`${business?.display_name || 'Business'} logo`}
                className="h-full w-full object-cover"
              />
            ) : (
              <span className="text-3xl font-black text-saffron">
                {business?.display_name?.[0]?.toUpperCase() || user?.name?.[0]?.toUpperCase() || 'K'}
              </span>
            )}
          </div>

          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold text-white">Profile picture &amp; Business logo</h2>
              <span className="rounded-full border border-saffron/40 bg-[#251a0b] px-2.5 py-0.5 text-[11px] font-semibold text-saffron">
                PNG or JPEG
              </span>
            </div>
            <p className="text-xs text-neutral-400">
              Upload a PNG or JPEG image (up to 10 MB). It becomes your workspace profile icon, business logo, and public storefront badge.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              {isOwner ? (
                <>
                  <label className="btn cursor-pointer px-4 py-2 text-xs">
                    {uploadingLogo ? 'Uploading logo…' : activeLogoSrc ? 'Change logo (PNG/JPEG)' : 'Upload logo (PNG/JPEG)'}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,.png,.jpg,.jpeg"
                      disabled={uploadingLogo}
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) handleLogoSelect(file);
                        e.target.value = '';
                      }}
                    />
                  </label>
                  {(activeLogoSrc || prefs.logo_s3_key) && (
                    <button
                      type="button"
                      disabled={uploadingLogo}
                      onClick={handleRemoveLogo}
                      className="rounded-xl border border-neutral-800 px-3 py-2 text-xs text-red-400 hover:border-red-800 hover:bg-red-950/30"
                    >
                      Remove logo
                    </button>
                  )}
                </>
              ) : (
                <p className="text-xs text-neutral-500">Only the business owner can change the business logo.</p>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Unified Business Identity + Website / Public Profile Editor */}
      <form onSubmit={handleSubmit} className="space-y-6">
        <div className="panel grid gap-4 p-5 sm:grid-cols-2 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 sm:col-span-2">
            <div>
              <h2 className="text-base font-bold text-white">Business identity</h2>
              <p className="text-xs text-neutral-500">Core details for your workspace ({business?.default_currency || 'PKR'} · slug: {business?.slug})</p>
            </div>
            <span className="rounded-full border border-neutral-800 bg-neutral-950 px-3 py-1 text-xs text-neutral-400">
              Role: <strong className="text-saffron">{business?.my_role}</strong>
            </span>
          </div>

          <label className="block">
            <span className="field-label">Display name *</span>
            <input
              required
              minLength={2}
              maxLength={160}
              disabled={!isOwner}
              className="field"
              value={val('display_name')}
              onChange={(e) => setForm({ ...form, display_name: e.target.value })}
            />
          </label>

          <label className="block">
            <span className="field-label">Legal name</span>
            <input
              maxLength={200}
              disabled={!isOwner}
              className="field"
              placeholder="Registered legal name (optional)"
              value={val('legal_name')}
              onChange={(e) => setForm({ ...form, legal_name: e.target.value })}
            />
          </label>

          <label className="block">
            <span className="field-label">Business type</span>
            <select
              disabled={!isOwner}
              className="field"
              value={val('business_type')}
              onChange={(e) => setForm({ ...form, business_type: e.target.value })}
            >
              {BUSINESS_TYPES.map((bt) => (
                <option key={bt} value={bt}>{bt.replaceAll('_', ' ')}</option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="field-label">Timezone</span>
            <input
              disabled={!isOwner}
              className="field"
              value={val('timezone')}
              onChange={(e) => setForm({ ...form, timezone: e.target.value })}
            />
          </label>
        </div>

        <div className="panel grid gap-4 p-5 sm:grid-cols-2 sm:p-6">
          <div className="sm:col-span-2">
            <h2 className="text-base font-bold text-white">Website &amp; public storefront profile</h2>
            <p className="mt-1 text-xs text-neutral-500">
              Edit your public website URL, contact channels, and marketplace visibility shown to customers.
            </p>
          </div>

          <label className="flex h-11 items-center gap-3 rounded-xl border border-neutral-800 bg-neutral-950 px-3 sm:col-span-2">
            <input
              type="checkbox"
              disabled={!isOwner}
              checked={Boolean(prefVal('public_profile_enabled'))}
              onChange={(e) => setForm({ ...form, pref_public_profile_enabled: e.target.checked })}
              className="h-4 w-4 accent-[#ff9900]"
            />
            <span className="text-sm text-neutral-200">Show business in public customer marketplace &amp; directory</span>
          </label>

          <label className="block">
            <span className="field-label">Website URL</span>
            <input
              disabled={!isOwner}
              className="field"
              placeholder="https://yourstore.example.com"
              value={prefVal('public_website')}
              onChange={(e) => setForm({ ...form, pref_public_website: e.target.value })}
            />
          </label>

          <label className="block">
            <span className="field-label">Public email</span>
            <input
              type="email"
              disabled={!isOwner}
              className="field"
              placeholder="contact@yourstore.com"
              value={prefVal('public_email')}
              onChange={(e) => setForm({ ...form, pref_public_email: e.target.value })}
            />
          </label>

          <label className="block">
            <span className="field-label">Public phone</span>
            <input
              disabled={!isOwner}
              className="field"
              placeholder="+92 300 1234567"
              value={prefVal('public_phone')}
              onChange={(e) => setForm({ ...form, pref_public_phone: e.target.value })}
            />
          </label>

          <label className="block">
            <span className="field-label">WhatsApp</span>
            <input
              disabled={!isOwner}
              className="field"
              placeholder="+92 300 1234567"
              value={prefVal('public_whatsapp')}
              onChange={(e) => setForm({ ...form, pref_public_whatsapp: e.target.value })}
            />
          </label>

          <label className="block">
            <span className="field-label">City</span>
            <input
              disabled={!isOwner}
              className="field"
              placeholder="Lahore"
              value={prefVal('public_city')}
              onChange={(e) => setForm({ ...form, pref_public_city: e.target.value })}
            />
          </label>

          <label className="block">
            <span className="field-label">Address</span>
            <input
              disabled={!isOwner}
              className="field"
              placeholder="Shop #12, Main Market"
              value={prefVal('public_address')}
              onChange={(e) => setForm({ ...form, pref_public_address: e.target.value })}
            />
          </label>

          <label className="block sm:col-span-2">
            <span className="field-label">About your business (public description)</span>
            <textarea
              rows={3}
              disabled={!isOwner}
              className="field"
              placeholder="Describe what your business sells and delivery/pickup details…"
              value={prefVal('public_description')}
              onChange={(e) => setForm({ ...form, pref_public_description: e.target.value })}
            />
          </label>

          <div className="flex flex-wrap items-center justify-between gap-3 sm:col-span-2">
            {!isOwner ? (
              <p className="text-xs text-neutral-500">Only the business owner can update profile and website settings.</p>
            ) : (
              <span className="text-xs text-neutral-500">Changes apply to your workspace and public store profile.</span>
            )}
            <button className="btn" disabled={saving || !isOwner}>
              {saving ? 'Saving profile…' : 'Save profile & website info'}
            </button>
          </div>
        </div>
      </form>
    </section>
  );
}
