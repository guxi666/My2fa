import type {
  AccountInput,
  AccountRecord,
  AccountSecrets,
  GroupRecord,
  ImportMode,
  ImportResult,
  TotpAlgorithm,
} from '../shared/types';
import { pickColorForTitle } from '../shared/types';
import { isValidBase32, normalizeBase32 } from '../shared/totp';
import { decryptSecretBundle, encryptSecretBundle } from './crypto';

interface AccountRow {
  id: string;
  title: string;
  issuer: string;
  group_name: string;
  tags_json: string;
  url: string;
  icon_color: string;
  is_pinned: number;
  has_totp: number;
  totp_digits: number;
  totp_period: number;
  totp_algorithm: string;
  encrypted_secrets: string;
  created_at: number;
  updated_at: number;
}

interface LoginAttemptRow {
  ip: string;
  fail_count: number;
  locked_until: number;
  updated_at: number;
}

const MAX_LOGIN_FAILURES = 5;
const LOCKOUT_MS = 15 * 60 * 1000;

const initializedDbs = new WeakSet<D1Database>();

export async function ensureSchema(db: D1Database): Promise<void> {
  if (initializedDbs.has(db)) return;

  await db.batch([
    db.prepare(`
      CREATE TABLE IF NOT EXISTS accounts (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        issuer TEXT NOT NULL DEFAULT '',
        group_name TEXT NOT NULL DEFAULT '默认分组',
        tags_json TEXT NOT NULL DEFAULT '[]',
        url TEXT NOT NULL DEFAULT '',
        icon_color TEXT NOT NULL DEFAULT '#38bdf8',
        is_pinned INTEGER NOT NULL DEFAULT 0,
        has_totp INTEGER NOT NULL DEFAULT 0,
        totp_digits INTEGER NOT NULL DEFAULT 6,
        totp_period INTEGER NOT NULL DEFAULT 30,
        totp_algorithm TEXT NOT NULL DEFAULT 'SHA1',
        encrypted_secrets TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      )
    `),
    db.prepare(`CREATE INDEX IF NOT EXISTS idx_accounts_group ON accounts(group_name)`),
    db.prepare(
      `CREATE INDEX IF NOT EXISTS idx_accounts_pinned_updated ON accounts(is_pinned DESC, updated_at DESC)`
    ),
    db.prepare(`
      CREATE TABLE IF NOT EXISTS login_attempts (
        ip TEXT PRIMARY KEY,
        fail_count INTEGER NOT NULL DEFAULT 0,
        locked_until INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL
      )
    `),
    db.prepare(`
      CREATE TABLE IF NOT EXISTS groups (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL UNIQUE,
        created_at INTEGER NOT NULL
      )
    `),
    db.prepare(
      `INSERT OR IGNORE INTO groups (id, name, created_at) VALUES ('default-group', '默认分组', 0)`
    ),
    db.prepare(`
      CREATE TABLE IF NOT EXISTS admin_config (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        username TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        token_version INTEGER NOT NULL DEFAULT 1,
        updated_at INTEGER NOT NULL
      )
    `),
  ]);

  // Ensure token_version column exists on older local/remote databases
  try {
    await db
      .prepare('ALTER TABLE admin_config ADD COLUMN token_version INTEGER NOT NULL DEFAULT 1')
      .run();
  } catch {
    // Column already exists
  }

  initializedDbs.add(db);
}

export interface AdminConfigRow {
  username: string;
  password_hash: string;
  token_version: number;
  updated_at: number;
}

export async function getAdminConfig(db: D1Database): Promise<AdminConfigRow | null> {
  await ensureSchema(db);
  const row = await db
    .prepare(
      'SELECT username, password_hash, token_version, updated_at FROM admin_config WHERE id = 1'
    )
    .first<AdminConfigRow>();
  return row ?? null;
}

export async function saveAdminConfig(
  db: D1Database,
  username: string,
  passwordHash: string
): Promise<number> {
  await ensureSchema(db);
  const existing = await getAdminConfig(db);
  const nextVersion = (existing?.token_version ?? 1) + 1;
  const now = Date.now();
  await db
    .prepare(
      `INSERT INTO admin_config (id, username, password_hash, token_version, updated_at)
       VALUES (1, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         username = excluded.username,
         password_hash = excluded.password_hash,
         token_version = excluded.token_version,
         updated_at = excluded.updated_at`
    )
    .bind(username, passwordHash, nextVersion, now)
    .run();
  return nextVersion;
}

