import {useState} from 'react';
import {ChevronDown} from 'lucide-react';
import {FAQS} from '../config/site';

export function FaqSection() {
  const [openId, setOpenId] = useState<string | null>(FAQS[0]?.id ?? null);

  const toggleItem = (id: string) => {
    setOpenId((current) => (current === id ? null : id));
  };

  return (
    <section id="faq" className="bg-[#111214] py-20 sm:py-24">
      <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8">
        <div>
          <p className="text-sm font-medium text-[#B9DEFF]">FAQ</p>
          <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-white sm:text-4xl text-balance">
            Frequently asked questions.
          </h2>
          <p className="mt-3 text-base leading-relaxed text-[#A0A5B0]">
            Straight answers about platform availability, installation, and supported
            versions.
          </p>
        </div>

        <div className="mt-10 divide-y divide-white/[0.08] rounded-lg border border-white/[0.08] bg-[#191B20]">
          {FAQS.map((item) => {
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
                    className="flex w-full items-center justify-between gap-4 px-6 py-5 text-left transition-colors duration-150 hover:bg-[#202329]/60 focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[#246BFD]"
                  >
                    <span className="font-display text-base font-semibold text-white">
                      {item.question}
                    </span>
                    <ChevronDown
                      className={`h-4 w-4 shrink-0 text-[#A0A5B0] transition-transform duration-200 ${
                        isOpen ? 'rotate-180 text-[#B9DEFF]' : ''
                      }`}
                      aria-hidden="true"
                    />
                  </button>
                </h3>

                {isOpen && (
                  <div
                    id={panelId}
                    role="region"
                    aria-labelledby={buttonId}
                    className="px-6 pb-5 text-sm leading-relaxed text-[#A0A5B0]"
                  >
                    {item.answer}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
