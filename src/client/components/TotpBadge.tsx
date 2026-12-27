import { useEffect, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { generateTotp, type TotpResult } from '../../shared/totp';
import type { TotpAlgorithm } from '../../shared/types';

interface TotpBadgeProps {
  secret: string;
  digits: 6 | 8;
  period: number;
  algorithm: TotpAlgorithm;
  nowMs: number;
  onCopy: (code: string) => void;
  compact?: boolean;
}

export function TotpBadge({
  secret,
  digits,
  period,
  algorithm,
  nowMs,
  onCopy,
  compact = false,
}: TotpBadgeProps) {
  const [totp, setTotp] = useState<TotpResult | null>(null);
  const [nextCode, setNextCode] = useState<string>('');
  const [copied, setCopied] = useState(false);

  const stepIndex = Math.floor(Math.floor(nowMs / 1000) / period);
  const epochSec = Math.floor(nowMs / 1000);
  const remaining = period - (epochSec % period);
  const progress = remaining / period;
  const isExpiring = remaining <= 5;

  useEffect(() => {
    let active = true;
    generateTotp(secret, {
      digits,
      period,
      algorithm,
      timestampMs: stepIndex * period * 1000,
    })
      .then((res) => {
        if (active) setTotp(res);
      })
      .catch(() => {
        if (active) setTotp(null);
      });

    generateTotp(secret, {
      digits,
      period,
      algorithm,
      timestampMs: (stepIndex + 1) * period * 1000,
    })
      .then((res) => {
        if (active) setNextCode(res.formattedCode);
      })
      .catch(() => {
        if (active) setNextCode('');
      });

    return () => {
      active = false;
    };
  }, [secret, digits, period, algorithm, stepIndex]);

  const handleCopy = () => {
    if (!totp) return;
    onCopy(totp.code);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };

  const radius = compact ? 10 : 12;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - progress);

  return (
    <button
      type="button"
      onClick={handleCopy}
      title="点击一键复制 2FA 动态验证码"
      className={`group flex items-center justify-between gap-3 rounded-2xl border transition cursor-pointer text-left w-full ${
        compact ? 'px-3 py-1.5' : 'px-3.5 py-2.5'
      } ${
        copied
          ? 'bg-emerald-50/90 border-emerald-300/80 shadow-xs'
          : isExpiring
            ? 'bg-amber-50/90 border-amber-300/80 hover:border-amber-400'
            : 'bg-[#ebf3ff]/85 border-[#c3dafb] hover:border-[#4f82ff]/70 hover:bg-[#e3efff]'
      }`}
    >
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <span
            className={`font-mono-code font-bold tracking-wider ${
              compact ? 'text-base' : 'text-[21px]'
            } ${
              copied
                ? 'text-emerald-600'
                : isExpiring
                  ? 'text-amber-600'
                  : 'text-[#2b62d9]'
            }`}
          >
            {totp ? totp.formattedCode : '--- ---'}
          </span>
          {copied ? (
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600">
              <Check className="w-3.5 h-3.5" />
              已复制
            </span>
          ) : (
            <Copy className="w-3.5 h-3.5 text-[#7a95ba] opacity-0 group-hover:opacity-100 transition" />
          )}
        </div>
        {!compact && isExpiring && nextCode && (
          <div className="text-[11px] text-amber-700/85 font-mono-code mt-0.5">
            下个码: {nextCode}
          </div>
        )}
      </div>

      <div className="relative flex items-center justify-center shrink-0">
        <svg
          width={compact ? 26 : 32}
          height={compact ? 26 : 32}
          className="-rotate-90"
        >
          <circle
            cx={compact ? 13 : 16}
            cy={compact ? 13 : 16}
            r={radius}
            fill="none"
            stroke="rgba(79,130,255,0.16)"
            strokeWidth={2.5}
          />
          <circle
            cx={compact ? 13 : 16}
            cy={compact ? 13 : 16}
            r={radius}
            fill="none"
            stroke={isExpiring ? '#d97706' : '#4f82ff'}
            strokeWidth={2.5}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            className="transition-[stroke-dashoffset] duration-300 ease-linear"
          />
        </svg>
        <span
          className={`absolute font-mono-code font-bold ${
            compact ? 'text-[9px]' : 'text-[10px]'
          } ${isExpiring ? 'text-amber-700' : 'text-[#284b7a]'}`}
        >
          {remaining}
        </span>
      </div>
    </button>
  );
}
