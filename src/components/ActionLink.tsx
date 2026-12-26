import {ReactNode} from 'react';
import {ExternalLinkType, siteConfig} from '../config/site';

interface ActionLinkProps {
  linkType: ExternalLinkType;
  onMissingLink: (type: ExternalLinkType) => void;
  className?: string;
  title?: string;
  'aria-label'?: string;
  onPointerEnter?: () => void;
  onPointerLeave?: () => void;
  onFocus?: () => void;
  onBlur?: () => void;
  onClick?: () => void;
  children: ReactNode;
}

export function ActionLink({
  linkType,
  onMissingLink,
  className = '',
  title,
  'aria-label': ariaLabel,
  onPointerEnter,
  onPointerLeave,
  onFocus,
  onBlur,
  onClick,
  children,
}: ActionLinkProps) {
  const url = siteConfig.links[linkType];

  if (url) {
    return (
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        title={title}
        aria-label={ariaLabel}
        onPointerEnter={onPointerEnter}
        onPointerLeave={onPointerLeave}
        onFocus={onFocus}
        onBlur={onBlur}
        onClick={onClick}
        className={className}
      >
        {children}
      </a>
    );
  }

  return (
    <button
      type="button"
      onClick={() => {
        onClick?.();
        onMissingLink(linkType);
      }}
      title={title}
      aria-label={ariaLabel}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
      onFocus={onFocus}
      onBlur={onBlur}
      className={className}
    >
      {children}
    </button>
  );
}
