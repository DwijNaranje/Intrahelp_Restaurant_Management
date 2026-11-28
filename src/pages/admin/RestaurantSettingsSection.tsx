import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Database,
  KeyRound,
  Save,
  ShieldCheck,
  Sliders,
  Upload,
} from 'lucide-react';
import { useDineStore } from '../../context/DineStoreContext';
import { OccupiedTablePolicy } from '../../types/restaurant';
import { DishVisual } from '../../components/FoodArtwork';
import { evaluatePasswordStrength } from '../../utils/ownerValidation';

export const RestaurantSettingsSection: React.FC = () => {
  const {
    restaurant: config,
    adminSession,
    isSupabaseMode,
    connectionStatus,
    updateRestaurantConfig,
    changeOwnerPassword,
    uploadImageAsset,
    showToast,
  } = useDineStore();

  const [name, setName] = useState(config.name);
  const [type, setType] = useState(config.type);
  const [description, setDescription] = useState(config.description);
  const [address, setAddress] = useState(config.address);
  const [city, setCity] = useState(config.city);
  const [phone, setPhone] = useState(config.phone);
  const [whatsappNumber, setWhatsappNumber] = useState(config.whatsappNumber);
  const [isDemoWhatsapp, setIsDemoWhatsapp] = useState(config.isDemoWhatsapp);
  const [openingHours, setOpeningHours] = useState(config.openingHours);
  const [logoMonogram, setLogoMonogram] = useState(config.logoMonogram);
  const [logoImage, setLogoImage] = useState(config.logoImage || '');
  const [coverImage, setCoverImage] = useState(config.coverImage || '');

  // Restaurant OS Operational Settings
  const [gstPercent, setGstPercent] = useState(String(config.gstPercent));
  const [serviceChargePercent, setServiceChargePercent] = useState(
    String(config.serviceChargePercent)
  );
  const [occupiedTablePolicy, setOccupiedTablePolicy] = useState<OccupiedTablePolicy>(
    config.occupiedTablePolicy
  );
  const [waiterCallCooldownSeconds, setWaiterCallCooldownSeconds] = useState(
    String(config.waiterCallCooldownSeconds)
  );
  const [undoWindowMinutes, setUndoWindowMinutes] = useState(String(config.undoWindowMinutes));

  const [error, setError] = useState('');

  // Owner Account Security (Change Password)
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordError, setPasswordError] = useState('');
  const [passwordSuccess, setPasswordSuccess] = useState('');

  useEffect(() => {
    setName(config.name);
    setType(config.type);
    setDescription(config.description);
    setAddress(config.address);
    setCity(config.city);
    setPhone(config.phone);
    setWhatsappNumber(config.whatsappNumber);
    setIsDemoWhatsapp(config.isDemoWhatsapp);
    setOpeningHours(config.openingHours);
    setLogoMonogram(config.logoMonogram);
    setLogoImage(config.logoImage || '');
    setCoverImage(config.coverImage || '');
    setGstPercent(String(config.gstPercent));
    setServiceChargePercent(String(config.serviceChargePercent));
    setOccupiedTablePolicy(config.occupiedTablePolicy);
    setWaiterCallCooldownSeconds(String(config.waiterCallCooldownSeconds));
    setUndoWindowMinutes(String(config.undoWindowMinutes));
    setError('');
  }, [config]);

  const handleUploadAsset = async (
    e: React.ChangeEvent<HTMLInputElement>,
    target: 'logo' | 'cover'
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const maxWidth = target === 'logo' ? 280 : 1200;
      const uploaded = await uploadImageAsset(file, 'branding', maxWidth);
      if (target === 'logo') {
        setLogoImage(uploaded.url);
      } else {
        setCoverImage(uploaded.url);
      }
      showToast({
        type: 'success',
        title:
          uploaded.storageProvider === 'supabase'
            ? target === 'logo'
              ? 'Logo uploaded to Supabase Storage'
              : 'Cover image uploaded to Supabase Storage'
            : target === 'logo'
              ? 'Logo ready'
              : 'Cover image ready',
        description: 'Click Save Changes to publish to your digital menu.',
      });
    } catch (err) {
      showToast({
        type: 'error',
        title: 'Image upload failed',
        description: err instanceof Error ? err.message : 'Unable to load image.',
      });
    } finally {
      e.target.value = '';
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!name.trim()) {
      setError('Restaurant name is required.');
      return;
    }
    if (!whatsappNumber.trim() || whatsappNumber.replace(/[^\d]/g, '').length < 10) {
      setError('Enter a valid WhatsApp number with country code (e.g. +91 90000 00001).');
      return;
    }

    const parsedGst = Math.max(0, Math.min(28, Number(gstPercent) || 0));
    const parsedService = Math.max(0, Math.min(20, Number(serviceChargePercent) || 0));
    const parsedCooldown = Math.max(15, Math.min(300, Number(waiterCallCooldownSeconds) || 60));
    const parsedUndo = Math.max(1, Math.min(60, Number(undoWindowMinutes) || 10));

    updateRestaurantConfig({
      name: name.trim(),
      type: type.trim(),
      description: description.trim(),
      address: address.trim(),
      city: city.trim(),
      phone: phone.trim(),
      whatsappNumber: whatsappNumber.trim(),
      isDemoWhatsapp,
      openingHours: openingHours.trim(),
      logoMonogram: logoMonogram.trim().slice(0, 3).toUpperCase() || 'SG',
      logoImage: logoImage || undefined,
      coverImage: coverImage || undefined,
      gstPercent: parsedGst,
      serviceChargePercent: parsedService,
      paymentMode: 'pay_after_meal',
      occupiedTablePolicy,
      waiterCallCooldownSeconds: parsedCooldown,
      undoWindowMinutes: parsedUndo,
    });
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError('');
    setPasswordSuccess('');

    const strength = evaluatePasswordStrength(newPassword);
    if (!strength.isStrong) {
      setPasswordError(strength.firstError || 'Please choose a stronger password.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('Passwords do not match.');
      return;
    }

    setPasswordBusy(true);
    try {
      const result = await changeOwnerPassword(newPassword);
      if (!result.ok) {
        setPasswordError(result.error || 'Unable to update Owner password.');
      } else {
        setNewPassword('');
        setConfirmPassword('');
        setPasswordSuccess('Owner password updated successfully.');
      }
    } finally {
      setPasswordBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <form onSubmit={handleSubmit} className="space-y-6">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
          <div>
            <h1 className="font-display text-2xl font-semibold text-[#1C1917]">
              Restaurant Settings &amp; Rules
            </h1>
            <p className="mt-1 text-sm text-[#57534E]">
              Configure branding, tax rates, table session rules, WhatsApp destination, and sync
              architecture for{' '}
              <strong className="font-semibold text-[#1C1917]">{config.name}</strong>.
            </p>
          </div>

          <button
            type="submit"
            className="inline-flex items-center gap-2 self-start rounded-lg bg-[#EA580C] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#C2410C] sm:self-auto whitespace-nowrap"
          >
            <Save className="h-4 w-4" />
            Save Changes
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] px-4 py-3 text-xs font-medium text-[#B91C1C]"
          >
            {error}
          </div>
        )}

        {/* Tax, Billing Workflow & Dining Floor Rules */}
        <div className="rounded-xl border border-[#E7E0D6] bg-white p-6">
          <div className="flex items-center gap-2">
            <Sliders className="h-4 w-4 text-[#EA580C]" />
            <h2 className="text-base font-semibold text-[#1C1917]">
              Billing Tax &amp; Dining Floor Rules
            </h2>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            <div>
              <label htmlFor="settings-gst" className="block text-xs font-medium text-[#57534E]">
                GST Rate (%)
              </label>
              <input
                id="settings-gst"
                type="number"
                min={0}
                max={28}
                step="0.5"
                value={gstPercent}
                onChange={(e) => setGstPercent(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3.5 py-2 font-mono text-sm text-[#1C1917] tabular-nums focus:border-[#EA580C] focus:bg-white focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="settings-service" className="block text-xs font-medium text-[#57534E]">
                Optional Service Charge (%)
              </label>
              <input
                id="settings-service"
                type="number"
                min={0}
                max={20}
                step="0.5"
                value={serviceChargePercent}
                onChange={(e) => setServiceChargePercent(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3.5 py-2 font-mono text-sm text-[#1C1917] tabular-nums focus:border-[#EA580C] focus:bg-white focus:outline-none"
              />
            </div>

            <div>
              <span className="block text-xs font-medium text-[#57534E]">
                Customer Payment Workflow
              </span>
              <div className="mt-1 flex items-center justify-between rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3 py-2 text-sm text-[#1C1917]">
                <span className="font-medium">Pay at Counter After Meal</span>
                <span className="rounded bg-[#F0FDF4] px-1.5 py-0.5 text-[10px] font-semibold text-[#15803D]">
                  Active
                </span>
              </div>
              <p className="mt-1 text-[11px] text-[#78716C]">
                Dine-in orders bill to the table session and settle via Cash, UPI, or Card at the
                counter.
              </p>
            </div>

            <div>
              <label
                htmlFor="settings-table-policy"
                className="block text-xs font-medium text-[#57534E]"
              >
                Occupied Table QR Scan Policy
              </label>
              <select
                id="settings-table-policy"
                value={occupiedTablePolicy}
                onChange={(e) => setOccupiedTablePolicy(e.target.value as OccupiedTablePolicy)}
                className="mt-1 w-full rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3 py-2 text-sm text-[#1C1917]"
              >
                <option value="prompt_join_or_separate">Ask Guest: Join Bill or Separate Bill</option>
                <option value="auto_join">Automatically Join Active Table Session</option>
                <option value="new_session">Always Start Separate Bill Session</option>
              </select>
            </div>

            <div>
              <label htmlFor="settings-cooldown" className="block text-xs font-medium text-[#57534E]">
                Assistance Call Cooldown (Seconds)
              </label>
              <input
                id="settings-cooldown"
                type="number"
                min={15}
                max={300}
                value={waiterCallCooldownSeconds}
                onChange={(e) => setWaiterCallCooldownSeconds(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3.5 py-2 font-mono text-sm text-[#1C1917] tabular-nums"
              />
            </div>

            <div>
              <label htmlFor="settings-undo" className="block text-xs font-medium text-[#57534E]">
                Counter Payment Undo Window (Minutes)
              </label>
              <input
                id="settings-undo"
                type="number"
                min={1}
                max={60}
                value={undoWindowMinutes}
                onChange={(e) => setUndoWindowMinutes(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3.5 py-2 font-mono text-sm text-[#1C1917] tabular-nums"
              />
            </div>
          </div>
        </div>

        {/* Brand Identity & Cover Media */}
        <div className="rounded-xl border border-[#E7E0D6] bg-white p-6">
          <h2 className="text-base font-semibold text-[#1C1917]">Branding &amp; Cover Imagery</h2>
          <div className="mt-4 grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="space-y-2.5 lg:col-span-7">
              <span className="block text-xs font-medium text-[#57534E]">
                Restaurant Cover Image
              </span>
              <div className="aspect-[16/9] overflow-hidden rounded-xl border border-[#E7E0D6] bg-[#291710]">
                <DishVisual
                  imageUrl={coverImage}
                  artworkKey={config.coverArtwork}
                  alt={`${name} cover preview`}
                  className="h-full w-full"
                />
              </div>
              <div className="flex flex-wrap gap-2">
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3 py-1.5 text-xs font-semibold text-[#1C1917] hover:bg-[#F3EFE9]">
                  <Upload className="h-3.5 w-3.5 text-[#EA580C]" />
                  Upload Cover Image
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => handleUploadAsset(e, 'cover')}
                    className="sr-only"
                  />
                </label>
                {coverImage && (
                  <button
                    type="button"
                    onClick={() => setCoverImage('')}
                    className="rounded-lg border border-[#E7E0D6] px-3 py-1.5 text-xs font-medium text-[#DC2626] hover:bg-[#FEF2F2]"
                  >
                    Restore Default Cover
                  </button>
                )}
              </div>
            </div>

            <div className="space-y-4 lg:col-span-5">
              <div>
                <span className="block text-xs font-medium text-[#57534E]">Restaurant Logo</span>
                <div className="mt-2 flex items-center gap-4">
                  {logoImage ? (
                    <img
                      src={logoImage}
                      alt={`${name} logo preview`}
                      referrerPolicy="no-referrer"
                      className="h-16 w-16 rounded-xl border border-[#E7E0D6] object-cover"
                    />
                  ) : (
                    <span className="flex h-16 w-16 items-center justify-center rounded-xl bg-[#EA580C] font-display text-xl font-bold text-white">
                      {logoMonogram || 'SG'}
                    </span>
                  )}
                  <div className="space-y-1.5">
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3 py-1.5 text-xs font-semibold text-[#1C1917] hover:bg-[#F3EFE9]">
                      <Upload className="h-3.5 w-3.5 text-[#EA580C]" />
                      Upload Logo
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => handleUploadAsset(e, 'logo')}
                        className="sr-only"
                      />
                    </label>
                    {logoImage && (
                      <button
                        type="button"
                        onClick={() => setLogoImage('')}
                        className="block text-xs font-medium text-[#DC2626] hover:underline"
                      >
                        Use Text Monogram
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div>
                <label
                  htmlFor="settings-monogram"
                  className="block text-xs font-medium text-[#57534E]"
                >
                  Text Logo Monogram (2–3 letters)
                </label>
                <input
                  id="settings-monogram"
                  type="text"
                  maxLength={3}
                  value={logoMonogram}
                  onChange={(e) => setLogoMonogram(e.target.value)}
                  className="mt-1 w-28 rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3 py-2 font-display text-sm font-bold uppercase text-[#1C1917]"
                />
              </div>

              <div className="rounded-lg bg-[#FAF8F5] p-3 text-xs text-[#57534E]">
                <p className="font-semibold text-[#1C1917]">Connected OS Routes</p>
                <p className="mt-1 font-mono text-[11px]">Guest Menu: /r/{config.slug}</p>
                <p className="font-mono text-[11px]">Kitchen KDS: /kitchen</p>
                <p className="font-mono text-[11px]">Counter POS: /counter</p>
                <p className="font-mono text-[11px]">Owner Console: /admin</p>
              </div>
            </div>
          </div>
        </div>

        {/* Restaurant Profile & Hours */}
        <div className="rounded-xl border border-[#E7E0D6] bg-white p-6">
          <h2 className="text-base font-semibold text-[#1C1917]">
            Restaurant Profile &amp; Contact
          </h2>
          <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label htmlFor="settings-name" className="block text-xs font-medium text-[#57534E]">
                Restaurant Name *
              </label>
              <input
                id="settings-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3.5 py-2 text-sm text-[#1C1917]"
              />
            </div>

            <div>
              <label htmlFor="settings-type" className="block text-xs font-medium text-[#57534E]">
                Cuisine Subtitle
              </label>
              <input
                id="settings-type"
                type="text"
                value={type}
                onChange={(e) => setType(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3.5 py-2 text-sm text-[#1C1917]"
              />
            </div>

            <div className="md:col-span-2">
              <label htmlFor="settings-desc" className="block text-xs font-medium text-[#57534E]">
                Restaurant Description
              </label>
              <textarea
                id="settings-desc"
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="mt-1 w-full resize-none rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3.5 py-2 text-sm text-[#1C1917]"
              />
            </div>

            <div className="md:col-span-2">
              <label htmlFor="settings-address" className="block text-xs font-medium text-[#57534E]">
                Full Address
              </label>
              <input
                id="settings-address"
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3.5 py-2 text-sm text-[#1C1917]"
              />
            </div>

            <div>
              <label htmlFor="settings-city" className="block text-xs font-medium text-[#57534E]">
                City &amp; State
              </label>
              <input
                id="settings-city"
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3.5 py-2 text-sm text-[#1C1917]"
              />
            </div>

            <div>
              <label htmlFor="settings-hours" className="block text-xs font-medium text-[#57534E]">
                Opening Hours
              </label>
              <input
                id="settings-hours"
                type="text"
                value={openingHours}
                onChange={(e) => setOpeningHours(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3.5 py-2 text-sm text-[#1C1917]"
              />
            </div>

            <div>
              <label htmlFor="settings-phone" className="block text-xs font-medium text-[#57534E]">
                Contact Phone Number
              </label>
              <input
                id="settings-phone"
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3.5 py-2 text-sm text-[#1C1917]"
              />
            </div>

            <div>
              <label
                htmlFor="settings-whatsapp"
                className="block text-xs font-medium text-[#57534E]"
              >
                WhatsApp Ordering Number (with country code) *
              </label>
              <input
                id="settings-whatsapp"
                type="text"
                required
                value={whatsappNumber}
                onChange={(e) => setWhatsappNumber(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3.5 py-2 font-mono text-sm text-[#1C1917]"
              />
              <label className="mt-2 inline-flex cursor-pointer items-center gap-2 text-xs text-[#57534E]">
                <input
                  type="checkbox"
                  checked={isDemoWhatsapp}
                  onChange={(e) => setIsDemoWhatsapp(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[#EA580C]"
                />
                Display &ldquo;Configurable WhatsApp Number&rdquo; notice to guests
              </label>
            </div>
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            className="inline-flex items-center gap-2 rounded-lg bg-[#EA580C] px-6 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#C2410C]"
          >
            <Save className="h-4 w-4" />
            Save Restaurant Settings
          </button>
        </div>
      </form>

      {/* Owner Account Security + Database Sync Mode (Independent of Restaurant Config Form) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <form
          onSubmit={handlePasswordChange}
          className="rounded-xl border border-[#E7E0D6] bg-white p-5"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-[#EA580C]" />
              <h2 className="text-sm font-semibold text-[#1C1917]">
                Owner Account Security
              </h2>
            </div>
            <span className="rounded-md border border-[#E7E0D6] bg-[#FAF8F5] px-2 py-0.5 text-[10px] font-semibold text-[#57534E]">
              {adminSession?.authProvider === 'supabase' ? 'Supabase Auth' : 'Local Owner Vault'}
            </span>
          </div>

          <p className="mt-1.5 text-xs leading-relaxed text-[#57534E]">
            Update the password for{' '}
            <span className="font-mono font-semibold text-[#1C1917]">
              {adminSession?.ownerId ? `@${adminSession.ownerId}` : adminSession?.email || 'Owner'}
            </span>
            {adminSession?.email ? ` (${adminSession.email})` : ''}. Use at least 8 characters with
            uppercase, lowercase, a number, and a symbol.
          </p>

          <div className="mt-3.5 space-y-3">
            <div>
              <label htmlFor="owner-new-pwd" className="block text-xs font-medium text-[#57534E]">
                New Password
              </label>
              <input
                id="owner-new-pwd"
                type="password"
                autoComplete="new-password"
                minLength={8}
                required
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Minimum 8 characters"
                className="mt-1 w-full rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3 py-2 text-xs text-[#1C1917] focus:border-[#EA580C] focus:bg-white focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="owner-confirm-pwd"
                className="block text-xs font-medium text-[#57534E]"
              >
                Confirm New Password
              </label>
              <input
                id="owner-confirm-pwd"
                type="password"
                autoComplete="new-password"
                minLength={8}
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter new password"
                className="mt-1 w-full rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3 py-2 text-xs text-[#1C1917] focus:border-[#EA580C] focus:bg-white focus:outline-none"
              />
            </div>

            {passwordError && (
              <p role="alert" className="text-xs font-medium text-[#B91C1C]">
                {passwordError}
              </p>
            )}
            {passwordSuccess && (
              <p className="inline-flex items-center gap-1.5 text-xs font-medium text-[#15803D]">
                <CheckCircle2 className="h-3.5 w-3.5" />
                {passwordSuccess}
              </p>
            )}

            <button
              type="submit"
              disabled={passwordBusy}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1C1917] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#292524] disabled:opacity-60"
            >
              <KeyRound className="h-3.5 w-3.5" />
              {passwordBusy ? 'Updating Password...' : 'Update Owner Password'}
            </button>
          </div>
        </form>

        <div className="rounded-xl border border-[#E7E0D6] bg-white p-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Database className="h-4 w-4 text-[#15803D]" />
              <h2 className="text-sm font-semibold text-[#1C1917]">
                Multi-Device Database Sync Mode
              </h2>
            </div>
            <span
              className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold ${
                isSupabaseMode
                  ? 'border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D]'
                  : 'border-[#FDBA74] bg-[#FFF7ED] text-[#C2410C]'
              }`}
            >
              {isSupabaseMode ? `Supabase (${connectionStatus})` : 'Offline / Single-Browser Sync'}
            </span>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-[#57534E]">
            {isSupabaseMode
              ? 'Connected to Supabase Realtime using your public anon key. Orders, KDS tickets, table bills, and staff access sessions sync universally across all devices.'
              : 'Currently running in browser-local fallback mode with same-browser multi-tab sync. To enable universal multi-device sync, apply /supabase/migrations/20261128_v3_auth_staff_credentials_pay_at_counter.sql, deploy the staff-pin-login and manage-staff-credentials Edge Functions, and set VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY.'}
          </p>
          <div className="mt-3 flex items-center gap-2 rounded-lg bg-[#FAF8F5] px-3 py-2 text-[11px] text-[#57534E]">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#15803D]" />
            <span>
              Never expose Supabase service_role secrets in client code. All staff PIN hashing and
              verification runs server-side.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
