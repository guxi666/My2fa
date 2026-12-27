import type { AccountInput, AccountRecord, TotpAlgorithm } from './types';
import {
  buildOtpAuthUri,
  isValidBase32,
  normalizeBase32,
  parseGoogleAuthenticatorMigrationUri,
  parseOtpAuthUri,
} from './totp';

interface EncryptedBackupEnvelope {
  format: 'cf-2fa-vault-encrypted';
  version: 1;
  exportedAt: string;
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  salt: string;
  iv: string;
  ciphertext: string;
}

const PBKDF2_ITERATIONS = 210_000;

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function deriveBackupKey(
  passphrase: string,
  salt: Uint8Array,
  iterations: number
): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );

  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt.buffer as ArrayBuffer,
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptVaultBackup(
  accounts: AccountRecord[],
  passphrase: string
): Promise<string> {
  if (!passphrase || passphrase.length < 6) {
    throw new Error('备份加密口令至少需要 6 位字符');
  }

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveBackupKey(passphrase, salt, PBKDF2_ITERATIONS);

  const payload = JSON.stringify({
    version: 1,
    exportedAt: new Date().toISOString(),
    accounts: accounts.map(stripRecordMeta),
  });

  const ctBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv.buffer as ArrayBuffer },
    key,
    new TextEncoder().encode(payload)
  );

  const envelope: EncryptedBackupEnvelope = {
    format: 'cf-2fa-vault-encrypted',
    version: 1,
    exportedAt: new Date().toISOString(),
    kdf: 'PBKDF2-SHA256',
    iterations: PBKDF2_ITERATIONS,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(ctBuf)),
  };

  return JSON.stringify(envelope, null, 2);
}

export function isEncryptedVaultBackup(rawText: string): boolean {
  try {
    const parsed = JSON.parse(rawText);
    return (
      parsed &&
      typeof parsed === 'object' &&
      parsed.format === 'cf-2fa-vault-encrypted' &&
      typeof parsed.ciphertext === 'string'
    );
  } catch {
    return false;
  }
}

export async function decryptVaultBackup(
  rawText: string,
  passphrase: string
): Promise<AccountInput[]> {
  let envelope: EncryptedBackupEnvelope;
  try {
    envelope = JSON.parse(rawText);
  } catch {
    throw new Error('无法解析加密备份文件（JSON 格式错误）');
  }

  if (envelope.format !== 'cf-2fa-vault-encrypted') {
    throw new Error('不是有效的 CF 2FA Vault 加密备份文件');
  }

  const salt = base64ToBytes(envelope.salt);
  const iv = base64ToBytes(envelope.iv);
  const ciphertext = base64ToBytes(envelope.ciphertext);
  const key = await deriveBackupKey(
    passphrase,
    salt,
    envelope.iterations || PBKDF2_ITERATIONS
  );

  let ptBuf: ArrayBuffer;
  try {
    ptBuf = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv.buffer as ArrayBuffer },
      key,
      ciphertext.buffer as ArrayBuffer
    );
  } catch {
    throw new Error('备份口令错误或备份文件已损坏');
  }

  const decoded = JSON.parse(new TextDecoder().decode(ptBuf));
  const rawList: unknown[] = Array.isArray(decoded) ? decoded : decoded.accounts;
  if (!Array.isArray(rawList)) {
    throw new Error('解密成功，但未找到有效的账号列表');
  }

  return normalizeJsonAccountList(rawList);
}

function stripRecordMeta(a: AccountRecord): AccountInput {
  return {
    title: a.title,
    issuer: a.issuer,
    groupName: a.groupName,
    tags: a.tags,
    url: a.url,
    iconColor: a.iconColor,
    isPinned: a.isPinned,
    totpDigits: a.totpDigits,
    totpPeriod: a.totpPeriod,
    totpAlgorithm: a.totpAlgorithm,
    username: a.username,
    email: a.email,
    password: a.password,
    totpSecret: a.totpSecret,
    recoveryCodes: a.recoveryCodes,
    notes: a.notes,
  };
}

