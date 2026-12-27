import { describe, expect, it } from 'vitest';
import {
  base32Decode,
  base32Encode,
  buildOtpAuthUri,
  generateTotp,
  isValidBase32,
  parseGoogleAuthenticatorMigrationUri,
  parseOtpAuthUri,
} from '../src/shared/totp';
import {
  decryptVaultBackup,
  encryptVaultBackup,
  exportAccountsToCsv,
  isEncryptedVaultBackup,
  parseCsvToAccounts,
  parseImportText,
} from '../src/shared/backup';
import {
  decryptSecretBundle,
  encryptSecretBundle,
  hashPassword,
  signSessionToken,
  timingSafeEqual,
  verifyPasswordHash,
  verifySessionToken,
} from '../src/worker/crypto';
import type { AccountRecord } from '../src/shared/types';

describe('TOTP & otpauth', () => {
  it('matches official RFC 6238 SHA1 test vector at T=59s', async () => {
    // RFC 6238 secret "12345678901234567890" -> Base32: GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ
    const secret = base32Encode(new TextEncoder().encode('12345678901234567890'));
    expect(secret).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');

    const res = await generateTotp(secret, {
      digits: 8,
      period: 30,
      algorithm: 'SHA1',
      timestampMs: 59 * 1000,
    });
    expect(res.code).toBe('94287082');
    expect(res.remainingSeconds).toBe(1);
  });

  it('round-trips Base32 encode/decode and validates input', () => {
    const sample = new Uint8Array([0x48, 0x65, 0x6c, 0x6c, 0x6f, 0x21, 0xde, 0xad, 0xbe, 0xef]);
    const encoded = base32Encode(sample);
    expect(isValidBase32(encoded)).toBe(true);
    expect(isValidBase32('INVALID!@#')).toBe(false);
    expect(Array.from(base32Decode(encoded))).toEqual(Array.from(sample));
  });

  it('parses and builds otpauth:// URIs cleanly', () => {
    const uri =
      'otpauth://totp/GitHub:alice%40example.com?secret=JBSWY3DPEHPK3PXP&issuer=GitHub&digits=6&period=30';
    const parsed = parseOtpAuthUri(uri);
    expect(parsed).not.toBeNull();
    expect(parsed?.issuer).toBe('GitHub');
    expect(parsed?.email).toBe('alice@example.com');
    expect(parsed?.totpSecret).toBe('JBSWY3DPEHPK3PXP');

    const rebuilt = buildOtpAuthUri({
      title: parsed!.title,
      issuer: parsed!.issuer,
      email: parsed!.email,
      totpSecret: parsed!.totpSecret!,
    });
    expect(rebuilt.startsWith('otpauth://totp/GitHub:alice%40example.com?')).toBe(true);
    expect(rebuilt).toContain('secret=JBSWY3DPEHPK3PXP');
  });

  it('decodes Google Authenticator otpauth-migration:// protobuf payload', () => {
    // Construct a minimal valid protobuf MigrationPayload containing 1 TOTP entry
    const secretBytes = base32Decode('JBSWY3DPEHPK3PXP');
    const nameBytes = new TextEncoder().encode('alice@example.com');
    const issuerBytes = new TextEncoder().encode('Cloudflare');

    const otpParam = new Uint8Array([
      0x0a, secretBytes.length, ...secretBytes, // field 1: secret
      0x12, nameBytes.length, ...nameBytes, // field 2: name
      0x1a, issuerBytes.length, ...issuerBytes, // field 3: issuer
      0x20, 0x01, // field 4: SHA1
      0x28, 0x01, // field 5: 6 digits
      0x30, 0x02, // field 6: TOTP
    ]);

    const payload = new Uint8Array([0x0a, otpParam.length, ...otpParam]);
    let binary = '';
    payload.forEach((b) => (binary += String.fromCharCode(b)));
    const b64 = encodeURIComponent(btoa(binary));

    const accounts = parseGoogleAuthenticatorMigrationUri(
      `otpauth-migration://offline?data=${b64}`
    );
    expect(accounts).toHaveLength(1);
    expect(accounts[0].issuer).toBe('Cloudflare');
    expect(accounts[0].email).toBe('alice@example.com');
    expect(accounts[0].totpSecret).toBe('JBSWY3DPEHPK3PXP');
  });
});

