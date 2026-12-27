import type { ReactNode } from 'react';
import {
  si1password,
  siAlibabacloud,
  siAlipay,
  siAnthropic,
  siApple,
  siBilibili,
  siBinance,
  siBitwarden,
  siClaude,
  siCloudflare,
  siCoinbase,
  siCursor,
  siDeepseek,
  siDigitalocean,
  siDiscord,
  siDropbox,
  siFacebook,
  siFigma,
  siGithub,
  siGmail,
  siHuawei,
  siInstagram,
  siNetflix,
  siNotion,
  siOkx,
  siPaypal,
  siProton,
  siQq,
  siReddit,
  siSpotify,
  siSteam,
  siStripe,
  siTelegram,
  siTiktok,
  siVercel,
  siVultr,
  siWechat,
  siX,
  siYoutube,
  siZoom,
  type SimpleIcon,
} from 'simple-icons';

interface PlatformBrand {
  id: string;
  label: string;
  bg: string;
  fg?: string;
  keywords: RegExp;
  renderIcon: () => ReactNode;
}

const OPENAI_OFFICIAL_PATH =
  'M22.2819 9.8211a5.9847 5.9847 0 0 0-.5157-4.9108 6.0462 6.0462 0 0 0-6.5098-2.9A6.0651 6.0651 0 0 0 4.9807 4.1818a5.9847 5.9847 0 0 0-3.9977 2.9 6.0462 6.0462 0 0 0 .7427 7.0966 5.98 5.98 0 0 0 .511 4.9107 6.051 6.051 0 0 0 6.5146 2.9001A5.9847 5.9847 0 0 0 13.2599 24a6.0557 6.0557 0 0 0 5.7718-4.2058 5.9894 5.9894 0 0 0 3.9977-2.9001 6.0557 6.0557 0 0 0-.7475-7.0729zm-9.022 12.6081a4.4755 4.4755 0 0 1-2.8764-1.0408l.1419-.0804 4.7783-2.7582a.7948.7948 0 0 0 .3927-.6813v-6.7369l2.02 1.1686a.071.071 0 0 1 .038.052v5.5826a4.504 4.504 0 0 1-4.4945 4.4944zm-9.6607-4.1254a4.4708 4.4708 0 0 1-.5346-3.0137l.142.0852 4.783 2.7582a.7712.7712 0 0 0 .7806 0l5.8428-3.3685v2.3324a.0804.0804 0 0 1-.0332.0615L9.74 19.9502a4.4992 4.4992 0 0 1-6.1408-1.6464zM2.3408 7.8956a4.485 4.485 0 0 1 2.3655-1.9728V11.6a.7664.7664 0 0 0 .3879.6765l5.8144 3.3543-2.0201 1.1685a.0757.0757 0 0 1-.071 0l-4.8303-2.7865A4.504 4.504 0 0 1 2.3408 7.872zm16.5963 3.8558L13.1038 8.364 15.1192 7.2a.0757.0757 0 0 1 .071 0l4.8303 2.7913a4.4944 4.4944 0 0 1-.6765 8.1042v-5.6772a.79.79 0 0 0-.407-.667zm2.0107-3.0231l-.142-.0852-4.7735-2.7818a.7759.7759 0 0 0-.7854 0L9.409 9.2297V6.8974a.0662.0662 0 0 1 .0284-.0615l4.8303-2.7866a4.4992 4.4992 0 0 1 6.6802 4.66zM8.3065 12.863l-2.02-1.1638a.0804.0804 0 0 1-.038-.0567V6.0742a4.4992 4.4992 0 0 1 7.3757-3.4537l-.142.0805L8.704 5.459a.7948.7948 0 0 0-.3927.6813zm1.0976-2.3654l2.602-1.4998 2.6069 1.4998v2.9994l-2.5974 1.4997-2.6067-1.4997Z';

function fromSimpleIcon(
  icon: SimpleIcon,
  keywords: RegExp,
  options?: { id?: string; label?: string; bg?: string; fg?: string; sizeClass?: string }
): PlatformBrand {
  return {
    id: options?.id ?? icon.slug,
    label: options?.label ?? icon.title,
    bg: options?.bg ?? `#${icon.hex}`,
    fg: options?.fg ?? '#ffffff',
    keywords,
    renderIcon: () => (
      <svg viewBox="0 0 24 24" className={`${options?.sizeClass ?? 'w-5 h-5'} fill-current`}>
        <path d={icon.path} />
      </svg>
    ),
  };
}