export async function listGroups(db: D1Database): Promise<GroupRecord[]> {
  await ensureSchema(db);
  const [groupRows, usedRows] = await Promise.all([
    db
      .prepare('SELECT id, name, created_at FROM groups ORDER BY created_at ASC, name ASC')
      .all<{ id: string; name: string; created_at: number }>(),
    db
      .prepare('SELECT DISTINCT group_name FROM accounts')
      .all<{ group_name: string }>(),
  ]);

  const map = new Map<string, GroupRecord>();
  map.set('默认分组', { id: 'default-group', name: '默认分组', createdAt: 0 });

  for (const row of groupRows.results ?? []) {
    map.set(row.name, { id: row.id, name: row.name, createdAt: row.created_at });
  }
  for (const row of usedRows.results ?? []) {
    const name = row.group_name?.trim();
    if (name && !map.has(name)) {
      map.set(name, { id: `auto-${name}`, name, createdAt: Date.now() });
    }
  }

  return Array.from(map.values()).sort((a, b) => {
    if (a.name === '默认分组') return -1;
    if (b.name === '默认分组') return 1;
    return a.createdAt - b.createdAt || a.name.localeCompare(b.name, 'zh-CN');
  });
}

export async function createGroup(db: D1Database, rawName: string): Promise<GroupRecord> {
  await ensureSchema(db);
  const name = rawName.trim().slice(0, 60);
  if (!name) {
    throw new Error('分组名称不能为空');
  }

  const existing = await db
    .prepare('SELECT id, name, created_at FROM groups WHERE name = ?')
    .bind(name)
    .first<{ id: string; name: string; created_at: number }>();

  if (existing) {
    return { id: existing.id, name: existing.name, createdAt: existing.created_at };
  }

  const id = crypto.randomUUID();
  const now = Date.now();
  await db
    .prepare('INSERT INTO groups (id, name, created_at) VALUES (?, ?, ?)')
    .bind(id, name, now)
    .run();

  return { id, name, createdAt: now };
}

export async function deleteGroup(db: D1Database, rawName: string): Promise<boolean> {
  await ensureSchema(db);
  const name = rawName.trim();
  if (!name || name === '默认分组') {
    throw new Error('默认分组不可删除');
  }

  const now = Date.now();
  await db.batch([
    db
      .prepare('UPDATE accounts SET group_name = ?, updated_at = ? WHERE group_name = ?')
      .bind('默认分组', now, name),
    db.prepare('DELETE FROM groups WHERE name = ?').bind(name),
  ]);

  return true;
}

export async function checkLoginLockout(
  db: D1Database,
  ip: string
): Promise<{ locked: boolean; retryAfterSec: number }> {
  await ensureSchema(db);
  const row = await db
    .prepare('SELECT ip, fail_count, locked_until, updated_at FROM login_attempts WHERE ip = ?')
    .bind(ip)
    .first<LoginAttemptRow>();

  if (!row) return { locked: false, retryAfterSec: 0 };

  const now = Date.now();
  if (row.locked_until > now) {
    return {
      locked: true,
      retryAfterSec: Math.ceil((row.locked_until - now) / 1000),
    };
  }

  return { locked: false, retryAfterSec: 0 };
}

export async function recordLoginFailure(
  db: D1Database,
  ip: string
): Promise<{ remainingAttempts: number; lockedUntil: number }> {
  await ensureSchema(db);
  const now = Date.now();
  const existing = await db
    .prepare('SELECT ip, fail_count, locked_until, updated_at FROM login_attempts WHERE ip = ?')
    .bind(ip)
    .first<LoginAttemptRow>();

  const prevCount =
    existing && existing.locked_until <= now && now - existing.updated_at < LOCKOUT_MS
      ? existing.fail_count
      : 0;

  const nextCount = prevCount + 1;
  const lockedUntil = nextCount >= MAX_LOGIN_FAILURES ? now + LOCKOUT_MS : 0;

  await db
    .prepare(
      `INSERT INTO login_attempts (ip, fail_count, locked_until, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(ip) DO UPDATE SET
         fail_count = excluded.fail_count,
         locked_until = excluded.locked_until,
         updated_at = excluded.updated_at`
    )
    .bind(ip, nextCount, lockedUntil, now)
    .run();

  return {
    remainingAttempts: Math.max(0, MAX_LOGIN_FAILURES - nextCount),
    lockedUntil,
  };
}

export async function clearLoginFailures(db: D1Database, ip: string): Promise<void> {
  await ensureSchema(db);
  await db.prepare('DELETE FROM login_attempts WHERE ip = ?').bind(ip).run();
}

