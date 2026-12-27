import { Hono, type MiddlewareHandler } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import type { AccountInput, AuthStatusResponse, ImportMode } from '../shared/types';
import {
  type Env,
  hashPassword,
  signSessionToken,
  timingSafeEqual,
  verifyPasswordHash,
  verifySessionToken,
} from './crypto';
import {
  bulkDeleteAccounts,
  checkLoginLockout,
  clearLoginFailures,
  createAccount,
  createGroup,
  deleteAccount,
  deleteGroup,
  getAdminConfig,
  importAccounts,
  listAccounts,
  listGroups,
  recordLoginFailure,
  saveAdminConfig,
  toggleAccountPin,
  updateAccount,
} from './db';

const SESSION_COOKIE_NAME = 'cf_2fa_vault_session';

type Variables = {
  sessionUser: string;
  sessionExpiresAt: number;
};

const app = new Hono<{ Bindings: Env; Variables: Variables }>();

function getMissingSecrets(env: Env): string[] {
  const missing: string[] = [];
  if (!env.ADMIN_PASSWORD || env.ADMIN_PASSWORD.length < 8) {
    missing.push('ADMIN_PASSWORD');
  }
  if (!env.ENCRYPTION_KEY || env.ENCRYPTION_KEY.length < 16) {
    missing.push('ENCRYPTION_KEY');
  }
  if (!env.SESSION_SECRET || env.SESSION_SECRET.length < 16) {
    missing.push('SESSION_SECRET');
  }
  return missing;
}

function getClientIp(req: Request): string {
  return (
    req.headers.get('CF-Connecting-IP') ||
    req.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ||
    'local-dev'
  );
}

function isSecureRequest(req: Request): boolean {
  try {
    return new URL(req.url).protocol === 'https:';
  } catch {
    return true;
  }
}

const CSP_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

