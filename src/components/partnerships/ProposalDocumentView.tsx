import {ArrowUpRight, CheckCircle2, ShieldCheck} from 'lucide-react';
import type {MapleFirstTermsConfig, PartnershipProposalSection} from '../../../shared/partnerships';
import {formatShortDate} from '../../lib/partnershipsApi';
import {StatusLabel} from './PartnershipsShell';

interface ProposalDocumentViewProps {
  title: string;
  subtitle: string;
  version: number;
  status: string;
  referenceCode?: string;
  sections: PartnershipProposalSection[];
  mapleFirstTerms: MapleFirstTermsConfig;
  updatedAtIso?: string;
  organizationName?: string;
  showToc?: boolean;
  compact?: boolean;
}

const SECTION_CATEGORY_LABEL: Record<string, string> = {
  introduction: 'Overview',
  maple_overview: 'Maple Ecosystem',
  partner_profile: 'Partner Profile',
  objectives: 'Objectives',
  collaboration: 'Collaboration Scope',
  maple_offers: 'What Maple Offers',
  maple_expects: 'What Maple Expects',
  responsibilities: 'Responsibilities',
  deliverables: 'Deliverables',
  marketing: 'Visibility & Marketing',
  technical: 'Technical Scope',
  resources: 'Resources',
  commercial: 'Commercial Terms',
  confidentiality: 'Confidentiality',
  intellectual_property: 'Brand & IP Rights',
  duration_renewal: 'Term & Renewal',
  termination: 'Termination',
  custom: 'Additional Clause',
};

