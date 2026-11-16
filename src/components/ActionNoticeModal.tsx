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
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="action-notice-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-slate-900/10 bg-white p-6 text-slate-900 shadow-2xl dark:border-white/10 dark:bg-[#161A24] dark:text-white"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-900/[0.08] pb-4 dark:border-white/[0.08]">
          <div>
            <p className="text-xs font-semibold text-[#246BFD] dark:text-[#689BFF]">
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
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-900/10 bg-slate-100 text-slate-600 transition-colors duration-150 hover:bg-slate-200 hover:text-slate-900 dark:border-white/10 dark:bg-[#1E2331] dark:text-[#A0A5B0] dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-4 text-sm leading-relaxed text-slate-600 dark:text-[#A0A5B0]">
          {content.description}
        </p>

        <div className="mt-4 rounded-xl border border-slate-900/[0.08] bg-slate-100/80 p-3.5 dark:border-white/[0.08] dark:bg-[#10131C]">
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-[#A0A5B0]">
            <Terminal className="h-3.5 w-3.5 text-[#246BFD]" />
            <span>Environment Variable Key</span>
          </div>
          <code className="mt-1.5 block font-mono text-sm text-[#246BFD] dark:text-[#689BFF]">
            {content.envVar}
          </code>
        </div>

        <ul className="mt-4 space-y-2 text-sm text-slate-600 dark:text-[#A0A5B0]">
          {content.instructions.map((step, idx) => (
            <li key={idx} className="flex items-start gap-2.5">
              <span className="mt-0.5 font-mono text-xs text-[#246BFD]">0{idx + 1}.</span>
              <span>{step}</span>
            </li>
          ))}
        </ul>

        <div className="mt-6 flex items-center justify-end gap-3 border-t border-slate-900/[0.08] pt-4 dark:border-white/[0.08]">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-2 rounded-lg bg-[#246BFD] px-4 py-2 text-sm font-semibold text-white transition-colors duration-150 hover:bg-[#1455FF]"
          >
            <ExternalLink className="h-4 w-4" />
            <span>Understood</span>
          </button>
        </div>
      </div>
    </div>
  );
}