export function exportAccountsToPlainJson(accounts: AccountRecord[]): string {
  return JSON.stringify(
    {
      format: 'cf-2fa-vault-plain',
      version: 1,
      exportedAt: new Date().toISOString(),
      accounts: accounts.map(stripRecordMeta),
    },
    null,
    2
  );
}

export function exportAccountsToOtpAuthList(accounts: AccountRecord[]): string {
  return accounts
    .filter((a) => a.hasTotp && a.totpSecret)
    .map((a) => buildOtpAuthUri(a))
    .join('\n');
}

function escapeCsvCell(value: string): string {
  const safe = value ?? '';
  // Guard against spreadsheet formula injection when opened in Excel
  const neutralized = /^[=+\-@]/.test(safe) ? `'${safe}` : safe;
  if (/[",\r\n]/.test(neutralized)) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
}

export function exportAccountsToCsv(accounts: AccountRecord[]): string {
  const headers = [
    'title',
    'issuer',
    'groupName',
    'tags',
    'url',
    'username',
    'email',
    'password',
    'totpSecret',
    'totpDigits',
    'totpPeriod',
    'totpAlgorithm',
    'recoveryCodes',
    'notes',
    'isPinned',
  ];

  const rows = [headers.join(',')];
  for (const a of accounts) {
    const cols = [
      a.title,
      a.issuer,
      a.groupName,
      a.tags.join(';'),
      a.url,
      a.username,
      a.email,
      a.password,
      a.totpSecret,
      String(a.totpDigits),
      String(a.totpPeriod),
      a.totpAlgorithm,
      a.recoveryCodes,
      a.notes,
      a.isPinned ? 'true' : 'false',
    ];
    rows.push(cols.map(escapeCsvCell).join(','));
  }

  return '\uFEFF' + rows.join('\r\n');
}

function parseCsvRows(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }

  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

function normalizeHeader(h: string): string {
  return h.trim().toLowerCase().replace(/[\s\-_]+/g, '');
}

export function parseCsvToAccounts(csvText: string): AccountInput[] {
  const rows = parseCsvRows(csvText);
  if (rows.length < 2) return [];

  const headerMap = new Map<string, number>();
  rows[0].forEach((h, idx) => headerMap.set(normalizeHeader(h), idx));

  const pick = (row: string[], aliases: string[]): string => {
    for (const alias of aliases) {
      const idx = headerMap.get(alias);
      if (idx !== undefined && row[idx] !== undefined) {
        return row[idx].trim();
      }
    }
    return '';
  };

  const results: AccountInput[] = [];

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const rawTotp = pick(r, [
      'totpsecret',
      'totp',
      'logintotp',
      '2fa',
      '2fasecret',
      'secret',
      'otpauth',
      '密钥',
      '2fa密钥',
    ]);

    let parsedOtp: AccountInput | null = null;
    if (rawTotp.toLowerCase().startsWith('otpauth://')) {
      parsedOtp = parseOtpAuthUri(rawTotp);
    }

    const title =
      pick(r, ['title', 'name', 'service', 'account', '服务名称', '名称', '标题']) ||
      parsedOtp?.title ||
      '';
    if (!title) continue;

    const issuer =
      pick(r, ['issuer', 'provider', '发行方', '平台']) || parsedOtp?.issuer || '';
    const groupName =
      pick(r, ['groupname', 'group', 'folder', 'category', '分组', '分类']) || '默认分组';
    const tagsRaw = pick(r, ['tags', 'tag', '标签']);
    const tags = tagsRaw
      ? tagsRaw
          .split(/[;；,|]/)
          .map((t) => t.trim())
          .filter(Boolean)
      : [];

    const url = pick(r, ['url', 'loginuri', 'uri', 'website', '网址', '链接']);
    const username =
      pick(r, ['username', 'loginusername', 'user', '账号', '用户名']) ||
      parsedOtp?.username ||
      '';
    const email = pick(r, ['email', 'mail', '邮箱']) || parsedOtp?.email || '';
    const password = pick(r, ['password', 'loginpassword', 'pass', '密码']);
    const recoveryCodes = pick(r, ['recoverycodes', 'backupcodes', '恢复码', '备用码']);
    const notes = pick(r, ['notes', 'note', 'remark', '备注']);
    const isPinnedRaw = pick(r, ['ispinned', 'pinned', 'favorite', '置顶']).toLowerCase();

    const secretCandidate = parsedOtp?.totpSecret ?? normalizeBase32(rawTotp);
    const totpSecret = secretCandidate && isValidBase32(secretCandidate) ? secretCandidate : '';

    const digitsNum = Number(pick(r, ['totpdigits', 'digits']));
    const totpDigits: 6 | 8 = digitsNum === 8 ? 8 : (parsedOtp?.totpDigits ?? 6);
    const periodNum = Number(pick(r, ['totpperiod', 'period']));
    const totpPeriod =
      Number.isFinite(periodNum) && periodNum >= 5 && periodNum <= 300
        ? Math.floor(periodNum)
        : (parsedOtp?.totpPeriod ?? 30);
    const algoRaw = pick(r, ['totpalgorithm', 'algorithm']).toUpperCase();
    const totpAlgorithm: TotpAlgorithm =
      algoRaw === 'SHA256' || algoRaw === 'SHA512'
        ? algoRaw
        : (parsedOtp?.totpAlgorithm ?? 'SHA1');

    results.push({
      title,
      issuer,
      groupName,
      tags,
      url,
      username,
      email,
      password,
      totpSecret,
      totpDigits,
      totpPeriod,
      totpAlgorithm,
      recoveryCodes,
      notes,
      isPinned: isPinnedRaw === 'true' || isPinnedRaw === '1' || isPinnedRaw === 'yes',
    });
  }

  return results;
}

function normalizeJsonAccountList(items: unknown[]): AccountInput[] {
  const out: AccountInput[] = [];
  for (const raw of items) {
    if (!raw || typeof raw !== 'object') continue;
    const obj = raw as Record<string, unknown>;
    const str = (key: string) => (typeof obj[key] === 'string' ? obj[key].trim() : '');

    // Also support Bitwarden JSON items cleanly
    const login =
      obj.login && typeof obj.login === 'object'
        ? (obj.login as Record<string, unknown>)
        : null;

    const rawTotp =
      str('totpSecret') ||
      str('totp') ||
      str('secret') ||
      (login && typeof login.totp === 'string' ? login.totp.trim() : '');

    const parsedOtp = rawTotp.toLowerCase().startsWith('otpauth://')
      ? parseOtpAuthUri(rawTotp)
      : null;

    const title = str('title') || str('name') || parsedOtp?.title || '';
    if (!title) continue;

    const secretCandidate = parsedOtp?.totpSecret ?? normalizeBase32(rawTotp);
    const totpSecret = secretCandidate && isValidBase32(secretCandidate) ? secretCandidate : '';

    const tags = Array.isArray(obj.tags)
      ? obj.tags.filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
      : [];

    const algoRaw = str('totpAlgorithm').toUpperCase();
    const totpAlgorithm: TotpAlgorithm =
      algoRaw === 'SHA256' || algoRaw === 'SHA512'
        ? algoRaw
        : (parsedOtp?.totpAlgorithm ?? 'SHA1');

    out.push({
      title,
      issuer: str('issuer') || parsedOtp?.issuer || '',
      groupName: str('groupName') || str('group') || '默认分组',
      tags,
      url:
        str('url') ||
        (login && Array.isArray(login.uris) && typeof login.uris[0]?.uri === 'string'
          ? login.uris[0].uri
          : ''),
      iconColor: str('iconColor'),
      isPinned: Boolean(obj.isPinned ?? obj.favorite),
      username:
        str('username') ||
        (login && typeof login.username === 'string' ? login.username : '') ||
        parsedOtp?.username ||
        '',
      email: str('email') || parsedOtp?.email || '',
      password:
        str('password') || (login && typeof login.password === 'string' ? login.password : ''),
      totpSecret,
      totpDigits: obj.totpDigits === 8 ? 8 : (parsedOtp?.totpDigits ?? 6),
      totpPeriod:
        typeof obj.totpPeriod === 'number' && obj.totpPeriod >= 5 && obj.totpPeriod <= 300
          ? Math.floor(obj.totpPeriod)
          : (parsedOtp?.totpPeriod ?? 30),
      totpAlgorithm,
      recoveryCodes: str('recoveryCodes'),
      notes: str('notes'),
    });
  }
  return out;
}

function isEmailLike(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value.trim());
}

