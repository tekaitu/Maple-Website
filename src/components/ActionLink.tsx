import {ReactNode} from 'react';
import {ExternalLinkType, siteConfig} from '../config/site';

interface ActionLinkProps {
  linkType: ExternalLinkType;
  onMissingLink: (type: ExternalLinkType) => void;
  className?: string;
  title?: string;
  'aria-label'?: string;
  children: ReactNode;
}

export function ActionLink({
  linkType,
  onMissingLink,
  className = '',
  title,
  'aria-label': ariaLabel,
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
        className={className}
      >
        {children}
      </a>
    );
  }

  return (
    <button
      type="button"
      onClick={() => onMissingLink(linkType)}
      title={title}
      aria-label={ariaLabel}
      className={className}
    >
      {children}
    </button>
  );
}
