import {useState} from 'react';
import {siteConfig} from '../config/site';

interface MaplePlusBadgeProps {
  className?: string;
  sizeClassName?: string;
}

export function MaplePlusBadge({
  className = '',
  sizeClassName = 'h-6 w-6',
}: MaplePlusBadgeProps) {
  const [useFallback, setUseFallback] = useState(false);

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden bg-transparent select-none ${sizeClassName} ${className}`}
    >
      <img
        src={useFallback ? siteConfig.assets.logoMark : siteConfig.assets.maplePlusIcon}
        alt="Maple+"
        title="Maple+ Subscriber"
        onError={() => {
          if (!useFallback) setUseFallback(true);
        }}
        className="block h-full w-full -translate-x-[1.5%] translate-y-[1.8%] scale-[1.65] bg-transparent object-contain object-center brightness-125 contrast-115 saturate-150 select-none dark:brightness-150 dark:contrast-110 dark:saturate-150"
        draggable={false}
      />
    </span>
  );
}

interface MapleAccountIconProps {
  isMaplePlus?: boolean;
  iconColorHex?: string | null;
  roleTitle?: string | null;
  className?: string;
  sizeClassName?: string;
  invertRegular?: boolean;
}

/**
 * Permanent Maple Leaf identity emblem rendered beside/before a verified player's IGN.
 * Tinted with the player's highest-priority Primary Role color when present.
 */
export function MapleAccountIcon({
  isMaplePlus = false,
  iconColorHex,
  roleTitle,
  className = '',
  sizeClassName = 'h-5 w-5',
  invertRegular = false,
}: MapleAccountIconProps) {
  const normalizedHex =
    iconColorHex && /^#[0-9a-fA-F]{6}$/.test(iconColorHex.trim())
      ? iconColorHex.trim()
      : null;

  if (normalizedHex) {
    const label = roleTitle ? `${roleTitle}${isMaplePlus ? ' · +Maple' : ''}` : 'Maple Identity';
    return (
      <span
        className={`inline-flex shrink-0 items-center justify-center bg-transparent select-none ${sizeClassName} ${className}`}
        title={label}
        aria-label={label}
      >
        <svg
          viewBox="0 0 24 24"
          className="h-full w-full"
          fill={normalizedHex}
          aria-hidden="true"
        >
          <path d="M12 1.8L10.3 6.1L7.1 5L8.2 8.9L4 8.2L5.9 11.4L2.4 13.1L6.7 15.2L6.2 17.7L11.2 16.9V22.2H12.8V16.9L17.8 17.7L17.3 15.2L21.6 13.1L18.1 11.4L20 8.2L15.8 8.9L16.9 5L13.7 6.1L12 1.8Z" />
        </svg>
      </span>
    );
  }

  if (isMaplePlus) {
    return <MaplePlusBadge className={className} sizeClassName={sizeClassName} />;
  }

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden bg-transparent select-none ${sizeClassName} ${className}`}
    >
      <img
        src={siteConfig.assets.logoMark}
        alt="Maple"
        title="Maple Account"
        className={`h-full w-full scale-[1.48] bg-transparent object-contain select-none ${
          invertRegular ? 'brightness-0 invert dark:brightness-100 dark:invert-0' : ''
        }`}
        draggable={false}
      />
    </span>
  );
}

/**
 * Strictly cosmetic +Maple subscriber tag rendered alongside a player name when active.
 */
export function MaplePlusGoldTag({
  className = '',
}: {
  className?: string;
}) {
  return (
    <span
      title="Maple+ Cosmetic Indicator"
      className={`inline-flex items-center rounded-md border border-[#EAB308]/45 bg-[#EAB308]/15 px-1.5 py-0.5 font-mono text-[10px] font-extrabold tracking-tight text-[#B45309] dark:text-[#FACC15] ${className}`}
    >
      +Maple
    </span>
  );
}