function isUrlLike(value: string): boolean {
  return /^https?:\/\/\S+$/i.test(value.trim());
}

function extractSecretFromTotpUrl(value: string): string | null {
  const trimmed = value.trim();
  if (trimmed.toLowerCase().startsWith('otpauth://')) {
    return parseOtpAuthUri(trimmed)?.totpSecret ?? null;
  }
  // Common online 2FA helper links like https://2fa.live/tok/SECRET or https://2fa.fb.rip/SECRET
  if (/^https?:\/\/[^/\s]*2fa[^/\s]*\//i.test(trimmed)) {
    try {
      const u = new URL(trimmed);
      const querySecret =
        u.searchParams.get('secret') || u.searchParams.get('key') || u.searchParams.get('code');
      if (querySecret) {
        const clean = normalizeBase32(querySecret);
        if (clean.length >= 12 && isValidBase32(clean)) return clean;
      }
      const segments = u.pathname.split('/').filter(Boolean);
      const last = segments[segments.length - 1] ?? '';
      const cleanLast = normalizeBase32(last);
      if (cleanLast.length >= 12 && isValidBase32(cleanLast)) return cleanLast;
    } catch {
      return null;
    }
  }
  return null;
}

function looksLikeTotpSecret(raw: string, strict = true): string | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes('@') || trimmed.includes('.') || trimmed.includes('/')) {
    return null;
  }
  // Reject strings containing obvious non-Base32 chars (digits 0,1,8,9 or symbols other than space/-/=)
  if (/[^A-Za-z2-7\s\-=]/.test(trimmed)) {
    return null;
  }
  const clean = normalizeBase32(trimmed);
  const minLen = strict ? 16 : 12;
  if (clean.length < minLen || clean.length > 128) {
    return null;
  }
  if (!isValidBase32(clean)) {
    return null;
  }
  // In strict mode (unlabeled tokens), avoid misclassifying plain lowercase English words without digits
  if (strict) {
    const hasBase32Digits = /[2-7]/.test(clean);
    const isAllUpper = trimmed === trimmed.toUpperCase();
    const isGrouped = /^[A-Za-z2-7]{4}(?:[\s-][A-Za-z2-7]{4}){3,}$/.test(trimmed);
    const standardLen = clean.length === 16 || clean.length === 26 || clean.length === 32 || clean.length === 52 || clean.length === 64;
    if (!hasBase32Digits && !isAllUpper && !isGrouped && !standardLen) {
      return null;
    }
  }
  return clean;
}

