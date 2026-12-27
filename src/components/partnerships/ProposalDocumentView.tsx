import {ShieldCheck} from 'lucide-react';
import type {MapleFirstTermsConfig, PartnershipProposalSection} from '../../../shared/partnerships';
import {formatShortDate} from '../../lib/partnershipsApi';

interface ProposalDocumentViewProps {
  title: string;
  subtitle: string;
  version: number;
  status: string;
  referenceCode?: string;
  sections: PartnershipProposalSection[];
  mapleFirstTerms: MapleFirstTermsConfig;
  updatedAtIso?: string;
}

const SECTION_CATEGORY_LABEL: Record<string, string> = {
  introduction: 'Overview',
  maple_overview: 'Maple Ecosystem',
  partner_profile: 'Partner Profile',
  objectives: 'Objectives',
  collaboration: 'Collaboration',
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

export function ProposalDocumentView({
  title,
  subtitle,
  version,
  status,
  referenceCode,
  sections,
  mapleFirstTerms,
  updatedAtIso,
}: ProposalDocumentViewProps) {
  const ordered = [...sections].filter((s) => s.enabled !== false).sort((a, b) => a.sortOrder - b.sortOrder);

  return (
    <article className="rounded-2xl border border-slate-900/10 bg-white dark:border-[#302A27] dark:bg-[#141418]">
      {/* Document Header */}
      <div className="border-b border-slate-900/8 px-6 py-6 sm:px-8 dark:border-[#302A27]">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-[#A5A09B]">
          {referenceCode && <span className="font-mono tabular-nums">{referenceCode}</span>}
          {referenceCode && <span aria-hidden="true">·</span>}
          <span className="font-mono tabular-nums">Version {version}</span>
          <span aria-hidden="true">·</span>
          <span className="capitalize">{status.replace(/_/g, ' ')}</span>
          {updatedAtIso && (
            <>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">Updated {formatShortDate(updatedAtIso)}</span>
            </>
          )}
        </div>
        <h2 className="mt-2 font-display text-2xl font-bold tracking-tight text-slate-950 text-balance sm:text-[28px] dark:text-[#F5F3F1]">
          {title}
        </h2>
        {subtitle && (
          <p className="mt-1.5 text-sm text-slate-600 dark:text-[#A5A09B]">{subtitle}</p>
        )}
      </div>

      {/* Proposal Sections */}
      <div className="divide-y divide-slate-900/8 px-6 sm:px-8 dark:divide-[#302A27]">
        {ordered.map((sec, idx) => {
          const isOffer = sec.category === 'maple_offers';
          const isExpect = sec.category === 'maple_expects';
          return (
            <section key={sec.id} className="py-6">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="font-display text-base font-semibold text-slate-950 dark:text-[#F5F3F1]">
                  {String(idx + 1).padStart(2, '0')}. {sec.title}
                </h3>
                <span
                  className={`text-xs font-medium ${
                    isOffer
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : isExpect
                        ? 'text-[#C74602] dark:text-[#F09A5A]'
                        : 'text-slate-500 dark:text-[#78726E]'
                  }`}
                >
                  {SECTION_CATEGORY_LABEL[sec.category] ?? 'Section'}
                </span>
              </div>
              <div className="mt-3 max-w-[74ch] whitespace-pre-line text-sm leading-relaxed text-slate-700 dark:text-[#D5CFC9]">
                {sec.body}
              </div>
            </section>
          );
        })}
      </div>

      {/* Maple-First Governance Terms */}
      <div className="border-t border-slate-900/8 bg-[#FAF8F6] px-6 py-5 sm:px-8 dark:border-[#302A27] dark:bg-[#111114]">
        <div className="flex items-start gap-3">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#E25303] dark:text-[#E47735]" aria-hidden="true" />
          <div className="min-w-0">
            <h4 className="text-sm font-semibold text-slate-900 dark:text-[#F5F3F1]">
              Governance & Standard Terms
            </h4>
            <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-[#A5A09B]">
              <span>Exclusivity: {mapleFirstTerms.exclusivityEnabled ? 'Negotiated' : 'Disabled by default'}</span>
              <span aria-hidden="true">·</span>
              <span>Brand Usage: {mapleFirstTerms.brandAuthorizationRequired ? 'Requires prior written authorization' : 'Custom'}</span>
              <span aria-hidden="true">·</span>
              <span>Activation: Requires explicit Maple approval & completed agreement</span>
            </div>
            {mapleFirstTerms.customRestrictions && (
              <p className="mt-2 max-w-[74ch] text-xs leading-relaxed text-slate-600 dark:text-[#A5A09B]">
                {mapleFirstTerms.customRestrictions}
              </p>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}
