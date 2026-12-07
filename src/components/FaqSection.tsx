import {useMemo, useState} from 'react';
import {AnimatePresence, motion, useReducedMotion} from 'motion/react';
import {ChevronDown, Search, X} from 'lucide-react';
import {FAQS} from '../config/site';
import {Reveal} from './Reveal';
import {SectionBetaTag, useSectionFlag} from './SectionBetaTag';

function filterFaqsByQuery(query: string) {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return FAQS;
  const tokens = normalized.split(/\s+/).filter(Boolean);
  return FAQS.filter((item) => {
    const searchableText = `${item.question} ${item.answer}`.toLowerCase();
    return tokens.every((token) => searchableText.includes(token));
  });
}

export function FaqSection() {
  const {isVisible} = useSectionFlag('section_faq');
  const [searchQuery, setSearchQuery] = useState('');
  const [openId, setOpenId] = useState<string | null>(FAQS[0]?.id ?? null);
  const shouldReduceMotion = useReducedMotion();

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredFaqs = useMemo(
    () => filterFaqsByQuery(searchQuery),
    [searchQuery]
  );

  const handleSearchChange = (nextQuery: string) => {
    setSearchQuery(nextQuery);
    const nextFiltered = filterFaqsByQuery(nextQuery);
    if (
      nextQuery.trim() &&
      nextFiltered.length > 0 &&
      (!openId || !nextFiltered.some((item) => item.id === openId))
    ) {
      setOpenId(nextFiltered[0].id);
    }
  };

  const toggleItem = (id: string) => {
    setOpenId((current) => (current === id ? null : id));
  };

  const clearSearch = () => {
    setSearchQuery('');
    if (!openId) {
      setOpenId(FAQS[0]?.id ?? null);
    }
  };

  if (!isVisible) return null;

  return (
    <section id="faq" className="py-20 sm:py-24">
      <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8">
        <Reveal>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-semibold text-[#E25303] dark:text-[#F09A5A]">FAQ</p>
              <SectionBetaTag flagKey="section_faq" />
            </div>
            <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-slate-950 sm:text-4xl text-balance dark:text-white">
              Frequently asked questions.
            </h2>
            <p className="mt-3 text-base leading-relaxed text-slate-600 dark:text-[#D2CCC6]">
              Straight answers about platform availability, installation, and supported
              versions.
            </p>
          </div>
        </Reveal>

        <Reveal delay={0.05}>
          <div className="mt-8">
            <label htmlFor="faq-search" className="sr-only">
              Search frequently asked questions
            </label>
            <div className="relative">
              <Search
                className="pointer-events-none absolute top-1/2 left-4 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-[#A5A09B]"
                aria-hidden="true"
              />
              <input
                id="faq-search"
                type="search"
                value={searchQuery}
                onChange={(event) => handleSearchChange(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape' && searchQuery) {
                    clearSearch();
                  }
                }}
                placeholder="Search questions by keyword (e.g. versions, Windows, launcher, Discord)..."
                aria-label="Search frequently asked questions"
                className="w-full rounded-xl border border-slate-900/10 bg-white/90 py-3 pr-10 pl-11 text-sm text-slate-900 shadow-[0_6px_18px_rgba(15,23,42,0.04)] backdrop-blur-sm transition-all outline-none placeholder:text-slate-400 focus:border-[#E25303] focus:bg-white focus:ring-2 focus:ring-[#E25303]/15 dark:border-white/[0.12] dark:bg-[#19191D]/90 dark:text-white dark:shadow-none dark:placeholder:text-[#A5A09B]/70 dark:focus:border-[#F09A5A] dark:focus:bg-[#202024] dark:focus:ring-[#F09A5A]/20 [&::-webkit-search-cancel-button]:appearance-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={clearSearch}
                  aria-label="Clear FAQ search"
                  className="absolute top-1/2 right-2.5 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-900/10 hover:text-slate-700 dark:text-[#A5A09B] dark:hover:bg-white/[0.1] dark:hover:text-white"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </div>

            {normalizedQuery && (
              <p className="mt-2.5 text-xs font-medium text-slate-500 dark:text-[#A5A09B]">
                Showing {filteredFaqs.length} of {FAQS.length}{' '}
                {filteredFaqs.length === 1 ? 'question' : 'questions'}
              </p>
            )}
          </div>
        </Reveal>

        <Reveal delay={0.08}>
          {filteredFaqs.length > 0 ? (
            <div className="cirrus-float-soft cirrus-float-delay-1 mt-6 divide-y divide-slate-900/[0.08] overflow-hidden rounded-2xl border border-[#E25303]/15 bg-white/90 shadow-[0_12px_32px_rgba(15,23,42,0.05)] dark:divide-white/[0.08] dark:border-white/[0.12] dark:bg-[#19191D]/90">
              {filteredFaqs.map((item) => {
                const isOpen = openId === item.id;
                const buttonId = `faq-btn-${item.id}`;
                const panelId = `faq-panel-${item.id}`;

                return (
                  <div key={item.id}>
                    <h3>
                      <button
                        id={buttonId}
                        type="button"
                        aria-expanded={isOpen}
                        aria-controls={panelId}
                        onClick={() => toggleItem(item.id)}
                        className="flex w-full items-center justify-between gap-4 px-6 py-5 text-left transition-colors duration-150 hover:bg-slate-900/[0.02] dark:hover:bg-white/[0.02]"
                      >
                        <span className="font-display text-base font-bold text-slate-950 dark:text-white">
                          {item.question}
                        </span>
                        <ChevronDown
                          className={`h-4 w-4 shrink-0 text-slate-400 transition-transform duration-200 dark:text-[#A5A09B] ${
                            isOpen ? 'rotate-180 text-[#E25303] dark:text-[#F09A5A]' : ''
                          }`}
                          aria-hidden="true"
                        />
                      </button>
                    </h3>

                    <AnimatePresence initial={false}>
                      {isOpen && (
                        <motion.div
                          id={panelId}
                          role="region"
                          aria-labelledby={buttonId}
                          initial={
                            shouldReduceMotion ? {opacity: 1} : {opacity: 0, height: 0}
                          }
                          animate={{opacity: 1, height: 'auto'}}
                          exit={shouldReduceMotion ? {opacity: 0} : {opacity: 0, height: 0}}
                          transition={{duration: 0.2, ease: [0.16, 1, 0.3, 1]}}
                          className="overflow-hidden"
                        >
                          <div className="px-6 pb-5 text-sm leading-relaxed text-slate-600 dark:text-[#D2CCC6]">
                            {item.answer}
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="mt-6 rounded-2xl border border-[#E25303]/15 bg-white/90 px-6 py-10 text-center shadow-[0_12px_32px_rgba(15,23,42,0.05)] dark:border-white/[0.12] dark:bg-[#19191D]/90">
              <p className="font-display text-base font-bold text-slate-950 dark:text-white">
                No matching questions found
              </p>
              <p className="mt-1.5 text-sm text-slate-600 dark:text-[#D2CCC6]">
                Try a different keyword or clear the search filter to browse all questions.
              </p>
              <button
                type="button"
                onClick={clearSearch}
                className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#E25303] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#C74602] dark:bg-white dark:text-black dark:hover:bg-[#FFE6D8]"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Clear search</span>
              </button>
            </div>
          )}
        </Reveal>
      </div>
    </section>
  );
}
