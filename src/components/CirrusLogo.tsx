import {useState} from 'react';
import {siteConfig} from '../config/site';

interface CirrusLogoProps {
  className?: string;
  size?: 'sm' | 'md' | 'lg';
}

const sizeClasses = {
  sm: 'h-7 w-7',
  md: 'h-8 w-8',
  lg: 'h-11 w-11',
} as const;

export function CirrusLogo({className = '', size = 'md'}: CirrusLogoProps) {
  const [imageError, setImageError] = useState(false);

  if (imageError) {
    return (
      <svg
        viewBox="0 0 36 36"
        fill="none"
        aria-hidden="true"
        className={`${sizeClasses[size]} shrink-0 ${className}`}
      >
        <path
          d="M11 24.5C7.4 24.5 4.5 21.6 4.5 18C4.5 14.7 6.9 12 10.1 11.6C11.4 8.3 14.6 6 18.4 6C23.1 6 26.9 9.5 27.3 14.1C29.7 14.8 31.5 17 31.5 19.6C31.5 22.4 29.3 24.6 26.5 24.6H11V24.5Z"
          stroke="#FFFFFF"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M28 7L28.8 9.2L31 10L28.8 10.8L28 13L27.2 10.8L25 10L27.2 9.2L28 7Z"
          fill="#B9DEFF"
        />
      </svg>
    );
  }

  return (
    <img
      src={siteConfig.assets.logoMark}
      alt="Cirrus Client logo"
      referrerPolicy="no-referrer"
      onError={() => setImageError(true)}
      className={`${sizeClasses[size]} shrink-0 object-contain select-none ${className}`}
    />
  );
}
