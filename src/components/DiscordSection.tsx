import {useEffect, useState} from 'react';
import {motion, useReducedMotion} from 'motion/react';
import {ExternalLink, Users, Hash, MessageSquare} from 'lucide-react';
import {ExternalLinkType, siteConfig} from '../config/site';
import {ActionLink} from './ActionLink';
import {DiscordIcon} from './Icons';
import {Reveal} from './Reveal';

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

  const inviteUrl = siteConfig.links.discord ?? widgetData?.instant_invite ?? null;

  return (
    <section id="discord" className="bg-[#111214] py-20 sm:py-24">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 items-center gap-12 lg:grid-cols-12">
          {/* Left column: Community details & Join CTA */}
          <Reveal className="lg:col-span-6">
            <div className="inline-flex items-center gap-2 text-sm font-medium text-[#B9DEFF]">
              <DiscordIcon className="h-4 w-4" />
              <span>Community</span>
            </div>

            <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-white sm:text-4xl text-balance">
              Join the Cirrus Client Discord.
            </h2>

            <p className="mt-4 max-w-lg text-base leading-relaxed text-[#A0A5B0]">
              Get early-alpha launcher updates, share HUD configurations, report bugs, and
              follow Linux development progress directly with the community.
            </p>

            {/* Live Widget Summary Strip */}
            <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="rounded-lg border border-white/[0.08] bg-[#191B20] p-4">
                <div className="flex items-center justify-between text-xs text-[#A0A5B0]">
                  <span>Server</span>
                  <MessageSquare className="h-3.5 w-3.5 text-[#B9DEFF]" aria-hidden="true" />
                </div>
                <p className="mt-2 truncate font-display text-base font-semibold text-white">
                  {widgetData?.name ?? 'Cirrus Client'}
                </p>
              </div>

              <div className="rounded-lg border border-white/[0.08] bg-[#191B20] p-4">
                <div className="flex items-center justify-between text-xs text-[#A0A5B0]">
                  <span>Online Now</span>
                  <Users className="h-3.5 w-3.5 text-[#B9DEFF]" aria-hidden="true" />
                </div>
                <p className="mt-2 font-display text-base font-semibold tabular-nums text-white">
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
                  className="inline-flex whitespace-nowrap shrink-0 items-center gap-2.5 rounded-md border border-[#3B7DFF] bg-[#246BFD] px-5 py-3 text-sm font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.18)] transition-all duration-150 hover:bg-[#1455FF] active:translate-y-px focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#B9DEFF]"
                >
                  <DiscordIcon className="h-4 w-4 shrink-0" />
                  <span>Join Discord Server</span>
                  <ExternalLink className="h-3.5 w-3.5 text-[#B9DEFF]" aria-hidden="true" />
                </a>
              ) : (
                <ActionLink
                  linkType="discord"
                  onMissingLink={onExternalAction}
                  className="inline-flex whitespace-nowrap shrink-0 items-center gap-2.5 rounded-md border border-[#3B7DFF] bg-[#246BFD] px-5 py-3 text-sm font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.18)] transition-all duration-150 hover:bg-[#1455FF] active:translate-y-px focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#B9DEFF]"
                >
                  <DiscordIcon className="h-4 w-4 shrink-0" />
                  <span>Join Discord Server</span>
                </ActionLink>
              )}
            </div>
          </Reveal>

          {/* Right column: Custom-framed Discord Widget */}
          <Reveal delay={0.08} className="flex justify-center lg:col-span-6 lg:justify-end">
            <motion.div
              whileHover={shouldReduceMotion ? undefined : {y: -3}}
              transition={{duration: 0.2, ease: [0.16, 1, 0.3, 1]}}
              className="w-full max-w-[374px] overflow-hidden rounded-lg border border-white/12 bg-[#191B20] shadow-[0_20px_48px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.06)]"
            >
              {/* Styled Widget Frame Header */}
              <div className="flex items-center justify-between gap-3 border-b border-white/[0.08] bg-[#202329] px-4 py-3">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-7 w-7 items-center justify-center rounded bg-[#246BFD]/20 text-[#B9DEFF]">
                    <DiscordIcon className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="truncate font-display text-xs font-semibold text-white">
                      {widgetData?.name ?? 'Cirrus Discord'}
                    </div>
                    <div className="text-[11px] tabular-nums text-[#A0A5B0]">
                      {widgetData
                        ? `${widgetData.presence_count.toLocaleString()} online`
                        : 'Official Server'}
                    </div>
                  </div>
                </div>

                {/* View Mode Switcher: Official Embed vs Native Cirrus Roster */}
                <div
                  role="tablist"
                  aria-label="Discord widget view mode"
                  className="flex items-center gap-1 rounded bg-[#111214] p-0.5"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={viewMode === 'embed'}
                    onClick={() => setViewMode('embed')}
                    className={`rounded px-2 py-1 text-[11px] font-medium transition-colors duration-150 ${
                      viewMode === 'embed'
                        ? 'bg-[#246BFD] text-white'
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
                        ? 'bg-[#246BFD] text-white'
                        : 'text-[#A0A5B0] hover:text-white'
                    }`}
                  >
                    Roster
                  </button>
                </div>
              </div>

              {/* Widget Body */}
              {viewMode === 'embed' ? (
                <div className="flex justify-center bg-[#191B20] p-3">
                  <iframe
                    title="Cirrus Client Discord Widget"
                    src={`https://discord.com/widget?id=${guildId}&theme=dark`}
                    width="350"
                    height="500"
                    sandbox="allow-popups allow-popups-to-escape-sandbox allow-same-origin allow-scripts"
                    className="w-full rounded-md border border-white/[0.06] bg-transparent"
                  />
                </div>
              ) : (
                <div className="flex h-[524px] flex-col justify-between bg-[#191B20] p-4">
                  <div className="space-y-4 overflow-y-auto pr-1">
                    {widgetData ? (
                      <>
                        {widgetData.channels.length > 0 && (
                          <div>
                            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#A0A5B0]">
                              Voice Channels
                            </p>
                            <ul className="mt-2 space-y-1">
                              {widgetData.channels.slice(0, 4).map((channel) => (
                                <li
                                  key={channel.id}
                                  className="flex items-center gap-2 rounded bg-[#202329] px-2.5 py-1.5 text-xs text-white"
                                >
                                  <Hash
                                    className="h-3.5 w-3.5 shrink-0 text-[#B9DEFF]"
                                    aria-hidden="true"
                                  />
                                  <span className="truncate">{channel.name}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}

                        <div>
                          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#A0A5B0]">
                            Members Online ({widgetData.members.length})
                          </p>
                          <ul className="mt-2 space-y-1.5">
                            {widgetData.members.slice(0, 10).map((member) => (
                              <li
                                key={member.id}
                                className="flex items-center justify-between gap-2 rounded border border-white/[0.04] bg-[#202329] px-2.5 py-1.5"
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
                                      <div className="truncate text-[10px] text-[#B9DEFF]">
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
                        <DiscordIcon className="h-8 w-8 text-[#B9DEFF]" />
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
                        className="flex w-full items-center justify-center gap-2 rounded-md bg-[#246BFD] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#1455FF]"
                      >
                        <DiscordIcon className="h-3.5 w-3.5" />
                        <span>Connect to Discord</span>
                      </a>
                    ) : (
                      <ActionLink
                        linkType="discord"
                        onMissingLink={onExternalAction}
                        className="flex w-full items-center justify-center gap-2 rounded-md bg-[#246BFD] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#1455FF]"
                      >
                        <DiscordIcon className="h-3.5 w-3.5" />
                        <span>Connect to Discord</span>
                      </ActionLink>
                    )}
                  </div>
                </div>
              )}
            </motion.div>
          </Reveal>
        </div>
      </div>
    </section>
  );
}
