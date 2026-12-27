import type { AccountInput, TotpAlgorithm } from './types';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function normalizeBase32(input: string): string {
  return input
    .trim()
    .replace(/[\s\-_]+/g, '')
    .replace(/=+$/g, '')
    .toUpperCase();
}

export function isValidBase32(input: string): boolean {
  const clean = normalizeBase32(input);
  if (clean.length < 4) return false;
  for (let i = 0; i < clean.length; i++) {
    if (!BASE32_ALPHABET.includes(clean[i])) {
      return false;
    }
  }
  return true;
}

export function base32Decode(input: string): Uint8Array {
  const clean = normalizeBase32(input);
  if (!clean) return new Uint8Array(0);

  let bits = 0;
  let value = 0;
  const output: number[] = [];

  for (let i = 0; i < clean.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(clean[i]);
    if (idx === -1) {
      throw new Error(`Invalid Base32 character: "${clean[i]}"`);
    }
    value = (value << 5) | idx;
    bits += 5;

    if (bits >= 8) {
      output.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }

  return new Uint8Array(output);
}

export function base32Encode(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let result = '';

  for (let i = 0; i < bytes.length; i++) {
    value = (value << 8) | bytes[i];
    bits += 8;

    while (bits >= 5) {
      result += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }

  if (bits > 0) {
    result += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }

  return result;
}

function mapHashAlgorithm(algorithm: TotpAlgorithm): 'SHA-1' | 'SHA-256' | 'SHA-512' {
  switch (algorithm) {
    case 'SHA256':
      return 'SHA-256';
    case 'SHA512':
      return 'SHA-512';
    case 'SHA1':
    default:
      return 'SHA-1';
  }
}

export interface TotpResult {
  code: string;
  formattedCode: string;
  remainingSeconds: number;
  period: number;
  progress: number;
}

export async function generateTotp(
  secret: string,
  options?: {
    digits?: 6 | 8;
    period?: number;
    algorithm?: TotpAlgorithm;
    timestampMs?: number;
  }
): Promise<TotpResult> {
  const digits = options?.digits === 8 ? 8 : 6;
  const period =
    options?.period && Number.isFinite(options.period) && options.period >= 5 && options.period <= 300
      ? Math.floor(options.period)
      : 30;
  const algorithm: TotpAlgorithm = options?.algorithm ?? 'SHA1';
  const nowMs = options?.timestampMs ?? Date.now();

  const keyBytes = base32Decode(secret);
  if (keyBytes.length === 0) {
    throw new Error('Empty TOTP secret');
  }

  const epochSeconds = Math.floor(nowMs / 1000);
  const counter = Math.floor(epochSeconds / period);
  const remainingSeconds = period - (epochSeconds % period);
  const progress = remainingSeconds / period;

  const counterBuf = new ArrayBuffer(8);
  const view = new DataView(counterBuf);
  const high = Math.floor(counter / 0x100000000);
  const low = counter >>> 0;
  view.setUint32(0, high, false);
  view.setUint32(4, low, false);

  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    keyBytes.buffer as ArrayBuffer,
    { name: 'HMAC', hash: mapHashAlgorithm(algorithm) },
    false,
    ['sign']
  );

  const sigBuf = await crypto.subtle.sign('HMAC', cryptoKey, counterBuf);
  const hmac = new Uint8Array(sigBuf);

  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);

  const mod = 10 ** digits;
  const code = String(binary % mod).padStart(digits, '0');
  const formattedCode =
    digits === 8 ? `${code.slice(0, 4)} ${code.slice(4)}` : `${code.slice(0, 3)} ${code.slice(3)}`;

  return {
    code,
    formattedCode,
    remainingSeconds,
    period,
    progress,
  };
}

