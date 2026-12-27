export type TotpAlgorithm = 'SHA1' | 'SHA256' | 'SHA512';

export type ImportMode = 'skip' | 'overwrite' | 'keep_both';

export interface AccountSecrets {
  username: string;
  email: string;
  password: string;
  totpSecret: string;
  recoveryCodes: string;
  notes: string;
}

export interface AccountRecord extends AccountSecrets {
  id: string;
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
  createdAt: number;
  updatedAt: number;
}

export interface AccountInput {
  title: string;
  issuer?: string;
  groupName?: string;
  tags?: string[];
  url?: string;
  iconColor?: string;
  isPinned?: boolean;
  totpDigits?: 6 | 8;
  totpPeriod?: number;
  totpAlgorithm?: TotpAlgorithm;
  username?: string;
  email?: string;
  password?: string;
  totpSecret?: string;
  recoveryCodes?: string;
  notes?: string;
}

export interface GroupRecord {
  id: string;
  name: string;
  createdAt: number;
}

export interface AuthStatusResponse {
  authenticated: boolean;
  configured: boolean;
  username: string;
  missingSecrets: string[];
  sessionExpiresAt?: number;
}

export interface ImportResult {
  created: number;
  updated: number;
  skipped: number;
  failed: number;
  errors: string[];
}

export const ICON_COLORS = [
  '#38bdf8', // sky
  '#6366f1', // indigo
  '#8b5cf6', // violet
  '#ec4899', // pink
  '#f43f5e', // rose
  '#f97316', // orange
  '#eab308', // amber
  '#10b981', // emerald
  '#14b8a6', // teal
  '#64748b', // slate
] as const;

export function pickColorForTitle(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return ICON_COLORS[hash % ICON_COLORS.length];
}
