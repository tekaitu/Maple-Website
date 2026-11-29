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
  className?: string;
  sizeClassName?: string;
  invertRegular?: boolean;
}

/**
 * Renders the account emblem beside a player's IGN or Sign-in button:
 * shows the regular Maple icon by default and replaces it with the Maple+ icon when subscribed.
 */
export function MapleAccountIcon({
  isMaplePlus = false,
  className = '',
  sizeClassName = 'h-5 w-5',
  invertRegular = false,
}: MapleAccountIconProps) {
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
