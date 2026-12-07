import {useEffect, useState} from 'react';
import {motion, useReducedMotion} from 'motion/react';
import {ExternalLink, Users, Hash, MessageSquare} from 'lucide-react';
import {ExternalLinkType, siteConfig} from '../config/site';
import {ActionLink} from './ActionLink';
import {DiscordIcon} from './Icons';
import {Reveal} from './Reveal';
import {SectionBetaTag, useSectionFlag} from './SectionBetaTag';

interface DiscordSectionProps {
  onExternalAction: (type: ExternalLinkType) => void;
}

interface DiscordWidgetMember {
  id: string;
  username: string;
  status: string;
  avatar_url: string;
  game?: {name: string};
}

interface DiscordWidgetChannel {
  id: string;
  name: string;
}

interface DiscordWidgetData {
  id: string;
  name: string;
  instant_invite: string | null;
  presence_count: number;
  channels: DiscordWidgetChannel[];
  members: DiscordWidgetMember[];
}

type WidgetViewMode = 'embed' | 'native';

export function DiscordSection({onExternalAction}: DiscordSectionProps) {
  const {isVisible} = useSectionFlag('section_discord');
  const guildId = siteConfig.links.discordGuildId;
  const [widgetData, setWidgetData] = useState<DiscordWidgetData | null>(null);
  const [viewMode, setViewMode] = useState<WidgetViewMode>('embed');
  const shouldReduceMotion = useReducedMotion();

  useEffect(() => {
    const controller = new AbortController();
    fetch(`https://discord.com/api/guilds/${guildId}/widget.json`, {
      signal: controller.signal,
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: DiscordWidgetData | null) => {
        if (data && data.id) {
          setWidgetData(data);
        }
      })
      .catch(() => {
        // Widget JSON may be unavailable if server widget is disabled or blocked
      });

    return () => controller.abort();
  }, [guildId]);

  if (!isVisible) return null;

  const inviteUrl = siteConfig.links.discord ?? widgetData?.instant_invite ?? null;

  return (
    <section id="discord" className="py-20 sm:py-24">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 items-center gap-12 lg:grid-cols-12">
          <Reveal className="lg:col-span-6">
            <div className="inline-flex items-center gap-2 text-sm font-semibold text-[#E25303] dark:text-[#F09A5A]">
              <DiscordIcon className="h-4 w-4" />
              <span>Community</span>
              <SectionBetaTag flagKey="section_discord" />
            </div>

            <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-slate-950 sm:text-4xl text-balance dark:text-white">
              Join the Maple Client Discord.
            </h2>

            <p className="mt-4 max-w-lg text-base leading-relaxed text-slate-600 dark:text-[#D2CCC6]">
              Get early-alpha launcher updates, share HUD configurations, report bugs, and
              follow Linux development progress directly with the community.
            </p>

            <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="cirrus-float-soft cirrus-float-delay-1 rounded-xl border border-[#E25303]/15 bg-white/90 p-4 shadow-xs dark:border-white/[0.12] dark:bg-[#19191D]/90">
                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-[#A5A09B]">
                  <span>Server</span>
                  <MessageSquare className="h-3.5 w-3.5 text-[#E25303] dark:text-[#F09A5A]" aria-hidden="true" />
                </div>
                <p className="mt-2 truncate font-display text-base font-bold text-slate-950 dark:text-white">
                  {widgetData?.name ?? 'Maple Client'}
                </p>
              </div>

              <div className="cirrus-float-soft cirrus-float-delay-2 rounded-xl border border-[#E25303]/15 bg-white/90 p-4 shadow-xs dark:border-white/[0.12] dark:bg-[#19191D]/90">
                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-[#A5A09B]">
                  <span>Online Now</span>
                  <Users className="h-3.5 w-3.5 text-[#E25303] dark:text-[#F09A5A]" aria-hidden="true" />
                </div>
                <p className="mt-2 font-display text-base font-bold tabular-nums text-slate-950 dark:text-white">
                  {widgetData ? widgetData.presence_count.toLocaleString() : 'Live Widget'}
                </p>
              </div>
            </div>

            <div className="mt-8 flex flex-wrap items-center gap-3.5">
              {inviteUrl ? (
                <a
                  href={inviteUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex whitespace-nowrap shrink-0 items-center gap-2.5 rounded-xl bg-[#E25303] px-5 py-3 text-sm font-semibold text-white shadow-[0_10px_24px_rgba(226,83,3,0.28),inset_0_1px_0_rgba(255,255,255,0.2)] transition-all duration-150 hover:bg-[#C74602] active:translate-y-px"
                >
                  <DiscordIcon className="h-4 w-4 shrink-0" />
                  <span>Join Discord Server</span>
                  <ExternalLink className="h-3.5 w-3.5 opacity-80" aria-hidden="true" />
                </a>
              ) : (
                <ActionLink
                  linkType="discord"
                  onMissingLink={onExternalAction}
                  className="inline-flex whitespace-nowrap shrink-0 items-center gap-2.5 rounded-xl bg-[#E25303] px-5 py-3 text-sm font-semibold text-white shadow-[0_10px_24px_rgba(226,83,3,0.28),inset_0_1px_0_rgba(255,255,255,0.2)] transition-all duration-150 hover:bg-[#C74602] active:translate-y-px"
                >
                  <DiscordIcon className="h-4 w-4 shrink-0" />
                  <span>Join Discord Server</span>
                </ActionLink>
              )}
            </div>
          </Reveal>

          <Reveal delay={0.08} className="flex justify-center lg:col-span-6 lg:justify-end">
            <div className="cirrus-float cirrus-float-delay-2 w-full max-w-[374px]">
              <motion.div
                whileHover={shouldReduceMotion ? undefined : {y: -3}}
                transition={{duration: 0.2, ease: [0.16, 1, 0.3, 1]}}
                className="w-full overflow-hidden rounded-2xl border border-[#E25303]/15 bg-[#0F131D] text-white shadow-[0_20px_48px_rgba(15,23,42,0.18)] dark:border-white/[0.12] dark:shadow-[0_20px_48px_rgba(0,0,0,0.45)]"
              >
              <div className="flex items-center justify-between gap-3 border-b border-white/[0.08] bg-[#141926] px-4 py-3">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-7 w-7 items-center justify-center rounded bg-[#E25303]/15 text-[#E47735]">
                    <DiscordIcon className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="truncate font-display text-xs font-semibold text-white">
                      {widgetData?.name ?? 'Maple Discord'}
                    </div>
                    <div className="text-[11px] tabular-nums text-[#A0A5B0]">
                      {widgetData
                        ? `${widgetData.presence_count.toLocaleString()} online`
                        : 'Official Server'}
                    </div>
                  </div>
                </div>

                <div
                  role="tablist"
                  aria-label="Discord widget view mode"
                  className="flex items-center gap-1 rounded bg-[#0D1017] p-0.5"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={viewMode === 'embed'}
                    onClick={() => setViewMode('embed')}
                    className={`rounded px-2 py-1 text-[11px] font-medium transition-colors duration-150 ${
                      viewMode === 'embed'
                        ? 'bg-[#E25303] text-white'
                        : 'text-[#A0A5B0] hover:text-white'
                    }`}
                  >
                    Widget
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={viewMode === 'native'}
                    onClick={() => setViewMode('native')}
                    className={`rounded px-2 py-1 text-[11px] font-medium transition-colors duration-150 ${
                      viewMode === 'native'
                        ? 'bg-[#E25303] text-white'
                        : 'text-[#A0A5B0] hover:text-white'
                    }`}
                  >
                    Roster
                  </button>
                </div>
              </div>

              {viewMode === 'embed' ? (
                <div className="flex justify-center bg-[#0F131D] p-3">
                  <iframe
                    title="Maple Client Discord Widget"
                    src={`https://discord.com/widget?id=${guildId}&theme=dark`}
                    width="350"
                    height="500"
                    sandbox="allow-popups allow-popups-to-escape-sandbox allow-same-origin allow-scripts"
                    className="w-full rounded-lg border border-white/[0.06] bg-transparent"
                  />
                </div>
              ) : (
                <div className="flex h-[524px] flex-col justify-between bg-[#0F131D] p-4">
                  <div className="space-y-4 overflow-y-auto pr-1">
                    {widgetData ? (
                      <>
                        {widgetData.channels.length > 0 && (
                          <div>
                            <p className="text-[11px] font-semibold tracking-wider text-[#A0A5B0] uppercase">
                              Voice Channels
                            </p>
                            <ul className="mt-2 space-y-1">
                              {widgetData.channels.slice(0, 4).map((channel) => (
                                <li
                                  key={channel.id}
                                  className="flex items-center gap-2 rounded bg-[#161B28] px-2.5 py-1.5 text-xs text-white"
                                >
                                  <Hash
                                    className="h-3.5 w-3.5 shrink-0 text-[#E47735]"
                                    aria-hidden="true"
                                  />
                                  <span className="truncate">{channel.name}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}

                        <div>
                          <p className="text-[11px] font-semibold tracking-wider text-[#A0A5B0] uppercase">
                            Members Online ({widgetData.members.length})
                          </p>
                          <ul className="mt-2 space-y-1.5">
                            {widgetData.members.slice(0, 10).map((member) => (
                              <li
                                key={member.id}
                                className="flex items-center justify-between gap-2 rounded border border-white/[0.04] bg-[#161B28] px-2.5 py-1.5"
                              >
                                <div className="flex min-w-0 items-center gap-2">
                                  <img
                                    src={member.avatar_url}
                                    alt={member.username}
                                    referrerPolicy="no-referrer"
                                    className="h-6 w-6 shrink-0 rounded-full object-cover"
                                  />
                                  <div className="min-w-0">
                                    <div className="truncate text-xs font-medium text-white">
                                      {member.username}
                                    </div>
                                    {member.game?.name && (
                                      <div className="truncate text-[10px] text-[#E47735]">
                                        Playing {member.game.name}
                                      </div>
                                    )}
                                  </div>
                                </div>
                                <span className="shrink-0 text-[10px] capitalize text-[#A0A5B0]">
                                  {member.status}
                                </span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      </>
                    ) : (
                      <div className="flex h-[420px] flex-col items-center justify-center text-center">
                        <DiscordIcon className="h-8 w-8 text-[#E47735]" />
                        <p className="mt-3 text-sm font-semibold text-white">
                          Live Roster Unavailable
                        </p>
                        <p className="mt-1 max-w-xs text-xs leading-relaxed text-[#A0A5B0]">
                          Enable the Server Widget in Discord server settings to display live
                          online members and channels here, or switch to the official Widget
                          tab.
                        </p>
                      </div>
                    )}
                  </div>

                  <div className="border-t border-white/[0.08] pt-3">
                    {inviteUrl ? (
                      <a
                        href={inviteUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#E25303] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#C74602]"
                      >
                        <DiscordIcon className="h-3.5 w-3.5" />
                        <span>Connect to Discord</span>
                      </a>
                    ) : (
                      <ActionLink
                        linkType="discord"
                        onMissingLink={onExternalAction}
                        className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#E25303] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#C74602]"
                      >
                        <DiscordIcon className="h-3.5 w-3.5" />
                        <span>Connect to Discord</span>
                      </ActionLink>
                    )}
                  </div>
                </div>
              )}
              </motion.div>
            </div>
          </Reveal>
        </div>
      </div>
    </section>
  );
}