// Global security headers & CSRF origin guard
app.use('*', async (c, next) => {
  // CSRF defense-in-depth for state-changing API requests
  if (
    c.req.path.startsWith('/api/') &&
    ['POST', 'PUT', 'PATCH', 'DELETE'].includes(c.req.method.toUpperCase())
  ) {
    const fetchSite = c.req.header('Sec-Fetch-Site');
    if (fetchSite && fetchSite.toLowerCase() === 'cross-site') {
      return c.json({ error: '已拦截跨站请求 (CSRF)' }, 403);
    }
    const origin = c.req.header('Origin');
    if (origin) {
      const expectedOrigin = new URL(c.req.url).origin;
      if (origin !== expectedOrigin) {
        return c.json({ error: '请求来源不匹配 (CSRF)' }, 403);
      }
    }
  }

  await next();
  c.header('Content-Security-Policy', CSP_POLICY);
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('X-Frame-Options', 'DENY');
  c.header('Referrer-Policy', 'no-referrer');
  c.header('Permissions-Policy', 'camera=(self), geolocation=(), microphone=()');
  if (c.req.path.startsWith('/api/')) {
    c.header('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    c.header('Pragma', 'no-cache');
  }
});

// Health check
app.get('/api/health', (c) => {
  return c.json({ ok: true, timestamp: Date.now() });
});

async function getActiveTokenVersion(db: D1Database): Promise<number> {
  try {
    const custom = await getAdminConfig(db);
    return custom?.token_version ?? 1;
  } catch {
    return 1;
  }
}

async function verifyCurrentCredentials(
  env: Env,
  inputUser: string,
  inputPass: string
): Promise<{ ok: boolean; activeUsername: string; tokenVersion: number }> {
  const custom = await getAdminConfig(env.DB);
  if (custom) {
    const [userOk, passOk] = await Promise.all([
      timingSafeEqual(inputUser, custom.username),
      verifyPasswordHash(inputPass, custom.password_hash),
    ]);
    return {
      ok: userOk && passOk,
      activeUsername: custom.username,
      tokenVersion: custom.token_version ?? 1,
    };
  }

  const expectedUser = (env.ADMIN_USERNAME || 'admin').trim();
  const [userOk, passOk] = await Promise.all([
    timingSafeEqual(inputUser, expectedUser),
    timingSafeEqual(inputPass, env.ADMIN_PASSWORD!),
  ]);
  return { ok: userOk && passOk, activeUsername: expectedUser, tokenVersion: 1 };
}

// Auth status (never leaks configured username when unauthenticated)
app.get('/api/auth/status', async (c) => {
  const missingSecrets = getMissingSecrets(c.env);
  const configured = missingSecrets.length === 0;

  if (!configured) {
    const resp: AuthStatusResponse = {
      authenticated: false,
      configured: false,
      username: '',
      missingSecrets,
    };
    return c.json(resp);
  }

  const token = getCookie(c, SESSION_COOKIE_NAME);
  if (!token) {
    const resp: AuthStatusResponse = {
      authenticated: false,
      configured: true,
      username: '',
      missingSecrets: [],
    };
    return c.json(resp);
  }

  const payload = await verifySessionToken(token, c.env.SESSION_SECRET!);
  const currentVersion = await getActiveTokenVersion(c.env.DB);
  if (!payload || payload.ver !== currentVersion) {
    deleteCookie(c, SESSION_COOKIE_NAME, { path: '/' });
    const resp: AuthStatusResponse = {
      authenticated: false,
      configured: true,
      username: '',
      missingSecrets: [],
    };
    return c.json(resp);
  }

  const resp: AuthStatusResponse = {
    authenticated: true,
    configured: true,
    username: payload.sub,
    missingSecrets: [],
    sessionExpiresAt: payload.exp * 1000,
  };
  return c.json(resp);
});

// Login
app.post('/api/auth/login', async (c) => {
  const missingSecrets = getMissingSecrets(c.env);
  if (missingSecrets.length > 0) {
    return c.json(
      {
        error: `服务端尚未完成密钥配置，缺少：${missingSecrets.join(', ')}`,
      },
      503
    );
  }

  const ip = getClientIp(c.req.raw);
  const lockState = await checkLoginLockout(c.env.DB, ip);
  if (lockState.locked) {
    const mins = Math.ceil(lockState.retryAfterSec / 60);
    return c.json(
      {
        error: `连续登录失败次数过多，已暂时锁定，请约 ${mins} 分钟后再试`,
        retryAfterSec: lockState.retryAfterSec,
      },
      429
    );
  }

  let body: { username?: string; password?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: '请求格式无效' }, 400);
  }

  const inputUser = (body.username ?? '').trim();
  const inputPass = body.password ?? '';

  const { ok, activeUsername, tokenVersion } = await verifyCurrentCredentials(
    c.env,
    inputUser,
    inputPass
  );

  if (!ok) {
    const failInfo = await recordLoginFailure(c.env.DB, ip);
    if (failInfo.lockedUntil > 0) {
      return c.json(
        { error: '账号或密码错误，已触发 15 分钟安全锁定' },
        429
      );
    }
    return c.json(
      {
        error: `账号或密码错误（剩余尝试次数：${failInfo.remainingAttempts}）`,
      },
      401
    );
  }

  await clearLoginFailures(c.env.DB, ip);

  const ttlHours = Number(c.env.SESSION_TTL_HOURS || '24') || 24;
  const { token, expiresAt } = await signSessionToken(
    activeUsername,
    ttlHours,
    c.env.SESSION_SECRET!,
    tokenVersion
  );

  setCookie(c, SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: isSecureRequest(c.req.raw),
    sameSite: 'Strict',
    path: '/',
    maxAge: ttlHours * 3600,
  });

  return c.json({
    ok: true,
    username: activeUsername,
    sessionExpiresAt: expiresAt,
  });
});

// Logout
app.post('/api/auth/logout', (c) => {
  deleteCookie(c, SESSION_COOKIE_NAME, { path: '/' });
  return c.json({ ok: true });
});

// Auth guard helper for protected API routes
const requireAuth: MiddlewareHandler<{ Bindings: Env; Variables: Variables }> = async (
  c,
  next
) => {
  const missingSecrets = getMissingSecrets(c.env);
  if (missingSecrets.length > 0) {
    return c.json({ error: '服务端未完成密钥配置' }, 503);
  }

  const token = getCookie(c, SESSION_COOKIE_NAME);
  if (!token) {
    return c.json({ error: '未登录或会话已过期，请重新解锁保险箱' }, 401);
  }

  const payload = await verifySessionToken(token, c.env.SESSION_SECRET!);
  const currentVersion = await getActiveTokenVersion(c.env.DB);
  if (!payload || payload.ver !== currentVersion) {
    deleteCookie(c, SESSION_COOKIE_NAME, { path: '/' });
    return c.json({ error: '会话已失效，请重新登录' }, 401);
  }

  c.set('sessionUser', payload.sub);
  c.set('sessionExpiresAt', payload.exp * 1000);
  await next();
};

