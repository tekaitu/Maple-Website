import {MapleLogo} from './CirrusLogo';

interface ClientBadgeProps {
  size?: 'sm' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<ClientBadgeProps['size']>, string> = {
  sm: 'h-8 w-8',
  lg: 'h-24 w-24 sm:h-28 sm:w-28',
};

/**
 * Pure transparent Maple Client emblem without extra container boxes.
 */
export function MapleClientMark({size = 'lg', className = ''}: ClientBadgeProps) {
  return (
    <div
      className={`relative inline-flex shrink-0 items-center justify-center ${SIZE_CLASSES[size]} ${className}`}
    >
      <MapleLogo size="full" />
    </div>
  );
}

export const CirrusClientMark = MapleClientMark;

/**
 * Official Lunar Client icon uploaded by the user, framed cleanly at uniform size.
 */
export function LunarClientMark({size = 'lg', className = ''}: ClientBadgeProps) {
  return (
    <div
      className={`relative inline-flex shrink-0 items-center justify-center overflow-hidden ${SIZE_CLASSES[size]} ${className}`}
    >
      <img
        src="/assets/aistudio/image_8a56ae98.png"
        alt="Lunar Client logo"
        className="h-full w-full scale-[1.12] object-contain select-none"
        draggable={false}
      />
    </div>
  );
}

/**
 * Feather / Dawn Client emblem rendered cleanly from transparent PNG WITHOUT any dark box background.
 */
export function FeatherClientMark({size = 'lg', className = ''}: ClientBadgeProps) {
  return (
    <span
      role="img"
      aria-label="Feather Client logo"
      className={`inline-block shrink-0 select-none bg-slate-950 dark:bg-white ${SIZE_CLASSES[size]} ${className}`}
      style={{
        maskImage: 'url(/assets/clients/feather-transparent.png)',
        WebkitMaskImage: 'url(/assets/clients/feather-transparent.png)',
        maskRepeat: 'no-repeat',
        WebkitMaskRepeat: 'no-repeat',
        maskPosition: 'center',
        WebkitMaskPosition: 'center',
        maskSize: 'contain',
        WebkitMaskSize: 'contain',
      }}
    />
  );
}

/**
 * Orange blocky 'O' client icon uploaded by the user (OptiFine), rendered cleanly without a dark box.
 */
export function OptiFineClientMark({size = 'lg', className = ''}: ClientBadgeProps) {
  return (
    <div
      className={`relative inline-flex shrink-0 items-center justify-center ${SIZE_CLASSES[size]} ${className}`}
    >
      <img
        src="/assets/aistudio/image_9c1e226f.png"
        alt="OptiFine logo"
        className="h-full w-full object-contain select-none"
        draggable={false}
      />
    </div>
  );
}
