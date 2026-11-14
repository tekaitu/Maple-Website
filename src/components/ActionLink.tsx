import {ReactNode} from 'react';
import {ExternalLinkType, siteConfig} from '../config/site';

interface ActionLinkProps {
  linkType: ExternalLinkType;
  onMissingLink: (type: ExternalLinkType) => void;
  className?: string;
  children: ReactNode;
}

export function ActionLink({
  linkType,
  onMissingLink,
  className = '',
  children,
}: ActionLinkProps) {
  const url = siteConfig.links[linkType];

  if (url) {
    return (
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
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
      className={className}
    >
      {children}
    </button>
  );
}