const BRANDS: PlatformBrand[] = [
  {
    id: 'chatgpt',
    label: 'ChatGPT',
    bg: '#0d0d0d',
    fg: '#ffffff',
    keywords: /\bchatgpt\b|chatgpt\.com|\bgpt\b/i,
    renderIcon: () => (
      <svg viewBox="0 0 24 24" className="w-5 h-5 fill-current">
        <path d={OPENAI_OFFICIAL_PATH} />
      </svg>
    ),
  },
  {
    id: 'openai',
    label: 'OpenAI',
    bg: '#10a37f',
    fg: '#ffffff',
    keywords: /\bopenai\b|openai\.com/i,
    renderIcon: () => (
      <svg viewBox="0 0 24 24" className="w-5 h-5 fill-current">
        <path d={OPENAI_OFFICIAL_PATH} />
      </svg>
    ),
  },
  fromSimpleIcon(siClaude, /\bclaude\b|claude\.ai/i, {
    label: 'Claude',
    bg: '#d97757',
  }),
  fromSimpleIcon(siAnthropic, /\banthropic\b/i, {
    label: 'Anthropic',
    bg: '#191919',
  }),
  fromSimpleIcon(siGithub, /\bgithub\b|github\.com/i, {
    bg: '#181717',
  }),
  fromSimpleIcon(siCloudflare, /\bcloudflare\b|dash\.cloudflare|\bcf\b/i, {
    bg: '#f38020',
  }),
  fromSimpleIcon(siApple, /\bapple\b|\bicloud\b|icloud\.com|苹果/i, {
    label: 'Apple / iCloud',
    bg: '#1d1d1f',
  }),
  fromSimpleIcon(siGmail, /\bgmail\b|mail\.google/i, {
    bg: '#ffffff',
    fg: '#ea4335',
  }),
  {
    id: 'google',
    label: 'Google',
    bg: '#ffffff',
    fg: '#1f2937',
    keywords: /\bgoogle\b|google\.com|\bgcp\b|谷歌/i,
    renderIcon: () => (
      <svg viewBox="0 0 24 24" className="w-5 h-5">
        <path fill="#4285F4" d="M21.8 12.23c0-.72-.06-1.41-.18-2.07H12v3.92h5.5a4.7 4.7 0 0 1-2.04 3.08v2.56h3.3c1.93-1.78 3.04-4.4 3.04-7.49z" />
        <path fill="#34A853" d="M12 22c2.76 0 5.07-.91 6.76-2.48l-3.3-2.56c-.91.61-2.08.97-3.46.97-2.66 0-4.91-1.8-5.71-4.21H2.88v2.64A10 10 0 0 0 12 22z" />
        <path fill="#FBBC05" d="M6.29 13.72a6 6 0 0 1 0-3.44V7.64H2.88a10 10 0 0 0 0 8.72l3.41-2.64z" />
        <path fill="#EA4335" d="M12 6.07c1.5 0 2.85.52 3.91 1.53l2.93-2.93C17.06 3 14.76 2 12 2a10 10 0 0 0-9.12 5.64l3.41 2.64C7.09 7.87 9.34 6.07 12 6.07z" />
      </svg>
    ),
  },
  fromSimpleIcon(siYoutube, /\byoutube\b|youtu\.be|油管/i, {
    bg: '#ff0000',
  }),
  fromSimpleIcon(siX, /\btwitter\b|x\.com|\bgrok\b|\bxai\b|推特|(?:^|\s)x(?:\s|$)/i, {
    label: 'X / Twitter',
    bg: '#0f1419',
    sizeClass: 'w-4 h-4',
  }),
  {
    id: 'microsoft',
    label: 'Microsoft / Outlook',
    bg: '#ffffff',
    fg: '#0f2744',
    keywords: /\bmicrosoft\b|\boutlook\b|\bhotmail\b|\bazure\b|\boffice\b|live\.com|微软/i,
    renderIcon: () => (
      <svg viewBox="0 0 24 24" className="w-5 h-5">
        <rect x="3" y="3" width="8.5" height="8.5" fill="#F25022" />
        <rect x="12.5" y="3" width="8.5" height="8.5" fill="#7FBA00" />
        <rect x="3" y="12.5" width="8.5" height="8.5" fill="#00A4EF" />
        <rect x="12.5" y="12.5" width="8.5" height="8.5" fill="#FFB900" />
      </svg>
    ),
  },
  fromSimpleIcon(siTelegram, /\btelegram\b|\btg\b|t\.me|电报/i, {
    bg: '#26a5e4',
  }),
  fromSimpleIcon(siDiscord, /\bdiscord\b|discord\.gg/i, {
    bg: '#5865f2',
  }),
  fromSimpleIcon(siDeepseek, /\bdeepseek\b/i, {
    bg: '#4d6bfe',
  }),
  fromSimpleIcon(siCursor, /\bcursor\b/i, {
    bg: '#18181b',
  }),
  fromSimpleIcon(siBinance, /\bbinance\b|币安/i, {
    bg: '#f0b90b',
    fg: '#181a20',
  }),
  fromSimpleIcon(siOkx, /\bokx\b|\bokex\b|欧易/i, {
    bg: '#111111',
  }),
  fromSimpleIcon(siCoinbase, /\bcoinbase\b/i, {
    bg: '#0052ff',
  }),
  fromSimpleIcon(siSteam, /\bsteam\b|steampowered/i, {
    bg: '#171a21',
  }),
  fromSimpleIcon(siTiktok, /\btiktok\b|\bdouyin\b|抖音/i, {
    label: 'TikTok / 抖音',
    bg: '#111111',
  }),
  fromSimpleIcon(siInstagram, /\binstagram\b|\bins\b/i, {
    bg: 'linear-gradient(135deg, #f58529, #dd2a7b 50%, #515bd4)',
  }),
  fromSimpleIcon(siFacebook, /\bfacebook\b|\bfb\b|\bmeta\b|脸书/i, {
    bg: '#1877f2',
  }),
  fromSimpleIcon(siReddit, /\breddit\b/i, {
    bg: '#ff4500',
  }),
  fromSimpleIcon(siPaypal, /\bpaypal\b|贝宝/i, {
    bg: '#003087',
  }),
  fromSimpleIcon(siStripe, /\bstripe\b/i, {
    bg: '#635bff',
  }),
  fromSimpleIcon(siVercel, /\bvercel\b/i, {
    bg: '#000000',
    sizeClass: 'w-4 h-4',
  }),
  fromSimpleIcon(siDigitalocean, /\bdigitalocean\b/i, {
    bg: '#0080ff',
  }),
  fromSimpleIcon(siVultr, /\bvultr\b/i, {
    bg: '#007bfc',
  }),
  fromSimpleIcon(siNotion, /\bnotion\b/i, {
    bg: '#191919',
  }),
  fromSimpleIcon(siFigma, /\bfigma\b/i, {
    bg: '#1e1e1e',
  }),
  fromSimpleIcon(siProton, /\bproton\b|proton\.me|protonmail/i, {
    bg: '#6d4aff',
  }),
  fromSimpleIcon(siBitwarden, /\bbitwarden\b/i, {
    bg: '#175ddc',
  }),
  fromSimpleIcon(si1password, /\b1password\b/i, {
    bg: '#1a8cff',
  }),
  fromSimpleIcon(siDropbox, /\bdropbox\b/i, {
    bg: '#0061ff',
  }),
  fromSimpleIcon(siZoom, /\bzoom\b/i, {
    bg: '#0b5cff',
  }),
  fromSimpleIcon(siNetflix, /\bnetflix\b|奈飞/i, {
    bg: '#e50914',
  }),
  fromSimpleIcon(siSpotify, /\bspotify\b/i, {
    bg: '#1db954',
  }),
  fromSimpleIcon(siAlibabacloud, /\baliyun\b|\balibaba\b|阿里云|淘宝|taobao/i, {
    label: '阿里云',
    bg: '#ff6a00',
  }),
  fromSimpleIcon(siHuawei, /\bhuawei\b|华为/i, {
    label: '华为云',
    bg: '#cf0a2c',
  }),
  fromSimpleIcon(siQq, /\btencent\b|qq\.com|腾讯云|腾讯|\bqq\b/i, {
    label: '腾讯 / QQ',
    bg: '#12b7f5',
  }),
  fromSimpleIcon(siWechat, /\bwechat\b|\bweixin\b|微信/i, {
    label: '微信',
    bg: '#07c160',
  }),
  fromSimpleIcon(siAlipay, /\balipay\b|支付宝/i, {
    label: '支付宝',
    bg: '#1677ff',
  }),
  fromSimpleIcon(siBilibili, /\bbilibili\b|b站|哔哩/i, {
    label: 'Bilibili',
    bg: '#fb7299',
  }),
  {
    id: 'aws',
    label: 'AWS / Amazon',
    bg: '#232f3e',
    keywords: /\baws\b|\bamazon\b|亚马逊/i,
    renderIcon: () => (
      <svg viewBox="0 0 24 24" className="w-5 h-5">
        <text x="12" y="13" textAnchor="middle" fill="#ffffff" fontSize="7.5" fontWeight="800" fontFamily="sans-serif">AWS</text>
        <path d="M5 16.5c4 2.4 10 2.4 14 0" fill="none" stroke="#ff9900" strokeWidth="2" strokeLinecap="round" />
        <path d="M17.5 15.6l2 .7-.8 2" fill="none" stroke="#ff9900" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
  },
];

function matchInText(text: string): PlatformBrand | null {
  if (!text) return null;
  for (const brand of BRANDS) {
    if (brand.keywords.test(text)) {
      return brand;
    }
  }
  return null;
}

export function matchPlatformBrand(hints: {
  title?: string;
  issuer?: string;
  url?: string;
}): PlatformBrand | null {
  // Strictly match by platform identity only (never by login email domain)
  if (hints.issuer && !hints.issuer.includes('@')) {
    const byIssuer = matchInText(hints.issuer);
    if (byIssuer) return byIssuer;
  }

  if (hints.url) {
    const byUrl = matchInText(hints.url);
    if (byUrl) return byUrl;
  }

  if (hints.title) {
    const titleWithoutEmail = hints.title.replace(/[^\s()]+@[^\s()]+/g, ' ').trim();
    const byCleanTitle = matchInText(titleWithoutEmail);
    if (byCleanTitle) return byCleanTitle;
  }

  return null;
}

export const POPULAR_PLATFORMS = [
  'ChatGPT',
  'OpenAI',
  'Claude',
  'GitHub',
  'Cloudflare',
  'Google',
  'Gmail',
  'Apple',
  'Microsoft',
  'X',
  'Telegram',
  'Discord',
  'DeepSeek',
  'Cursor',
  'AWS',
  'Vercel',
  'DigitalOcean',
  'Vultr',
  'Steam',
  'Binance',
  'OKX',
  'Coinbase',
  'PayPal',
  'Stripe',
  'TikTok',
  'YouTube',
  'Netflix',
  'Spotify',
  'Proton',
  '阿里云',
  '腾讯云',
  '华为云',
  'Bilibili',
] as const;

interface PlatformLogoProps {
  title: string;
  issuer?: string;
  url?: string;
  iconColor?: string;
  size?: 'sm' | 'md';
}

export function PlatformLogo({
  title,
  issuer,
  url,
  iconColor,
  size = 'md',
}: PlatformLogoProps) {
  const brand = matchPlatformBrand({ title, issuer, url });
  const monogram = (issuer || title || '?').slice(0, 2).toUpperCase();
  const dimClass =
    size === 'sm' ? 'w-9 h-9 rounded-xl text-xs' : 'w-10 h-10 rounded-[14px] text-sm';

  if (brand) {
    const isGradient = brand.bg.startsWith('linear-gradient');
    const isLightBg = brand.bg.toLowerCase() === '#ffffff';
    return (
      <div
        title={brand.label}
        className={`${dimClass} flex items-center justify-center shrink-0 shadow-sm ${
          isLightBg ? 'border border-[#d5e3f3]' : ''
        }`}
        style={{
          background: isGradient ? brand.bg : undefined,
          backgroundColor: isGradient ? undefined : brand.bg,
          color: brand.fg ?? '#ffffff',
        }}
      >
        {brand.renderIcon()}
      </div>
    );
  }

  return (
    <div
      className={`${dimClass} flex items-center justify-center font-bold text-white shrink-0 shadow-sm`}
      style={{ backgroundColor: iconColor || '#4f82ff' }}
    >
      {monogram}
    </div>
  );
}
