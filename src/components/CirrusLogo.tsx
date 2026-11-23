import {siteConfig} from '../config/site';

interface MapleLogoProps {
  size?: 'sm' | 'md' | 'lg' | 'xl' | 'full';
  tone?: 'dark' | 'white' | 'auto';
  className?: string;
}

const sizeClasses: Record<NonNullable<MapleLogoProps['size']>, string> = {
  sm: 'h-6 w-6',
  md: 'h-7 w-7',
  lg: 'h-10 w-10',
  xl: 'h-20 w-20',
  full: 'h-full w-full',
};

/**
 * Renders Maple Client's signature #E25303 maple leaf emblem cleanly across light and dark themes.
 */
export function MapleLogo({size = 'md', className = ''}: MapleLogoProps) {
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden select-none ${sizeClasses[size]} ${className}`}
    >
      <img
        src={siteConfig.assets.logoMark}
        alt="Maple Client logo"
        className="h-full w-full scale-[1.52] object-contain select-none"
        draggable={false}
      />
    </span>
  );
}

export const CirrusLogo = MapleLogo;

