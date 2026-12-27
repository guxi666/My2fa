import { useEffect, useState } from 'react';
import { Check, Copy, Eye, EyeOff, X } from 'lucide-react';
import type { AccountRecord } from '../../shared/types';
import { buildOtpAuthUri } from '../../shared/totp';
import { generateQrDataUrl } from '../lib/qr';

interface QrCodeModalProps {
  account: AccountRecord;
  onClose: () => void;
  onCopy: (text: string, label: string) => void;
}

export function QrCodeModal({ account, onClose, onCopy }: QrCodeModalProps) {
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [showSecret, setShowSecret] = useState(false);
  const [copiedUri, setCopiedUri] = useState(false);

  const otpUri = buildOtpAuthUri(account);

  useEffect(() => {
    generateQrDataUrl(otpUri).then(setQrDataUrl).catch(() => setQrDataUrl(''));
  }, [otpUri]);

  const handleCopyUri = () => {
    onCopy(otpUri, 'otpauth 链接');
    setCopiedUri(true);
    window.setTimeout(() => setCopiedUri(false), 1500);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0f2744]/30 backdrop-blur-md">
      <div className="w-full max-w-sm rounded-[26px] glass-modal p-6">
        <div className="flex items-center justify-between mb-4">
          <div className="min-w-0">
            <h3 className="text-base font-bold text-[#0f2744] truncate">
              {account.title}
            </h3>
            <p className="text-xs text-[#556e8f]">
              可使用手机验证器 App 扫描同步
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full text-[#5c7699] hover:text-[#0f2744] hover:bg-[#e5f0fc] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex justify-center my-4">
          {qrDataUrl ? (
            <div className="p-3.5 rounded-2xl bg-white border border-[#d6e4f5] shadow-md">
              <img src={qrDataUrl} alt="2FA QR Code" className="w-52 h-52 block" />
            </div>
          ) : (
            <div className="w-56 h-56 rounded-2xl bg-white/70 animate-pulse" />
          )}
        </div>

        <div className="space-y-2.5">
          <div className="rounded-xl bg-white/85 border border-[#cddff4] px-3.5 py-2 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[10px] font-medium text-[#6f88a8]">Base32 密钥</div>
              <div className="text-xs font-mono-code text-[#143052] truncate">
                {showSecret ? account.totpSecret : '••••••••••••••••••••'}
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setShowSecret((v) => !v)}
                className="p-1.5 rounded-lg text-[#5a769c] hover:text-[#0f2744] hover:bg-[#eaf3ff] cursor-pointer"
              >
                {showSecret ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => onCopy(account.totpSecret, 'Base32 密钥')}
                className="p-1.5 rounded-lg text-[#5a769c] hover:text-[#2b62d9] hover:bg-[#eaf3ff] cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={handleCopyUri}
            className="w-full inline-flex items-center justify-center gap-1.5 rounded-full apple-btn-primary text-xs font-semibold py-2.5 cursor-pointer"
          >
            {copiedUri ? (
              <>
                <Check className="w-3.5 h-3.5" />
                已复制 otpauth:// 链接
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                复制 otpauth:// 完整链接
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
