import {
  ArrowLeft,
  Check,
  ExternalLink,
  Link2,
  Loader2,
  Trash2,
  X,
} from 'lucide-react';
import {type FormEvent, useCallback, useEffect, useState} from 'react';
import {
  SOCIAL_PLATFORMS,
  type SocialPlatformConfig,
  type SocialPlatformId,
  type UserSocialLinkDto,
} from '../../../shared/socialLinks';
import {dashboardApiFetch} from '../../lib/dashboardApi';
import {announceOverlayOpen} from '../../lib/overlayCoordination';

interface LinkedDiscordSummary {
  id: string;
  username: string;
  displayName?: string;
  avatarUrl?: string | null;
}

export function SocialBrandIcon({
  platform,
  className = 'h-6 w-6',
}: {
  platform: SocialPlatformId;
  className?: string;
}) {
  switch (platform) {
    case 'discord':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="currentColor"
          className={`${className} text-[#5865F2] dark:text-[#8B9EFF]`}
          aria-hidden="true"
        >
          <path d="M20.317 4.37a19.79 19.79 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994a.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.028zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z" />
        </svg>
      );
    case 'github':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="currentColor"
          className={`${className} text-slate-900 dark:text-[#E6EDF3]`}
          aria-hidden="true"
        >
          <path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" />
        </svg>
      );
    case 'gitlab':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={`${className} text-[#E24329] dark:text-[#FC8A52]`} aria-hidden="true">
          <path d="m23.6 9.593-.033-.086L20.3.98a.851.851 0 0 0-.336-.405.875.875 0 0 0-1 .054.875.875 0 0 0-.29.44l-2.206 6.748H7.537L5.331 1.07a.857.857 0 0 0-.29-.44.875.875 0 0 0-1-.055.85.85 0 0 0-.336.405L.433 9.501l-.032.086a6.066 6.066 0 0 0 2.011 7.01l.011.009.03.021 4.976 3.726 2.462 1.863 1.5 1.132a1.008 1.008 0 0 0 1.219 0l1.5-1.132 2.462-1.863 5.006-3.748.012-.01a6.068 6.068 0 0 0 2.01-7.002z" />
        </svg>
      );
    case 'spotify':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={`${className} text-[#1DB954] dark:text-[#6EE7B7]`} aria-hidden="true">
          <path d="M12 0C5.4 0 0 5.4 0 12s5.4 12 12 12 12-5.4 12-12S18.66 0 12 0zm5.521 17.34c-.24.359-.66.48-1.021.24-2.82-1.74-6.36-2.101-10.561-1.141-.418.122-.779-.179-.899-.539-.12-.421.18-.78.54-.9 4.56-1.021 8.52-.6 11.64 1.32.42.18.479.659.301 1.02zm1.44-3.3c-.301.42-.841.6-1.262.3-3.239-1.98-8.159-2.58-11.939-1.38-.479.12-1.02-.12-1.14-.6-.12-.48.12-1.021.6-1.141C9.6 9.9 15 10.561 18.72 12.84c.361.181.54.78.241 1.2zm.12-3.36C15.24 8.4 8.82 8.16 5.16 9.301c-.6.179-1.2-.181-1.38-.721-.18-.601.18-1.2.72-1.381 4.26-1.26 11.28-1.02 15.721 1.621.539.3.719 1.02.419 1.56-.299.421-1.02.599-1.559.3z" />
        </svg>
      );
    case 'apple_music':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={`${className} text-[#FA2D48] dark:text-[#FB7185]`} aria-hidden="true">
          <path d="M19.4 2H4.6A2.6 2.6 0 0 0 2 4.6v14.8A2.6 2.6 0 0 0 4.6 22h14.8a2.6 2.6 0 0 0 2.6-2.6V4.6A2.6 2.6 0 0 0 19.4 2zm-2.9 14.3a2.3 2.3 0 1 1-1.5-2.16V9.2l-5 1.15v6.95a2.3 2.3 0 1 1-1.5-2.16V7.7a.8.8 0 0 1 .62-.78l6.4-1.48a.8.8 0 0 1 .98.78v10.08z" />
        </svg>
      );
    case 'twitch':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={`${className} text-[#9146FF] dark:text-[#C084FC]`} aria-hidden="true">
          <path d="M11.571 4.714h1.715v5.143H11.57zm4.715 0H18v5.143h-1.714zM6 0L1.714 4.286v15.428h5.143V24l4.286-4.286h3.428L22.286 12V0zm14.571 11.143l-3.428 3.428h-3.429l-3 3v-3H6.857V1.714h13.714z" />
        </svg>
      );
    case 'youtube':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={`${className} text-[#FF0000] dark:text-[#FCA5A5]`} aria-hidden="true">
          <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
        </svg>
      );
    case 'twitter':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={`${className} text-slate-900 dark:text-[#93C5FD]`} aria-hidden="true">
          <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
        </svg>
      );
    case 'tiktok':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={`${className} text-slate-900 dark:text-[#F1F5F9]`} aria-hidden="true">
          <path d="M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z" />
        </svg>
      );
    case 'reddit':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={`${className} text-[#FF4500] dark:text-[#FDBA74]`} aria-hidden="true">
          <path d="M12 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0zm5.01 4.744c.688 0 1.25.561 1.25 1.249a1.25 1.25 0 0 1-2.498.056l-2.597-.547-.8 3.747c1.824.07 3.48.632 4.674 1.488.308-.309.73-.491 1.207-.491.968 0 1.754.786 1.754 1.754 0 .716-.435 1.333-1.01 1.614a3.111 3.111 0 0 1 .042.52c0 2.694-3.13 4.87-7.004 4.87-3.874 0-7.004-2.176-7.004-4.87 0-.183.015-.366.043-.534A1.748 1.748 0 0 1 4.028 12c0-.968.786-1.754 1.754-1.754.463 0 .898.196 1.207.49 1.207-.883 2.878-1.43 4.744-1.487l.885-4.182a.342.342 0 0 1 .14-.197.35.35 0 0 1 .238-.042l2.906.617a1.214 1.214 0 0 1 1.108-.701zM9.25 12C8.561 12 8 12.562 8 13.25c0 .687.561 1.248 1.25 1.248.687 0 1.248-.561 1.248-1.249 0-.688-.561-1.249-1.249-1.249zm5.5 0c-.687 0-1.248.561-1.248 1.25 0 .687.561 1.248 1.249 1.248.688 0 1.249-.561 1.249-1.249 0-.687-.562-1.249-1.25-1.249zm-5.466 3.99a.327.327 0 0 0-.231.094.33.33 0 0 0 0 .463c.842.842 2.484.913 2.961.913.477 0 2.105-.056 2.961-.913a.361.361 0 0 0 .029-.463.33.33 0 0 0-.464 0c-.547.533-1.684.73-2.512.73-.828 0-1.979-.196-2.512-.73a.326.326 0 0 0-.232-.095z" />
        </svg>
      );
    case 'linkedin':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={`${className} text-[#0A66C2] dark:text-[#93C5FD]`} aria-hidden="true">
          <path d="M19 0h-14c-2.761 0-5 2.239-5 5v14c0 2.761 2.239 5 5 5h14c2.762 0 5-2.239 5-5v-14c0-2.761-2.238-5-5-5zm-11 19h-3v-11h3v11zm-1.5-12.268c-.966 0-1.75-.79-1.75-1.764s.784-1.764 1.75-1.764 1.75.79 1.75 1.764-.783 1.764-1.75 1.764zm13.5 12.268h-3v-5.604c0-3.368-4-3.113-4 0v5.604h-3v-11h3v1.765c1.396-2.586 7-2.777 7 2.476v6.759z" />
        </svg>
      );
    case 'steam':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={`${className} text-slate-700 dark:text-[#CBD5E1]`} aria-hidden="true">
          <path d="M11.979 0C5.678 0 .511 4.86.022 11.037l6.432 2.658c.545-.371 1.203-.59 1.912-.59.063 0 .125.004.188.006l2.861-4.142V8.91c0-2.495 2.028-4.524 4.524-4.524 2.494 0 4.524 2.031 4.524 4.527s-2.03 4.525-4.524 4.525h-.105l-4.076 2.911c0 .052.004.105.004.159 0 1.875-1.515 3.396-3.39 3.396-1.635 0-3.016-1.173-3.331-2.727L.436 15.27C1.862 20.307 6.486 24 11.979 24c6.627 0 11.999-5.373 11.999-12S18.606 0 11.979 0z" />
        </svg>
      );
    case 'xbox':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={`${className} text-[#107C10] dark:text-[#86EFAC]`} aria-hidden="true">
          <path d="M4.102 21.033A11.947 11.947 0 0 0 12 24a11.96 11.96 0 0 0 7.902-2.967c1.877-1.912-4.316-8.709-7.902-11.417-3.582 2.708-9.779 9.505-7.898 11.417zm11.16-14.406c2.5 2.961 7.484 10.313 6.076 12.912A11.942 11.942 0 0 0 24 12.004a11.95 11.95 0 0 0-3.57-8.536s-.027-.022-.082-.042a.49.49 0 0 0-.22-.034c-.562.037-2.226.447-4.866 3.235zm-6.524 0C6.097 3.84 4.433 3.43 3.871 3.392a.49.49 0 0 0-.22.034c-.055.02-.082.042-.082.042A11.95 11.95 0 0 0 0 12.004a11.94 11.94 0 0 0 2.662 7.535c-1.408-2.6 3.576-9.951 6.076-12.912zM12 3.735S9.751 1.996 7.82 2.004c-.556 0-1.084.084-1.571.23A11.956 11.956 0 0 1 12 0c2.126 0 4.12.556 5.847 1.53a11.96 11.96 0 0 1-.096.704c-.487-.146-1.015-.23-1.571-.23-1.931-.008-4.18 1.731-4.18 1.731z" />
        </svg>
      );
    case 'epic_games':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={`${className} text-slate-800 dark:text-[#E5E7EB]`} aria-hidden="true">
          <path d="M3.5 2h17v15.4L12 22l-8.5-4.6V2zm3.2 3.2v9.2h4.2v-1.7H8.5v-2h2.2V9H8.5V6.9h2.4V5.2H6.7zm5.3 0v9.2h1.8v-3.2h1.4c1.3 0 2.1-.8 2.1-2.2V7.4c0-1.4-.8-2.2-2.1-2.2H12zm1.8 1.7h1.1c.4 0 .6.2.6.6v1.4c0 .4-.2.6-.6.6h-1.1V6.9z" />
        </svg>
      );
    case 'chess':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={`${className} text-[#5D9948] dark:text-[#A3E635]`} aria-hidden="true">
          <path d="M12 2a3.2 3.2 0 0 0-2.6 5.06L8.2 9h7.6l-1.2-1.94A3.2 3.2 0 0 0 12 2zm-3 8.5l-.8 7h7.6l-.8-7H9zm-2.5 8.5L5.5 22h13l-1-3h-11z" />
        </svg>
      );
    case 'crowdin':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={`${className} text-[#0D9488] dark:text-[#5EEAD4]`} aria-hidden="true">
          <path d="M12 2C6.477 2 2 6.477 2 12s4.477 10 10 10 10-4.477 10-10S17.523 2 12 2zm3.9 14.3a5.5 5.5 0 1 1 0-8.6l-2.1 2.1a2.6 2.6 0 1 0 0 4.4l2.1 2.1z" />
        </svg>
      );
    case 'bluesky':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={`${className} text-[#0284C7] dark:text-[#38BDF8]`} aria-hidden="true">
          <path d="M12 10.8c-1.087-2.114-4.046-6.053-6.798-7.995C2.566.944 1.561 1.266.902 1.565.139 1.908 0 3.08 0 3.768c0 .69.378 5.65.624 6.479.815 2.736 3.713 3.66 6.383 3.364.136-.02.275-.039.415-.056-.138.022-.276.04-.415.056-3.912.58-7.387 2.005-2.83 7.078 5.013 5.19 6.87-1.113 7.823-4.308.953 3.195 2.05 9.271 7.733 4.308 4.267-4.308 1.172-6.498-2.74-7.078a8.741 8.741 0 0 1-.415-.056c.14.017.279.036.415.056 2.67.297 5.568-.628 6.383-3.364.246-.828.624-5.79.624-6.478 0-.69-.139-1.861-.902-2.206-.659-.298-1.664-.62-4.3 1.24C16.046 4.748 13.087 8.687 12 10.8z" />
        </svg>
      );
    case 'roblox':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={`${className} text-slate-800 dark:text-[#F1F5F9]`} aria-hidden="true">
          <path d="M5.164 0L.16 18.928 18.836 24 23.84 5.072 5.164 0zm8.747 14.339l-3.904-1.044 1.044-3.905 3.904 1.044-1.044 3.905z" />
        </svg>
      );
    case 'pinterest':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={`${className} text-[#E60023] dark:text-[#FCA5A5]`} aria-hidden="true">
          <path d="M12.017 0C5.396 0 .029 5.367.029 11.987c0 5.079 3.158 9.417 7.618 11.162-.105-.949-.199-2.403.041-3.439.219-.937 1.406-5.957 1.406-5.957s-.359-.72-.359-1.781c0-1.663.967-2.911 2.168-2.911 1.024 0 1.518.769 1.518 1.688 0 1.029-.653 2.567-.992 3.992-.285 1.193.6 2.165 1.775 2.165 2.128 0 3.768-2.245 3.768-5.487 0-2.861-2.063-4.869-5.008-4.869-3.41 0-5.409 2.562-5.409 5.199 0 1.033.394 2.143.889 2.741.099.12.112.225.085.345-.09.375-.293 1.199-.334 1.363-.053.225-.172.271-.401.165-1.495-.69-2.433-2.878-2.433-4.646 0-3.776 2.748-7.252 7.92-7.252 4.158 0 7.392 2.967 7.392 6.923 0 4.135-2.607 7.462-6.233 7.462-1.214 0-2.354-.629-2.758-1.379l-.749 2.848c-.269 1.045-1.004 2.352-1.498 3.146 1.123.345 2.306.535 3.55.535 6.607 0 11.985-5.365 11.985-11.987C23.97 5.39 18.592.026 11.985.026L12.017 0z" />
        </svg>
      );
  }
}

