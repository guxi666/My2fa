import { useState } from 'react';
import {
  Check,
  Copy,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  KeyRound,
  Pin,
  QrCode,
  Trash2,
} from 'lucide-react';
import type { AccountRecord } from '../../shared/types';
import { TotpBadge } from './TotpBadge';
import { PlatformLogo } from './PlatformLogo';

interface AccountCardProps {
  account: AccountRecord;
  nowMs: number;
  selected: boolean;
  selectionMode: boolean;
  viewMode: 'grid' | 'list';
  onToggleSelect: (id: string) => void;
  onCopy: (text: string, label: string) => void;
  onTogglePin: (account: AccountRecord) => void;
  onEdit: (account: AccountRecord) => void;
  onShowQr: (account: AccountRecord) => void;
  onDelete: (account: AccountRecord) => void;
}

export function AccountCard({
  account,
  nowMs,
  selected,
  selectionMode,
  viewMode,
  onToggleSelect,
  onCopy,
  onTogglePin,
  onEdit,
  onShowQr,
  onDelete,
}: AccountCardProps) {
  const [showPassword, setShowPassword] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const handleFieldCopy = (value: string, fieldKey: string, label: string) => {
    if (!value) return;
    onCopy(value, label);
    setCopiedField(fieldKey);
    window.setTimeout(() => {
      setCopiedField((prev) => (prev === fieldKey ? null : prev));
    }, 1400);
  };

  const identity =
    account.username && account.email
      ? `${account.username} · ${account.email}`
      : account.email || account.username;

  const safeHref = (() => {
    if (!account.url) return '';
    try {
      const normalized = /^https?:\/\//i.test(account.url)
        ? account.url
        : `https://${account.url}`;
      const u = new URL(normalized);
      return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString() : '';
    } catch {
      return '';
    }
  })();

  if (viewMode === 'list') {
    return (
      <div
        className={`group rounded-2xl px-4 py-3 flex flex-col lg:flex-row lg:items-center gap-3 ${
          selected ? 'glass-card-selected' : 'glass-card'
        }`}
      >
        <div className="flex items-center gap-3 min-w-0 lg:w-[270px] shrink-0">
          {selectionMode && (
            <input
              type="checkbox"
              checked={selected}
              onChange={() => onToggleSelect(account.id)}
              className="w-4 h-4 rounded accent-[#4f82ff] cursor-pointer shrink-0"
            />
          )}
          <PlatformLogo
            title={account.title}
            issuer={account.issuer}
            url={account.url}
            iconColor={account.iconColor}
            size="sm"
          />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="font-semibold text-sm text-[#0f2744] truncate">
                {account.title}
              </span>
              {account.isPinned && (
                <Pin className="w-3 h-3 text-amber-500 fill-amber-500 shrink-0" />
              )}
            </div>
            <div className="text-xs text-[#556e8f] truncate">
              {identity || account.groupName}
            </div>
          </div>
        </div>

        <div className="flex-1 flex flex-wrap items-center gap-2 min-w-0">
          <span className="px-2.5 py-0.5 rounded-full bg-[#eaf3ff] border border-[#c8dcf6] text-[11px] font-medium text-[#2c5997]">
            {account.groupName}
          </span>
          {account.username && (
            <button
              type="button"
              onClick={() => handleFieldCopy(account.username, 'user', '用户名')}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/80 border border-[#ccddf1] hover:border-[#4f82ff]/60 text-xs text-[#224269] cursor-pointer transition"
              title="点击复制用户名"
            >
              {copiedField === 'user' ? (
                <Check className="w-3 h-3 text-emerald-600" />
              ) : (
                <Copy className="w-3 h-3 text-[#6c86a8]" />
              )}
              <span className="max-w-[140px] truncate">{account.username}</span>
            </button>
          )}
          {account.email && (
            <button
              type="button"
              onClick={() => handleFieldCopy(account.email, 'email', '邮箱')}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/80 border border-[#ccddf1] hover:border-[#4f82ff]/60 text-xs text-[#224269] cursor-pointer transition"
              title="点击复制邮箱"
            >
              {copiedField === 'email' ? (
                <Check className="w-3 h-3 text-emerald-600" />
              ) : (
                <Copy className="w-3 h-3 text-[#6c86a8]" />
              )}
              <span className="max-w-[170px] truncate">{account.email}</span>
            </button>
          )}
          {account.password && (
            <button
              type="button"
              onClick={() => handleFieldCopy(account.password, 'pass', '密码')}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/80 border border-[#ccddf1] hover:border-[#4f82ff]/60 text-xs text-[#224269] cursor-pointer transition"
              title="点击一键复制密码（不显示明文）"
            >
              {copiedField === 'pass' ? (
                <Check className="w-3 h-3 text-emerald-600" />
              ) : (
                <KeyRound className="w-3 h-3 text-[#6c86a8]" />
              )}
              <span>复制密码</span>
            </button>
          )}
        </div>

        <div className="flex items-center justify-between lg:justify-end gap-2 shrink-0">
          {account.hasTotp && account.totpSecret ? (
            <div className="w-44">
              <TotpBadge
                secret={account.totpSecret}
                digits={account.totpDigits}
                period={account.totpPeriod}
                algorithm={account.totpAlgorithm}
                nowMs={nowMs}
                onCopy={(code) => onCopy(code, '2FA 验证码')}
                compact
              />
            </div>
          ) : (
            <span className="text-xs text-[#8097b5] px-2">无 2FA</span>
          )}

          <div className="flex items-center gap-1">
            {account.hasTotp && (
              <button
                type="button"
                onClick={() => onShowQr(account)}
                title="查看 2FA 二维码"
                className="p-1.5 rounded-xl text-[#597499] hover:text-[#2b62d9] hover:bg-[#e8f2ff] transition cursor-pointer"
              >
                <QrCode className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => onEdit(account)}
              title="查看详情 / 编辑"
              className="p-1.5 rounded-xl text-[#597499] hover:text-[#0f2744] hover:bg-[#e8f2ff] transition cursor-pointer"
            >
              <Edit3 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onDelete(account)}
              title="删除"
              className="p-1.5 rounded-xl text-[#7a92b2] hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`group rounded-[22px] flex flex-col justify-between p-4 ${
        selected ? 'glass-card-selected' : 'glass-card'
      }`}
    >
      <div>
        {/* Header */}
        <div className="flex items-start justify-between gap-2.5 mb-3">
          <div className="flex items-center gap-3 min-w-0">
            {selectionMode && (
              <input
                type="checkbox"
                checked={selected}
                onChange={() => onToggleSelect(account.id)}
                className="w-4 h-4 rounded accent-[#4f82ff] cursor-pointer shrink-0"
              />
            )}
            <PlatformLogo
              title={account.title}
              issuer={account.issuer}
              url={account.url}
              iconColor={account.iconColor}
              size="md"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h3 className="font-bold text-sm text-[#0f2744] truncate">
                  {account.title}
                </h3>
                {safeHref && (
                  <a
                    href={safeHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={safeHref}
                    className="text-[#6f89ab] hover:text-[#4f82ff] transition shrink-0"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
              </div>
              <div className="flex items-center gap-1.5 mt-1 text-[11px]">
                <span className="px-2 py-0.5 rounded-full bg-[#eaf3ff] border border-[#c6dbf7] text-[#2d5a99] font-medium truncate max-w-[120px]">
                  {account.groupName}
                </span>
                {account.issuer && account.issuer !== account.title && (
                  <span className="truncate text-[#617b9c]">{account.issuer}</span>
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onTogglePin(account)}
            title={account.isPinned ? '取消置顶' : '置顶常用'}
            className={`p-1.5 rounded-xl transition cursor-pointer shrink-0 ${
              account.isPinned
                ? 'text-amber-500 bg-amber-50 border border-amber-200'
                : 'text-[#8ba2bf] hover:text-[#30527c] hover:bg-[#eaf2fc]'
            }`}
          >
            <Pin className={`w-3.5 h-3.5 ${account.isPinned ? 'fill-amber-500' : ''}`} />
          </button>
        </div>

        {/* Credentials */}
        <div className="space-y-2 mb-3">
          {account.username && (
            <div className="flex items-center justify-between gap-2 rounded-xl bg-white/75 border border-[#d1e1f3] px-3 py-1.5">
              <div className="min-w-0">
                <div className="text-[10px] font-medium text-[#6f88a8]">用户名</div>
                <div className="text-xs text-[#153152] truncate font-mono-code">
                  {account.username}
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleFieldCopy(account.username, 'username', '用户名')}
                className="p-1.5 rounded-lg text-[#627fa3] hover:text-[#2b62d9] hover:bg-[#eaf3ff] transition cursor-pointer shrink-0"
                title="复制用户名"
              >
                {copiedField === 'username' ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          )}

          {account.email && (
            <div className="flex items-center justify-between gap-2 rounded-xl bg-white/75 border border-[#d1e1f3] px-3 py-1.5">
              <div className="min-w-0">
                <div className="text-[10px] font-medium text-[#6f88a8]">邮箱</div>
                <div className="text-xs text-[#153152] truncate font-mono-code">
                  {account.email}
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleFieldCopy(account.email, 'email', '邮箱')}
                className="p-1.5 rounded-lg text-[#627fa3] hover:text-[#2b62d9] hover:bg-[#eaf3ff] transition cursor-pointer shrink-0"
                title="复制邮箱"
              >
                {copiedField === 'email' ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          )}

          {account.password && (
            <div className="flex items-center justify-between gap-2 rounded-xl bg-white/75 border border-[#d1e1f3] px-3 py-1.5">
              <div className="min-w-0">
                <div className="text-[10px] font-medium text-[#6f88a8]">密码</div>
                <div className="text-xs text-[#153152] truncate font-mono-code">
                  {showPassword ? account.password : '••••••••••••'}
                </div>
              </div>
              <div className="flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="p-1.5 rounded-lg text-[#627fa3] hover:text-[#0f2744] hover:bg-[#eaf3ff] transition cursor-pointer"
                  title={showPassword ? '隐藏密码' : '显示密码'}
                >
                  {showPassword ? (
                    <EyeOff className="w-3.5 h-3.5" />
                  ) : (
                    <Eye className="w-3.5 h-3.5" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => handleFieldCopy(account.password, 'password', '密码')}
                  className="p-1.5 rounded-lg text-[#627fa3] hover:text-[#2b62d9] hover:bg-[#eaf3ff] transition cursor-pointer"
                  title="一键复制密码"
                >
                  {copiedField === 'password' ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Live 2FA TOTP */}
        {account.hasTotp && account.totpSecret && (
          <div className="mb-3">
            <TotpBadge
              secret={account.totpSecret}
              digits={account.totpDigits}
              period={account.totpPeriod}
              algorithm={account.totpAlgorithm}
              nowMs={nowMs}
              onCopy={(code) => onCopy(code, '2FA 验证码')}
            />
          </div>
        )}

        {/* Tags & Notes indicator */}
        {(account.tags.length > 0 || account.notes || account.recoveryCodes) && (
          <div className="flex flex-wrap items-center gap-1.5 mb-3">
            {account.tags.map((tag) => (
              <span
                key={tag}
                className="text-[11px] px-2.5 py-0.5 rounded-full bg-white/80 text-[#3c5c85] border border-[#cde0f5]"
              >
                #{tag}
              </span>
            ))}
            {(account.notes || account.recoveryCodes) && (
              <span
                className="inline-flex items-center gap-1 text-[11px] px-2.5 py-0.5 rounded-full bg-[#eef5ff] text-[#4e6d94] border border-[#d6e4f5]"
                title={account.notes || '包含恢复码'}
              >
                <FileText className="w-3 h-3" />
                {account.recoveryCodes ? '含恢复码/备注' : '有备注'}
              </span>
            )}
          </div>
        )}
      </div>

      {/* Footer actions */}
      <div className="pt-2.5 border-t border-[#d6e4f3]/80 flex items-center justify-between text-xs">
        <span className="text-[11px] text-[#6d85a6]">
          更新于 {new Date(account.updatedAt).toLocaleDateString('zh-CN')}
        </span>
        <div className="flex items-center gap-1">
          {account.hasTotp && (
            <button
              type="button"
              onClick={() => onShowQr(account)}
              className="p-1.5 rounded-xl text-[#5a769c] hover:text-[#2b62d9] hover:bg-[#e8f2ff] transition cursor-pointer"
              title="显示 2FA 二维码"
            >
              <QrCode className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => onEdit(account)}
            className="p-1.5 rounded-xl text-[#5a769c] hover:text-[#0f2744] hover:bg-[#e8f2ff] transition cursor-pointer"
            title="详情与编辑"
          >
            <Edit3 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onDelete(account)}
            className="p-1.5 rounded-xl text-[#7f96b5] hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
            title="删除账号"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