function renderFormattedBody(body: string, bulletAccent: string) {
  const lines = body.split('\n');
  const blocks: Array<{type: 'p' | 'ul'; items: string[]}> = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    if (/^[•\-*]\s+/.test(line)) {
      const text = line.replace(/^[•\-*]\s+/, '');
      const last = blocks[blocks.length - 1];
      if (last && last.type === 'ul') {
        last.items.push(text);
      } else {
        blocks.push({type: 'ul', items: [text]});
      }
    } else {
      blocks.push({type: 'p', items: [line]});
    }
  }

  return (
    <div className="space-y-3">
      {blocks.map((block, bIdx) =>
        block.type === 'ul' ? (
          <ul key={bIdx} className="space-y-2.5">
            {block.items.map((item, iIdx) => (
              <li
                key={iIdx}
                className="flex items-start gap-2.5 text-[14px] leading-[1.65] text-slate-700 dark:text-[#D5CFC9]"
              >
                <span
                  className={`mt-[9px] h-1.5 w-1.5 shrink-0 rounded-full ${bulletAccent}`}
                  aria-hidden="true"
                />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p
            key={bIdx}
            className="text-[14px] leading-[1.72] text-slate-700 dark:text-[#D5CFC9]"
          >
            {block.items[0]}
          </p>
        ),
      )}
    </div>
  );
}

export function ProposalDocumentView({
  title,
  subtitle,
  version,
  status,
  referenceCode,
  sections,
  mapleFirstTerms,
  updatedAtIso,
  organizationName,
  showToc = true,
  compact = false,
}: ProposalDocumentViewProps) {
  const ordered = [...sections]
    .filter((s) => s.enabled !== false)
    .sort((a, b) => a.sortOrder - b.sortOrder);

  const offersIdx = ordered.findIndex((s) => s.category === 'maple_offers');
  const expectsIdx = ordered.findIndex((s) => s.category === 'maple_expects');
  const pairExchange =
    !compact && offersIdx >= 0 && expectsIdx >= 0 && Math.abs(offersIdx - expectsIdx) === 1;
  const offersSection = pairExchange ? ordered[offersIdx] : null;
  const expectsSection = pairExchange ? ordered[expectsIdx] : null;
  const pairStartIdx = pairExchange ? Math.min(offersIdx, expectsIdx) : -1;

  const displayEntries: Array<
    | {kind: 'single'; sec: PartnershipProposalSection; num: number}
    | {
        kind: 'exchange';
        offers: PartnershipProposalSection;
        expects: PartnershipProposalSection;
        num: number;
      }
  > = [];

  for (let i = 0; i < ordered.length; i++) {
    if (pairExchange && i === pairStartIdx && offersSection && expectsSection) {
      displayEntries.push({
        kind: 'exchange',
        offers: offersSection,
        expects: expectsSection,
        num: i + 1,
      });
      i += 1;
    } else {
      displayEntries.push({kind: 'single', sec: ordered[i], num: i + 1});
    }
  }

  const tocItems = ordered.map((sec, idx) => ({
    id: `mp-prop-sec-${sec.id}`,
    num: String(idx + 1).padStart(2, '0'),
    title: sec.title,
    category: sec.category,
  }));

  const documentSheet = (
    <article className="overflow-hidden rounded-[16px] border border-slate-900/[0.09] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.03)] dark:border-white/[0.08] dark:bg-[#141418] dark:shadow-none">
      {/* Formal Document Masthead */}
      <header
        className={`border-b border-slate-900/[0.08] dark:border-white/[0.08] ${
          compact ? 'px-6 py-6' : 'px-6 py-8 sm:px-10 sm:py-10'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="font-mono text-[11px] font-medium uppercase tracking-[0.12em] text-[#C74602] dark:text-[#F09A5A]">
            Maple Partnership Proposal
          </span>
          <StatusLabel status={status} />
        </div>

        <h2
          className={`mt-4 max-w-[26ch] font-display font-bold tracking-[-0.03em] text-slate-950 text-balance dark:text-[#F5F3F1] ${
            compact ? 'text-xl leading-tight' : 'text-[28px] leading-[1.14] sm:text-[34px]'
          }`}
        >
          {title}
        </h2>
        {subtitle && (
          <p className="mt-2.5 max-w-[65ch] text-sm leading-relaxed text-slate-600 sm:text-[15px] dark:text-[#A5A09B]">
            {subtitle}
          </p>
        )}

        {/* Hairline Metadata Ledger */}
        <dl
          className={`mt-7 grid grid-cols-2 gap-x-6 gap-y-4 border-t border-slate-900/[0.08] pt-5 dark:border-white/[0.08] ${
            compact ? '' : 'sm:grid-cols-4'
          }`}
        >
          {organizationName && (
            <div className={compact ? 'col-span-2' : undefined}>
              <dt className="text-[11px] font-medium text-slate-500 dark:text-[#78726E]">
                Prepared For
              </dt>
              <dd className="mt-1 text-xs font-semibold text-slate-950 dark:text-[#F5F3F1]">
                {organizationName}
              </dd>
            </div>
          )}
          {referenceCode && (
            <div>
              <dt className="text-[11px] font-medium text-slate-500 dark:text-[#78726E]">
                Reference
              </dt>
              <dd className="mt-1 whitespace-nowrap font-mono text-xs font-semibold text-slate-950 tabular-nums dark:text-[#F5F3F1]">
                {referenceCode}
              </dd>
            </div>
          )}
          <div>
            <dt className="text-[11px] font-medium text-slate-500 dark:text-[#78726E]">
              Revision
            </dt>
            <dd className="mt-1 whitespace-nowrap font-mono text-xs font-semibold text-slate-950 tabular-nums dark:text-[#F5F3F1]">
              Version {version}.0
            </dd>
          </div>
          {updatedAtIso && (
            <div>
              <dt className="text-[11px] font-medium text-slate-500 dark:text-[#78726E]">
                Last Updated
              </dt>
              <dd className="mt-1 font-mono text-xs font-semibold text-slate-950 tabular-nums dark:text-[#F5F3F1]">
                {formatShortDate(updatedAtIso)}
              </dd>
            </div>
          )}
        </dl>
      </header>

      {/* Document Body */}
      <div className={`divide-y divide-slate-900/[0.07] dark:divide-white/[0.07] ${compact ? 'px-6' : 'px-6 sm:px-10'}`}>
        {displayEntries.map((entry) => {
          if (entry.kind === 'exchange') {
            return (
              <section
                key={`pair-${entry.offers.id}-${entry.expects.id}`}
                id={`mp-prop-sec-${entry.offers.id}`}
                className="scroll-mt-32 py-8"
              >
                <div className="mb-5 flex flex-wrap items-baseline justify-between gap-2">
                  <div className="flex items-baseline gap-3">
                    <span className="font-mono text-xs font-medium text-slate-400 tabular-nums dark:text-[#6E6864]">
                      {String(entry.num).padStart(2, '0')}–{String(entry.num + 1).padStart(2, '0')}
                    </span>
                    <h3 className="font-display text-lg font-bold tracking-tight text-slate-950 dark:text-[#F5F3F1]">
                      Mutual Commitments & Exchange of Value
                    </h3>
                  </div>
                  <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-400 dark:text-[#6E6864]">
                    Two-Sided Scope
                  </span>
                </div>

                <div className="grid gap-4 md:grid-cols-2">
                  {/* What Maple Offers */}
                  <div className="rounded-[12px] border border-emerald-700/[0.16] bg-emerald-500/[0.035] p-5 dark:border-emerald-400/[0.18] dark:bg-emerald-500/[0.05]">
                    <div className="mb-3 flex items-center justify-between gap-2 border-b border-emerald-700/[0.12] pb-3 dark:border-emerald-400/[0.14]">
                      <div className="flex items-center gap-2">
                        <CheckCircle2
                          className="h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400"
                          aria-hidden="true"
                        />
                        <h4 className="font-display text-sm font-bold text-emerald-950 dark:text-emerald-200">
                          {entry.offers.title}
                        </h4>
                      </div>
                      <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.06em] text-emerald-700 dark:text-emerald-400">
                        Maple
                      </span>
                    </div>
                    {renderFormattedBody(entry.offers.body, 'bg-emerald-600 dark:bg-emerald-400')}
                  </div>

                  {/* What Maple Expects */}
                  <div
                    id={`mp-prop-sec-${entry.expects.id}`}
                    className="scroll-mt-32 rounded-[12px] border border-[#E25303]/[0.18] bg-[#E25303]/[0.03] p-5 dark:border-[#E47735]/[0.22] dark:bg-[#C65A24]/[0.07]"
                  >
                    <div className="mb-3 flex items-center justify-between gap-2 border-b border-[#E25303]/[0.14] pb-3 dark:border-[#E47735]/[0.16]">
                      <div className="flex items-center gap-2">
                        <ArrowUpRight
                          className="h-4 w-4 shrink-0 text-[#C74602] dark:text-[#F09A5A]"
                          aria-hidden="true"
                        />
                        <h4 className="font-display text-sm font-bold text-slate-950 dark:text-[#F5F3F1]">
                          {entry.expects.title}
                        </h4>
                      </div>
                      <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.06em] text-[#C74602] dark:text-[#F09A5A]">
                        Partner
                      </span>
                    </div>
                    {renderFormattedBody(entry.expects.body, 'bg-[#E25303] dark:bg-[#E47735]')}
                  </div>
                </div>
              </section>
            );
          }

          const sec = entry.sec;
          const isOffer = sec.category === 'maple_offers';
          const isExpect = sec.category === 'maple_expects';
          const bulletAccent = isOffer
            ? 'bg-emerald-600 dark:bg-emerald-400'
            : isExpect
              ? 'bg-[#E25303] dark:bg-[#E47735]'
              : 'bg-slate-400 dark:bg-[#78726E]';

          return (
            <section
              key={sec.id}
              id={`mp-prop-sec-${sec.id}`}
              className={`scroll-mt-32 ${compact ? 'py-5' : 'py-7 sm:py-8'}`}
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div className="flex items-baseline gap-3">
                  <span className="font-mono text-xs font-medium text-slate-400 tabular-nums dark:text-[#6E6864]">
                    {String(entry.num).padStart(2, '0')}
                  </span>
                  <h3 className="font-display text-[17px] font-bold tracking-tight text-slate-950 dark:text-[#F5F3F1]">
                    {sec.title}
                  </h3>
                </div>
                <span
                  className={`font-mono text-[10px] font-semibold uppercase tracking-[0.08em] ${
                    isOffer
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : isExpect
                        ? 'text-[#C74602] dark:text-[#F09A5A]'
                        : 'text-slate-400 dark:text-[#6E6864]'
                  }`}
                >
                  {SECTION_CATEGORY_LABEL[sec.category] ?? 'Section'}
                </span>
              </div>
              <div className={`mt-3.5 max-w-[72ch] ${compact ? '' : 'sm:pl-[30px]'}`}>
                {renderFormattedBody(sec.body, bulletAccent)}
              </div>
            </section>
          );
        })}
      </div>

      {/* Formal Governance Footer Ledger */}
      <footer className="border-t border-slate-900/[0.08] bg-[#FAF8F5] px-6 py-6 sm:px-10 dark:border-white/[0.08] dark:bg-[#101013]">
        <div className="flex items-center gap-2.5">
          <ShieldCheck
            className="h-4 w-4 shrink-0 text-[#E25303] dark:text-[#E47735]"
            aria-hidden="true"
          />
          <h4 className="font-display text-sm font-bold text-slate-950 dark:text-[#F5F3F1]">
            Governance & Maple-First Terms
          </h4>
        </div>

        <dl className="mt-4 grid gap-4 sm:grid-cols-3">
          <div className="border-t border-slate-900/[0.08] pt-3 dark:border-white/[0.08]">
            <dt className="text-[11px] font-medium text-slate-500 dark:text-[#78726E]">
              Exclusivity
            </dt>
            <dd className="mt-1 text-xs font-semibold text-slate-900 dark:text-[#E5E0DB]">
              {mapleFirstTerms.exclusivityEnabled
                ? 'Explicitly negotiated'
                : 'Disabled by default'}
            </dd>
          </div>
          <div className="border-t border-slate-900/[0.08] pt-3 dark:border-white/[0.08]">
            <dt className="text-[11px] font-medium text-slate-500 dark:text-[#78726E]">
              Brand Authorization
            </dt>
            <dd className="mt-1 text-xs font-semibold text-slate-900 dark:text-[#E5E0DB]">
              {mapleFirstTerms.brandAuthorizationRequired
                ? 'Written approval required'
                : 'Per attached schedule'}
            </dd>
          </div>
          <div className="border-t border-slate-900/[0.08] pt-3 dark:border-white/[0.08]">
            <dt className="text-[11px] font-medium text-slate-500 dark:text-[#78726E]">
              Activation Authority
            </dt>
            <dd className="mt-1 text-xs font-semibold text-slate-900 dark:text-[#E5E0DB]">
              Maple approval + dual acceptance
            </dd>
          </div>
        </dl>

        {mapleFirstTerms.customRestrictions && (
          <p className="mt-4 max-w-[74ch] border-t border-slate-900/[0.07] pt-3 text-xs leading-relaxed text-slate-600 dark:border-white/[0.07] dark:text-[#A5A09B]">
            {mapleFirstTerms.customRestrictions}
          </p>
        )}
      </footer>
    </article>
  );

  if (!showToc || compact || tocItems.length < 3) {
    return documentSheet;
  }

  return (
    <div className="grid gap-8 lg:grid-cols-[210px_minmax(0,1fr)] lg:items-start">
      <aside className="hidden lg:sticky lg:top-32 lg:block">
        <div className="mb-3 font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-slate-400 dark:text-[#6E6864]">
          Contents
        </div>
        <ol className="space-y-1.5 border-l border-slate-900/[0.08] pl-3.5 dark:border-white/[0.08]">
          {tocItems.map((item) => (
            <li key={item.id}>
              <a
                href={`#${item.id}`}
                className="group flex items-baseline gap-2 py-0.5 text-xs leading-snug text-slate-500 transition-colors hover:text-slate-950 dark:text-[#8E8883] dark:hover:text-[#F5F3F1]"
              >
                <span className="font-mono text-[10px] text-slate-400 tabular-nums group-hover:text-[#C74602] dark:text-[#5F5955] dark:group-hover:text-[#F09A5A]">
                  {item.num}
                </span>
                <span className="truncate">{item.title}</span>
              </a>
            </li>
          ))}
        </ol>
      </aside>
      {documentSheet}
    </div>
  );
}
