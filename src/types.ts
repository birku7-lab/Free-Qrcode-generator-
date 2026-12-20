export type EcLevel = 'L' | 'M' | 'Q' | 'H';
export type ContentMode = 'text' | 'wifi' | 'email' | 'phone';
export type WifiSecurity = 'WPA' | 'WEP' | 'nopass';
export type ActiveView = 'generator' | 'source' | 'recent';

export interface QrOptions {
  data: string;
  ec: EcLevel;
  fg: string;
  bg: string;
  border: number;
  scale: number;
  transparent: boolean;
}

export interface QrResponse {
  version: number;
  size: number;
  mask: number;
  ecLevel: EcLevel;
  byteLength: number;
  penalty: number;
  imageDimension: number;
  svg: string;
  pngBase64: string;
  ascii: string;
  pythonVersion: string;
}

export interface SavedQrItem {
  id: string;
  label: string;
  mode: ContentMode;
  data: string;
  ec: EcLevel;
  fg: string;
  bg: string;
  border: number;
  scale: number;
  transparent: boolean;
  savedAt: string;
  pngBase64: string;
  version: number;
  size: number;
}

export interface WifiFields {
  ssid: string;
  password: string;
  security: WifiSecurity;
  hidden: boolean;
}

export interface EmailFields {
  to: string;
  subject: string;
  body: string;
}

export const COLOR_PRESETS = [
  { name: 'Ink', fg: '#111827', bg: '#FFFFFF' },
  { name: 'Steel Blue', fg: '#1E3A8A', bg: '#FFFFFF' },
  { name: 'Forest', fg: '#14532D', bg: '#FFFFFF' },
  { name: 'Burgundy', fg: '#7F1D1D', bg: '#FFFFFF' },
  { name: 'Inverted', fg: '#FFFFFF', bg: '#0F172A' },
] as const;

export const EC_LEVELS: Array<{ value: EcLevel; label: string; hint: string }> = [
  { value: 'L', label: 'L', hint: '7%' },
  { value: 'M', label: 'M', hint: '15%' },
  { value: 'Q', label: 'Q', hint: '25%' },
  { value: 'H', label: 'H', hint: '30%' },
];

export const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

function escapeWifiValue(value: string): string {
  return value.replace(/([\\;,:"])/g, '\\$1');
}

export function buildPayload(
  mode: ContentMode,
  textValue: string,
  wifi: WifiFields,
  email: EmailFields,
  phone: string,
): string {
  if (mode === 'text') {
    return textValue;
  }
  if (mode === 'wifi') {
    const ssid = wifi.ssid.trim();
    if (!ssid) return '';
    const parts = [`T:${wifi.security}`, `S:${escapeWifiValue(ssid)}`];
    if (wifi.security !== 'nopass' && wifi.password) {
      parts.push(`P:${escapeWifiValue(wifi.password)}`);
    }
    if (wifi.hidden) {
      parts.push('H:true');
    }
    return `WIFI:${parts.join(';')};;`;
  }
  if (mode === 'email') {
    const address = email.to.trim();
    if (!address) return '';
    const params = new URLSearchParams();
    if (email.subject.trim()) params.set('subject', email.subject.trim());
    if (email.body.trim()) params.set('body', email.body.trim());
    const query = params.toString();
    return query ? `mailto:${address}?${query}` : `mailto:${address}`;
  }
  const cleanedPhone = phone.trim().replace(/[^+\d]/g, '');
  return cleanedPhone ? `tel:${cleanedPhone}` : '';
}

function normalizeHex(hex: string): string | null {
  const raw = hex.trim();
  if (!HEX_COLOR_RE.test(raw)) return null;
  if (raw.length === 4) {
    return `#${raw[1]}${raw[1]}${raw[2]}${raw[2]}${raw[3]}${raw[3]}`;
  }
  return raw.toUpperCase();
}

function relativeLuminance(hex: string): number {
  const normalized = normalizeHex(hex) ?? '#000000';
  const r = parseInt(normalized.slice(1, 3), 16) / 255;
  const g = parseInt(normalized.slice(3, 5), 16) / 255;
  const b = parseInt(normalized.slice(5, 7), 16) / 255;
  const toLinear = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

export function getContrastRatio(fg: string, bg: string): number {
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

export function buildCliCommand(options: QrOptions): string {
  const escaped = options.data.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');
  const args = [`python3 qr_generator.py "${escaped || 'https://example.com'}"`];
  if (options.ec !== 'M') args.push(`--ec ${options.ec}`);
  if (options.fg.toUpperCase() !== '#111827') args.push(`--fg "${options.fg}"`);
  if (!options.transparent && options.bg.toUpperCase() !== '#FFFFFF') args.push(`--bg "${options.bg}"`);
  if (options.transparent) args.push('--transparent');
  if (options.border !== 4) args.push(`--border ${options.border}`);
  if (options.scale !== 10) args.push(`--scale ${options.scale}`);
  args.push('-o qrcode.png');
  return args.join(' ');
}

export function getUtf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}
