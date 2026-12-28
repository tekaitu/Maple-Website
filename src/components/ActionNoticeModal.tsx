import {useEffect} from 'react';
import {X, ExternalLink, Terminal} from 'lucide-react';
import {ExternalLinkType, siteConfig} from '../config/site';
import {announceOverlayOpen} from '../lib/overlayCoordination';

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
      'The official Maple Client Discord invite URL is stored in environment variables and has not been configured in this preview environment.',
    envVar: siteConfig.envVarNames.discord,
    instructions: [
      'Create a permanent invite link for the Maple Client Discord server.',
      'Assign it to the environment variable below so all Discord buttons open your invite.',
    ],
  },
};

export function ActionNoticeModal({activeLinkType, onClose}: ActionNoticeModalProps) {
  useEffect(() => {
    if (!activeLinkType) return;
    announceOverlayOpen('modal');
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
      className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="action-notice-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-slate-900/12 bg-white p-6 text-slate-900 shadow-2xl dark:border-white/[0.15] dark:bg-[#0D0D0F] dark:text-white"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-900/10 pb-4 dark:border-white/10">
          <div>
            <p className="text-xs font-semibold text-[#E25303] dark:text-[#FF9E66]">
              {content.subtitle}
            </p>
            <h3 id="action-notice-title" className="mt-1 text-lg font-bold text-slate-950 dark:text-white">
              {content.title}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-900/10 bg-slate-100 text-slate-500 transition-colors duration-150 hover:bg-slate-200 dark:hover:bg-[#2A2A31] hover:text-slate-900 dark:border-white/15 dark:bg-[#202024] dark:text-[#D2CCC6] dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-4 text-sm leading-relaxed text-slate-600 dark:text-[#A5A09B]">
          {content.description}
        </p>

        <div className="mt-4 rounded-xl border border-slate-900/10 bg-slate-50 p-3.5 dark:border-white/10 dark:bg-[#141416]">
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-[#A5A09B]">
            <Terminal className="h-3.5 w-3.5 text-[#E25303] dark:text-[#FF9E66]" />
            <span>Environment Variable Key</span>
          </div>
          <code className="mt-1.5 block font-mono text-sm text-[#E25303] dark:text-[#FF9E66]">
            {content.envVar}
          </code>
        </div>

        <ul className="mt-4 space-y-2 text-sm text-slate-600 dark:text-[#A5A09B]">
          {content.instructions.map((step, idx) => (
            <li key={idx} className="flex items-start gap-2.5">
              <span className="mt-0.5 font-mono text-xs text-[#E25303] dark:text-[#FF9E66]">0{idx + 1}.</span>
              <span>{step}</span>
            </li>
          ))}
        </ul>

        <div className="mt-6 flex items-center justify-end gap-3 border-t border-slate-900/10 pt-4 dark:border-white/10">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-2 rounded-lg bg-[#E25303] px-4 py-2 text-sm font-semibold text-white transition-colors duration-150 hover:bg-[#C74602] dark:bg-white dark:text-black dark:hover:bg-[#FFE6D8]"
          >
            <ExternalLink className="h-4 w-4" />
            <span>Understood</span>
          </button>
        </div>
      </div>
    </div>
  );
}
