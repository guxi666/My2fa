import type { AccountSecrets } from '../shared/types';

export interface Env {
  DB: D1Database;
  ASSETS?: Fetcher;
  ADMIN_USERNAME?: string;
  ADMIN_PASSWORD?: string;
  ENCRYPTION_KEY?: string;
  SESSION_SECRET?: string;
  SESSION_TTL_HOURS?: string;
}

const enc = new TextEncoder();
const dec = new TextDecoder();

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(input: string): Uint8Array {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  const binary = atob(normalized + pad);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function deriveAesKey(rawSecret: string): Promise<CryptoKey> {
  // Derive a fixed 256-bit key with domain separation using SHA-256
  const digest = await crypto.subtle.digest(
    'SHA-256',
    enc.encode(`cf-2fa-vault:aes-gcm:v1:${rawSecret}`)
  );
  return crypto.subtle.importKey('raw', digest, { name: 'AES-GCM' }, false, [
    'encrypt',
    'decrypt',
  ]);
}

export async function encryptSecretBundle(
  secrets: AccountSecrets,
  encryptionKey: string
): Promise<string> {
  const key = await deriveAesKey(encryptionKey);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = enc.encode(JSON.stringify(secrets));
  const cipherBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv.buffer as ArrayBuffer },
    key,
    plaintext
  );
  return `v1:${toBase64Url(iv)}.${toBase64Url(new Uint8Array(cipherBuf))}`;
}

export async function decryptSecretBundle(
  ciphertextEnvelope: string,
  encryptionKey: string
): Promise<AccountSecrets> {
  if (!ciphertextEnvelope.startsWith('v1:')) {
    throw new Error('Unsupported encrypted payload version');
  }

  const body = ciphertextEnvelope.slice(3);
  const dotIdx = body.indexOf('.');
  if (dotIdx === -1) {
    throw new Error('Malformed encrypted payload');
  }

  const iv = fromBase64Url(body.slice(0, dotIdx));
  const ct = fromBase64Url(body.slice(dotIdx + 1));
  const key = await deriveAesKey(encryptionKey);

  const plainBuf = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv.buffer as ArrayBuffer },
    key,
    ct.buffer as ArrayBuffer
  );

  const parsed = JSON.parse(dec.decode(plainBuf)) as Partial<AccountSecrets>;
  return {
    username: typeof parsed.username === 'string' ? parsed.username : '',
    email: typeof parsed.email === 'string' ? parsed.email : '',
    password: typeof parsed.password === 'string' ? parsed.password : '',
    totpSecret: typeof parsed.totpSecret === 'string' ? parsed.totpSecret : '',
    recoveryCodes: typeof parsed.recoveryCodes === 'string' ? parsed.recoveryCodes : '',
    notes: typeof parsed.notes === 'string' ? parsed.notes : '',
  };
}

export async function timingSafeEqual(a: string, b: string): Promise<boolean> {
  // Compare HMAC-SHA256 digests under a fresh random key to avoid length & content timing leaks
  const randomKeyBytes = crypto.getRandomValues(new Uint8Array(32));
  const hmacKey = await crypto.subtle.importKey(
    'raw',
    randomKeyBytes,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const [sigA, sigB] = await Promise.all([
    crypto.subtle.sign('HMAC', hmacKey, enc.encode(a)),
    crypto.subtle.sign('HMAC', hmacKey, enc.encode(b)),
  ]);

  const bytesA = new Uint8Array(sigA);
  const bytesB = new Uint8Array(sigB);
  let diff = 0;
  for (let i = 0; i < bytesA.length; i++) {
    diff |= bytesA[i] ^ bytesB[i];
  }
  return diff === 0;
}

// Cloudflare Workers Web Crypto PBKDF2 supports up to 100,000 iterations
const WORKER_PBKDF2_ITERATIONS = 100_000;

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const keyMat = await crypto.subtle.importKey(
    'raw',
    enc.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: salt.buffer as ArrayBuffer,
      iterations: WORKER_PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMat,
    256
  );
  return `pbkdf2-sha256:${WORKER_PBKDF2_ITERATIONS}:${toBase64Url(salt)}:${toBase64Url(
    new Uint8Array(bits)
  )}`;
}

