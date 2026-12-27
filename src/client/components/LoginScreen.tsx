import { useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Terminal,
} from 'lucide-react';
import type { AuthStatusResponse } from '../../shared/types';
import { api } from '../lib/api';

interface LoginScreenProps {
  status: AuthStatusResponse;
  onSuccess: (username: string, sessionExpiresAt: number) => void;
}

export function LoginScreen({ status, onSuccess }: LoginScreenProps) {
  const [username, setUsername] = useState(status.username || '');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!password) {
      setError('请输入主登录密码');
      return;
    }

    setSubmitting(true);
    setError('');
    try {
      const res = await api.login(username.trim(), password);
      setPassword('');
      onSuccess(res.username, res.sessionExpiresAt);
    } catch (err) {
      setError(err instanceof Error ? err.message : '登录失败，请检查账号和密码');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen relative flex items-center justify-center px-4 py-10">
      <div className="apple-backdrop" />

      <div className="w-full max-w-md">
        <div className="flex flex-col items-center text-center mb-7">
          <div className="w-16 h-16 rounded-[22px] glass-card flex items-center justify-center mb-4 p-2">
            <img
              src="/logo.png"
              alt="My2fa Logo"
              className="w-12 h-12 rounded-2xl object-cover shadow-sm"
            />
          </div>
          <h1 className="text-[26px] font-bold tracking-tight text-[#0f2744]">
            My2fa
          </h1>
          <p className="text-sm text-[#4f6483] mt-1">
            Cloudflare D1 加密私密账号与动态口令保险箱
          </p>
        </div>

        {!status.configured ? (
          <div className="rounded-[24px] glass-modal p-6">
            <div className="flex items-start gap-3 mb-4">
              <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
              <div>
                <h2 className="font-semibold text-[#0f2744]">
                  尚未配置服务端加密密钥
                </h2>
                <p className="text-xs text-[#4f6483] mt-1 leading-relaxed">
                  为确保账号数据零泄露，运行前必须设置以下环境变量（本地开发写入{' '}
                  <code className="text-[#2f5fd4] font-semibold">.dev.vars</code>，线上使用{' '}
                  <code className="text-[#2f5fd4] font-semibold">wrangler secret put</code>）：
                </p>
              </div>
            </div>

            <div className="space-y-2 mb-4">
              {status.missingSecrets.map((name) => (
                <div
                  key={name}
                  className="flex items-center justify-between rounded-xl bg-white/80 border border-rose-200 px-3.5 py-2 text-xs font-mono-code"
                >
                  <span className="text-rose-600 font-semibold">{name}</span>
                  <span className="text-[#6982a1]">未设置或长度不足</span>
                </div>
              ))}
            </div>

            <div className="rounded-xl bg-[#eef5ff] border border-[#c8daf3] p-3.5 text-xs font-mono-code text-[#1e3d6b] space-y-1.5 overflow-x-auto">
              <div className="flex items-center gap-1.5 text-[#5a769c] mb-1">
                <Terminal className="w-3.5 h-3.5" />
                <span>部署前配置示例</span>
              </div>
              <div>wrangler secret put ADMIN_PASSWORD</div>
              <div>wrangler secret put ENCRYPTION_KEY</div>
              <div>wrangler secret put SESSION_SECRET</div>
            </div>
          </div>
        ) : (
          <form
            onSubmit={handleSubmit}
            className="rounded-[26px] glass-modal p-6 sm:p-8 space-y-5"
          >
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#305078] mb-1.5">
                  管理员账号
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-[#6d85a6] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    autoComplete="username"
                    required
                    className="w-full rounded-xl glass-input pl-10 pr-3.5 py-2.5 text-sm"
                    placeholder="输入管理员账号"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#305078] mb-1.5">
                  登录密码
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[#6d85a6] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="current-password"
                    autoFocus
                    required
                    className="w-full rounded-xl glass-input pl-10 pr-10 py-2.5 text-sm"
                    placeholder="输入管理员登录密码"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#6d85a6] hover:text-[#0f2744] transition cursor-pointer"
                    aria-label={showPassword ? '隐藏密码' : '显示密码'}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            </div>

            {error && (
              <div className="rounded-xl bg-rose-50/90 border border-rose-200 px-3.5 py-2.5 text-xs text-rose-600 leading-relaxed">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-full apple-btn-primary disabled:opacity-60 font-semibold text-sm py-2.5 cursor-pointer"
            >
              {submitting ? '正在校验并解锁...' : '解锁保险箱'}
            </button>

            <div className="pt-3 border-t border-[#c8daee]/70 flex items-center justify-between text-[11px] text-[#5d7698]">
              <span>AES-256-GCM 落库加密</span>
              <span>连续输错 5 次自动锁定</span>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
