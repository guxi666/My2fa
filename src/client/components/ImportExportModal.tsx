import { useRef, useState } from 'react';
import {
  AlertTriangle,
  Download,
  FileJson,
  FileSpreadsheet,
  Link2,
  Lock,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import type {
  AccountInput,
  AccountRecord,
  ImportMode,
  ImportResult,
} from '../../shared/types';
import {
  decryptVaultBackup,
  encryptVaultBackup,
  exportAccountsToCsv,
  exportAccountsToOtpAuthList,
  exportAccountsToPlainJson,
  parseImportText,
} from '../../shared/backup';
import { decodeQrFromImageBlob } from '../lib/qr';
import { api } from '../lib/api';

interface ImportExportModalProps {
  initialTab: 'import' | 'export';
  accounts: AccountRecord[];
  existingGroups: string[];
  onClose: () => void;
  onImportDone: () => Promise<void>;
}

function triggerDownload(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function ImportExportModal({
  initialTab,
  accounts,
  existingGroups,
  onClose,
  onImportDone,
}: ImportExportModalProps) {
  const [tab, setTab] = useState<'import' | 'export'>(initialTab);

  // Import state
  const [rawText, setRawText] = useState('');
  const [needsDecrypt, setNeedsDecrypt] = useState(false);
  const [decryptPass, setDecryptPass] = useState('');
  const [parsedAccounts, setParsedAccounts] = useState<AccountInput[]>([]);
  const [parseErrors, setParseErrors] = useState<string[]>([]);
  const [importMode, setImportMode] = useState<ImportMode>('skip');
  const [batchPlatform, setBatchPlatform] = useState('');
  const [batchGroup, setBatchGroup] = useState('');
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<ImportResult | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Export state
  const [exportPass, setExportPass] = useState('');
  const [exportPassConfirm, setExportPassConfirm] = useState('');
  const [exportMsg, setExportMsg] = useState('');
  const [exportError, setExportError] = useState('');

  const dateStamp = new Date().toISOString().slice(0, 10);

  const runParse = (text: string) => {
    setRawText(text);
    setImportResult(null);
    const parsed = parseImportText(text);
    if (parsed.kind === 'encrypted') {
      setNeedsDecrypt(true);
      setParsedAccounts([]);
      setParseErrors([]);
    } else {
      setNeedsDecrypt(false);
      setParsedAccounts(parsed.accounts);
      setParseErrors(parsed.errors);
    }
  };

  const handleFileChange = async (file: File | undefined) => {
    if (!file) return;
    setImportResult(null);
    setParseErrors([]);

    if (file.type.startsWith('image/')) {
      try {
        const decoded = await decodeQrFromImageBlob(file);
        if (!decoded) {
          setParseErrors([
            '未能从图片中识别出二维码（支持普通 2FA 或 Google 验证器批量迁移二维码）',
          ]);
          return;
        }
        runParse(decoded);
      } catch {
        setParseErrors(['读取二维码图片失败']);
      }
      return;
    }

    const text = await file.text();
    runParse(text);
  };

  const handleDecryptBackup = async () => {
    setParseErrors([]);
    try {
      const list = await decryptVaultBackup(rawText, decryptPass);
      setParsedAccounts(list);
      setNeedsDecrypt(false);
    } catch (err) {
      setParseErrors([err instanceof Error ? err.message : '解密失败']);
    }
  };

  const handleConfirmImport = async () => {
    if (parsedAccounts.length === 0) return;
    setImporting(true);
    setParseErrors([]);
    try {
      const platform = batchPlatform.trim();
      const group = batchGroup.trim();
      const finalItems = parsedAccounts.map((item) => {
        const next: AccountInput = { ...item };
        if (platform) {
          if (!next.issuer) next.issuer = platform;
          if (
            next.title === next.email ||
            next.title === next.username ||
            next.title === '导入账号' ||
            next.title === '导入 2FA 账号'
          ) {
            const suffix = next.email || next.username;
            next.title = suffix ? `${platform} (${suffix})` : platform;
          }
        }
        if (group) {
          next.groupName = group;
        }
        return next;
      });
      const { result } = await api.importAccounts(finalItems, importMode);
      setImportResult(result);
      await onImportDone();
    } catch (err) {
      setParseErrors([err instanceof Error ? err.message : '导入请求失败']);
    } finally {
      setImporting(false);
    }
  };

  const handleEncryptedExport = async () => {
    setExportError('');
    setExportMsg('');
    if (exportPass.length < 6) {
      setExportError('备份加密口令至少需要 6 位字符');
      return;
    }
    if (exportPass !== exportPassConfirm) {
      setExportError('两次输入的备份口令不一致');
      return;
    }
    try {
      const encryptedJson = await encryptVaultBackup(accounts, exportPass);
      triggerDownload(
        `my2fa-backup-${dateStamp}.2favault.json`,
        encryptedJson,
        'application/json;charset=utf-8'
      );
      setExportPass('');
      setExportPassConfirm('');
      setExportMsg(`已生成 AES-256-GCM 加密备份文件（共 ${accounts.length} 条记录）`);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : '导出失败');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-[#0f2744]/30 backdrop-blur-md">
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-[26px] glass-modal">
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between px-6 py-4 border-b border-[#d0e0f2]/80 bg-[#f6faff]/90 backdrop-blur-xl">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setTab('import')}
              className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-sm font-semibold transition cursor-pointer ${
                tab === 'import'
                  ? 'apple-btn-primary'
                  : 'apple-btn-secondary'
              }`}
            >
              <Upload className="w-4 h-4" />
              批量导入
            </button>
            <button
              type="button"
              onClick={() => setTab('export')}
              className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-sm font-semibold transition cursor-pointer ${
                tab === 'export'
                  ? 'apple-btn-primary'
                  : 'apple-btn-secondary'
              }`}
            >
              <Download className="w-4 h-4" />
              安全备份与导出
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full text-[#5c7699] hover:text-[#0f2744] hover:bg-[#e5f0fc] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6">
          {tab === 'import' ? (
            <div className="space-y-4">
              <div className="rounded-2xl border border-dashed border-[#a6c1e3] bg-white/65 p-5 text-center space-y-2.5">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,.csv,.txt,image/*"
                  className="hidden"
                  onChange={(e) => handleFileChange(e.target.files?.[0])}
                />
                <p className="text-xs text-[#3b577c] leading-relaxed">
                  支持导入 <span className="text-[#2b62d9] font-semibold">.2favault.json</span> 加密备份、JSON（含 Bitwarden 导出）、CSV 表格、多行{' '}
                  <code className="text-[#2b62d9] font-semibold">otpauth://</code>，以及{' '}
                  <span className="text-emerald-700 font-semibold">Google Authenticator 批量迁移二维码图片</span>
                </p>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full apple-btn-secondary text-xs font-semibold cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5 text-[#4f82ff]" />
                  选择本地文件或二维码图片
                </button>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#305078] mb-1.5">
                  或直接粘贴账号文本（支持「账号----密码----2FA密钥」、「账号|密码|密钥」、多行「账号：/密码：/2FA：」、CSV、JSON、otpauth://）
                </label>
                <textarea
                  rows={5}
                  value={rawText}
                  onChange={(e) => runParse(e.target.value)}
                  placeholder={'示例 1：alice@gmail.com----Pass123456----JBSWY3DPEHPK3PXP\n示例 2：账号：alice@gmail.com / 密码：Pass123 / 2FA：JBSWY3DPEHPK3PXP\n示例 3：otpauth://totp/... 或 CSV / JSON'}
                  className="w-full rounded-2xl glass-input px-3.5 py-2.5 text-xs font-mono-code"
                />
              </div>

              {needsDecrypt && (
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50/85 p-4 space-y-3">
                  <div className="flex items-center gap-2 text-xs font-semibold text-emerald-800">
                    <Lock className="w-4 h-4" />
                    检测到 AES-256-GCM 加密备份文件，请输入备份口令在浏览器本地解密：
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="password"
                      value={decryptPass}
                      onChange={(e) => setDecryptPass(e.target.value)}
                      placeholder="输入导出时设置的加密口令"
                      className="flex-1 rounded-xl glass-input px-3 py-2 text-sm"
                    />
                    <button
                      type="button"
                      onClick={handleDecryptBackup}
                      className="px-4 py-2 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer"
                    >
                      解密预览
                    </button>
                  </div>
                </div>
              )}

              {parseErrors.length > 0 && (
                <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs text-rose-600 space-y-1">
                  {parseErrors.map((err, i) => (
                    <div key={i}>{err}</div>
                  ))}
                </div>
              )}

              {parsedAccounts.length > 0 && (
                <div className="rounded-2xl glass-subpanel p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#2251a1]">
                      解析成功：共识别 {parsedAccounts.length} 条账号记录
                    </span>
                    <div className="flex items-center gap-2 text-xs">
                      <span className="text-[#4f698c]">重复处理：</span>
                      <select
                        value={importMode}
                        onChange={(e) => setImportMode(e.target.value as ImportMode)}
                        className="rounded-full glass-input px-3 py-1 text-xs"
                      >
                        <option value="skip">跳过已有重复项（推荐）</option>
                        <option value="overwrite">覆盖更新重复项</option>
                        <option value="keep_both">全部保留为新记录</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      value={batchPlatform}
                      onChange={(e) => setBatchPlatform(e.target.value)}
                      placeholder="可选：统一补充平台名称（如 Google、X、OpenAI）"
                      className="rounded-xl glass-input px-3 py-1.5 text-xs"
                    />
                    <select
                      value={batchGroup}
                      onChange={(e) => setBatchGroup(e.target.value)}
                      className="rounded-xl glass-input px-3 py-1.5 text-xs cursor-pointer"
                    >
                      <option value="">保持原分组（默认）</option>
                      {existingGroups.map((g) => (
                        <option key={g} value={g}>
                          统一归入分组：{g}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="max-h-44 overflow-y-auto divide-y divide-[#d8e6f6] rounded-xl border border-[#c8dcf4] bg-white/85">
                    {parsedAccounts.slice(0, 50).map((item, idx) => (
                      <div
                        key={idx}
                        className="px-3.5 py-2 flex items-center justify-between text-xs gap-2"
                      >
                        <div className="min-w-0">
                          <span className="text-[#0f2744] font-semibold">
                            {batchPlatform.trim() &&
                            (item.title === item.email ||
                              item.title === item.username ||
                              item.title === '导入账号' ||
                              item.title === '导入 2FA 账号')
                              ? `${batchPlatform.trim()} (${item.email || item.username || item.title})`
                              : item.title}
                          </span>
                          {(item.email || item.username) &&
                            item.title !== (item.email || item.username) && (
                              <span className="text-[#6982a3] ml-2">
                                {item.email || item.username}
                              </span>
                            )}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {item.password && (
                            <span className="px-2 py-0.5 rounded-full bg-[#eef5ff] text-[10px] font-medium text-[#375985]">
                              含密码
                            </span>
                          )}
                          {item.totpSecret && (
                            <span className="px-2 py-0.5 rounded-full bg-[#dceaff] text-[10px] font-semibold text-[#2354a3]">
                              含 2FA
                            </span>
                          )}
                          {item.notes && (
                            <span className="px-2 py-0.5 rounded-full bg-slate-100 text-[10px] text-slate-600">
                              含备注
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                    {parsedAccounts.length > 50 && (
                      <div className="px-3 py-2 text-[11px] text-[#6982a3] text-center">
                        仅预览前 50 条，其余 {parsedAccounts.length - 50} 条将一并导入
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={importing}
                    onClick={handleConfirmImport}
                    className="w-full py-2.5 rounded-full apple-btn-primary disabled:opacity-60 font-semibold text-sm cursor-pointer"
                  >
                    {importing
                      ? '正在加密写入 D1...'
                      : `确认加密导入 ${parsedAccounts.length} 条账号`}
                  </button>
                </div>
              )}

              {importResult && (
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50/90 p-4 text-xs text-emerald-800 space-y-1">
                  <div className="font-bold">导入完成</div>
                  <div>
                    新增 {importResult.created} 条 · 更新 {importResult.updated} 条 · 跳过{' '}
                    {importResult.skipped} 条 · 失败 {importResult.failed} 条
                  </div>
                  {importResult.errors.length > 0 && (
                    <div className="text-amber-700 pt-1">
                      {importResult.errors.slice(0, 5).join('；')}
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-5">
              {/* Recommended Encrypted Export */}
              <div className="rounded-2xl border border-emerald-200/90 bg-emerald-50/70 p-4 space-y-3.5">
                <div className="flex items-start gap-3">
                  <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                  <div>
                    <h3 className="text-sm font-bold text-emerald-900">
                      推荐：导出 AES-256-GCM 加密备份（.2favault.json）
                    </h3>
                    <p className="text-xs text-emerald-800/80 mt-0.5 leading-relaxed">
                      在浏览器本地使用 PBKDF2-SHA256（21 万次迭代）+ AES-256-GCM 加密所有账号、密码、2FA 密钥和恢复码。即使备份文件存入网盘或 U 盘也不会泄露明文。
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="password"
                    value={exportPass}
                    onChange={(e) => setExportPass(e.target.value)}
                    placeholder="设置备份加密口令（至少 6 位）"
                    className="rounded-xl glass-input px-3.5 py-2 text-sm"
                  />
                  <input
                    type="password"
                    value={exportPassConfirm}
                    onChange={(e) => setExportPassConfirm(e.target.value)}
                    placeholder="再次确认备份口令"
                    className="rounded-xl glass-input px-3.5 py-2 text-sm"
                  />
                </div>

                {exportError && (
                  <div className="text-xs font-medium text-rose-600">{exportError}</div>
                )}
                {exportMsg && (
                  <div className="text-xs font-medium text-emerald-700">{exportMsg}</div>
                )}

                <button
                  type="button"
                  onClick={handleEncryptedExport}
                  disabled={accounts.length === 0}
                  className="inline-flex items-center gap-2 px-5 py-2 rounded-full bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold text-xs transition cursor-pointer shadow-md shadow-emerald-600/20"
                >
                  <Lock className="w-3.5 h-3.5" />
                  生成并下载加密备份（{accounts.length} 条）
                </button>
              </div>

              {/* Plaintext Exports with Warning */}
              <div className="rounded-2xl border border-amber-200/90 bg-amber-50/60 p-4 space-y-3">
                <div className="flex items-start gap-2.5 text-xs text-amber-800">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                  <span>
                    以下格式为<strong>明文导出</strong>（包含密码与 2FA 密钥），仅建议用于向其他工具迁移，使用后请及时彻底删除本地明文文件。
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <button
                    type="button"
                    disabled={accounts.length === 0}
                    onClick={() => {
                      triggerDownload(
                        `my2fa-plain-${dateStamp}.csv`,
                        exportAccountsToCsv(accounts),
                        'text/csv;charset=utf-8'
                      );
                    }}
                    className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-full apple-btn-secondary text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    <FileSpreadsheet className="w-4 h-4 text-[#4f82ff]" />
                    导出 CSV 表格
                  </button>

                  <button
                    type="button"
                    disabled={accounts.length === 0}
                    onClick={() => {
                      triggerDownload(
                        `my2fa-plain-${dateStamp}.json`,
                        exportAccountsToPlainJson(accounts),
                        'application/json;charset=utf-8'
                      );
                    }}
                    className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-full apple-btn-secondary text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    <FileJson className="w-4 h-4 text-indigo-500" />
                    导出明文 JSON
                  </button>

                  <button
                    type="button"
                    disabled={accounts.filter((a) => a.hasTotp).length === 0}
                    onClick={() => {
                      triggerDownload(
                        `my2fa-otpauth-${dateStamp}.txt`,
                        exportAccountsToOtpAuthList(accounts),
                        'text/plain;charset=utf-8'
                      );
                    }}
                    className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-full apple-btn-secondary text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    <Link2 className="w-4 h-4 text-amber-600" />
                    导出 otpauth 清单
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
