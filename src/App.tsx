import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  Check,
  Copy,
  Download,
  Loader2,
  RotateCcw,
} from 'lucide-react';
import { RecentView } from './components/RecentView';
import { SourceView } from './components/SourceView';
import {
  buildPayload,
  COLOR_PRESETS,
  EC_LEVELS,
  getContrastRatio,
  getUtf8ByteLength,
  HEX_COLOR_RE,
} from './types';
import type {
  ActiveView,
  ContentMode,
  EcLevel,
  EmailFields,
  QrOptions,
  QrResponse,
  SavedQrItem,
  WifiFields,
  WifiSecurity,
} from './types';

const STORAGE_KEY = 'pyqr_saved_items_v1';
const DEFAULT_TEXT = 'https://www.python.org';
const MAX_SAVED = 24;

function loadSavedItems(): SavedQrItem[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function summarizeLabel(mode: ContentMode, text: string, wifi: WifiFields, email: EmailFields, phone: string): string {
  if (mode === 'wifi') return wifi.ssid.trim() ? `Wi-Fi: ${wifi.ssid.trim()}` : 'Wi-Fi Network';
  if (mode === 'email') return email.to.trim() ? `Email: ${email.to.trim()}` : 'Email Address';
  if (mode === 'phone') return phone.trim() ? `Phone: ${phone.trim()}` : 'Phone Number';
  const trimmed = text.trim();
  return trimmed.length > 48 ? `${trimmed.slice(0, 48)}…` : trimmed;
}

export default function App() {
  const [activeView, setActiveView] = useState<ActiveView>('generator');
  const [previewTab, setPreviewTab] = useState<'image' | 'ascii'>('image');

  const [mode, setMode] = useState<ContentMode>('text');
  const [textValue, setTextValue] = useState(DEFAULT_TEXT);
  const [wifi, setWifi] = useState<WifiFields>({
    ssid: '',
    password: '',
    security: 'WPA',
    hidden: false,
  });
  const [email, setEmail] = useState<EmailFields>({
    to: '',
    subject: '',
    body: '',
  });
  const [phone, setPhone] = useState('');

  const [ec, setEc] = useState<EcLevel>('M');
  const [fg, setFg] = useState('#111827');
  const [bg, setBg] = useState('#FFFFFF');
  const [fgDraft, setFgDraft] = useState('#111827');
  const [bgDraft, setBgDraft] = useState('#FFFFFF');
  const [border, setBorder] = useState(4);
  const [scale, setScale] = useState(10);
  const [transparent, setTransparent] = useState(false);

  const [qr, setQr] = useState<QrResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [copiedKey, setCopiedKey] = useState<'svg' | 'ascii' | 'saved' | null>(null);
  const [savedItems, setSavedItems] = useState<SavedQrItem[]>(() => loadSavedItems());

  const abortRef = useRef<AbortController | null>(null);

  const payload = useMemo(
    () => buildPayload(mode, textValue, wifi, email, phone),
    [mode, textValue, wifi, email, phone],
  );
  const byteLength = useMemo(() => getUtf8ByteLength(payload), [payload]);
  const contrastRatio = useMemo(() => (transparent ? 21 : getContrastRatio(fg, bg)), [fg, bg, transparent]);

  const currentOptions: QrOptions = useMemo(
    () => ({ data: payload, ec, fg, bg, border, scale, transparent }),
    [payload, ec, fg, bg, border, scale, transparent],
  );

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(savedItems));
    } catch {
      // Storage quota full or unavailable
    }
  }, [savedItems]);

  const fetchQr = useCallback(async (opts: QrOptions) => {
    if (abortRef.current) {
      abortRef.current.abort();
    }

    if (!opts.data.trim()) {
      setQr(null);
      setError(null);
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setError(null);

    try {
      const response = await fetch('/api/qr', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(opts),
        signal: controller.signal,
      });

      const body = (await response.json()) as QrResponse & { error?: string };
      if (!response.ok) {
        throw new Error(body.error || 'Could not generate QR code.');
      }

      if (!controller.signal.aborted) {
        setQr(body);
        setError(null);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      if (!controller.signal.aborted) {
        setError(err instanceof Error ? err.message : 'Failed to generate QR code.');
      }
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fetchQr(currentOptions);
    }, 140);
    return () => window.clearTimeout(timer);
  }, [currentOptions, fetchQr]);

  function flashCopied(key: 'svg' | 'ascii' | 'saved') {
    setCopiedKey(key);
    window.setTimeout(() => {
      setCopiedKey((current) => (current === key ? null : current));
    }, 1800);
  }

  function applyColor(kind: 'fg' | 'bg', value: string) {
    if (kind === 'fg') {
      setFgDraft(value);
      if (HEX_COLOR_RE.test(value.trim())) setFg(value.trim());
    } else {
      setBgDraft(value);
      if (HEX_COLOR_RE.test(value.trim())) setBg(value.trim());
    }
  }

  function applyPreset(nextFg: string, nextBg: string) {
    setFg(nextFg);
    setFgDraft(nextFg);
    setBg(nextBg);
    setBgDraft(nextBg);
    setTransparent(false);
  }

  function handleReset() {
    setMode('text');
    setTextValue(DEFAULT_TEXT);
    setWifi({ ssid: '', password: '', security: 'WPA', hidden: false });
    setEmail({ to: '', subject: '', body: '' });
    setPhone('');
    setEc('M');
    setFg('#111827');
    setFgDraft('#111827');
    setBg('#FFFFFF');
    setBgDraft('#FFFFFF');
    setBorder(4);
    setScale(10);
    setTransparent(false);
    setPreviewTab('image');
  }

  function saveCurrent() {
    if (!qr || !payload.trim()) return;
    const item: SavedQrItem = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      label: summarizeLabel(mode, textValue, wifi, email, phone),
      mode,
      data: payload,
      ec,
      fg,
      bg,
      border,
      scale,
      transparent,
      savedAt: new Date().toISOString(),
      pngBase64: qr.pngBase64,
      version: qr.version,
      size: qr.size,
    };
    setSavedItems((prev) => [
      item,
      ...prev.filter((existing) => !(existing.data === item.data && existing.ec === item.ec && existing.fg === item.fg && existing.bg === item.bg)),
    ].slice(0, MAX_SAVED));
    flashCopied('saved');
  }

  function downloadPng() {
    if (!qr) return;
    const byteChars = atob(qr.pngBase64);
    const bytes = new Uint8Array(byteChars.length);
    for (let i = 0; i < byteChars.length; i += 1) {
      bytes[i] = byteChars.charCodeAt(i);
    }
    const blob = new Blob([bytes], { type: 'image/png' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pyqr-v${qr.version}-${qr.ecLevel.toLowerCase()}.png`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function downloadSvg() {
    if (!qr) return;
    const blob = new Blob([qr.svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pyqr-v${qr.version}-${qr.ecLevel.toLowerCase()}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function copyText(content: string, key: 'svg' | 'ascii') {
    try {
      await navigator.clipboard.writeText(content);
      flashCopied(key);
    } catch {
      // Clipboard API unavailable
    }
  }

  function handleLoadSaved(item: SavedQrItem) {
    setMode('text');
    setTextValue(item.data);
    setEc(item.ec);
    setFg(item.fg);
    setFgDraft(item.fg);
    setBg(item.bg);
    setBgDraft(item.bg);
    setBorder(item.border);
    setScale(item.scale);
    setTransparent(item.transparent);
    setPreviewTab('image');
    setActiveView('generator');
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F7F8] text-neutral-900">
      <header className="sticky top-0 z-20 border-b border-neutral-200 bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex h-16 max-w-[1160px] items-center justify-between gap-8 px-4 sm:px-6 lg:px-8">
          <button
            type="button"
            onClick={() => setActiveView('generator')}
            className="font-display text-lg font-bold tracking-tight text-neutral-900 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-700"
          >
            PyQR
          </button>

          <nav className="flex items-center gap-5 sm:gap-7 text-sm font-medium">
            {([
              ['generator', 'Generator'],
              ['source', 'Python Source'],
              ['recent', savedItems.length > 0 ? `Recent (${savedItems.length})` : 'Recent'],
            ] as Array<[ActiveView, string]>).map(([view, label]) => (
              <button
                key={view}
                type="button"
                onClick={() => setActiveView(view)}
                className={`relative py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-700 ${
                  activeView === view
                    ? 'text-neutral-900'
                    : 'text-neutral-500 hover:text-neutral-900'
                }`}
              >
                {label}
                {activeView === view && (
                  <span className="absolute inset-x-0 -bottom-[19px] h-[2px] bg-blue-700" />
                )}
              </button>
            ))}
          </nav>

          <a
            href="/api/script/download"
            download="qr_generator.py"
            className="hidden sm:inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Download .py</span>
          </a>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1160px] flex-1 px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
        {activeView === 'source' ? (
          <SourceView options={currentOptions} pythonVersion={qr?.pythonVersion} />
        ) : activeView === 'recent' ? (
          <RecentView
            items={savedItems}
            onLoad={handleLoadSaved}
            onDelete={(id) => setSavedItems((prev) => prev.filter((item) => item.id !== id))}
            onClearAll={() => setSavedItems([])}
            onGoToGenerator={() => setActiveView('generator')}
          />
        ) : (
          <div className="space-y-8">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <h1 className="text-2xl sm:text-[28px] font-semibold tracking-tight text-neutral-900">
                  Python QR Code Generator
                </h1>
                <p className="mt-1 text-sm text-neutral-600">
                  Encode URLs, text, Wi-Fi networks, email, or phone numbers with a pure-Python standard library engine.
                </p>
              </div>
              <button
                type="button"
                onClick={handleReset}
                className="inline-flex items-center gap-1.5 self-start sm:self-auto text-xs font-medium text-neutral-500 hover:text-neutral-900 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Reset defaults</span>
              </button>
            </div>

            <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 items-start">
              {/* Left column: Input & Styling Controls */}
              <section className="lg:col-span-7 rounded-lg border border-neutral-200 bg-white divide-y divide-neutral-200">
                <div className="p-5 sm:p-6 space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <span className="text-sm font-semibold text-neutral-900">Content</span>
                    <div
                      role="tablist"
                      aria-label="Content type"
                      className="inline-flex items-center gap-1 rounded-lg bg-neutral-100 p-1"
                    >
                      {([
                        ['text', 'Text / URL'],
                        ['wifi', 'Wi-Fi'],
                        ['email', 'Email'],
                        ['phone', 'Phone'],
                      ] as Array<[ContentMode, string]>).map(([value, label]) => (
                        <button
                          key={value}
                          role="tab"
                          aria-selected={mode === value}
                          type="button"
                          onClick={() => setMode(value)}
                          className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                            mode === value
                              ? 'bg-white text-neutral-900 shadow-xs'
                              : 'text-neutral-600 hover:text-neutral-900'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {mode === 'text' && (
                    <div>
                      <label htmlFor="qr-text-input" className="sr-only">
                        Text or URL to encode
                      </label>
                      <textarea
                        id="qr-text-input"
                        rows={4}
                        value={textValue}
                        onChange={(e) => setTextValue(e.target.value)}
                        placeholder="Enter a URL, message, or any UTF-8 text…"
                        className="w-full rounded-md border border-neutral-200 bg-neutral-50/60 px-3.5 py-3 text-sm text-neutral-900 placeholder:text-neutral-400 focus:border-blue-700 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-700/15 transition-colors resize-y"
                      />
                      <div className="mt-2 flex items-center justify-between text-xs text-neutral-500 tabular-nums">
                        <span>UTF-8 byte mode</span>
                        <span className={byteLength > 480 ? 'text-amber-700 font-medium' : ''}>
                          {byteLength} bytes
                        </span>
                      </div>
                    </div>
                  )}

                  {mode === 'wifi' && (
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div className="sm:col-span-2">
                        <label htmlFor="wifi-ssid" className="block text-xs font-medium text-neutral-700 mb-1.5">
                          Network name (SSID)
                        </label>
                        <input
                          id="wifi-ssid"
                          type="text"
                          value={wifi.ssid}
                          onChange={(e) => setWifi((prev) => ({ ...prev, ssid: e.target.value }))}
                          placeholder="Studio-Guest"
                          className="w-full rounded-md border border-neutral-200 bg-neutral-50/60 px-3.5 py-2.5 text-sm text-neutral-900 focus:border-blue-700 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-700/15"
                        />
                      </div>
                      <div>
                        <label htmlFor="wifi-security" className="block text-xs font-medium text-neutral-700 mb-1.5">
                          Security
                        </label>
                        <select
                          id="wifi-security"
                          value={wifi.security}
                          onChange={(e) =>
                            setWifi((prev) => ({ ...prev, security: e.target.value as WifiSecurity }))
                          }
                          className="w-full rounded-md border border-neutral-200 bg-neutral-50/60 px-3 py-2.5 text-sm text-neutral-900 focus:border-blue-700 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-700/15"
                        >
                          <option value="WPA">WPA / WPA2 / WPA3</option>
                          <option value="WEP">WEP</option>
                          <option value="nopass">None (Open)</option>
                        </select>
                      </div>
                      <div>
                        <label htmlFor="wifi-pass" className="block text-xs font-medium text-neutral-700 mb-1.5">
                          Password
                        </label>
                        <input
                          id="wifi-pass"
                          type="text"
                          disabled={wifi.security === 'nopass'}
                          value={wifi.password}
                          onChange={(e) => setWifi((prev) => ({ ...prev, password: e.target.value }))}
                          placeholder={wifi.security === 'nopass' ? 'Not required' : 'Network password'}
                          className="w-full rounded-md border border-neutral-200 bg-neutral-50/60 px-3.5 py-2.5 text-sm text-neutral-900 disabled:opacity-50 focus:border-blue-700 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-700/15"
                        />
                      </div>
                      <label className="sm:col-span-2 inline-flex items-center gap-2 text-xs text-neutral-700 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={wifi.hidden}
                          onChange={(e) => setWifi((prev) => ({ ...prev, hidden: e.target.checked }))}
                          className="h-4 w-4 rounded border-neutral-300 accent-blue-700"
                        />
                        <span>Hidden network</span>
                      </label>
                    </div>
                  )}

                  {mode === 'email' && (
                    <div className="space-y-4">
                      <div>
                        <label htmlFor="email-to" className="block text-xs font-medium text-neutral-700 mb-1.5">
                          Recipient email
                        </label>
                        <input
                          id="email-to"
                          type="email"
                          value={email.to}
                          onChange={(e) => setEmail((prev) => ({ ...prev, to: e.target.value }))}
                          placeholder="hello@example.com"
                          className="w-full rounded-md border border-neutral-200 bg-neutral-50/60 px-3.5 py-2.5 text-sm text-neutral-900 focus:border-blue-700 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-700/15"
                        />
                      </div>
                      <div>
                        <label htmlFor="email-subject" className="block text-xs font-medium text-neutral-700 mb-1.5">
                          Subject (optional)
                        </label>
                        <input
                          id="email-subject"
                          type="text"
                          value={email.subject}
                          onChange={(e) => setEmail((prev) => ({ ...prev, subject: e.target.value }))}
                          placeholder="Quick question"
                          className="w-full rounded-md border border-neutral-200 bg-neutral-50/60 px-3.5 py-2.5 text-sm text-neutral-900 focus:border-blue-700 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-700/15"
                        />
                      </div>
                      <div>
                        <label htmlFor="email-body" className="block text-xs font-medium text-neutral-700 mb-1.5">
                          Message (optional)
                        </label>
                        <textarea
                          id="email-body"
                          rows={2}
                          value={email.body}
                          onChange={(e) => setEmail((prev) => ({ ...prev, body: e.target.value }))}
                          placeholder="Optional pre-filled email body…"
                          className="w-full rounded-md border border-neutral-200 bg-neutral-50/60 px-3.5 py-2.5 text-sm text-neutral-900 focus:border-blue-700 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-700/15"
                        />
                      </div>
                    </div>
                  )}

                  {mode === 'phone' && (
                    <div>
                      <label htmlFor="phone-input" className="block text-xs font-medium text-neutral-700 mb-1.5">
                        Phone number
                      </label>
                      <input
                        id="phone-input"
                        type="tel"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="+1 415 555 0199"
                        className="w-full rounded-md border border-neutral-200 bg-neutral-50/60 px-3.5 py-2.5 text-sm font-mono text-neutral-900 focus:border-blue-700 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-700/15"
                      />
                    </div>
                  )}
                </div>

                <div className="p-5 sm:p-6 space-y-6">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <span className="block text-sm font-semibold text-neutral-900">
                        Error correction
                      </span>
                      <span className="text-xs text-neutral-500">
                        Higher levels stay scannable even if partially damaged.
                      </span>
                    </div>
                    <div className="inline-flex items-center gap-1 rounded-lg bg-neutral-100 p-1 self-start sm:self-auto">
                      {EC_LEVELS.map((level) => (
                        <button
                          key={level.value}
                          type="button"
                          onClick={() => setEc(level.value)}
                          className={`rounded-md px-3 py-1.5 text-xs font-medium tabular-nums transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                            ec === level.value
                              ? 'bg-white text-neutral-900 shadow-xs'
                              : 'text-neutral-600 hover:text-neutral-900'
                          }`}
                        >
                          {level.label} · {level.hint}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <span className="text-sm font-semibold text-neutral-900">Colors</span>
                      <div className="flex flex-wrap items-center gap-2">
                        {COLOR_PRESETS.map((preset) => {
                          const active =
                            !transparent &&
                            fg.toUpperCase() === preset.fg &&
                            bg.toUpperCase() === preset.bg;
                          return (
                            <button
                              key={preset.name}
                              type="button"
                              onClick={() => applyPreset(preset.fg, preset.bg)}
                              title={`${preset.name} (${preset.fg} on ${preset.bg})`}
                              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                                active
                                  ? 'border-blue-700 bg-blue-50 text-blue-900'
                                  : 'border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-50'
                              }`}
                            >
                              <span
                                className="h-3 w-3 rounded-[3px] border border-black/15"
                                style={{ backgroundColor: preset.fg }}
                              />
                              <span>{preset.name}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div>
                        <label htmlFor="fg-hex" className="block text-xs font-medium text-neutral-700 mb-1.5">
                          Foreground
                        </label>
                        <div className="flex items-center gap-2">
                          <input
                            type="color"
                            aria-label="Foreground color picker"
                            value={HEX_COLOR_RE.test(fg) ? fg : '#111827'}
                            onChange={(e) => applyColor('fg', e.target.value.toUpperCase())}
                            className="h-10 w-12 shrink-0 cursor-pointer rounded-md border border-neutral-200 bg-white p-1"
                          />
                          <input
                            id="fg-hex"
                            type="text"
                            value={fgDraft}
                            onChange={(e) => applyColor('fg', e.target.value)}
                            className="w-full rounded-md border border-neutral-200 bg-neutral-50/60 px-3 py-2 font-mono text-sm text-neutral-900 focus:border-blue-700 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-700/15"
                          />
                        </div>
                      </div>

                      <div>
                        <label htmlFor="bg-hex" className="block text-xs font-medium text-neutral-700 mb-1.5">
                          Background
                        </label>
                        <div className="flex items-center gap-2">
                          <input
                            type="color"
                            aria-label="Background color picker"
                            disabled={transparent}
                            value={HEX_COLOR_RE.test(bg) ? bg : '#FFFFFF'}
                            onChange={(e) => applyColor('bg', e.target.value.toUpperCase())}
                            className="h-10 w-12 shrink-0 cursor-pointer rounded-md border border-neutral-200 bg-white p-1 disabled:opacity-40"
                          />
                          <input
                            id="bg-hex"
                            type="text"
                            disabled={transparent}
                            value={bgDraft}
                            onChange={(e) => applyColor('bg', e.target.value)}
                            className="w-full rounded-md border border-neutral-200 bg-neutral-50/60 px-3 py-2 font-mono text-sm text-neutral-900 disabled:opacity-40 focus:border-blue-700 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-700/15"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="inline-flex items-center gap-2 text-xs text-neutral-700 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={transparent}
                          onChange={(e) => setTransparent(e.target.checked)}
                          className="h-4 w-4 rounded border-neutral-300 accent-blue-700"
                        />
                        <span>Transparent background</span>
                      </label>

                      {!transparent && contrastRatio < 3 && (
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-800">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          <span>Low contrast ({contrastRatio.toFixed(1)}:1) may fail to scan</span>
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="p-5 sm:p-6 grid grid-cols-1 gap-6 sm:grid-cols-2">
                  <div>
                    <div className="flex items-center justify-between text-xs font-medium text-neutral-700 mb-2">
                      <label htmlFor="border-range">Quiet zone border</label>
                      <span className="font-mono tabular-nums text-neutral-900">{border} modules</span>
                    </div>
                    <input
                      id="border-range"
                      type="range"
                      min={0}
                      max={8}
                      step={1}
                      value={border}
                      onChange={(e) => setBorder(Number(e.target.value))}
                      className="w-full accent-blue-700 cursor-pointer"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between text-xs font-medium text-neutral-700 mb-2">
                      <label htmlFor="scale-range">Module size (PNG export)</label>
                      <span className="font-mono tabular-nums text-neutral-900">
                        {scale} px{qr ? ` · ${qr.imageDimension}px` : ''}
                      </span>
                    </div>
                    <input
                      id="scale-range"
                      type="range"
                      min={4}
                      max={18}
                      step={2}
                      value={scale}
                      onChange={(e) => setScale(Number(e.target.value))}
                      className="w-full accent-blue-700 cursor-pointer"
                    />
                  </div>
                </div>
              </section>

              {/* Right column: Live Output Preview */}
              <aside className="lg:col-span-5 lg:sticky lg:top-24 rounded-lg border border-neutral-200 bg-white overflow-hidden">
                <div className="flex items-center justify-between border-b border-neutral-200 px-5 py-3.5">
                  <span className="text-sm font-semibold text-neutral-900">Preview</span>
                  <div className="inline-flex items-center gap-1 rounded-md bg-neutral-100 p-0.5">
                    <button
                      type="button"
                      onClick={() => setPreviewTab('image')}
                      className={`rounded px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        previewTab === 'image'
                          ? 'bg-white text-neutral-900 shadow-xs'
                          : 'text-neutral-600 hover:text-neutral-900'
                      }`}
                    >
                      Image
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewTab('ascii')}
                      className={`rounded px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        previewTab === 'ascii'
                          ? 'bg-white text-neutral-900 shadow-xs'
                          : 'text-neutral-600 hover:text-neutral-900'
                      }`}
                    >
                      ASCII
                    </button>
                  </div>
                </div>

                <div className="p-6">
                  {!payload.trim() ? (
                    <div className="flex aspect-square items-center justify-center rounded-md border border-dashed border-neutral-300 bg-neutral-50 px-6 text-center text-sm text-neutral-500">
                      Enter content on the left to generate a QR code.
                    </div>
                  ) : error ? (
                    <div className="flex aspect-square flex-col items-center justify-center gap-2 rounded-md border border-red-200 bg-red-50 px-6 text-center">
                      <AlertTriangle className="h-5 w-5 text-red-700" />
                      <p className="text-sm font-medium text-red-900">Unable to generate code</p>
                      <p className="text-xs text-red-700">{error}</p>
                    </div>
                  ) : previewTab === 'image' ? (
                    <div
                      className={`relative flex aspect-square items-center justify-center rounded-md border border-neutral-200 overflow-hidden ${
                        transparent ? 'transparency-grid' : 'bg-white'
                      }`}
                    >
                      {qr ? (
                        <img
                          src={`data:image/png;base64,${qr.pngBase64}`}
                          alt="Generated QR code"
                          className={`h-full w-full max-h-[360px] max-w-[360px] object-contain transition-opacity duration-150 ${
                            loading ? 'opacity-60' : 'opacity-100'
                          }`}
                          style={{ imageRendering: 'pixelated' }}
                        />
                      ) : (
                        <Loader2 className="h-6 w-6 animate-spin text-neutral-400" />
                      )}
                      {loading && qr && (
                        <div className="absolute right-3 top-3 rounded-md bg-white/90 p-1.5 shadow-xs">
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-700" />
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="flex aspect-square items-center justify-center overflow-auto rounded-md border border-neutral-200 bg-white p-4">
                      {qr ? (
                        <pre className="font-mono text-[8px] sm:text-[9px] leading-[1.0] tracking-normal text-neutral-950 select-all">
                          {qr.ascii}
                        </pre>
                      ) : (
                        <Loader2 className="h-5 w-5 animate-spin text-neutral-400" />
                      )}
                    </div>
                  )}

                  {qr && !error && payload.trim() && (
                    <p className="mt-4 text-center text-xs text-neutral-500 tabular-nums">
                      Version {qr.version}
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      {qr.size}×{qr.size} modules
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      Mask {qr.mask}
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      Level {qr.ecLevel}
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      {qr.byteLength} bytes
                    </p>
                  )}

                  <div className="mt-5 grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      disabled={!qr || Boolean(error) || !payload.trim()}
                      onClick={downloadPng}
                      className="inline-flex items-center justify-center gap-2 rounded-md bg-blue-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-45 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Download className="h-4 w-4" />
                      <span>Download PNG</span>
                    </button>
                    <button
                      type="button"
                      disabled={!qr || Boolean(error) || !payload.trim()}
                      onClick={downloadSvg}
                      className="inline-flex items-center justify-center gap-2 rounded-md border border-neutral-200 bg-white px-4 py-2.5 text-sm font-medium text-neutral-900 hover:bg-neutral-50 disabled:opacity-45 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Download className="h-4 w-4" />
                      <span>Download SVG</span>
                    </button>
                  </div>

                  <div className="mt-2.5 grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      disabled={!qr || Boolean(error) || !payload.trim()}
                      onClick={() => {
                        if (!qr) return;
                        if (previewTab === 'ascii') {
                          void copyText(qr.ascii, 'ascii');
                        } else {
                          void copyText(qr.svg, 'svg');
                        }
                      }}
                      className="inline-flex items-center justify-center gap-1.5 rounded-md border border-neutral-200 bg-white px-3 py-2 text-xs font-medium text-neutral-700 hover:bg-neutral-50 disabled:opacity-45 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      {copiedKey === 'svg' || copiedKey === 'ascii' ? (
                        <Check className="h-3.5 w-3.5 text-emerald-700" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      <span>
                        {copiedKey === 'svg'
                          ? 'SVG copied'
                          : copiedKey === 'ascii'
                            ? 'ASCII copied'
                            : previewTab === 'ascii'
                              ? 'Copy ASCII'
                              : 'Copy SVG'}
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={!qr || Boolean(error) || !payload.trim()}
                      onClick={saveCurrent}
                      className="inline-flex items-center justify-center gap-1.5 rounded-md border border-neutral-200 bg-white px-3 py-2 text-xs font-medium text-neutral-700 hover:bg-neutral-50 disabled:opacity-45 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      {copiedKey === 'saved' ? (
                        <Check className="h-3.5 w-3.5 text-emerald-700" />
                      ) : (
                        <Bookmark className="h-3.5 w-3.5" />
                      )}
                      <span>{copiedKey === 'saved' ? 'Saved' : 'Save to recent'}</span>
                    </button>
                  </div>
                </div>
              </aside>
            </div>
          </div>
        )}
      </main>

      <footer className="mt-auto border-t border-neutral-200 bg-white">
        <div className="mx-auto flex max-w-[1160px] flex-col gap-2 px-4 py-5 text-xs text-neutral-500 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <span>PyQR · Pure-Python ISO/IEC 18004 QR code encoder</span>
          <button
            type="button"
            onClick={() => setActiveView('source')}
            className="self-start sm:self-auto text-neutral-600 hover:text-neutral-900 underline-offset-4 hover:underline cursor-pointer"
          >
            Inspect or download qr_generator.py
          </button>
        </div>
      </footer>
    </div>
  );
}