app.use('/api/accounts', requireAuth);
app.use('/api/accounts/*', requireAuth);
app.use('/api/groups', requireAuth);
app.use('/api/groups/*', requireAuth);
app.use('/api/auth/credentials', requireAuth);

// Change admin username & password (with IP lockout + instant old-session revocation)
app.post('/api/auth/credentials', async (c) => {
  const ip = getClientIp(c.req.raw);
  const lockState = await checkLoginLockout(c.env.DB, ip);
  if (lockState.locked) {
    const mins = Math.ceil(lockState.retryAfterSec / 60);
    return c.json(
      { error: `密码校验失败次数过多，已暂时锁定，请约 ${mins} 分钟后再试` },
      429
    );
  }

  try {
    const body = (await c.req.json()) as {
      currentPassword?: string;
      newUsername?: string;
      newPassword?: string;
    };

    const currentPassword = body.currentPassword ?? '';
    const newUsername = (body.newUsername ?? '').trim();
    const newPassword = body.newPassword ?? '';

    if (!currentPassword) {
      return c.json({ error: '请输入当前登录密码以验证身份' }, 400);
    }
    if (newUsername.length < 2 || newUsername.length > 64 || /\s/.test(newUsername)) {
      return c.json({ error: '新用户名需为 2-64 位且不能包含空格' }, 400);
    }
    if (newPassword && newPassword.length < 8) {
      return c.json({ error: '新登录密码至少需要 8 位字符' }, 400);
    }

    const activeUser = c.get('sessionUser');
    const custom = await getAdminConfig(c.env.DB);
    const currentPassOk = custom
      ? await verifyPasswordHash(currentPassword, custom.password_hash)
      : await timingSafeEqual(currentPassword, c.env.ADMIN_PASSWORD!);

    if (!currentPassOk) {
      const failInfo = await recordLoginFailure(c.env.DB, ip);
      if (failInfo.lockedUntil > 0) {
        return c.json({ error: '当前密码错误次数过多，已触发 15 分钟锁定' }, 429);
      }
      return c.json(
        { error: `当前登录密码不正确（剩余尝试次数：${failInfo.remainingAttempts}）` },
        401
      );
    }

    await clearLoginFailures(c.env.DB, ip);

    const finalPassword = newPassword || currentPassword;
    const passwordHash = await hashPassword(finalPassword);
    const nextVersion = await saveAdminConfig(c.env.DB, newUsername, passwordHash);

    // Re-issue session cookie with new token_version (immediately revokes all older sessions)
    const ttlHours = Number(c.env.SESSION_TTL_HOURS || '24') || 24;
    const { token, expiresAt } = await signSessionToken(
      newUsername,
      ttlHours,
      c.env.SESSION_SECRET!,
      nextVersion
    );

    setCookie(c, SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      secure: isSecureRequest(c.req.raw),
      sameSite: 'Strict',
      path: '/',
      maxAge: ttlHours * 3600,
    });

    return c.json({
      ok: true,
      username: newUsername,
      previousUsername: activeUser,
      sessionExpiresAt: expiresAt,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : '修改登录凭据失败';
    return c.json({ error: msg }, 400);
  }
});

// List groups
app.get('/api/groups', async (c) => {
  try {
    const groups = await listGroups(c.env.DB);
    return c.json({ groups });
  } catch (err) {
    const msg = err instanceof Error ? err.message : '读取分组列表失败';
    return c.json({ error: msg }, 500);
  }
});

// Create group
app.post('/api/groups', async (c) => {
  try {
    const body = (await c.req.json()) as { name?: string };
    const group = await createGroup(c.env.DB, body.name ?? '');
    return c.json({ group }, 201);
  } catch (err) {
    const msg = err instanceof Error ? err.message : '创建分组失败';
    return c.json({ error: msg }, 400);
  }
});

// Delete group (reassigns accounts to 默认分组)
app.delete('/api/groups/:name', async (c) => {
  try {
    const name = decodeURIComponent(c.req.param('name'));
    await deleteGroup(c.env.DB, name);
    return c.json({ ok: true });
  } catch (err) {
    const msg = err instanceof Error ? err.message : '删除分组失败';
    return c.json({ error: msg }, 400);
  }
});

// List all accounts
app.get('/api/accounts', async (c) => {
  try {
    const accounts = await listAccounts(c.env.DB, c.env.ENCRYPTION_KEY!);
    return c.json({ accounts });
  } catch (err) {
    const msg = err instanceof Error ? err.message : '读取账号列表失败';
    return c.json({ error: msg }, 500);
  }
});

// Create account
app.post('/api/accounts', async (c) => {
  try {
    const body = (await c.req.json()) as AccountInput;
    const account = await createAccount(c.env.DB, c.env.ENCRYPTION_KEY!, body);
    return c.json({ account }, 201);
  } catch (err) {
    const msg = err instanceof Error ? err.message : '创建账号失败';
    return c.json({ error: msg }, 400);
  }
});

// Update account
app.put('/api/accounts/:id', async (c) => {
  try {
    const id = c.req.param('id');
    const body = (await c.req.json()) as AccountInput;
    const account = await updateAccount(c.env.DB, c.env.ENCRYPTION_KEY!, id, body);
    if (!account) {
      return c.json({ error: '账号不存在' }, 404);
    }
    return c.json({ account });
  } catch (err) {
    const msg = err instanceof Error ? err.message : '更新账号失败';
    return c.json({ error: msg }, 400);
  }
});

// Toggle pin
app.patch('/api/accounts/:id/pin', async (c) => {
  try {
    const id = c.req.param('id');
    const body = (await c.req.json()) as { isPinned?: boolean };
    const updated = await toggleAccountPin(c.env.DB, id, Boolean(body.isPinned));
    if (!updated) {
      return c.json({ error: '账号不存在' }, 404);
    }
    return c.json({ ok: true, isPinned: Boolean(body.isPinned) });
  } catch {
    return c.json({ error: '操作失败' }, 400);
  }
});

// Delete single account
app.delete('/api/accounts/:id', async (c) => {
  const id = c.req.param('id');
  const deleted = await deleteAccount(c.env.DB, id);
  if (!deleted) {
    return c.json({ error: '账号不存在' }, 404);
  }
  return c.json({ ok: true });
});

// Bulk delete
app.post('/api/accounts/bulk-delete', async (c) => {
  try {
    const body = (await c.req.json()) as { ids?: string[] };
    if (!Array.isArray(body.ids) || body.ids.length === 0) {
      return c.json({ error: '请选择要删除的账号' }, 400);
    }
    const deleted = await bulkDeleteAccounts(c.env.DB, body.ids);
    return c.json({ ok: true, deleted });
  } catch {
    return c.json({ error: '批量删除失败' }, 400);
  }
});

// Bulk import
app.post('/api/accounts/import', async (c) => {
  try {
    const body = (await c.req.json()) as {
      accounts?: AccountInput[];
      mode?: ImportMode;
    };
    if (!Array.isArray(body.accounts) || body.accounts.length === 0) {
      return c.json({ error: '没有可导入的账号数据' }, 400);
    }
    if (body.accounts.length > 1000) {
      return c.json({ error: '单次最多导入 1,000 条记录，请分批导入' }, 400);
    }

    const mode: ImportMode =
      body.mode === 'overwrite' || body.mode === 'keep_both' ? body.mode : 'skip';

    const result = await importAccounts(
      c.env.DB,
      c.env.ENCRYPTION_KEY!,
      body.accounts,
      mode
    );
    return c.json({ result });
  } catch (err) {
    const msg = err instanceof Error ? err.message : '导入失败';
    return c.json({ error: msg }, 400);
  }
});

// Fallback: serve static SPA assets if bound
app.all('*', async (c) => {
  if (c.env.ASSETS) {
    return c.env.ASSETS.fetch(c.req.raw);
  }
  return c.text('Not Found', 404);
});

export default app;
