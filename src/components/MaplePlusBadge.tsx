import {siteConfig} from '../config/site';

interface MaplePlusBadgeProps {
  className?: string;
  sizeClassName?: string;
}

export function MaplePlusBadge({
  className = '',
  sizeClassName = 'h-6 w-6',
}: MaplePlusBadgeProps) {
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden select-none ${sizeClassName} ${className}`}
    >
      <img
        src={siteConfig.assets.maplePlusIcon}
        alt="Maple+"
        title="Maple+ Subscriber"
        className="block h-full w-full -translate-x-[1.5%] translate-y-[1.8%] scale-[1.65] object-contain object-center brightness-125 contrast-115 saturate-150 drop-shadow-[0_1px_2px_rgba(120,53,15,0.45)] select-none dark:brightness-150 dark:contrast-110 dark:saturate-150 dark:drop-shadow-[0_0_6px_rgba(251,191,36,0.8)]"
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
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden select-none ${sizeClassName} ${className}`}
    >
      <img
        src={siteConfig.assets.logoMark}
        alt="Maple"
        title="Maple Account"
        className={`h-full w-full scale-[1.48] object-contain select-none ${
          invertRegular ? 'brightness-0 invert dark:brightness-100 dark:invert-0' : ''
        }`}
        draggable={false}
      />
    </span>
  );
}