const KV_FIELD_PATTERNS: Array<{
  field:
    | 'title'
    | 'issuer'
    | 'groupName'
    | 'url'
    | 'username'
    | 'email'
    | 'password'
    | 'totpSecret'
    | 'recoveryCodes'
    | 'notes'
    | 'extra';
  regex: RegExp;
}> = [
  { field: 'title', regex: /^(服务名称|服务|名称|标题|平台|站点|title|name|service|platform)$/i },
  { field: 'issuer', regex: /^(发行方|issuer|provider)$/i },
  { field: 'groupName', regex: /^(分组|分类|group|folder|category)$/i },
  { field: 'url', regex: /^(网址|链接|地址|登录地址|url|uri|website|site|link)$/i },
  { field: 'email', regex: /^(邮箱|主邮箱|登录邮箱|电子邮箱|email|mail|e-mail)$/i },
  { field: 'username', regex: /^(账号|帐号|用户名|登录账号|登录名|user|username|account|login|id)$/i },
  { field: 'password', regex: /^(密码|登录密码|账号密码|口令|pass|password|pwd|passwd)$/i },
  {
    field: 'totpSecret',
    regex: /^(2fa|2fa密钥|2fa秘钥|2fa代码|2fa链接|totp|otp|otp密钥|密钥|秘钥|双重验证|二步验证|两步验证|验证码密钥|动态口令|secret|2fasecret|totpsecret|authkey|key|authenticator|fa)$/i,
  },
  { field: 'recoveryCodes', regex: /^(恢复码|备用码|一次性恢复码|recoverycodes|backupcodes)$/i },
  { field: 'notes', regex: /^(备注|说明|note|notes|remark|memo)$/i },
  {
    field: 'extra',
    regex: /^(辅助邮箱|备用邮箱|恢复邮箱|辅邮|辅助邮箱密码|邮箱密码|密保|token|cookie|ct0|auth_token|recovery|backup|backupemail|recoveryemail|phone|手机号|生日|地区|ip)$/i,
  },
];

