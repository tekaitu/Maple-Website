import {ExternalLink, Github, Globe} from 'lucide-react';
import {useEffect, useMemo, useState} from 'react';
import {
  detectSocialKind,
  groupTeamMembersByDepartment,
  TEAM_DEPARTMENTS,
  type TeamMemberDto,
} from '../../shared/teamRoster';
import {siteConfig} from '../config/site';
import {CountryFlag} from '../components/CountryFlag';
import {DiscordIcon} from '../components/Icons';
import {MapleAccountIcon} from '../components/MaplePlusBadge';
import {TeamSkinRender} from '../components/TeamSkinRender';

function XSocialGlyph({className = 'h-3.5 w-3.5'}: {className?: string}) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
  );
}

function SocialLinkIcon({url, name}: {url: string; name: string}) {
  const kind = detectSocialKind(url);
  if (!kind) return null;
  const label =
    kind === 'x'
      ? `${name} on X`
      : kind === 'github'
        ? `${name} on GitHub`
        : kind === 'discord'
          ? `${name} on Discord`
          : `${name} link`;

  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={label}
      title={label}
      className="inline-flex h-5 w-5 items-center justify-center rounded text-slate-500 transition-colors hover:text-[#E25303] dark:text-[#8E8882] dark:hover:text-[#F09A5A]"
    >
      {kind === 'x' && <XSocialGlyph className="h-3 w-3" />}
      {kind === 'github' && <Github className="h-3.5 w-3.5" aria-hidden="true" />}
      {kind === 'discord' && <DiscordIcon className="h-3.5 w-3.5" aria-hidden="true" />}
      {kind === 'link' && <Globe className="h-3 w-3" aria-hidden="true" />}
    </a>
  );
}

function MemberCard({
  member,
  roleLabel,
  roleIconKey,
  roleIconAssetPath,
}: {
  member: TeamMemberDto;
  roleLabel: string;
  roleIconKey: (typeof TEAM_DEPARTMENTS)[number]['iconRoleKey'];
  roleIconAssetPath: string;
}) {
  const subtitle = member.title || roleLabel;
  return (
    <article className="group flex min-w-0 flex-col">
      <div className="relative aspect-[4/5] w-full overflow-hidden rounded-xl border border-[#E6D4C5] bg-[radial-gradient(ellipse_at_center,#FFF9F4_0%,#F6ECE3_72%,#EFE1D5_100%)] transition-colors duration-200 group-hover:border-[#E25303]/45 dark:border-white/[0.08] dark:bg-[radial-gradient(ellipse_at_center,#252020_0%,#151519_72%,#101014_100%)] dark:group-hover:border-[#E25303]/55">
        <TeamSkinRender
          minecraftUsername={member.minecraftUsername}
          minecraftUuid={member.minecraftUuid}
          displayName={member.displayName}
        />
      </div>

      <div className="mt-2.5 flex min-w-0 items-center gap-1.5">
        <h3 className="truncate font-display text-sm font-bold text-slate-950 dark:text-white">
          {member.displayName}
        </h3>
        {member.countryCode && (
          <CountryFlag
            code={member.countryCode}
            decorative
            className="h-3 w-[18px] shrink-0"
          />
        )}
        <MapleAccountIcon
          primaryRoleId={roleIconKey}
          iconAssetPath={roleIconAssetPath}
          sizeClassName="h-5 w-5 shrink-0"
        />
      </div>

      {(subtitle || member.socialUrl) && (
        <div className="mt-0.5 flex min-w-0 items-center gap-2">
          {subtitle && (
            <p className="truncate text-xs text-slate-600 dark:text-[#9A948E]">
              {subtitle}
            </p>
          )}
          {member.socialUrl && (
            <SocialLinkIcon url={member.socialUrl} name={member.displayName} />
          )}
        </div>
      )}
    </article>
  );
}

