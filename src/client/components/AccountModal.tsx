import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Camera,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  FolderPlus,
  ImageUp,
  Link2,
  Plus,
  Sparkles,
  X,
} from 'lucide-react';
import {
  ICON_COLORS,
  pickColorForTitle,
  type AccountInput,
  type AccountRecord,
  type TotpAlgorithm,
} from '../../shared/types';
import {
  generateTotp,
  isValidBase32,
  normalizeBase32,
  parseOtpAuthUri,
} from '../../shared/totp';
import { parseSmartAccountText } from '../../shared/backup';
import { decodeQrFromImageBlob, decodeQrFromVideo } from '../lib/qr';
import { generateStrongPassword } from '../lib/passwordGen';
import { PlatformLogo, POPULAR_PLATFORMS } from './PlatformLogo';

interface AccountModalProps {
  initialAccount: AccountRecord | null;
  defaultGroupName?: string;
  existingGroups: string[];
  onCreateGroup: (name: string) => Promise<string>;
  onClose: () => void;
  onSave: (input: AccountInput, editId?: string) => Promise<void>;
}

export function AccountModal({
  initialAccount,
  defaultGroupName,
  existingGroups,
  onCreateGroup,
  onClose,
  onSave,
}: AccountModalProps) {
  const [title, setTitle] = useState(initialAccount?.title ?? '');
  const [issuer, setIssuer] = useState(initialAccount?.issuer ?? '');
  const [groupName, setGroupName] = useState(
    initialAccount?.groupName ?? defaultGroupName ?? '默认分组'
  );
  const [creatingGroup, setCreatingGroup] = useState(false);
  const [newGroupInput, setNewGroupInput] = useState('');
  const [groupSaving, setGroupSaving] = useState(false);

  const [tagsText, setTagsText] = useState(initialAccount?.tags.join(', ') ?? '');
  const [url, setUrl] = useState(initialAccount?.url ?? '');
  const [iconColor, setIconColor] = useState(
    initialAccount?.iconColor ?? ICON_COLORS[0]
  );
  const [isPinned, setIsPinned] = useState(initialAccount?.isPinned ?? false);
  const [username, setUsername] = useState(initialAccount?.username ?? '');
  const [email, setEmail] = useState(initialAccount?.email ?? '');
  const [password, setPassword] = useState(initialAccount?.password ?? '');
  const [showPassword, setShowPassword] = useState(false);
  const [totpSecret, setTotpSecret] = useState(initialAccount?.totpSecret ?? '');
  const [totpDigits, setTotpDigits] = useState<6 | 8>(initialAccount?.totpDigits ?? 6);
  const [totpPeriod, setTotpPeriod] = useState(initialAccount?.totpPeriod ?? 30);
  const [totpAlgorithm, setTotpAlgorithm] = useState<TotpAlgorithm>(
    initialAccount?.totpAlgorithm ?? 'SHA1'
  );
  const [recoveryCodes, setRecoveryCodes] = useState(initialAccount?.recoveryCodes ?? '');
  const [notes, setNotes] = useState(initialAccount?.notes ?? '');

  const [showAdvancedTotp, setShowAdvancedTotp] = useState(
    Boolean(
      initialAccount &&
        (initialAccount.totpDigits !== 6 ||
          initialAccount.totpPeriod !== 30 ||
          initialAccount.totpAlgorithm !== 'SHA1')
    )
  );
  const [otpUriInput, setOtpUriInput] = useState('');
  const [qrStatus, setQrStatus] = useState('');
  const [previewCode, setPreviewCode] = useState<string>('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // Camera scanning state
  const [cameraOpen, setCameraOpen] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const allGroupOptions = Array.from(
    new Set(['默认分组', ...existingGroups, ...(groupName ? [groupName] : [])])
  );

  const handleQuickCreateGroup = async () => {
    const trimmed = newGroupInput.trim();
    if (!trimmed) return;
    setGroupSaving(true);
    setError('');
    try {
      const createdName = await onCreateGroup(trimmed);
      setGroupName(createdName);
      setNewGroupInput('');
      setCreatingGroup(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : '新建分组失败');
    } finally {
      setGroupSaving(false);
    }
  };

  const applyParsedOtp = (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed) {
      setQrStatus('请先粘贴 otpauth:// 链接或账号文本');
      return false;
    }

    const parsed = parseOtpAuthUri(trimmed) ?? parseSmartAccountText(trimmed)[0] ?? null;
    if (!parsed) {
      setQrStatus(
        '未能识别有效内容（支持 otpauth://、账号----密码----2FA密钥、账号|密码|密钥 或纯 Base32 密钥）'
      );
      return false;
    }

    if (!title && parsed.title) setTitle(parsed.title);
    if (!issuer && parsed.issuer) setIssuer(parsed.issuer);
    if (!username && parsed.username) setUsername(parsed.username);
    if (!email && parsed.email) setEmail(parsed.email);
    if (!password && parsed.password) setPassword(parsed.password);
    if (!url && parsed.url) setUrl(parsed.url);
    if (parsed.totpSecret) setTotpSecret(parsed.totpSecret);
    if (parsed.totpDigits) setTotpDigits(parsed.totpDigits);
    if (parsed.totpPeriod) setTotpPeriod(parsed.totpPeriod);
    if (parsed.totpAlgorithm) setTotpAlgorithm(parsed.totpAlgorithm);
    if (parsed.notes) {
      setNotes((prev) => (prev ? `${prev}\n${parsed.notes}` : parsed.notes!));
    }
    if (!initialAccount && (parsed.issuer || parsed.title)) {
      setIconColor(pickColorForTitle(parsed.issuer || parsed.title));
    }

    const filled: string[] = [];
    if (parsed.email) filled.push('邮箱');
    if (parsed.username) filled.push('用户名');
    if (parsed.password) filled.push('密码');
    if (parsed.totpSecret) filled.push('2FA 密钥');
    if (parsed.notes) filled.push('备注');

    setQrStatus(
      filled.length > 0
        ? `已自动填充：${filled.join('、')}`
        : `已自动填充来自 ${parsed.issuer || parsed.title} 的信息`
    );
    setOtpUriInput('');
    return true;
  };

  const applyParsedRef = useRef(applyParsedOtp);
  applyParsedRef.current = applyParsedOtp;

  // Support Ctrl+V pasting QR code screenshots directly inside the modal
  useEffect(() => {
    const onPaste = async (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (!blob) continue;
          e.preventDefault();
          setQrStatus('正在识别剪贴板二维码截图...');
          try {
            const decoded = await decodeQrFromImageBlob(blob);
            if (decoded) {
              applyParsedRef.current(decoded);
            } else {
              setQrStatus('未在剪贴板图片中检测到二维码，请确保二维码清晰完整');
            }
          } catch {
            setQrStatus('图片解析失败');
          }
          break;
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, []);

  // Live TOTP preview
  useEffect(() => {
    const clean = normalizeBase32(totpSecret);
    if (!clean || !isValidBase32(clean)) {
      setPreviewCode('');
      return;
    }

    let active = true;
    const refresh = () => {
      generateTotp(clean, {
        digits: totpDigits,
        period: totpPeriod,
        algorithm: totpAlgorithm,
      })
        .then((res) => {
          if (active) setPreviewCode(`${res.formattedCode} (${res.remainingSeconds}s)`);
        })
        .catch(() => {
          if (active) setPreviewCode('');
        });
    };

    refresh();
    const timer = window.setInterval(refresh, 1000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [totpSecret, totpDigits, totpPeriod, totpAlgorithm]);

  // Camera scanner lifecycle
  useEffect(() => {
    if (!cameraOpen) return;

    let stream: MediaStream | null = null;
    let rafId = 0;
    let active = true;

    const startCamera = async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
        });
        if (!active || !videoRef.current) return;
        videoRef.current.srcObject = stream;
        await videoRef.current.play();

        const scanLoop = () => {
          if (!active || !videoRef.current || !canvasRef.current) return;
          const decoded = decodeQrFromVideo(videoRef.current, canvasRef.current);
          if (decoded && applyParsedRef.current(decoded)) {
            setCameraOpen(false);
            return;
          }
          rafId = window.requestAnimationFrame(scanLoop);
        };
        rafId = window.requestAnimationFrame(scanLoop);
      } catch {
        setQrStatus('无法访问摄像头（请检查浏览器权限或改用上传/粘贴二维码截图）');
        setCameraOpen(false);
      }
    };

    startCamera();

    return () => {
      active = false;
      if (rafId) window.cancelAnimationFrame(rafId);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [cameraOpen]);

  const handleImageUpload = async (file: File | undefined) => {
    if (!file) return;
    setQrStatus('正在识别二维码图片...');
    try {
      const decoded = await decodeQrFromImageBlob(file);
      if (decoded) {
        applyParsedOtp(decoded);
      } else {
        setQrStatus('未在图片中检测到有效二维码');
      }
    } catch {
      setQrStatus('读取图片失败');
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');

    if (!title.trim()) {
      setError('请填写服务名称');
      return;
    }

    const cleanSecret = totpSecret.trim() ? normalizeBase32(totpSecret) : '';
    if (cleanSecret && !isValidBase32(cleanSecret)) {
      setError('2FA 密钥格式无效（请确认是 Base32 字符 A-Z、2-7）');
      return;
    }

    const tags = tagsText
      .split(/[,，;；]/)
      .map((t) => t.trim())
      .filter(Boolean);

    setSaving(true);
    try {
      await onSave(
        {
          title: title.trim(),
          issuer: issuer.trim(),
          groupName: groupName.trim() || '默认分组',
          tags,
          url: url.trim(),
          iconColor,
          isPinned,
          username: username.trim(),
          email: email.trim(),
          password,
          totpSecret: cleanSecret,
          totpDigits,
          totpPeriod,
          totpAlgorithm,
          recoveryCodes: recoveryCodes.trim(),
          notes: notes.trim(),
        },
        initialAccount?.id
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-[#0f2744]/30 backdrop-blur-md">
      <div className="w-full max-w-2xl max-h-[92vh] overflow-y-auto rounded-[26px] glass-modal">
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between px-6 py-4 border-b border-[#d0e0f2]/80 bg-[#f6faff]/90 backdrop-blur-xl">
          <div className="flex items-center gap-3">
            <PlatformLogo
              title={title || '新'}
              issuer={issuer}
              url={url}
              iconColor={iconColor}
              size="md"
            />
            <div>
              <h2 className="text-base font-bold text-[#0f2744]">
                {initialAccount ? '编辑账号与 2FA 详情' : '新增账号 / 2FA 密钥'}
              </h2>
              <p className="text-xs text-[#556e8f] mt-0.5">
                自动匹配平台 Logo · 支持 Ctrl+V 粘贴二维码截图或整行账号
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full text-[#5c7699] hover:text-[#0f2744] hover:bg-[#e5f0fc] transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          {/* Quick QR / smart line parser bar */}
          <div className="rounded-2xl glass-subpanel p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#2354a3]">
                快速识别二维码、otpauth:// 链接或「账号----密码----2FA」整行文本
              </span>
              <div className="flex items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => handleImageUpload(e.target.files?.[0])}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full apple-btn-secondary text-xs font-medium cursor-pointer"
                >
                  <ImageUp className="w-3.5 h-3.5 text-[#4f82ff]" />
                  上传二维码图
                </button>
                <button
                  type="button"
                  onClick={() => setCameraOpen((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full apple-btn-secondary text-xs font-medium cursor-pointer"
                >
                  <Camera className="w-3.5 h-3.5 text-[#4f82ff]" />
                  {cameraOpen ? '关闭摄像头' : '摄像头扫码'}
                </button>
              </div>
            </div>

            {cameraOpen && (
              <div className="relative rounded-2xl overflow-hidden bg-slate-900 aspect-video max-h-56 flex items-center justify-center">
                <video ref={videoRef} playsInline muted className="w-full h-full object-cover" />
                <canvas ref={canvasRef} className="hidden" />
                <div className="absolute inset-0 border-2 border-[#6ea2ff]/80 m-8 rounded-xl pointer-events-none" />
              </div>
            )}

            <div className="flex gap-2">
              <div className="relative flex-1">
                <Link2 className="w-3.5 h-3.5 text-[#6d85a6] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={otpUriInput}
                  onChange={(e) => setOtpUriInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      applyParsedOtp(otpUriInput);
                    }
                  }}
                  placeholder="粘贴 otpauth:// 链接，或「邮箱----密码----2FA密钥」整行文本"
                  className="w-full rounded-full glass-input pl-9 pr-3.5 py-2 text-xs"
                />
              </div>
              <button
                type="button"
                onClick={() => applyParsedOtp(otpUriInput)}
                className="px-4 py-2 rounded-full apple-btn-primary text-xs font-semibold cursor-pointer shrink-0"
              >
                解析填充
              </button>
            </div>

            {qrStatus && (
              <div className="text-xs font-medium text-[#2859ab]">{qrStatus}</div>
            )}
          </div>

          {/* Basic metadata & Group picker */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#305078] mb-1.5">
                服务名称 <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="例如：GitHub 主号、Cloudflare"
                className="w-full rounded-xl glass-input px-3.5 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#305078] mb-1.5">
                发行方 / 平台（决定展示 Logo）
              </label>
              <input
                type="text"
                list="vault-platforms-list"
                value={issuer}
                onChange={(e) => setIssuer(e.target.value)}
                placeholder="例如：ChatGPT、GitHub、Cloudflare、X"
                className="w-full rounded-xl glass-input px-3.5 py-2 text-sm"
              />
              <datalist id="vault-platforms-list">
                {POPULAR_PLATFORMS.map((p) => (
                  <option key={p} value={p} />
                ))}
              </datalist>
            </div>

            {/* Self-selectable group selector + inline create */}
            <div className="sm:col-span-2">
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-semibold text-[#305078]">
                  选择所属分组
                </label>
                <button
                  type="button"
                  onClick={() => setCreatingGroup((v) => !v)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#4f82ff] hover:text-[#2b62d9] cursor-pointer"
                >
                  <FolderPlus className="w-3.5 h-3.5" />
                  {creatingGroup ? '取消新建' : '新建分组'}
                </button>
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <select
                  value={groupName}
                  onChange={(e) => setGroupName(e.target.value)}
                  className="flex-1 rounded-xl glass-input px-3.5 py-2 text-sm font-medium cursor-pointer"
                >
                  {allGroupOptions.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
              </div>

              {creatingGroup && (
                <div className="mt-2 flex gap-2">
                  <input
                    type="text"
                    value={newGroupInput}
                    onChange={(e) => setNewGroupInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleQuickCreateGroup();
                      }
                    }}
                    placeholder="输入新分组名称，如：购买账号、工作、金融"
                    autoFocus
                    className="flex-1 rounded-xl glass-input px-3.5 py-2 text-xs"
                  />
                  <button
                    type="button"
                    disabled={groupSaving || !newGroupInput.trim()}
                    onClick={() => void handleQuickCreateGroup()}
                    className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl apple-btn-primary disabled:opacity-50 text-xs font-semibold cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    添加并选中
                  </button>
                </div>
              )}

              {/* Quick-pick group pills */}
              {allGroupOptions.length > 1 && (
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {allGroupOptions.map((g) => (
                    <button
                      key={g}
                      type="button"
                      onClick={() => setGroupName(g)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition cursor-pointer ${
                        groupName === g
                          ? 'apple-btn-primary'
                          : 'bg-white/75 border border-[#c8dcf3] text-[#355680] hover:border-[#4f82ff]/60'
                      }`}
                    >
                      {g}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#305078] mb-1.5">
                标签（逗号分隔）
              </label>
              <input
                type="text"
                value={tagsText}
                onChange={(e) => setTagsText(e.target.value)}
                placeholder="主力, 邮箱, 海外"
                className="w-full rounded-xl glass-input px-3.5 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#305078] mb-1.5">
                登录网址 (URL)
              </label>
              <input
                type="text"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://github.com/login"
                className="w-full rounded-xl glass-input px-3.5 py-2 text-sm"
              />
            </div>
          </div>

          {/* Login credentials */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#305078] mb-1.5">
                用户名
              </label>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="登录用户名或手机号"
                className="w-full rounded-xl glass-input px-3.5 py-2 text-sm font-mono-code"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#305078] mb-1.5">
                绑定邮箱
              </label>
              <input
                type="text"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@example.com"
                className="w-full rounded-xl glass-input px-3.5 py-2 text-sm font-mono-code"
              />
            </div>

            <div className="sm:col-span-2">
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-semibold text-[#305078]">登录密码</label>
                <button
                  type="button"
                  onClick={() => {
                    setPassword(generateStrongPassword(20));
                    setShowPassword(true);
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#4f82ff] hover:text-[#2b62d9] transition cursor-pointer"
                >
                  <Sparkles className="w-3 h-3" />
                  生成 20 位强密码
                </button>
              </div>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="可选，落库前自动使用 AES-256-GCM 加密"
                  className="w-full rounded-xl glass-input pl-3.5 pr-10 py-2 text-sm font-mono-code"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#6d85a6] hover:text-[#0f2744] cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
          </div>

          {/* 2FA Secret section */}
          <div className="rounded-2xl glass-subpanel p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-semibold text-[#1e3d6b]">
                2FA TOTP 密钥（Base32）
              </label>
              {previewCode && (
                <span className="text-xs font-mono-code font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-0.5 rounded-full">
                  实时预览：{previewCode}
                </span>
              )}
            </div>
            <input
              type="text"
              value={totpSecret}
              onChange={(e) => setTotpSecret(e.target.value)}
              placeholder="例如：JBSWY3DPEHPK3PXP（留空表示仅存账密）"
              className="w-full rounded-xl glass-input px-3.5 py-2 text-sm font-mono-code uppercase tracking-wider"
            />

            <button
              type="button"
              onClick={() => setShowAdvancedTotp((v) => !v)}
              className="inline-flex items-center gap-1 text-xs text-[#4f698c] hover:text-[#0f2744] cursor-pointer"
            >
              {showAdvancedTotp ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
              高级 TOTP 参数（默认 6 位 / 30 秒 / SHA1）
            </button>

            {showAdvancedTotp && (
              <div className="grid grid-cols-3 gap-3 pt-1">
                <div>
                  <label className="block text-[11px] font-medium text-[#556e8f] mb-1">位数</label>
                  <select
                    value={totpDigits}
                    onChange={(e) => setTotpDigits(Number(e.target.value) === 8 ? 8 : 6)}
                    className="w-full rounded-xl glass-input px-2.5 py-1.5 text-xs"
                  >
                    <option value={6}>6 位</option>
                    <option value={8}>8 位</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[#556e8f] mb-1">周期（秒）</label>
                  <input
                    type="number"
                    min={5}
                    max={300}
                    value={totpPeriod}
                    onChange={(e) => setTotpPeriod(Number(e.target.value) || 30)}
                    className="w-full rounded-xl glass-input px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[#556e8f] mb-1">算法</label>
                  <select
                    value={totpAlgorithm}
                    onChange={(e) => setTotpAlgorithm(e.target.value as TotpAlgorithm)}
                    className="w-full rounded-xl glass-input px-2.5 py-1.5 text-xs"
                  >
                    <option value="SHA1">SHA1</option>
                    <option value="SHA256">SHA256</option>
                    <option value="SHA512">SHA512</option>
                  </select>
                </div>
              </div>
            )}
          </div>

          {/* Recovery codes & notes */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#305078] mb-1.5">
                备用恢复码（Recovery Codes）
              </label>
              <textarea
                rows={3}
                value={recoveryCodes}
                onChange={(e) => setRecoveryCodes(e.target.value)}
                placeholder="一行一个或粘贴平台提供的一次性恢复码"
                className="w-full rounded-xl glass-input px-3.5 py-2 text-xs font-mono-code"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#305078] mb-1.5">
                安全备注
              </label>
              <textarea
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="辅助邮箱、密保问题、注册地区等（同样加密保存）"
                className="w-full rounded-xl glass-input px-3.5 py-2 text-xs"
              />
            </div>
          </div>

          {/* Appearance & Pin */}
          <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-[#556e8f]">图标色：</span>
              {ICON_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setIconColor(c)}
                  className={`w-5 h-5 rounded-full transition cursor-pointer ${
                    iconColor === c
                      ? 'ring-2 ring-[#4f82ff] ring-offset-2 ring-offset-[#f6faff] scale-110'
                      : ''
                  }`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>

            <label className="inline-flex items-center gap-2 text-xs font-medium text-[#305078] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={isPinned}
                onChange={(e) => setIsPinned(e.target.checked)}
                className="w-4 h-4 rounded accent-[#4f82ff]"
              />
              置顶常用账号
            </label>
          </div>

          {error && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs text-rose-600">
              {error}
            </div>
          )}

          {/* Footer */}
          <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-[#d0e0f2]/80">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-full apple-btn-secondary text-sm font-medium cursor-pointer"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-6 py-2 rounded-full apple-btn-primary disabled:opacity-60 text-sm font-semibold cursor-pointer"
            >
              {saving ? '加密保存中...' : initialAccount ? '保存修改' : '加密并添加'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
