import { useState, type FormEvent } from 'react';
import { Eye, EyeOff, KeyRound, Lock, Sparkles, X } from 'lucide-react';
import { api } from '../lib/api';
import { generateStrongPassword } from '../lib/passwordGen';

interface SecuritySettingsModalProps {
  currentUsername: string;
  onClose: () => void;
  onUpdated: (newUsername: string, sessionExpiresAt: number) => void;
}

export function SecuritySettingsModal({
  currentUsername,
  onClose,
  onUpdated,
}: SecuritySettingsModalProps) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newUsername, setNewUsername] = useState(currentUsername);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');

    const cleanUser = newUsername.trim();
    if (!currentPassword) {
      setError('请先输入当前登录密码');
      return;
    }
    if (cleanUser.length < 2 || /\s/.test(cleanUser)) {
      setError('新用户名至少 2 位且不能包含空格');
      return;
    }
    if (newPassword) {
      if (newPassword.length < 8) {
        setError('新登录密码至少需要 8 位字符');
        return;
      }
      if (newPassword !== confirmPassword) {
        setError('两次输入的新密码不一致');
        return;
      }
    }

    setSaving(true);
    try {
      const res = await api.updateCredentials({
        currentPassword,
        newUsername: cleanUser,
        newPassword: newPassword || undefined,
      });
      onUpdated(res.username, res.sessionExpiresAt);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '修改失败');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0f2744]/30 backdrop-blur-md">
      <div className="w-full max-w-md rounded-[26px] glass-modal overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#d0e0f2]/80 bg-[#f6faff]/90">
          <div className="flex items-center gap-2.5">
            <img
              src="/logo.png"
              alt="My2fa"
              className="w-9 h-9 rounded-xl object-cover shadow-sm border border-white/80"
            />
            <div>
              <h2 className="text-base font-bold text-[#0f2744]">修改登录账号与密码</h2>
              <p className="text-xs text-[#556e8f]">安全存储在 D1（PBKDF2-SHA256 哈希）</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full text-[#5c7699] hover:text-[#0f2744] hover:bg-[#e5f0fc] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div>
            <label className="block text-xs font-semibold text-[#305078] mb-1.5">
              当前登录密码 <span className="text-rose-500">*</span>
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-[#6d85a6] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type={showCurrent ? 'text' : 'password'}
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="输入当前登录密码以验证身份"
                autoFocus
                className="w-full rounded-xl glass-input pl-10 pr-10 py-2.5 text-sm"
              />
              <button
                type="button"
                onClick={() => setShowCurrent((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[#6d85a6] hover:text-[#0f2744] cursor-pointer"
              >
                {showCurrent ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#305078] mb-1.5">
              管理员用户名
            </label>
            <div className="relative">
              <KeyRound className="w-4 h-4 text-[#6d85a6] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                required
                value={newUsername}
                onChange={(e) => setNewUsername(e.target.value)}
                placeholder="例如：admin"
                className="w-full rounded-xl glass-input pl-10 pr-3.5 py-2.5 text-sm"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-semibold text-[#305078]">
                新登录密码（留空则仅修改用户名）
              </label>
              <button
                type="button"
                onClick={() => {
                  const gen = generateStrongPassword(18);
                  setNewPassword(gen);
                  setConfirmPassword(gen);
                  setShowNew(true);
                }}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#4f82ff] hover:text-[#2b62d9] cursor-pointer"
              >
                <Sparkles className="w-3 h-3" />
                生成强密码
              </button>
            </div>
            <div className="relative">
              <Lock className="w-4 h-4 text-[#6d85a6] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type={showNew ? 'text' : 'password'}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="至少 8 位字符"
                className="w-full rounded-xl glass-input pl-10 pr-10 py-2.5 text-sm font-mono-code"
              />
              <button
                type="button"
                onClick={() => setShowNew((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[#6d85a6] hover:text-[#0f2744] cursor-pointer"
              >
                {showNew ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {newPassword && (
            <div>
              <label className="block text-xs font-semibold text-[#305078] mb-1.5">
                确认新登录密码
              </label>
              <input
                type={showNew ? 'text' : 'password'}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="再次输入新密码"
                className="w-full rounded-xl glass-input px-3.5 py-2.5 text-sm font-mono-code"
              />
            </div>
          )}

          <div className="rounded-xl glass-subpanel px-3.5 py-2.5 text-[11px] text-[#456287] leading-relaxed">
            修改登录密码不会影响已加密的 2FA 账号数据；如日后遗忘，可在 Cloudflare D1 控制台删除{' '}
            <code className="font-semibold text-[#2456ab]">admin_config</code> 表记录恢复为初始密钥。
          </div>

          {error && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs text-rose-600">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[#d0e0f2]/80">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-full apple-btn-secondary text-xs font-semibold cursor-pointer"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 rounded-full apple-btn-primary disabled:opacity-60 text-xs font-semibold cursor-pointer"
            >
              {saving ? '正在保存...' : '保存新凭据'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