export function sanitizeAccountInput(input: AccountInput): {
  title: string;
  issuer: string;
  groupName: string;
  tags: string[];
  url: string;
  iconColor: string;
  isPinned: boolean;
  hasTotp: boolean;
  totpDigits: 6 | 8;
  totpPeriod: number;
  totpAlgorithm: TotpAlgorithm;
  secrets: AccountSecrets;
} {
  const title = (input.title ?? '').trim().slice(0, 120);
  if (!title) {
    throw new Error('服务名称不能为空');
  }

  const issuer = (input.issuer ?? '').trim().slice(0, 120);
  const groupName = (input.groupName ?? '').trim().slice(0, 60) || '默认分组';
  const tags = Array.from(
    new Set(
      (Array.isArray(input.tags) ? input.tags : [])
        .map((t) => String(t).trim().slice(0, 40))
        .filter(Boolean)
    )
  ).slice(0, 20);

  const url = (input.url ?? '').trim().slice(0, 500);
  const iconColor =
    input.iconColor && /^#[0-9a-fA-F]{6}$/.test(input.iconColor)
      ? input.iconColor
      : pickColorForTitle(issuer || title);

  const rawSecret = (input.totpSecret ?? '').trim();
  const normalizedSecret = rawSecret ? normalizeBase32(rawSecret) : '';
  if (normalizedSecret && !isValidBase32(normalizedSecret)) {
    throw new Error('2FA 密钥格式无效（仅支持标准 Base32 字符 A-Z 与 2-7）');
  }

  const totpDigits: 6 | 8 = input.totpDigits === 8 ? 8 : 6;
  const totpPeriod =
    typeof input.totpPeriod === 'number' &&
    Number.isFinite(input.totpPeriod) &&
    input.totpPeriod >= 5 &&
    input.totpPeriod <= 300
      ? Math.floor(input.totpPeriod)
      : 30;
  const totpAlgorithm: TotpAlgorithm =
    input.totpAlgorithm === 'SHA256' || input.totpAlgorithm === 'SHA512'
      ? input.totpAlgorithm
      : 'SHA1';

  return {
    title,
    issuer,
    groupName,
    tags,
    url,
    iconColor,
    isPinned: Boolean(input.isPinned),
    hasTotp: Boolean(normalizedSecret),
    totpDigits,
    totpPeriod,
    totpAlgorithm,
    secrets: {
      username: (input.username ?? '').trim().slice(0, 200),
      email: (input.email ?? '').trim().slice(0, 200),
      password: (input.password ?? '').slice(0, 1000),
      totpSecret: normalizedSecret,
      recoveryCodes: (input.recoveryCodes ?? '').trim().slice(0, 5000),
      notes: (input.notes ?? '').trim().slice(0, 5000),
    },
  };
}