export function TeamPage() {
  const [members, setMembers] = useState<TeamMemberDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeRoleKey, setActiveRoleKey] = useState<string>('');

  useEffect(() => {
    let cancelled = false;
    fetch('/api/v1/team')
      .then(async (res) => {
        if (!res.ok) return null;
        return (await res.json()) as {members?: TeamMemberDto[]};
      })
      .then((data) => {
        if (cancelled) return;
        setMembers(Array.isArray(data?.members) ? data.members : []);
      })
      .catch(() => {
        if (!cancelled) setMembers([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const departments = useMemo(() => groupTeamMembersByDepartment(members), [members]);

  useEffect(() => {
    if (departments.length === 0) return;
    setActiveRoleKey((prev) =>
      departments.some((d) => d.department.key === prev) ? prev : departments[0].department.key,
    );

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible.length > 0) {
          const id = visible[0].target.id.replace(/^team-/, '');
          if (id) setActiveRoleKey(id);
        }
      },
      {rootMargin: '-120px 0px -60% 0px', threshold: 0.05},
    );

    for (const dept of departments) {
      const el = document.getElementById(`team-${dept.department.key}`);
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  }, [departments]);

  const scrollToDepartment = (departmentKey: string) => {
    setActiveRoleKey(departmentKey);
    const el = document.getElementById(`team-${departmentKey}`);
    if (el) {
      const top = el.getBoundingClientRect().top + window.scrollY - 96;
      window.scrollTo({top, behavior: 'smooth'});
    }
  };

  return (
    <section className="mx-auto max-w-[1380px] px-4 pt-12 pb-24 sm:px-6 lg:px-8">
      {/* Centered Page Header */}
      <header className="mx-auto max-w-2xl text-center">
        <h1 className="font-display text-3xl font-extrabold tracking-tight text-slate-950 sm:text-4xl dark:text-white">
          Maple Client Staff
        </h1>
        <p className="mt-2.5 text-sm font-medium text-slate-600 sm:text-base dark:text-[#A5A09B]">
          Check out all of our staff who work to keep the client running smoothly.
        </p>
      </header>

      {/* Main Content + Right Quick Scroll Sidebar */}
      <div className="mt-12 grid grid-cols-1 items-start gap-10 lg:grid-cols-[minmax(0,1fr)_220px]">
        <div className="min-w-0 space-y-12">
          {loading ? (
            <div className="space-y-8">
              <div>
                <div className="h-6 w-32 rounded-lg bg-slate-900/10 dark:bg-white/10" />
                <div className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
                  {[0, 1, 2, 3, 4].map((idx) => (
                    <div key={idx} className="space-y-2.5">
                      <div className="aspect-[4/5] w-full rounded-xl border border-[#E6D4C5] bg-[radial-gradient(ellipse_at_center,#FFF9F4_0%,#F6ECE3_72%,#EFE1D5_100%)] dark:border-white/[0.08] dark:bg-[radial-gradient(ellipse_at_center,#252020_0%,#151519_72%,#101014_100%)]" />
                      <div className="h-4 w-24 rounded bg-slate-900/10 dark:bg-white/10" />
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : departments.length === 0 ? (
            <div className="rounded-2xl border border-slate-900/10 bg-white/80 px-6 py-16 text-center dark:border-white/10 dark:bg-[#16161A]">
              <h2 className="font-display text-lg font-bold text-slate-950 dark:text-white">
                Team roster coming soon
              </h2>
              <p className="mt-1.5 text-sm text-slate-600 dark:text-[#A5A09B]">
                No team members are listed right now.
              </p>
            </div>
          ) : (
            departments.map(({department, members: deptMembers, roles: deptRoles}) => (
              <section
                key={department.key}
                id={`team-${department.key}`}
                className="scroll-mt-24 space-y-6"
              >
                <div className="flex items-center gap-2.5 border-b border-slate-900/[0.08] pb-3 dark:border-white/[0.08]">
                  <MapleAccountIcon
                    primaryRoleId={department.iconRoleKey}
                    iconAssetPath={department.iconAssetPath}
                    sizeClassName="h-7 w-7 shrink-0"
                  />
                  <h2 className="font-display text-xl font-extrabold tracking-tight text-slate-950 dark:text-white">
                    {department.label}
                  </h2>
                  <span className="font-mono text-sm font-semibold text-slate-500 dark:text-[#7D7872]">
                    ({deptMembers.length})
                  </span>
                </div>

                <div className="space-y-6">
                  {deptRoles.map(({role, members: roleMembers}) => (
                    <div key={role.key} className="space-y-3">
                      <div className="flex items-center gap-2">
                        <span
                          className="h-1.5 w-1.5 rounded-full"
                          style={{backgroundColor: department.colorHex}}
                          aria-hidden="true"
                        />
                        <h3 className="font-display text-sm font-bold tracking-wide text-slate-800 dark:text-[#E7E2DC]">
                          {role.label}
                        </h3>
                        <span className="font-mono text-xs font-medium text-slate-500 dark:text-[#7D7872]">
                          ({roleMembers.length})
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
                        {roleMembers.map((member) => (
                          <MemberCard
                            key={member.id}
                            member={member}
                            roleLabel={role.singularLabel}
                            roleIconKey={department.iconRoleKey}
                            roleIconAssetPath={department.iconAssetPath}
                          />
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            ))
          )}
        </div>

        {/* Sticky Quick Scroll Sidebar */}
        {departments.length > 0 && (
          <aside className="lg:sticky lg:top-24">
            <div className="flex items-center gap-2 text-xs font-bold tracking-wide text-slate-600 dark:text-[#A5A09B]">
              <span
                className="h-2 w-2 rounded-full bg-[#E25303] dark:bg-[#F09A5A]"
                aria-hidden="true"
              />
              <span>Quick Scroll</span>
            </div>

            <nav aria-label="Team departments quick scroll" className="mt-3 flex flex-col gap-1.5">
              {departments.map(({department, members: deptMembers}) => {
                const isActive = activeRoleKey === department.key;
                return (
                  <button
                    key={department.key}
                    type="button"
                    onClick={() => scrollToDepartment(department.key)}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-xs font-semibold transition-colors ${
                      isActive
                        ? 'border-[#E25303]/45 bg-[#FFF3EC] text-slate-950 dark:border-[#E25303]/55 dark:bg-[#221A17] dark:text-white'
                        : 'border-slate-900/10 bg-white/85 text-slate-700 hover:border-[#E25303]/35 hover:text-slate-950 dark:border-white/[0.08] dark:bg-[#16161A] dark:text-[#D2CCC6] dark:hover:border-white/20 dark:hover:text-white'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <MapleAccountIcon
                        primaryRoleId={department.iconRoleKey}
                        iconAssetPath={department.iconAssetPath}
                        sizeClassName="h-5 w-5 shrink-0"
                      />
                      <span className="truncate">{department.label}</span>
                    </span>
                    <span className="font-mono text-[11px] font-medium text-slate-500 dark:text-[#7D7872]">
                      {deptMembers.length}
                    </span>
                  </button>
                );
              })}
            </nav>

            {siteConfig.links.discord && (
              <a
                href={siteConfig.links.discord}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg border border-slate-900/12 bg-white px-3 py-2 text-xs font-semibold text-slate-800 transition-colors hover:border-[#E25303]/45 hover:text-[#E25303] dark:border-white/10 dark:bg-[#1D1D22] dark:text-white dark:hover:border-[#F09A5A]/50 dark:hover:text-[#F09A5A]"
              >
                <DiscordIcon className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Join our Discord</span>
                <ExternalLink className="h-3 w-3 opacity-70" aria-hidden="true" />
              </a>
            )}
          </aside>
        )}
      </div>
    </section>
  );
}