function classifyKvKey(rawKey: string): (typeof KV_FIELD_PATTERNS)[number]['field'] | null {
  const normalized = rawKey.trim().replace(/[\s\-_]+/g, '');
  for (const item of KV_FIELD_PATTERNS) {
    if (item.regex.test(normalized)) {
      return item.field;
    }
  }
  return null;
}

function preprocessInlineKeyValues(text: string): string {
  // Split single-line strings like "账号：a@b.com 密码：123 2FA：JBSW..." into multiple KV lines
  const inlineKeyRe =
    /[\s,，;；]+((?:服务名称|服务|名称|标题|平台|站点|发行方|分组|分类|网址|链接|地址|登录地址|邮箱|主邮箱|登录邮箱|电子邮箱|辅助邮箱|备用邮箱|恢复邮箱|辅邮|辅助邮箱密码|邮箱密码|账号|帐号|用户名|登录账号|登录名|密码|登录密码|账号密码|口令|2fa密钥|2fa秘钥|2fa代码|2fa链接|2fa|totp|otp密钥|otp|密钥|秘钥|双重验证|二步验证|两步验证|验证码密钥|动态口令|恢复码|备用码|备注|说明|密保|email|mail|username|user|account|password|pass|pwd|secret|recovery|backup|notes?|title|url|token)\s*[:：=])/gi;
  return text.replace(inlineKeyRe, '\n$1');
}