export function parseOtpAuthUri(rawUri: string): AccountInput | null {
  const trimmed = rawUri.trim();
  if (!trimmed.toLowerCase().startsWith('otpauth://')) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.hostname.toLowerCase() !== 'totp') {
    // Only TOTP is supported for time-based dynamic codes
    return null;
  }

  const secretParam = parsed.searchParams.get('secret') ?? '';
  const secret = normalizeBase32(secretParam);
  if (!isValidBase32(secret)) {
    return null;
  }

  const rawLabel = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
  let labelIssuer = '';
  let accountLabel = rawLabel;

  const colonIdx = rawLabel.indexOf(':');
  if (colonIdx !== -1) {
    labelIssuer = rawLabel.slice(0, colonIdx).trim();
    accountLabel = rawLabel.slice(colonIdx + 1).trim();
  }

  const issuer = (parsed.searchParams.get('issuer') ?? labelIssuer).trim();
  const digitsParam = Number(parsed.searchParams.get('digits') ?? '6');
  const totpDigits: 6 | 8 = digitsParam === 8 ? 8 : 6;

  const periodParam = Number(parsed.searchParams.get('period') ?? '30');
  const totpPeriod =
    Number.isFinite(periodParam) && periodParam >= 5 && periodParam <= 300
      ? Math.floor(periodParam)
      : 30;

  const algoRaw = (parsed.searchParams.get('algorithm') ?? 'SHA1').toUpperCase();
  const totpAlgorithm: TotpAlgorithm =
    algoRaw === 'SHA256' || algoRaw === 'SHA512' ? algoRaw : 'SHA1';

  const looksLikeEmail = accountLabel.includes('@');
  const title = issuer
    ? accountLabel && accountLabel !== issuer
      ? `${issuer} (${accountLabel})`
      : issuer
    : accountLabel || '未命名 2FA 账号';

  return {
    title,
    issuer: issuer || title,
    username: looksLikeEmail ? '' : accountLabel,
    email: looksLikeEmail ? accountLabel : '',
    totpSecret: secret,
    totpDigits,
    totpPeriod,
    totpAlgorithm,
    groupName: '默认分组',
  };
}

export function buildOtpAuthUri(account: {
  title: string;
  issuer?: string;
  username?: string;
  email?: string;
  totpSecret: string;
  totpDigits?: 6 | 8;
  totpPeriod?: number;
  totpAlgorithm?: TotpAlgorithm;
}): string {
  const issuer = (account.issuer || account.title || 'Vault').trim();
  const accountName = (account.email || account.username || account.title || 'account').trim();
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(accountName)}`;
  const params = new URLSearchParams();
  params.set('secret', normalizeBase32(account.totpSecret));
  params.set('issuer', issuer);
  if (account.totpAlgorithm && account.totpAlgorithm !== 'SHA1') {
    params.set('algorithm', account.totpAlgorithm);
  }
  if (account.totpDigits && account.totpDigits !== 6) {
    params.set('digits', String(account.totpDigits));
  }
  if (account.totpPeriod && account.totpPeriod !== 30) {
    params.set('period', String(account.totpPeriod));
  }
  return `otpauth://totp/${label}?${params.toString()}`;
}

// --- Google Authenticator otpauth-migration:// protobuf wire decoder ---