describe('Worker AES-256-GCM encryption & session tokens', () => {
  it('encrypts with unique random IVs and decrypts accurately', async () => {
    const key = 'super-secret-master-key-for-testing-32bytes!';
    const secrets = {
      username: 'alice',
      email: 'alice@example.com',
      password: 'P@ssw0rd!VeryStrong',
      totpSecret: 'JBSWY3DPEHPK3PXP',
      recoveryCodes: '1111-2222\n3333-4444',
      notes: '主力账号',
    };

    const ct1 = await encryptSecretBundle(secrets, key);
    const ct2 = await encryptSecretBundle(secrets, key);

    expect(ct1).not.toBe(ct2); // Fresh random IV every time
    expect(ct1).not.toContain('P@ssw0rd');
    expect(ct1).not.toContain('JBSWY3DPEHPK3PXP');

    const dec = await decryptSecretBundle(ct1, key);
    expect(dec).toEqual(secrets);

    await expect(decryptSecretBundle(ct1, 'wrong-key-1234567890')).rejects.toThrow();
  });

  it('signs and verifies session JWTs and rejects tampering', async () => {
    const secret = 'session-signing-secret-at-least-32-chars';
    const { token } = await signSessionToken('admin', 24, secret);

    const payload = await verifySessionToken(token, secret);
    expect(payload?.sub).toBe('admin');

    const tampered = token.slice(0, -4) + 'XXXX';
    expect(await verifySessionToken(tampered, secret)).toBeNull();
    expect(await verifySessionToken(token, 'other-secret-value')).toBeNull();
  });

  it('compares strings safely via timingSafeEqual', async () => {
    expect(await timingSafeEqual('exact-match', 'exact-match')).toBe(true);
    expect(await timingSafeEqual('exact-match', 'exact-matc')).toBe(false);
    expect(await timingSafeEqual('short', 'much-longer-string')).toBe(false);
  });

  it('hashes and verifies admin passwords with PBKDF2-SHA256', async () => {
    const hash1 = await hashPassword('MyNewStrongPass!2026');
    const hash2 = await hashPassword('MyNewStrongPass!2026');
    expect(hash1).not.toBe(hash2); // Random salt every time
    expect(await verifyPasswordHash('MyNewStrongPass!2026', hash1)).toBe(true);
    expect(await verifyPasswordHash('WrongPass!2026', hash1)).toBe(false);
  });
});