function parseKeyValueBlocks(text: string): AccountInput[] {
  const lines = preprocessInlineKeyValues(text).split(/\r?\n/);
  const blocks: Array<Array<{ key: string; field: string; value: string }>> = [];
  let current: Array<{ key: string; field: string; value: string }> = [];
  let recognizedCount = 0;

  const flush = () => {
    if (current.length > 0) {
      blocks.push(current);
      current = [];
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      flush();
      continue;
    }
    const m = line.match(/^([^:：=]{1,24})\s*[:：=]\s*(.+)$/);
    if (!m) {
      // Allow continuation line if we are already inside a recognized KV block
      if (current.length > 0) {
        current.push({ key: '补充', field: 'extra', value: line });
      }
      continue;
    }

    const rawKey = m[1].trim();
    const val = m[2].trim();
    const field = classifyKvKey(rawKey);
    if (!field) {
      if (current.length > 0) {
        current.push({ key: rawKey, field: 'extra', value: val });
      }
      continue;
    }

    recognizedCount++;
    // Start a new account block if a primary identity field repeats
    if (
      (field === 'username' || field === 'email' || field === 'title') &&
      current.some((entry) => entry.field === field)
    ) {
      flush();
    }
    current.push({ key: rawKey, field, value: val });
  }
  flush();

  if (recognizedCount < 2 || blocks.length === 0) {
    return [];
  }

  const results: AccountInput[] = [];
  for (const entries of blocks) {
    const acc: AccountInput = {
      title: '',
      groupName: '默认分组',
    };
    const extraNotes: string[] = [];

    for (const entry of entries) {
      const val = entry.value.trim();
      if (!val) continue;

      switch (entry.field) {
        case 'title':
          acc.title = val;
          break;
        case 'issuer':
          acc.issuer = val;
          break;
        case 'groupName':
          acc.groupName = val;
          break;
        case 'url':
          acc.url = val;
          break;
        case 'email':
          if (!acc.email) acc.email = val;
          else extraNotes.push(`${entry.key}: ${val}`);
          break;
        case 'username':
          if (isEmailLike(val) && !acc.email) {
            acc.email = val;
          } else if (!acc.username) {
            acc.username = val;
          } else {
            extraNotes.push(`${entry.key}: ${val}`);
          }
          break;
        case 'password':
          if (!acc.password) acc.password = val;
          else extraNotes.push(`${entry.key}: ${val}`);
          break;
        case 'totpSecret': {
          const fromUrl = extractSecretFromTotpUrl(val);
          const fromBase32 = looksLikeTotpSecret(val, false);
          if (fromUrl) {
            acc.totpSecret = fromUrl;
          } else if (fromBase32) {
            acc.totpSecret = fromBase32;
          } else {
            extraNotes.push(`${entry.key}: ${val}`);
          }
          break;
        }
        case 'recoveryCodes':
          acc.recoveryCodes = acc.recoveryCodes ? `${acc.recoveryCodes}\n${val}` : val;
          break;
        case 'notes':
          extraNotes.push(val);
          break;
        default:
          extraNotes.push(`${entry.key}: ${val}`);
          break;
      }
    }

    if (!acc.title) {
      acc.title = acc.issuer || acc.email || acc.username || '导入账号';
    }
    if (extraNotes.length > 0) {
      acc.notes = extraNotes.join('\n');
    }

    if (acc.email || acc.username || acc.password || acc.totpSecret) {
      results.push(acc);
    }
  }

  return results;
}

