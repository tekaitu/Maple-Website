import type {ComponentType, SVGProps} from 'react';
import * as FlagIcons from 'country-flag-icons/react/3x2';
import {getIsoCountry} from '../../shared/countries';

type FlagSvgComponent = ComponentType<SVGProps<SVGSVGElement> & {title?: string}>;

const FLAG_COMPONENTS = FlagIcons as unknown as Record<string, FlagSvgComponent | undefined>;

interface CountryFlagProps {
  code: string | null | undefined;
  className?: string;
  decorative?: boolean;
}

/**
 * Self-hosted SVG flag renderer for ISO 3166-1 alpha-2 country codes.
 * Uses bundled vector assets (zero external network requests, zero cookies)
 * so flags render crisply across all operating systems and browsers.
 */
export function CountryFlag({
  code,
  className = 'h-3 w-[18px]',
  decorative = true,
}: CountryFlagProps) {
  const country = getIsoCountry(code);
  if (!country) return null;

  const FlagComponent = FLAG_COMPONENTS[country.code];
  if (!FlagComponent) return null;

  return (
    <FlagComponent
      aria-hidden={decorative ? true : undefined}
      aria-label={decorative ? undefined : country.name}
      className={`inline-block shrink-0 overflow-hidden rounded-[2px] align-middle ring-1 ring-black/10 dark:ring-white/15 ${className}`}
    />
  );
}