describe('Backup encryption & CSV/import parsing', () => {
  const sampleRecords: AccountRecord[] = [
    {
      id: 'id-1',
      title: 'GitHub Main',
      issuer: 'GitHub',
      groupName: '开发',
      tags: ['主力', '代码'],
      url: 'https://github.com',
      iconColor: '#38bdf8',
      isPinned: true,
      hasTotp: true,
      totpDigits: 6,
      totpPeriod: 30,
      totpAlgorithm: 'SHA1',
      username: 'alice_dev',
      email: 'alice@example.com',
      password: 'My,Quoted"Password',
      totpSecret: 'JBSWY3DPEHPK3PXP',
      recoveryCodes: 'abcd-1234',
      notes: '多行\n备注测试',
      createdAt: 1700000000000,
      updatedAt: 1700000000000,
    },
  ];

  it('round-trips AES-256-GCM encrypted backup files', async () => {
    const encrypted = await encryptVaultBackup(sampleRecords, 'backup-pass-123');
    expect(isEncryptedVaultBackup(encrypted)).toBe(true);
    expect(encrypted).not.toContain('JBSWY3DPEHPK3PXP');
    expect(encrypted).not.toContain('My,Quoted');

    const restored = await decryptVaultBackup(encrypted, 'backup-pass-123');
    expect(restored).toHaveLength(1);
    expect(restored[0].title).toBe('GitHub Main');
    expect(restored[0].totpSecret).toBe('JBSWY3DPEHPK3PXP');
    expect(restored[0].password).toBe('My,Quoted"Password');

    await expect(decryptVaultBackup(encrypted, 'wrong-pass')).rejects.toThrow();
  });

  it('exports and re-imports CSV with commas, quotes, and newlines intact', () => {
    const csv = exportAccountsToCsv(sampleRecords);
    const parsed = parseCsvToAccounts(csv);
    expect(parsed).toHaveLength(1);
    expect(parsed[0].title).toBe('GitHub Main');
    expect(parsed[0].password).toBe('My,Quoted"Password');
    expect(parsed[0].notes).toBe('多行\n备注测试');
    expect(parsed[0].tags).toEqual(['主力', '代码']);
  });

  it('auto-detects multi-line otpauth import text', () => {
    const res = parseImportText(
      'otpauth://totp/AWS:ops@example.com?secret=JBSWY3DPEHPK3PXP&issuer=AWS'
    );
    expect(res.kind).toBe('accounts');
    expect(res.accounts).toHaveLength(1);
    expect(res.accounts[0].issuer).toBe('AWS');
  });

  it('auto-parses bought-account ---- / long-dash / | delimited lines with recovery email & 2FA', () => {
    const text = [
      'alice@gmail.com----MyPass!99----backup@mail.com----JBSWY3DPEHPK3PXP',
      'user-test+tag123@icloud.com----Pass#1$2----------JBSWY3DPEHPK3PXP',
      'Twitter|bob_handle|BobPass88|GEZDGNBVGY3TQOJQ',
    ].join('\n');

    const res = parseImportText(text);
    expect(res.kind).toBe('accounts');
    expect(res.accounts).toHaveLength(3);

    expect(res.accounts[0].email).toBe('alice@gmail.com');
    expect(res.accounts[0].password).toBe('MyPass!99');
    expect(res.accounts[0].totpSecret).toBe('JBSWY3DPEHPK3PXP');
    expect(res.accounts[0].notes).toContain('backup@mail.com');

    expect(res.accounts[1].email).toBe('user-test+tag123@icloud.com');
    expect(res.accounts[1].password).toBe('Pass#1$2');
    expect(res.accounts[1].totpSecret).toBe('JBSWY3DPEHPK3PXP');

    expect(res.accounts[2].username).toBe('Twitter');
    expect(res.accounts[2].totpSecret).toBe('GEZDGNBVGY3TQOJQ');
  });

  it('auto-parses multi-line Chinese/English key-value account blocks and 2fa.live URLs', () => {
    const text = `
平台：OpenAI
账号：demo@example.com
密码：StrongPass#2026
辅助邮箱：rec@example.com
2FA：https://2fa.live/tok/JBSWY3DPEHPK3PXP
    `.trim();

    const res = parseImportText(text);
    expect(res.kind).toBe('accounts');
    expect(res.accounts).toHaveLength(1);
    expect(res.accounts[0].title).toBe('OpenAI');
    expect(res.accounts[0].email).toBe('demo@example.com');
    expect(res.accounts[0].password).toBe('StrongPass#2026');
    expect(res.accounts[0].totpSecret).toBe('JBSWY3DPEHPK3PXP');
    expect(res.accounts[0].notes).toContain('rec@example.com');
  });

  it('accepts a standalone bare Base32 2FA secret line and single-line KV text', () => {
    const res = parseImportText('JBSW Y3DP EHPK 3PXP');
    expect(res.kind).toBe('accounts');
    expect(res.accounts).toHaveLength(1);
    expect(res.accounts[0].totpSecret).toBe('JBSWY3DPEHPK3PXP');

    const inlineKv = parseImportText('账号：test@mail.com 密码：Abc123! 2FA：JBSWY3DPEHPK3PXP');
    expect(inlineKv.accounts).toHaveLength(1);
    expect(inlineKv.accounts[0].email).toBe('test@mail.com');
    expect(inlineKv.accounts[0].password).toBe('Abc123!');
    expect(inlineKv.accounts[0].totpSecret).toBe('JBSWY3DPEHPK3PXP');
  });
});