function splitDelimitedLine(line: string): string[] | null {
  if (/-{4,}/.test(line)) return line.split(/-{4,}/).map((s) => s.trim());
  if (/-{3,}/.test(line)) return line.split(/-{3,}/).map((s) => s.trim());
  if (/—{2,}/.test(line)) return line.split(/—{2,}/).map((s) => s.trim());
  if (line.includes('\t')) return line.split('\t').map((s) => s.trim());
  if (line.includes('|')) return line.split('|').map((s) => s.trim());
  if (line.includes('::')) return line.split('::').map((s) => s.trim());
  if (line.includes(';')) return line.split(';').map((s) => s.trim());
  if (line.includes(',')) return line.split(',').map((s) => s.trim());

  // Split by `:` while protecting `http://`, `https://`, `otpauth://`
  const protectedLine = line.replace(/(https?|otpauth):\/\//gi, '$1__SCHEME__');
  if (protectedLine.includes(':')) {
    const parts = protectedLine
      .split(':')
      .map((s) => s.replace(/__SCHEME__/g, '://').trim());
    if (parts.length >= 2) return parts;
  }

  // Fallback: whitespace-separated tokens when there are 2-6 tokens (e.g. `email password SECRET`)
  const spaceParts = line.split(/\s+/).filter(Boolean);
  if (spaceParts.length >= 2 && spaceParts.length <= 6) {
    return spaceParts;
  }

  return null;
}

function parseSingleDelimitedLine(line: string): AccountInput | null {
  const trimmed = line.trim();
  if (!trimmed) return null;

  // Bare 2fa.live URL or bare Base32 secret
  const bareUrlSecret = extractSecretFromTotpUrl(trimmed);
  if (bareUrlSecret) {
    return {
      title: '导入 2FA 账号',
      totpSecret: bareUrlSecret,
      groupName: '默认分组',
    };
  }

  const bareSecret = looksLikeTotpSecret(trimmed, true);
  if (bareSecret) {
    return {
      title: '导入 2FA 账号',
      totpSecret: bareSecret,
      groupName: '默认分组',
    };
  }

  const parts = splitDelimitedLine(trimmed)?.filter((p) => p.length > 0);
  if (!parts || parts.length < 2) return null;

  let title = '';
  let issuer = '';
  let url = '';
  let username = '';
  let email = '';
  let password = '';
  let totpSecret = '';
  const extraParts: string[] = [];

  const consumed = new Set<number>();

  // Pass 1: identify explicit otpauth / 2fa URLs, regular URLs, and 2FA secrets
  parts.forEach((part, idx) => {
    const fromOtp = parseOtpAuthUri(part);
    if (fromOtp && !totpSecret) {
      totpSecret = fromOtp.totpSecret ?? '';
      if (!issuer && fromOtp.issuer) issuer = fromOtp.issuer;
      if (!title && fromOtp.title) title = fromOtp.title;
      if (!email && fromOtp.email) email = fromOtp.email;
      if (!username && fromOtp.username) username = fromOtp.username;
      consumed.add(idx);
      return;
    }

    const from2faUrl = extractSecretFromTotpUrl(part);
    if (from2faUrl && !totpSecret) {
      totpSecret = from2faUrl;
      consumed.add(idx);
      return;
    }

    if (isUrlLike(part) && !url) {
      url = part;
      consumed.add(idx);
    }
  });

  // Pass 2: find emails
  const emailIndices: number[] = [];
  parts.forEach((part, idx) => {
    if (!consumed.has(idx) && isEmailLike(part)) {
      emailIndices.push(idx);
    }
  });

  if (emailIndices.length > 0 && !email) {
    email = parts[emailIndices[0]];
    consumed.add(emailIndices[0]);
  }

  // Pass 3: find Base32 TOTP secret (scan from right to left since 2FA is usually near the end)
  if (!totpSecret) {
    for (let i = parts.length - 1; i >= 0; i--) {
      if (consumed.has(i)) continue;
      // If email is at index 0 and index 1 is password, still allow index 2+ (or index 1 if only 2 parts like email----2fa)
      const secret = looksLikeTotpSecret(parts[i], true);
      if (secret) {
        totpSecret = secret;
        consumed.add(i);
        break;
      }
    }
  }

  // Pass 4: assign remaining positional parts (e.g., service/username, password, recovery info)
  const remainingIndices = parts
    .map((_, idx) => idx)
    .filter((idx) => !consumed.has(idx));

  // Case: something appeared BEFORE the primary email (e.g. `GitHub----alice@mail.com----pass----2fa`)
  if (emailIndices.length > 0 && emailIndices[0] > 0) {
    const beforeEmail = remainingIndices.filter((idx) => idx < emailIndices[0]);
    if (beforeEmail.length === 1 && !title) {
      title = parts[beforeEmail[0]];
      consumed.add(beforeEmail[0]);
    }
  }

  const leftAfterTitle = parts
    .map((_, idx) => idx)
    .filter((idx) => !consumed.has(idx));

  if (email) {
    // Primary identity is already email; first remaining field is password, rest are extras (e.g. backup email/password)
    if (leftAfterTitle.length > 0 && !password) {
      password = parts[leftAfterTitle[0]];
      consumed.add(leftAfterTitle[0]);
    }
  } else {
    // No email: first remaining is username, second is password
    if (leftAfterTitle.length > 0 && !username) {
      username = parts[leftAfterTitle[0]];
      consumed.add(leftAfterTitle[0]);
    }
    if (leftAfterTitle.length > 1 && !password) {
      password = parts[leftAfterTitle[1]];
      consumed.add(leftAfterTitle[1]);
    }
  }

  parts.forEach((part, idx) => {
    if (!consumed.has(idx)) {
      if (isEmailLike(part)) {
        extraParts.push(`辅助邮箱: ${part}`);
      } else {
        extraParts.push(`附加信息: ${part}`);
      }
    }
  });

  if (!email && !username && !totpSecret) {
    return null;
  }

  const finalTitle = title || issuer || email || username || '导入账号';
  return {
    title: finalTitle,
    issuer,
    groupName: '默认分组',
    url,
    username,
    email,
    password,
    totpSecret,
    notes: extraParts.join('\n'),
  };
}

export function parseSmartAccountText(rawText: string): AccountInput[] {
  // First try structured Key-Value blocks (`账号：xxx\n密码：xxx\n2FA：xxx`)
  const kvAccounts = parseKeyValueBlocks(rawText);
  if (kvAccounts.length > 0) {
    return kvAccounts;
  }

  // Next try headerless delimited lines (`email----pass----2fa`, `user|pass|2fa`, bare secret, etc.)
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const accounts: AccountInput[] = [];
  for (const line of lines) {
    const parsed = parseSingleDelimitedLine(line);
    if (parsed) {
      accounts.push(parsed);
    }
  }
  return accounts;
}

export function parseImportText(rawText: string): {
  kind: 'encrypted' | 'accounts';
  accounts: AccountInput[];
  errors: string[];
} {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return { kind: 'accounts', accounts: [], errors: ['导入内容为空'] };
  }

  // 1. Encrypted Vault JSON
  if (isEncryptedVaultBackup(trimmed)) {
    return { kind: 'encrypted', accounts: [], errors: [] };
  }

  // 2. JSON array or object with accounts/items
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      const list = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed.accounts)
          ? parsed.accounts
          : Array.isArray(parsed.items)
            ? parsed.items
            : null;
      if (list) {
        return {
          kind: 'accounts',
          accounts: normalizeJsonAccountList(list),
          errors: [],
        };
      }
    } catch {
      // Fall through to other formats
    }
  }

  // 3. otpauth:// or otpauth-migration:// lines
  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (
    lines.every(
      (l) =>
        l.toLowerCase().startsWith('otpauth://') ||
        l.toLowerCase().startsWith('otpauth-migration://')
    )
  ) {
    const accounts: AccountInput[] = [];
    const errors: string[] = [];

    for (const line of lines) {
      if (line.toLowerCase().startsWith('otpauth-migration://')) {
        const migrated = parseGoogleAuthenticatorMigrationUri(line);
        if (migrated.length === 0) {
          errors.push('未能从 otpauth-migration:// 链接中解析出 TOTP 账号');
        } else {
          accounts.push(...migrated);
        }
      } else if (line.toLowerCase().startsWith('otpauth://')) {
        const parsed = parseOtpAuthUri(line);
        if (parsed) {
          accounts.push(parsed);
        } else {
          errors.push(`无法解析链接：${line.slice(0, 60)}...`);
        }
      }
    }

    return { kind: 'accounts', accounts, errors };
  }

  // 4. Standard CSV with recognized header row
  const csvAccounts = parseCsvToAccounts(trimmed);
  if (csvAccounts.length > 0) {
    return { kind: 'accounts', accounts: csvAccounts, errors: [] };
  }

  // 5. Smart free-text parser (`----`, `|`, `:`, Tab, Key-Value blocks, 2fa.live URLs, bare Base32)
  const smartAccounts = parseSmartAccountText(trimmed);
  if (smartAccounts.length > 0) {
    return { kind: 'accounts', accounts: smartAccounts, errors: [] };
  }

  return {
    kind: 'accounts',
    accounts: [],
    errors: [
      '未识别的导入格式。支持：账号----密码----2FA密钥、账号|密码|密钥、多行「账号：/密码：/2FA：」、加密备份、JSON、CSV、otpauth:// 或 Google 迁移链接。',
    ],
  };
}
