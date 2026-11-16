import {siteConfig} from '../config/site';

interface CirrusLogoProps {
  size?: 'sm' | 'md' | 'lg' | 'xl' | 'full';
  tone?: 'dark' | 'white' | 'auto';
  className?: string;
}

const sizeClasses: Record<NonNullable<CirrusLogoProps['size']>, string> = {
  sm: 'h-6 w-6',
  md: 'h-7 w-7',
  lg: 'h-10 w-10',
  xl: 'h-20 w-20',
  full: 'h-full w-full',
};

/**
 * Preserves Cirrus Client's true monochrome identity (crisp obsidian ink on light
 * backgrounds and pure white on dark surfaces) with tight scaling so small badges remain sharp.
 */
export function CirrusLogo({
  size = 'md',
  tone = 'auto',
  className = '',
}: CirrusLogoProps) {
  const toneClasses =
    tone === 'white'
      ? 'bg-white'
      : tone === 'dark'
        ? 'bg-slate-950'
        : 'bg-slate-950 dark:bg-white';

  return (
    <span
      role="img"
      aria-label="Cirrus Client logo"
      className={`inline-block shrink-0 select-none ${sizeClasses[size]} ${toneClasses} ${className}`}
      style={{
        maskImage: `url(${siteConfig.assets.logoMark})`,
        WebkitMaskImage: `url(${siteConfig.assets.logoMark})`,
        maskRepeat: 'no-repeat',
        WebkitMaskRepeat: 'no-repeat',
        maskPosition: 'center',
        WebkitMaskPosition: 'center',
        maskSize: '122%',
        WebkitMaskSize: '122%',
      }}
    />
  );
}