export async function verifyPasswordHash(
  password: string,
  storedHash: string
): Promise<boolean> {
  const parts = storedHash.split(':');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2-sha256') return false;

  const iterations = Number(parts[1]);
  if (!Number.isFinite(iterations) || iterations < 10_000 || iterations > 100_000) {
    return false;
  }

  try {
    const salt = fromBase64Url(parts[2]);
    const expected = fromBase64Url(parts[3]);
    const keyMat = await crypto.subtle.importKey(
      'raw',
      enc.encode(password),
      'PBKDF2',
      false,
      ['deriveBits']
    );
    const bits = await crypto.subtle.deriveBits(
      {
        name: 'PBKDF2',
        salt: salt.buffer as ArrayBuffer,
        iterations,
        hash: 'SHA-256',
      },
      keyMat,
      expected.length * 8
    );
    const actual = new Uint8Array(bits);
    if (actual.length !== expected.length) return false;
    let diff = 0;
    for (let i = 0; i < actual.length; i++) {
      diff |= actual[i] ^ expected[i];
    }
    return diff === 0;
  } catch {
    return false;
  }
}

interface SessionPayload {
  sub: string;
  iat: number;
  exp: number;
  jti: string;
  ver: number;
}

async function getSessionHmacKey(secret: string): Promise<CryptoKey> {
  const keyMat = await crypto.subtle.digest(
    'SHA-256',
    enc.encode(`cf-2fa-vault:session:v1:${secret}`)
  );
  return crypto.subtle.importKey(
    'raw',
    keyMat,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

export async function signSessionToken(
  username: string,
  ttlHours: number,
  secret: string,
  tokenVersion = 1
): Promise<{ token: string; expiresAt: number }> {
  const nowSec = Math.floor(Date.now() / 1000);
  const ttlSec = Math.max(1, Math.min(24 * 30, ttlHours)) * 3600;
  const payload: SessionPayload = {
    sub: username,
    iat: nowSec,
    exp: nowSec + ttlSec,
    jti: crypto.randomUUID(),
    ver: tokenVersion,
  };

  const headerB64 = toBase64Url(enc.encode(JSON.stringify({ alg: 'HS256', typ: 'JWT' })));
  const payloadB64 = toBase64Url(enc.encode(JSON.stringify(payload)));
  const signingInput = `${headerB64}.${payloadB64}`;

  const key = await getSessionHmacKey(secret);
  const sigBuf = await crypto.subtle.sign('HMAC', key, enc.encode(signingInput));
  const sigB64 = toBase64Url(new Uint8Array(sigBuf));

  return {
    token: `${signingInput}.${sigB64}`,
    expiresAt: payload.exp * 1000,
  };
}

export async function verifySessionToken(
  token: string,
  secret: string
): Promise<SessionPayload | null> {
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const [headerB64, payloadB64, sigB64] = parts;
  const signingInput = `${headerB64}.${payloadB64}`;

  try {
    const key = await getSessionHmacKey(secret);
    const sigBytes = fromBase64Url(sigB64);
    const valid = await crypto.subtle.verify(
      'HMAC',
      key,
      sigBytes.buffer as ArrayBuffer,
      enc.encode(signingInput)
    );
    if (!valid) return null;

    const payload = JSON.parse(dec.decode(fromBase64Url(payloadB64))) as Partial<SessionPayload>;
    if (
      !payload ||
      typeof payload.sub !== 'string' ||
      typeof payload.exp !== 'number' ||
      payload.exp * 1000 <= Date.now()
    ) {
      return null;
    }
    return {
      sub: payload.sub,
      iat: typeof payload.iat === 'number' ? payload.iat : 0,
      exp: payload.exp,
      jti: typeof payload.jti === 'string' ? payload.jti : '',
      ver: typeof payload.ver === 'number' ? payload.ver : 1,
    };
  } catch {
    return null;
  }
}