async function hydrateRow(row: AccountRow, encryptionKey: string): Promise<AccountRecord> {
  const secrets = await decryptSecretBundle(row.encrypted_secrets, encryptionKey);
  let tags: string[] = [];
  try {
    const parsed = JSON.parse(row.tags_json);
    if (Array.isArray(parsed)) {
      tags = parsed.filter((t): t is string => typeof t === 'string');
    }
  } catch {
    tags = [];
  }

  const algo: TotpAlgorithm =
    row.totp_algorithm === 'SHA256' || row.totp_algorithm === 'SHA512'
      ? row.totp_algorithm
      : 'SHA1';

  return {
    id: row.id,
    title: row.title,
    issuer: row.issuer,
    groupName: row.group_name,
    tags,
    url: row.url,
    iconColor: row.icon_color,
    isPinned: row.is_pinned === 1,
    hasTotp: row.has_totp === 1 && Boolean(secrets.totpSecret),
    totpDigits: row.totp_digits === 8 ? 8 : 6,
    totpPeriod: row.totp_period || 30,
    totpAlgorithm: algo,
    username: secrets.username,
    email: secrets.email,
    password: secrets.password,
    totpSecret: secrets.totpSecret,
    recoveryCodes: secrets.recoveryCodes,
    notes: secrets.notes,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function listAccounts(
  db: D1Database,
  encryptionKey: string
): Promise<AccountRecord[]> {
  await ensureSchema(db);
  const { results } = await db
    .prepare(
      `SELECT * FROM accounts ORDER BY is_pinned DESC, updated_at DESC, created_at DESC`
    )
    .all<AccountRow>();

  return Promise.all((results ?? []).map((row) => hydrateRow(row, encryptionKey)));
}

export async function createAccount(
  db: D1Database,
  encryptionKey: string,
  input: AccountInput
): Promise<AccountRecord> {
  await ensureSchema(db);
  const clean = sanitizeAccountInput(input);
  const id = crypto.randomUUID();
  const now = Date.now();
  const encrypted = await encryptSecretBundle(clean.secrets, encryptionKey);

  await db
    .prepare(`INSERT OR IGNORE INTO groups (id, name, created_at) VALUES (?, ?, ?)`)
    .bind(crypto.randomUUID(), clean.groupName, now)
    .run();

  await db
    .prepare(
      `INSERT INTO accounts (
        id, title, issuer, group_name, tags_json, url, icon_color,
        is_pinned, has_totp, totp_digits, totp_period, totp_algorithm,
        encrypted_secrets, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      id,
      clean.title,
      clean.issuer,
      clean.groupName,
      JSON.stringify(clean.tags),
      clean.url,
      clean.iconColor,
      clean.isPinned ? 1 : 0,
      clean.hasTotp ? 1 : 0,
      clean.totpDigits,
      clean.totpPeriod,
      clean.totpAlgorithm,
      encrypted,
      now,
      now
    )
    .run();

  return {
    id,
    title: clean.title,
    issuer: clean.issuer,
    groupName: clean.groupName,
    tags: clean.tags,
    url: clean.url,
    iconColor: clean.iconColor,
    isPinned: clean.isPinned,
    hasTotp: clean.hasTotp,
    totpDigits: clean.totpDigits,
    totpPeriod: clean.totpPeriod,
    totpAlgorithm: clean.totpAlgorithm,
    ...clean.secrets,
    createdAt: now,
    updatedAt: now,
  };
}

export async function updateAccount(
  db: D1Database,
  encryptionKey: string,
  id: string,
  input: AccountInput
): Promise<AccountRecord | null> {
  await ensureSchema(db);
  const existing = await db
    .prepare('SELECT id, created_at FROM accounts WHERE id = ?')
    .bind(id)
    .first<{ id: string; created_at: number }>();

  if (!existing) return null;

  const clean = sanitizeAccountInput(input);
  const now = Date.now();
  const encrypted = await encryptSecretBundle(clean.secrets, encryptionKey);

  await db
    .prepare(`INSERT OR IGNORE INTO groups (id, name, created_at) VALUES (?, ?, ?)`)
    .bind(crypto.randomUUID(), clean.groupName, now)
    .run();

  await db
    .prepare(
      `UPDATE accounts SET
        title = ?, issuer = ?, group_name = ?, tags_json = ?, url = ?, icon_color = ?,
        is_pinned = ?, has_totp = ?, totp_digits = ?, totp_period = ?, totp_algorithm = ?,
        encrypted_secrets = ?, updated_at = ?
      WHERE id = ?`
    )
    .bind(
      clean.title,
      clean.issuer,
      clean.groupName,
      JSON.stringify(clean.tags),
      clean.url,
      clean.iconColor,
      clean.isPinned ? 1 : 0,
      clean.hasTotp ? 1 : 0,
      clean.totpDigits,
      clean.totpPeriod,
      clean.totpAlgorithm,
      encrypted,
      now,
      id
    )
    .run();

  return {
    id,
    title: clean.title,
    issuer: clean.issuer,
    groupName: clean.groupName,
    tags: clean.tags,
    url: clean.url,
    iconColor: clean.iconColor,
    isPinned: clean.isPinned,
    hasTotp: clean.hasTotp,
    totpDigits: clean.totpDigits,
    totpPeriod: clean.totpPeriod,
    totpAlgorithm: clean.totpAlgorithm,
    ...clean.secrets,
    createdAt: existing.created_at,
    updatedAt: now,
  };
}

export async function toggleAccountPin(
  db: D1Database,
  id: string,
  isPinned: boolean
): Promise<boolean> {
  await ensureSchema(db);
  const res = await db
    .prepare('UPDATE accounts SET is_pinned = ?, updated_at = ? WHERE id = ?')
    .bind(isPinned ? 1 : 0, Date.now(), id)
    .run();
  return (res.meta?.changes ?? 0) > 0;
}

export async function deleteAccount(db: D1Database, id: string): Promise<boolean> {
  await ensureSchema(db);
  const res = await db.prepare('DELETE FROM accounts WHERE id = ?').bind(id).run();
  return (res.meta?.changes ?? 0) > 0;
}

export async function bulkDeleteAccounts(db: D1Database, ids: string[]): Promise<number> {
  await ensureSchema(db);
  const uniqueIds = Array.from(new Set(ids.filter((id) => typeof id === 'string' && id.trim())));
  if (uniqueIds.length === 0) return 0;

  const stmts = uniqueIds.map((id) => db.prepare('DELETE FROM accounts WHERE id = ?').bind(id));
  const results = await db.batch(stmts);
  return results.reduce((sum, r) => sum + (r.meta?.changes ?? 0), 0);
}

function buildDedupKey(a: {
  title: string;
  username?: string;
  email?: string;
  totpSecret?: string;
}): string {
  const secret = (a.totpSecret ?? '').trim().toUpperCase();
  if (secret) return `totp:${secret}`;
  return `meta:${a.title.trim().toLowerCase()}|${(a.email || a.username || '').trim().toLowerCase()}`;
}

export async function importAccounts(
  db: D1Database,
  encryptionKey: string,
  items: AccountInput[],
  mode: ImportMode
): Promise<ImportResult> {
  await ensureSchema(db);
  const result: ImportResult = {
    created: 0,
    updated: 0,
    skipped: 0,
    failed: 0,
    errors: [],
  };

  if (items.length === 0) return result;

  const existingAccounts = mode === 'keep_both' ? [] : await listAccounts(db, encryptionKey);
  const existingMap = new Map<string, AccountRecord>();
  for (const acc of existingAccounts) {
    existingMap.set(buildDedupKey(acc), acc);
  }

  const statements: D1PreparedStatement[] = [];
  const seenGroups = new Set<string>();
  const now = Date.now();

  for (let i = 0; i < items.length; i++) {
    try {
      const clean = sanitizeAccountInput(items[i]);
      if (!seenGroups.has(clean.groupName)) {
        seenGroups.add(clean.groupName);
        statements.push(
          db
            .prepare(`INSERT OR IGNORE INTO groups (id, name, created_at) VALUES (?, ?, ?)`)
            .bind(crypto.randomUUID(), clean.groupName, now)
        );
      }
      const dedupKey = buildDedupKey({
        title: clean.title,
        username: clean.secrets.username,
        email: clean.secrets.email,
        totpSecret: clean.secrets.totpSecret,
      });

      const match = existingMap.get(dedupKey);
      if (match && mode === 'skip') {
        result.skipped++;
        continue;
      }

      const encrypted = await encryptSecretBundle(clean.secrets, encryptionKey);

      if (match && mode === 'overwrite') {
        statements.push(
          db
            .prepare(
              `UPDATE accounts SET
                title = ?, issuer = ?, group_name = ?, tags_json = ?, url = ?, icon_color = ?,
                is_pinned = ?, has_totp = ?, totp_digits = ?, totp_period = ?, totp_algorithm = ?,
                encrypted_secrets = ?, updated_at = ?
              WHERE id = ?`
            )
            .bind(
              clean.title,
              clean.issuer,
              clean.groupName,
              JSON.stringify(clean.tags),
              clean.url,
              clean.iconColor,
              clean.isPinned ? 1 : 0,
              clean.hasTotp ? 1 : 0,
              clean.totpDigits,
              clean.totpPeriod,
              clean.totpAlgorithm,
              encrypted,
              now,
              match.id
            )
        );
        result.updated++;
      } else {
        const id = crypto.randomUUID();
        statements.push(
          db
            .prepare(
              `INSERT INTO accounts (
                id, title, issuer, group_name, tags_json, url, icon_color,
                is_pinned, has_totp, totp_digits, totp_period, totp_algorithm,
                encrypted_secrets, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            )
            .bind(
              id,
              clean.title,
              clean.issuer,
              clean.groupName,
              JSON.stringify(clean.tags),
              clean.url,
              clean.iconColor,
              clean.isPinned ? 1 : 0,
              clean.hasTotp ? 1 : 0,
              clean.totpDigits,
              clean.totpPeriod,
              clean.totpAlgorithm,
              encrypted,
              now,
              now
            )
        );
        result.created++;
      }
    } catch (err) {
      result.failed++;
      const msg = err instanceof Error ? err.message : '未知错误';
      result.errors.push(`第 ${i + 1} 条（${items[i]?.title || '未命名'}）：${msg}`);
    }
  }

  // Execute in chunks of 50 statements to stay comfortably within D1 batch limits
  const CHUNK_SIZE = 50;
  for (let i = 0; i < statements.length; i += CHUNK_SIZE) {
    await db.batch(statements.slice(i, i + CHUNK_SIZE));
  }

  return result;
}