interface SocialLinksModalProps {
  open: boolean;
  onClose: () => void;
  onOpenDiscordConnection?: () => void;
  onLinksUpdated?: (count: number) => void;
}

export function SocialLinksModal({
  open,
  onClose,
  onOpenDiscordConnection,
  onLinksUpdated,
}: SocialLinksModalProps) {
  const [links, setLinks] = useState<UserSocialLinkDto[]>([]);
  const [linkedDiscord, setLinkedDiscord] = useState<LinkedDiscordSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [editing, setEditing] = useState<SocialPlatformConfig | null>(null);
  const [inputValue, setInputValue] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const loadSocials = useCallback(async () => {
    setError(null);
    setLoading(true);
    const res = await dashboardApiFetch<{
      links?: UserSocialLinkDto[];
      linkedDiscord?: LinkedDiscordSummary | null;
    }>('/api/v1/account/socials');
    setLoading(false);
    if (!res.ok) {
      setError(res.data.error ?? 'Could not load linked social profiles.');
      return;
    }
    const nextLinks = res.data.links ?? [];
    const nextDiscord = res.data.linkedDiscord ?? null;
    setLinks(nextLinks);
    setLinkedDiscord(nextDiscord);
    const totalConnected =
      nextLinks.length +
      (nextDiscord && !nextLinks.some((l) => l.platform === 'discord') ? 1 : 0);
    onLinksUpdated?.(totalConnected);
  }, [onLinksUpdated]);

  useEffect(() => {
    if (!open) return;
    announceOverlayOpen('modal');
    setEditing(null);
    setNotice(null);
    setFormError(null);
    void loadSocials();
  }, [open, loadSocials]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || saving) return;
      if (editing) {
        setEditing(null);
      } else {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, saving, editing, onClose]);

  if (!open) return null;

  const linkMap = new Map(links.map((l) => [l.platform, l]));
  const totalConnected =
    links.length + (linkedDiscord && !linkMap.has('discord') ? 1 : 0);

  const openEditor = (cfg: SocialPlatformConfig) => {
    const existing = linkMap.get(cfg.id);
    setEditing(cfg);
    setInputValue(
      existing?.handle ?? (cfg.id === 'discord' ? linkedDiscord?.username ?? '' : ''),
    );
    setFormError(null);
    setNotice(null);
  };

  const handleSave = async (event: FormEvent) => {
    event.preventDefault();
    if (!editing) return;
    setSaving(true);
    setFormError(null);
    const res = await dashboardApiFetch<{link?: UserSocialLinkDto}>(
      `/api/v1/account/socials/${encodeURIComponent(editing.id)}`,
      {
        method: 'PUT',
        body: JSON.stringify({value: inputValue.trim()}),
      },
    );
    setSaving(false);
    if (!res.ok || !res.data.link) {
      setFormError(res.data.error ?? `Could not save ${editing.label} profile.`);
      return;
    }
    const nextLinks = links.filter((l) => l.platform !== editing.id);
    nextLinks.push(res.data.link);
    setLinks(nextLinks);
    onLinksUpdated?.(
      nextLinks.length +
        (linkedDiscord && !nextLinks.some((l) => l.platform === 'discord') ? 1 : 0),
    );
    setNotice(`Connected ${editing.label} (${res.data.link.handle}).`);
    setEditing(null);
  };

  const handleRemove = async (cfg: SocialPlatformConfig) => {
    setSaving(true);
    setFormError(null);
    const res = await dashboardApiFetch(
      `/api/v1/account/socials/${encodeURIComponent(cfg.id)}`,
      {method: 'DELETE'},
    );
    setSaving(false);
    if (!res.ok) {
      setFormError(res.data.error ?? `Could not unlink ${cfg.label}.`);
      return;
    }
    const nextLinks = links.filter((l) => l.platform !== cfg.id);
    setLinks(nextLinks);
    onLinksUpdated?.(
      nextLinks.length +
        (linkedDiscord && !nextLinks.some((l) => l.platform === 'discord') ? 1 : 0),
    );
    setNotice(`Removed ${cfg.label} from your profile.`);
    setEditing(null);
  };

  const activeLink = editing ? linkMap.get(editing.id) : null;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/35 p-4 backdrop-blur-xs dark:bg-black/45"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="social-links-modal-title"
        className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-white/75 bg-white/58 ring-1 ring-slate-900/[0.08] backdrop-blur-2xl backdrop-saturate-150 shadow-[0_22px_54px_rgba(15,23,42,0.18),inset_0_1px_0_rgba(255,255,255,0.92)] dark:border-white/[0.16] dark:bg-[#19191D]/62 dark:ring-white/[0.06] dark:shadow-[0_24px_60px_rgba(0,0,0,0.72),inset_0_1px_0_rgba(255,255,255,0.14)]"
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-900/[0.08] px-6 py-4 dark:border-white/[0.1]">
          <div className="flex items-center gap-3">
            {editing && (
              <button
                type="button"
                disabled={saving}
                onClick={() => setEditing(null)}
                aria-label="Back to platforms"
                className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 dark:text-[#A5A09B] dark:hover:bg-[#202024]"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
            <div>
              <h2
                id="social-links-modal-title"
                className="font-display text-lg font-bold text-slate-950 dark:text-white"
              >
                {editing
                  ? activeLink
                    ? `Manage ${editing.label}`
                    : `Link ${editing.label}`
                  : 'Social Links'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-[#A5A09B]">
                {editing
                  ? 'Add your profile handle or secure https:// link.'
                  : `${totalConnected} of ${SOCIAL_PLATFORMS.length} connected to your profile`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="Close social links dialog"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:text-[#A5A09B] dark:hover:bg-[#202024]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="overflow-y-auto p-6">
          {error && (
            <div className="mb-4 rounded-xl border border-red-500/25 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-700 dark:border-red-500/30 dark:bg-red-950/40 dark:text-red-300">
              {error}
            </div>
          )}
          {notice && !editing && (
            <div className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-[#E25303]/25 bg-[#FFF3EC] px-4 py-2.5 text-xs font-semibold text-[#C74602] dark:border-[#C65A24]/35 dark:bg-[#201611] dark:text-[#F09A5A]">
              <span>{notice}</span>
              <button
                type="button"
                onClick={() => setNotice(null)}
                aria-label="Dismiss notice"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          {editing ? (
            <div className="space-y-4">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-white/55 dark:bg-white/[0.08]">
                  <SocialBrandIcon platform={editing.id} className="h-6 w-6" />
                </div>
                <div>
                  <p className="text-sm font-bold text-slate-950 dark:text-white">
                    {editing.label}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-[#A5A09B]">
                    {editing.hint}
                  </p>
                </div>
              </div>

              {editing.id === 'discord' && (
                <div className="rounded-xl border border-[#5865F2]/25 bg-[#5865F2]/[0.07] p-3 text-xs text-slate-800 dark:border-[#5865F2]/35 dark:text-indigo-200">
                  {linkedDiscord ? (
                    <p>
                      Verified Maple Discord linked as{' '}
                      <span className="font-bold">{linkedDiscord.username}</span>. You can also save a public Discord profile handle below.
                    </p>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span>Want verified Discord role sync?</span>
                      {onOpenDiscordConnection && (
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onOpenDiscordConnection();
                          }}
                          className="inline-flex items-center gap-1 font-bold text-[#4752C4] hover:underline dark:text-indigo-300"
                        >
                          <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Link Discord Account</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}

              <form onSubmit={handleSave} className="space-y-3">
                <div>
                  <label
                    htmlFor="social-link-input"
                    className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]"
                  >
                    {editing.label} username or profile URL
                  </label>
                  <input
                    id="social-link-input"
                    type="text"
                    value={inputValue}
                    onChange={(e) => setInputValue(e.target.value)}
                    placeholder={editing.placeholder}
                    autoFocus
                    className="h-10 w-full rounded-xl border border-slate-900/12 bg-white/60 px-3 text-sm text-slate-950 placeholder:text-slate-400 focus:border-[#E25303] focus:bg-white/85 focus:outline-none dark:border-white/15 dark:bg-black/30 dark:text-white dark:placeholder:text-[#A5A09B]/60 dark:focus:bg-black/45"
                  />
                </div>

                {activeLink && (
                  <a
                    href={activeLink.profileUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex w-fit items-center gap-1.5 text-xs font-semibold text-[#C74602] hover:underline dark:text-[#F09A5A]"
                  >
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Open linked profile</span>
                  </a>
                )}

                {formError && (
                  <p className="rounded-lg bg-red-500/10 px-3 py-2 text-xs font-medium text-red-700 dark:text-red-300">
                    {formError}
                  </p>
                )}

                <div className="flex items-center justify-between gap-2 pt-2">
                  {activeLink ? (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleRemove(editing)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2 text-xs font-semibold text-red-700 hover:bg-red-500/20 disabled:opacity-60 dark:text-red-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Unlink</span>
                    </button>
                  ) : (
                    <span />
                  )}

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => setEditing(null)}
                      className="rounded-xl border border-slate-900/10 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-white/15 dark:text-[#D2CCC6] dark:hover:bg-[#202024]"
                    >
                      Back
                    </button>
                    <button
                      type="submit"
                      disabled={saving || !inputValue.trim()}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#E25303] px-4 py-2 text-xs font-semibold text-white hover:bg-[#C74602] disabled:opacity-60"
                    >
                      {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                      <span>{activeLink ? 'Save Changes' : 'Link Account'}</span>
                    </button>
                  </div>
                </div>
              </form>
            </div>
          ) : loading ? (
            <div className="grid grid-cols-4 gap-3 sm:grid-cols-6">
              {Array.from({length: 12}).map((_, idx) => (
                <div
                  key={idx}
                  className="aspect-square animate-pulse rounded-xl bg-slate-100/70 dark:bg-[#202024]/70"
                />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-4 gap-3 sm:grid-cols-6">
              {SOCIAL_PLATFORMS.map((platform, idx) => {
                const linked = linkMap.get(platform.id);
                const isOAuthDiscord = platform.id === 'discord' && Boolean(linkedDiscord);
                const connected = Boolean(linked) || isOAuthDiscord;
                const handleText =
                  linked?.handle ?? (isOAuthDiscord ? linkedDiscord!.username : null);
                const safeHref =
                  linked?.profileUrl && /^https:\/\//i.test(linked.profileUrl)
                    ? linked.profileUrl
                    : null;
                const tooltipPositionClass =
                  idx < 6
                    ? 'top-full mt-2'
                    : '-top-2 -translate-y-full';

                return (
                  <div key={platform.id} className="group relative flex flex-col items-center">
                    <button
                      type="button"
                      onClick={() => openEditor(platform)}
                      aria-label={
                        connected && handleText
                          ? `${platform.label} (${handleText}) — manage link`
                          : `Link ${platform.label}`
                      }
                      className={`relative flex aspect-square w-full items-center justify-center rounded-xl border transition-all duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/25 dark:focus-visible:ring-white/30 ${
                        connected
                          ? 'border-slate-900/20 bg-white/75 text-slate-950 shadow-xs hover:bg-white/95 dark:border-white/25 dark:bg-white/[0.12] dark:text-white dark:hover:bg-white/[0.18]'
                          : 'border-slate-900/[0.08] bg-white/40 hover:border-slate-900/20 hover:bg-white/70 dark:border-white/[0.1] dark:bg-white/[0.04] dark:hover:border-white/22 dark:hover:bg-white/[0.1]'
                      }`}
                    >
                      {connected && (
                        <span
                          className="absolute top-1.5 right-1.5 inline-flex h-3.5 w-3.5 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-700 dark:text-emerald-300"
                          aria-hidden="true"
                        >
                          <Check className="h-2.5 w-2.5" />
                        </span>
                      )}
                      <SocialBrandIcon platform={platform.id} className="h-6 w-6 transition-transform duration-150 group-hover:scale-110" />
                    </button>

                    {/* Custom Maple frosted-glass hover tooltip */}
                    <div
                      role="tooltip"
                      className={`pointer-events-none invisible absolute left-1/2 z-30 -translate-x-1/2 whitespace-nowrap rounded-lg border border-white/75 bg-white/88 px-2.5 py-1.5 text-center opacity-0 ring-1 ring-slate-900/[0.08] backdrop-blur-xl shadow-[0_10px_28px_rgba(15,23,42,0.18)] transition-all duration-150 group-hover:visible group-hover:opacity-100 group-focus-within:visible group-focus-within:opacity-100 dark:border-white/[0.16] dark:bg-[#19191D]/92 dark:ring-white/[0.06] dark:shadow-[0_12px_32px_rgba(0,0,0,0.72)] ${tooltipPositionClass}`}
                    >
                      <p className="text-[11px] font-bold leading-tight text-slate-950 dark:text-white">
                        {platform.label}
                      </p>
                      {handleText && (
                        <p className="mt-0.5 max-w-[140px] truncate font-mono text-[10px] leading-tight text-slate-600 dark:text-[#A5A09B]">
                          {handleText}
                        </p>
                      )}
                    </div>

                    {safeHref && (
                      <a
                        href={safeHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`Open ${platform.label} profile`}
                        className="absolute right-1.5 bottom-1.5 inline-flex h-5 w-5 items-center justify-center rounded-md border border-slate-900/10 bg-white/85 text-slate-600 opacity-0 transition-opacity hover:text-slate-950 group-hover:opacity-100 focus:opacity-100 dark:border-white/15 dark:bg-[#19191D]/90 dark:text-[#D2CCC6] dark:hover:text-white"
                      >
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </a>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