function decodeBase64ToBytes(b64: string): Uint8Array {
  const normalized = b64.replace(/-/g, '+').replace(/_/g, '/').replace(/\s+/g, '');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  const binary = atob(normalized + pad);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function readVarint(buf: Uint8Array, offset: number): { value: number; next: number } {
  let value = 0;
  let shift = 0;
  let pos = offset;
  while (pos < buf.length) {
    const byte = buf[pos++];
    value |= (byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) break;
    shift += 7;
    if (shift > 35) break;
  }
  return { value, next: pos };
}

function skipWireField(buf: Uint8Array, offset: number, wireType: number): number {
  if (wireType === 0) {
    return readVarint(buf, offset).next;
  }
  if (wireType === 1) {
    return offset + 8;
  }
  if (wireType === 2) {
    const { value: len, next } = readVarint(buf, offset);
    return next + len;
  }
  if (wireType === 5) {
    return offset + 4;
  }
  return buf.length;
}

function parseOtpParametersProto(buf: Uint8Array): AccountInput | null {
  const decoder = new TextDecoder();
  let pos = 0;
  let secretBytes: Uint8Array | null = null;
  let name = '';
  let issuer = '';
  let algorithmEnum = 1; // 1=SHA1, 2=SHA256, 3=SHA512
  let digitsEnum = 1; // 1=6, 2=8
  let otpType = 2; // 1=HOTP, 2=TOTP

  while (pos < buf.length) {
    const tagRes = readVarint(buf, pos);
    pos = tagRes.next;
    const fieldNumber = tagRes.value >>> 3;
    const wireType = tagRes.value & 7;

    if (fieldNumber === 1 && wireType === 2) {
      const lenRes = readVarint(buf, pos);
      secretBytes = buf.slice(lenRes.next, lenRes.next + lenRes.value);
      pos = lenRes.next + lenRes.value;
    } else if (fieldNumber === 2 && wireType === 2) {
      const lenRes = readVarint(buf, pos);
      name = decoder.decode(buf.slice(lenRes.next, lenRes.next + lenRes.value));
      pos = lenRes.next + lenRes.value;
    } else if (fieldNumber === 3 && wireType === 2) {
      const lenRes = readVarint(buf, pos);
      issuer = decoder.decode(buf.slice(lenRes.next, lenRes.next + lenRes.value));
      pos = lenRes.next + lenRes.value;
    } else if (fieldNumber === 4 && wireType === 0) {
      const v = readVarint(buf, pos);
      algorithmEnum = v.value;
      pos = v.next;
    } else if (fieldNumber === 5 && wireType === 0) {
      const v = readVarint(buf, pos);
      digitsEnum = v.value;
      pos = v.next;
    } else if (fieldNumber === 6 && wireType === 0) {
      const v = readVarint(buf, pos);
      otpType = v.value;
      pos = v.next;
    } else {
      pos = skipWireField(buf, pos, wireType);
    }
  }

  if (!secretBytes || secretBytes.length === 0 || otpType === 1) {
    return null;
  }

  const totpSecret = base32Encode(secretBytes);
  const totpAlgorithm: TotpAlgorithm =
    algorithmEnum === 2 ? 'SHA256' : algorithmEnum === 3 ? 'SHA512' : 'SHA1';
  const totpDigits: 6 | 8 = digitsEnum === 2 ? 8 : 6;

  let cleanIssuer = issuer.trim();
  let accountLabel = name.trim();
  if (!cleanIssuer && accountLabel.includes(':')) {
    const idx = accountLabel.indexOf(':');
    cleanIssuer = accountLabel.slice(0, idx).trim();
    accountLabel = accountLabel.slice(idx + 1).trim();
  }

  const looksLikeEmail = accountLabel.includes('@');
  const title = cleanIssuer
    ? accountLabel && accountLabel !== cleanIssuer
      ? `${cleanIssuer} (${accountLabel})`
      : cleanIssuer
    : accountLabel || 'Google Auth 导入';

  return {
    title,
    issuer: cleanIssuer || title,
    username: looksLikeEmail ? '' : accountLabel,
    email: looksLikeEmail ? accountLabel : '',
    totpSecret,
    totpDigits,
    totpPeriod: 30,
    totpAlgorithm,
    groupName: 'Google 迁移',
  };
}

export function parseGoogleAuthenticatorMigrationUri(rawUri: string): AccountInput[] {
  const trimmed = rawUri.trim();
  if (!trimmed.toLowerCase().startsWith('otpauth-migration://')) {
    return [];
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return [];
  }

  const dataParam = parsed.searchParams.get('data');
  if (!dataParam) return [];

  const buf = decodeBase64ToBytes(dataParam);
  const accounts: AccountInput[] = [];
  let pos = 0;

  while (pos < buf.length) {
    const tagRes = readVarint(buf, pos);
    pos = tagRes.next;
    const fieldNumber = tagRes.value >>> 3;
    const wireType = tagRes.value & 7;

    if (fieldNumber === 1 && wireType === 2) {
      const lenRes = readVarint(buf, pos);
      const subBuf = buf.slice(lenRes.next, lenRes.next + lenRes.value);
      pos = lenRes.next + lenRes.value;
      const item = parseOtpParametersProto(subBuf);
      if (item) accounts.push(item);
    } else {
      pos = skipWireField(buf, pos, wireType);
    }
  }

  return accounts;
}
