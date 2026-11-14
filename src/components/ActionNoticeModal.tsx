import {useEffect} from 'react';
import {X, ExternalLink, Terminal} from 'lucide-react';
import {ExternalLinkType, siteConfig} from '../config/site';

interface ActionNoticeModalProps {
  activeLinkType: ExternalLinkType | null;
  onClose: () => void;
}

const MODAL_CONTENT: Record<
  ExternalLinkType,
  {
    title: string;
    subtitle: string;
    description: string;
    envVar: string;
    instructions: string[];
  }
> = {
  windowsDownload: {
    title: 'Windows Release Link Not Configured',
    subtitle: 'GitHub Releases Distribution',
    description:
      'No Windows installer URL has been configured in this environment yet. To prevent broken or placeholder downloads, direct downloads are activated once your official GitHub Release URL is provided.',
    envVar: siteConfig.envVarNames.windowsDownload,
    instructions: [
      'Publish the latest stable Windows installer on GitHub Releases.',
      'Set the release download URL in your environment configuration.',
      'Users clicking Download for Windows will be routed directly to that verified release asset.',
    ],
  },
  githubReleases: {
    title: 'GitHub Releases Link Not Configured',
    subtitle: 'Release Archive',
    description:
      'The GitHub Releases URL is managed through environment configuration and is not currently set in this preview environment.',
    envVar: siteConfig.envVarNames.githubReleases,
    instructions: [
      'Set the URL to your GitHub repository releases page in the environment file.',
      'Redeploy or restart the app to enable direct release archive navigation.',
    ],
  },
  githubRepo: {
    title: 'GitHub Repository Link Not Configured',
    subtitle: 'Source & Issue Tracker',
    description:
      'The GitHub repository URL is managed through environment configuration and is not currently set in this preview environment.',
    envVar: siteConfig.envVarNames.githubRepo,
    instructions: [
      'Configure your public GitHub repository URL in the environment file.',
      'All repository links in the footer and download cards read from this setting.',
    ],
  },
  discord: {
    title: 'Discord Invite Not Configured',
    subtitle: 'Community Server',
    description:
      'The official Cirrus Client Discord invite URL is stored in environment variables and has not been configured in this preview environment.',
    envVar: siteConfig.envVarNames.discord,
    instructions: [
      'Create a permanent invite link for the Cirrus Client Discord server.',
      'Assign it to the environment variable below so all Discord buttons open your invite.',
    ],
  },
};

export function ActionNoticeModal({activeLinkType, onClose}: ActionNoticeModalProps) {
  useEffect(() => {
    if (!activeLinkType) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeLinkType, onClose]);

  if (!activeLinkType) return null;

  const content = MODAL_CONTENT[activeLinkType];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="action-notice-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-lg border border-white/10 bg-[#191B20] p-6 text-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-white/[0.08] pb-4">
          <div>
            <p className="text-xs font-medium text-[#B9DEFF]">{content.subtitle}</p>
            <h3 id="action-notice-title" className="mt-1 text-lg font-semibold text-white">
              {content.title}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-white/10 bg-[#202329] text-[#A0A5B0] transition-colors duration-150 hover:border-white/20 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#246BFD]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-4 text-sm leading-relaxed text-[#A0A5B0]">{content.description}</p>

        <div className="mt-4 rounded-md border border-white/[0.08] bg-[#111214] p-3.5">
          <div className="flex items-center gap-2 text-xs text-[#A0A5B0]">
            <Terminal className="h-3.5 w-3.5 text-[#246BFD]" />
            <span>Environment Variable Key</span>
          </div>
          <code className="mt-1.5 block font-mono text-sm text-[#B9DEFF]">
            {content.envVar}
          </code>
        </div>

        <ul className="mt-4 space-y-2 text-sm text-[#A0A5B0]">
          {content.instructions.map((step, idx) => (
            <li key={idx} className="flex items-start gap-2.5">
              <span className="mt-0.5 font-mono text-xs text-[#246BFD]">0{idx + 1}.</span>
              <span>{step}</span>
            </li>
          ))}
        </ul>

        <div className="mt-6 flex items-center justify-end gap-3 border-t border-white/[0.08] pt-4">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-2 rounded-md bg-[#246BFD] px-4 py-2 text-sm font-medium text-white transition-colors duration-150 hover:bg-[#1455FF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#B9DEFF]"
          >
            <ExternalLink className="h-4 w-4" />
            <span>Understood</span>
          </button>
        </div>
      </div>
    </div>
  );
}
