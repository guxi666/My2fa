import type {
  AccountInput,
  AccountRecord,
  AuthStatusResponse,
  GroupRecord,
  ImportMode,
  ImportResult,
} from '../../shared/types';

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: 'same-origin',
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });

  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok) {
    const errMsg =
      data && typeof data === 'object' && 'error' in data && typeof data.error === 'string'
        ? data.error
        : `请求失败 (${res.status})`;
    throw new ApiError(errMsg, res.status);
  }

  return data as T;
}

export const api = {
  getAuthStatus: () => request<AuthStatusResponse>('/api/auth/status'),

  login: (username: string, password: string) =>
    request<{ ok: boolean; username: string; sessionExpiresAt: number }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),

  logout: () =>
    request<{ ok: boolean }>('/api/auth/logout', {
      method: 'POST',
    }),

  updateCredentials: (input: {
    currentPassword: string;
    newUsername: string;
    newPassword?: string;
  }) =>
    request<{ ok: boolean; username: string; sessionExpiresAt: number }>(
      '/api/auth/credentials',
      {
        method: 'POST',
        body: JSON.stringify(input),
      }
    ),

  listAccounts: () => request<{ accounts: AccountRecord[] }>('/api/accounts'),

  listGroups: () => request<{ groups: GroupRecord[] }>('/api/groups'),

  createGroup: (name: string) =>
    request<{ group: GroupRecord }>('/api/groups', {
      method: 'POST',
      body: JSON.stringify({ name }),
    }),

  deleteGroup: (name: string) =>
    request<{ ok: boolean }>(`/api/groups/${encodeURIComponent(name)}`, {
      method: 'DELETE',
    }),

  createAccount: (input: AccountInput) =>
    request<{ account: AccountRecord }>('/api/accounts', {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  updateAccount: (id: string, input: AccountInput) =>
    request<{ account: AccountRecord }>(`/api/accounts/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(input),
    }),

  togglePin: (id: string, isPinned: boolean) =>
    request<{ ok: boolean; isPinned: boolean }>(
      `/api/accounts/${encodeURIComponent(id)}/pin`,
      {
        method: 'PATCH',
        body: JSON.stringify({ isPinned }),
      }
    ),

  deleteAccount: (id: string) =>
    request<{ ok: boolean }>(`/api/accounts/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  bulkDeleteAccounts: (ids: string[]) =>
    request<{ ok: boolean; deleted: number }>('/api/accounts/bulk-delete', {
      method: 'POST',
      body: JSON.stringify({ ids }),
    }),

  importAccounts: (accounts: AccountInput[], mode: ImportMode) =>
    request<{ result: ImportResult }>('/api/accounts/import', {
      method: 'POST',
      body: JSON.stringify({ accounts, mode }),
    }),
};
