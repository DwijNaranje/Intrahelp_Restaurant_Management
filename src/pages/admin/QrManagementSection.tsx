import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  Table2,
  Trash2,
} from 'lucide-react';
import { useDineStore } from '../../context/DineStoreContext';
import {
  buildRestaurantMenuUrl,
  downloadQrCardPng,
  generateQrDataUrl,
  getDeploymentOrigin,
} from '../../utils/qrGenerator';
import { formatTableDisplay, normalizeTableCode } from '../../utils/formatters';

interface QrEntry {
  id: string;
  label: string;
  tableCode?: string;
  url: string;
  dataUrl: string;
}

export const QrManagementSection: React.FC = () => {
  const {
    restaurant: config,
    tables,
    tableSessions,
    addTable,
    updateTable,
    deleteTable,
    openTableSession,
    closeTableSessionById,
    showToast,
  } = useDineStore();

  const detectedOrigin = useMemo(() => getDeploymentOrigin(), []);
  const [customOrigin, setCustomOrigin] = useState('');
  const [selectedTarget, setSelectedTarget] = useState<string>('T01');
  const [customTableCode, setCustomTableCode] = useState('');
  const [qrEntries, setQrEntries] = useState<QrEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);

  // Add Table Form
  const [newCode, setNewCode] = useState('');
  const [newCapacity, setNewCapacity] = useState('4');
  const [newSection, setNewSection] = useState('Main Hall');

  const activeTables = useMemo(() => tables.filter((t) => t.active), [tables]);

  const tableOptions = useMemo(() => {
    const base: { id: string; label: string; tableCode?: string }[] = [
      { id: 'MAIN', label: 'Restaurant Main Menu', tableCode: undefined },
      ...activeTables.map((t) => ({
        id: t.code,
        label: `${t.label} (${t.code})`,
        tableCode: t.code,
      })),
    ];
    if (customTableCode.trim()) {
      const code = normalizeTableCode(customTableCode);
      if (code && !base.some((b) => b.id === code)) {
        base.push({ id: code, label: `Custom (${code})`, tableCode: code });
      }
    }
    return base;
  }, [activeTables, customTableCode]);

  useEffect(() => {
    let active = true;
    setLoading(true);

    async function generateAll() {
      try {
        const results = await Promise.all(
          tableOptions.map(async (opt) => {
            const url = buildRestaurantMenuUrl(config.slug, opt.tableCode, customOrigin);
            const dataUrl = await generateQrDataUrl(url, 320);
            return {
              id: opt.id,
              label: opt.label,
              tableCode: opt.tableCode,
              url,
              dataUrl,
            };
          })
        );
        if (active) {
          setQrEntries(results);
        }
      } catch (err) {
        console.error('QR generation failed:', err);
      } finally {
        if (active) setLoading(false);
      }
    }

    generateAll();
    return () => {
      active = false;
    };
  }, [config.slug, tableOptions, customOrigin]);

  const activeQr = useMemo(
    () => qrEntries.find((entry) => entry.id === selectedTarget) || qrEntries[0],
    [qrEntries, selectedTarget]
  );

  const handleAddTable = (e: React.FormEvent) => {
    e.preventDefault();
    const norm = normalizeTableCode(newCode);
    if (!norm) return;
    addTable({
      code: norm,
      label: formatTableDisplay(norm),
      capacity: Math.max(1, Number(newCapacity) || 4),
      section: newSection.trim() || 'Main Hall',
    });
    setSelectedTarget(norm);
    setNewCode('');
  };

  const handleDownloadPng = async (entry: QrEntry) => {
    setDownloadingId(entry.id);
    try {
      await downloadQrCardPng({
        restaurantName: config.name,
        restaurantType: config.type,
        slug: config.slug,
        tableLabel: entry.tableCode,
        targetUrl: entry.url,
      });
      showToast({
        type: 'success',
        title: 'QR PNG downloaded',
        description: `Saved print-ready QR card for ${entry.label}.`,
      });
    } catch {
      showToast({
        type: 'error',
        title: 'PNG download failed',
        description: 'Could not export QR code image.',
      });
    } finally {
      setDownloadingId(null);
    }
  };

  const handleCopyUrl = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedUrl(true);
      showToast({ type: 'success', title: 'Menu URL copied' });
      window.setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      showToast({ type: 'error', title: 'Clipboard unavailable' });
    }
  };

  const handlePrintSheet = () => {
    window.print();
  };

  return (
    <div className="space-y-6">
      <div className="no-print flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <h1 className="font-display text-2xl font-semibold text-[#1C1917]">
            Tables, Sessions &amp; QR Standees
          </h1>
          <p className="mt-1 text-sm text-[#57534E]">
            Manage dining tables, monitor live occupied sessions, and generate real scannable QR
            standees bound to your live URL for{' '}
            <strong className="font-semibold text-[#1C1917]">{config.name}</strong>.
          </p>
        </div>

        <button
          type="button"
          onClick={handlePrintSheet}
          className="inline-flex items-center gap-2 self-start rounded-lg bg-[#1C1917] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#292524] sm:self-auto whitespace-nowrap"
        >
          <Printer className="h-4 w-4" />
          Print All Table QR Cards
        </button>
      </div>

      {/* Live Dining Room Tables & Sessions Panel */}
      <div className="no-print rounded-xl border border-[#E7E0D6] bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Table2 className="h-4 w-4 text-[#EA580C]" />
            <h2 className="text-base font-semibold text-[#1C1917]">
              Dining Tables &amp; Live Occupancy ({tables.length})
            </h2>
          </div>
          <span className="font-mono text-xs text-[#78716C] tabular-nums">
            {tableSessions.filter((s) => s.status !== 'closed').length} active sessions
          </span>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {tables.map((table) => {
            const openSessions = tableSessions.filter(
              (s) => normalizeTableCode(s.tableCode) === table.code && s.status !== 'closed'
            );
            const occupied = openSessions.length > 0;
            return (
              <div
                key={table.id}
                className={`rounded-xl border p-3.5 ${
                  occupied
                    ? 'border-[#FDBA74] bg-[#FFF7ED]'
                    : table.active
                      ? 'border-[#E7E0D6] bg-[#FAF8F5]'
                      : 'border-[#E7E0D6] bg-[#F3EFE9]/60 opacity-70'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-display text-base font-bold text-[#1C1917]">{table.label}</p>
                    <p className="font-mono text-[11px] text-[#78716C]">
                      {table.code} · {table.capacity} seats · {table.section}
                    </p>
                  </div>
                  <span
                    className={`rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase ${
                      occupied
                        ? 'border-[#FDBA74] bg-white text-[#C2410C]'
                        : 'border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D]'
                    }`}
                  >
                    {occupied ? 'Occupied' : 'Free'}
                  </span>
                </div>

                {occupied && (
                  <p className="mt-2 truncate font-mono text-[11px] text-[#9A3412]">
                    {openSessions[0].sessionCode}
                    {openSessions[0].guestName ? ` · ${openSessions[0].guestName}` : ''}
                  </p>
                )}

                <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-[#E7E0D6]/80 pt-2.5">
                  {occupied ? (
                    <button
                      type="button"
                      onClick={() => closeTableSessionById(openSessions[0].id)}
                      className="flex-1 rounded-md border border-[#FCA5A5] bg-white px-2 py-1 text-[11px] font-semibold text-[#B91C1C] hover:bg-[#FEF2F2]"
                    >
                      Close Session
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={!table.active}
                      onClick={() => void openTableSession({ tableCode: table.code })}
                      className="flex-1 rounded-md border border-[#E7E0D6] bg-white px-2 py-1 text-[11px] font-semibold text-[#1C1917] hover:bg-[#FAF8F5] disabled:opacity-50"
                    >
                      Open Session
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => updateTable(table.id, { active: !table.active })}
                    className="rounded-md border border-[#E7E0D6] bg-white px-2 py-1 text-[11px] font-medium text-[#57534E] hover:text-[#1C1917]"
                  >
                    {table.active ? 'Disable' : 'Enable'}
                  </button>
                  {!occupied && (
                    <button
                      type="button"
                      onClick={() => deleteTable(table.id)}
                      aria-label={`Delete ${table.label}`}
                      className="rounded-md p-1 text-[#78716C] hover:bg-[#FEF2F2] hover:text-[#DC2626]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Add Table Form */}
        <form
          onSubmit={handleAddTable}
          className="mt-5 grid grid-cols-1 gap-3 border-t border-[#F3EFE9] pt-4 sm:grid-cols-12"
        >
            <div className="sm:col-span-3">
              <label htmlFor="add-table-code" className="block text-xs font-medium text-[#57534E]">
                New Table Code *
              </label>
              <input
                id="add-table-code"
                type="text"
                required
                value={newCode}
                onChange={(e) => setNewCode(e.target.value)}
                placeholder="e.g. T09 or PATIO-1"
                className="mt-1 w-full rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3 py-1.5 font-mono text-xs uppercase text-[#1C1917] focus:border-[#EA580C] focus:bg-white focus:outline-none"
              />
            </div>
            <div className="sm:col-span-3">
              <label htmlFor="add-table-section" className="block text-xs font-medium text-[#57534E]">
                Dining Section
              </label>
              <input
                id="add-table-section"
                type="text"
                value={newSection}
                onChange={(e) => setNewSection(e.target.value)}
                placeholder="Main Hall / Garden"
                className="mt-1 w-full rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3 py-1.5 text-xs text-[#1C1917] focus:border-[#EA580C] focus:bg-white focus:outline-none"
              />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="add-table-seats" className="block text-xs font-medium text-[#57534E]">
                Seats
              </label>
              <input
                id="add-table-seats"
                type="number"
                min={1}
                max={20}
                value={newCapacity}
                onChange={(e) => setNewCapacity(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3 py-1.5 font-mono text-xs text-[#1C1917]"
              />
            </div>
            <div className="flex items-end sm:col-span-4">
              <button
                type="submit"
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#EA580C] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#C2410C]"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Table &amp; Generate QR
              </button>
            </div>
          </form>
      </div>

      {/* Domain Configuration + QR Preview */}
      <div className="no-print grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-5 rounded-xl border border-[#E7E0D6] bg-white p-5 lg:col-span-5">
          <div>
            <h2 className="text-sm font-semibold text-[#1C1917]">Select QR Standee</h2>
            <p className="mt-0.5 text-xs text-[#78716C]">
              Choose the main menu or an individual table QR code.
            </p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              {tableOptions.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSelectedTarget(opt.id)}
                  className={`rounded-lg border px-3 py-2 text-left text-xs font-semibold transition-colors ${
                    selectedTarget === opt.id
                      ? 'border-[#EA580C] bg-[#FFF7ED] text-[#9A3412]'
                      : 'border-[#E7E0D6] bg-[#FAF8F5] text-[#1C1917] hover:border-[#D6CBC0]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="border-t border-[#F3EFE9] pt-4">
            <label htmlFor="custom-table-input" className="block text-xs font-medium text-[#57534E]">
              Quick Preview Custom Table Code
            </label>
            <div className="mt-1.5 flex gap-2">
              <input
                id="custom-table-input"
                type="text"
                value={customTableCode}
                onChange={(e) => setCustomTableCode(e.target.value)}
                placeholder="e.g. T12, VIP-2"
                className="flex-1 rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3 py-2 text-xs text-[#1C1917]"
              />
              <button
                type="button"
                disabled={!customTableCode.trim()}
                onClick={() => setSelectedTarget(normalizeTableCode(customTableCode))}
                className="rounded-lg border border-[#E7E0D6] bg-white px-3 py-2 text-xs font-semibold text-[#1C1917] disabled:opacity-50"
              >
                Select
              </button>
            </div>
          </div>

          <div className="border-t border-[#F3EFE9] pt-4">
            <label htmlFor="custom-origin-input" className="block text-xs font-medium text-[#57534E]">
              Deployment Base URL (Auto-Detected)
            </label>
            <input
              id="custom-origin-input"
              type="url"
              value={customOrigin}
              onChange={(e) => setCustomOrigin(e.target.value)}
              placeholder={detectedOrigin || 'https://your-domain.com'}
              className="mt-1.5 w-full rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3 py-2 font-mono text-xs text-[#1C1917]"
            />
            <p className="mt-1.5 text-[11px] leading-relaxed text-[#78716C]">
              Automatically binds to{' '}
              <span className="font-mono text-[#57534E]">{detectedOrigin}</span> (never hardcoded
              localhost).
            </p>
          </div>
        </div>

        <div className="rounded-xl border border-[#E7E0D6] bg-white p-6 lg:col-span-7">
          {loading || !activeQr ? (
            <div className="flex h-80 flex-col items-center justify-center text-sm text-[#78716C]">
              <RefreshCw className="h-6 w-6 animate-spin text-[#EA580C]" />
              <p className="mt-3">Generating high-resolution QR code...</p>
            </div>
          ) : (
            <div className="flex flex-col items-center text-center">
              <div className="w-full max-w-xs overflow-hidden rounded-2xl border border-[#E7E0D6] bg-[#FAF8F5] p-5 shadow-xs">
                <div className="mx-auto mb-3 h-1.5 w-16 rounded-full bg-[#EA580C]" />
                <p className="font-display text-xl font-bold text-[#1C1917]">{config.name}</p>
                <p className="mt-0.5 text-xs text-[#57534E]">{config.type}</p>
                <p className="mt-2 font-mono text-xs font-bold tracking-wider text-[#C2410C]">
                  {activeQr.tableCode
                    ? formatTableDisplay(activeQr.tableCode).toUpperCase()
                    : 'MAIN DIGITAL MENU'}
                </p>

                <div className="mx-auto mt-4 flex h-56 w-56 items-center justify-center rounded-xl border border-[#E7E0D6] bg-white p-3">
                  <img
                    src={activeQr.dataUrl}
                    alt={`QR Code for ${config.name} ${activeQr.label}`}
                    className="h-full w-full"
                  />
                </div>

                <p className="mt-4 text-xs font-semibold text-[#1C1917]">
                  Scan to browse menu, order &amp; call waiter
                </p>
                <p className="mt-2 text-[10px] font-semibold tracking-wider text-[#78716C]">
                  POWERED BY INTRAHELP DINE
                </p>
              </div>

              <div className="mt-5 w-full rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] p-3 text-left">
                <p className="text-[11px] font-medium text-[#78716C]">Encoded QR Destination URL</p>
                <div className="mt-1 flex items-center justify-between gap-2">
                  <code className="truncate font-mono text-xs text-[#1C1917]">{activeQr.url}</code>
                  <button
                    type="button"
                    onClick={() => handleCopyUrl(activeQr.url)}
                    className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#E7E0D6] bg-white px-2.5 py-1 text-xs font-medium text-[#1C1917] hover:bg-[#F3EFE9]"
                  >
                    {copiedUrl ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-[#15803D]" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        Copy
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className="mt-5 flex flex-wrap justify-center gap-3">
                <button
                  type="button"
                  disabled={downloadingId === activeQr.id}
                  onClick={() => handleDownloadPng(activeQr)}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#EA580C] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#C2410C] disabled:opacity-60"
                >
                  <Download className="h-4 w-4" />
                  {downloadingId === activeQr.id ? 'Preparing PNG...' : 'Download PNG Card'}
                </button>

                <Link
                  to={
                    activeQr.tableCode
                      ? `/r/${config.slug}?table=${encodeURIComponent(activeQr.tableCode)}`
                      : `/r/${config.slug}`
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#E7E0D6] bg-white px-4 py-2.5 text-sm font-semibold text-[#1C1917] transition-colors hover:bg-[#FAF8F5]"
                >
                  Test Destination
                  <ExternalLink className="h-4 w-4" />
                </Link>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Print-Ready All-Tables QR Sheet */}
      <div className="rounded-xl border border-[#E7E0D6] bg-white p-5">
        <div className="no-print flex items-center justify-between gap-3 border-b border-[#F3EFE9] pb-4">
          <div className="flex items-center gap-2">
            <QrCode className="h-4 w-4 text-[#EA580C]" />
            <h2 className="text-base font-semibold text-[#1C1917]">
              Print-Ready Table Standee Sheet ({config.name})
            </h2>
          </div>
          <span className="text-xs text-[#78716C] tabular-nums">
            {qrEntries.length} QR cards ready
          </span>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {qrEntries.map((entry) => (
            <div
              key={entry.id}
              className="qr-print-card flex flex-col items-center rounded-xl border border-[#E7E0D6] bg-[#FAF8F5] p-4 text-center"
            >
              <p className="font-display text-base font-bold text-[#1C1917]">{config.name}</p>
              <p className="mt-0.5 font-mono text-xs font-semibold text-[#C2410C]">
                {entry.tableCode
                  ? formatTableDisplay(entry.tableCode).toUpperCase()
                  : 'MAIN MENU'}
              </p>

              <div className="mt-3 rounded-lg border border-[#E7E0D6] bg-white p-2.5">
                <img src={entry.dataUrl} alt={`QR for ${entry.label}`} className="h-36 w-36" />
              </div>

              <p className="mt-3 text-[11px] font-medium text-[#57534E]">
                Scan to view menu &amp; order
              </p>
              <p className="mt-1 max-w-full truncate font-mono text-[10px] text-[#78716C]">
                /r/{config.slug}
                {entry.tableCode ? `?table=${entry.tableCode}` : ''}
              </p>

              <div className="no-print mt-3 flex w-full gap-2 border-t border-[#E7E0D6] pt-3">
                <button
                  type="button"
                  onClick={() => handleDownloadPng(entry)}
                  className="flex flex-1 items-center justify-center gap-1 rounded-md border border-[#E7E0D6] bg-white py-1.5 text-xs font-semibold text-[#1C1917] hover:bg-[#F3EFE9]"
                >
                  <Download className="h-3.5 w-3.5" />
                  PNG
                </button>
                <Link
                  to={
                    entry.tableCode
                      ? `/r/${config.slug}?table=${encodeURIComponent(entry.tableCode)}`
                      : `/r/${config.slug}`
                  }
                  className="flex flex-1 items-center justify-center gap-1 rounded-md border border-[#E7E0D6] bg-white py-1.5 text-xs font-medium text-[#57534E] hover:text-[#1C1917]"
                >
                  Open
                  <ExternalLink className="h-3 w-3" />
                </Link>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
