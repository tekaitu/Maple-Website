import {AlertTriangle, Info, Lightbulb, Sparkles} from 'lucide-react';
import {ReactNode} from 'react';

function isSafeLink(url: string): boolean {
  const trimmed = url.trim();
  return (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    (trimmed.startsWith('/') && !trimmed.startsWith('//'))
  );
}

function renderInline(text: string, keyPrefix = 'i'): ReactNode[] {
  const parts: ReactNode[] = [];
  // Safe tokenizer for images, links, inline code, bold, italic, underline, strikethrough.
  const tokenRegex =
    /(!\[[^\]]*\]\([^)]+\)|\[[^\]]+\]\([^)]+\)|`[^`]+`|\*\*[^*]+\*\*|__[^_]+__|~~[^~]+~~|<u>[\s\S]*?<\/u>|\*(?!\s)[^*]+(?<!\s)\*|_(?!\s)[^_]+(?<!\s)_)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyCounter = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    const key = `${keyPrefix}-${keyCounter++}`;

    if (token.startsWith('![')) {
      const m = /^!\[([^\]]*)\]\(([^)]+)\)$/.exec(token);
      if (m && isSafeLink(m[2])) {
        parts.push(
          <figure key={key} className="my-3 inline-block max-w-full">
            <img
              src={m[2].trim()}
              alt={m[1] || 'Article image'}
              loading="lazy"
              className="max-h-[420px] max-w-full rounded-xl border border-slate-900/10 bg-slate-50 object-contain dark:border-[#302A27] dark:bg-[#141416]"
            />
            {m[1] && (
              <figcaption className="mt-1.5 text-center text-[11px] text-slate-500 dark:text-[#A5A09B]">
                {m[1]}
              </figcaption>
            )}
          </figure>,
        );
      } else {
        parts.push(token);
      }
    } else if (token.startsWith('[')) {
      const m = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token);
      if (m && isSafeLink(m[2])) {
        const href = m[2].trim();
        const isExternal = href.startsWith('http://') || href.startsWith('https://');
        parts.push(
          <a
            key={key}
            href={href}
            target={isExternal ? '_blank' : undefined}
            rel={isExternal ? 'noopener noreferrer' : undefined}
            className="font-semibold text-[#E25303] underline underline-offset-2 hover:text-[#C74602] dark:text-[#F09A5A] dark:hover:text-[#E47735]"
          >
            {renderInline(m[1], `${key}-l`)}
          </a>,
        );
      } else {
        parts.push(token);
      }
    } else if (token.startsWith('`') && token.endsWith('`')) {
      parts.push(
        <code
          key={key}
          className="rounded border border-slate-900/10 bg-slate-100 px-1.5 py-0.5 font-mono text-[0.85em] text-[#B44100] dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F09A5A]"
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else if (
      (token.startsWith('**') && token.endsWith('**')) ||
      (token.startsWith('__') && token.endsWith('__'))
    ) {
      parts.push(
        <strong
          key={key}
          className="font-semibold text-slate-950 dark:text-[#F5F3F1]"
        >
          {renderInline(token.slice(2, -2), `${key}-b`)}
        </strong>,
      );
    } else if (token.startsWith('~~') && token.endsWith('~~')) {
      parts.push(
        <del key={key} className="text-slate-500 line-through dark:text-[#A5A09B]">
          {renderInline(token.slice(2, -2), `${key}-s`)}
        </del>,
      );
    } else if (token.startsWith('<u>') && token.endsWith('</u>')) {
      parts.push(
        <u key={key} className="underline decoration-[#E25303]/70 underline-offset-2 dark:decoration-[#F09A5A]/70">
          {renderInline(token.slice(3, -4), `${key}-u`)}
        </u>,
      );
    } else if (
      (token.startsWith('*') && token.endsWith('*')) ||
      (token.startsWith('_') && token.endsWith('_'))
    ) {
      parts.push(
        <em key={key} className="italic">
          {renderInline(token.slice(1, -1), `${key}-em`)}
        </em>,
      );
    } else {
      parts.push(token);
    }

    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts;
}

function isTableSeparatorRow(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|')) return false;
  const cells = trimmed
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());
  return cells.length > 0 && cells.every((c) => /^:?-{3,}:?$/.test(c));
}

function splitTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());
}

const CALLOUT_STYLES = {
  NOTE: {
    label: 'Note',
    wrapper:
      'border-sky-500/35 bg-sky-50/80 text-sky-950 dark:border-sky-400/35 dark:bg-sky-950/35 dark:text-sky-100',
    icon: Info,
    iconColor: 'text-sky-600 dark:text-sky-400',
  },
  TIP: {
    label: 'Tip',
    wrapper:
      'border-emerald-500/35 bg-emerald-50/80 text-emerald-950 dark:border-emerald-400/35 dark:bg-emerald-950/35 dark:text-emerald-100',
    icon: Lightbulb,
    iconColor: 'text-emerald-600 dark:text-emerald-400',
  },
  WARNING: {
    label: 'Warning',
    wrapper:
      'border-amber-500/40 bg-amber-50/85 text-amber-950 dark:border-amber-400/40 dark:bg-amber-950/35 dark:text-amber-100',
    icon: AlertTriangle,
    iconColor: 'text-amber-600 dark:text-amber-400',
  },
  IMPORTANT: {
    label: 'Important',
    wrapper:
      'border-[#C65A24]/40 bg-[#FFF4EE] text-slate-950 dark:border-[#E47735]/40 dark:bg-[#C65A24]/15 dark:text-[#F5F3F1]',
    icon: Sparkles,
    iconColor: 'text-[#C65A24] dark:text-[#F09A5A]',
  },
} as const;

export function SafeArticleContent({content}: {content: string}) {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const blocks: ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Fenced code blocks
    if (trimmed.startsWith('```')) {
      const lang = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      i++;
      blocks.push(
        <div
          key={`pre-${blocks.length}`}
          className="overflow-hidden rounded-xl border border-slate-900/10 bg-slate-950 dark:border-[#302A27] dark:bg-[#0D0D0F]"
        >
          {lang && (
            <div className="border-b border-white/10 bg-white/5 px-3.5 py-1 font-mono text-[10px] font-semibold tracking-wide text-slate-300 uppercase">
              {lang}
            </div>
          )}
          <pre className="overflow-x-auto p-4 font-mono text-xs leading-relaxed text-slate-100 dark:text-[#F5F3F1]">
            <code>{codeLines.join('\n')}</code>
          </pre>
        </div>,
      );
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push(
        <hr
          key={`hr-${blocks.length}`}
          className="my-4 border-slate-900/12 dark:border-[#302A27]"
        />,
      );
      i++;
      continue;
    }

    // Standalone image block for cleaner full-width layout
    const imgOnlyMatch = /^!\[([^\]]*)\]\(([^)]+)\)$/.exec(trimmed);
    if (imgOnlyMatch && isSafeLink(imgOnlyMatch[2])) {
      blocks.push(
        <figure key={`img-${blocks.length}`} className="my-4">
          <img
            src={imgOnlyMatch[2].trim()}
            alt={imgOnlyMatch[1] || 'Article image'}
            loading="lazy"
            className="max-h-[480px] w-auto max-w-full rounded-xl border border-slate-900/10 bg-slate-50 object-contain dark:border-[#302A27] dark:bg-[#141416]"
          />
          {imgOnlyMatch[1] && (
            <figcaption className="mt-1.5 text-xs text-slate-500 dark:text-[#A5A09B]">
              {imgOnlyMatch[1]}
            </figcaption>
          )}
        </figure>,
      );
      i++;
      continue;
    }

    // Headings
    if (trimmed.startsWith('#### ')) {
      blocks.push(
        <h4
          key={`h4-${blocks.length}`}
          className="pt-2 font-display text-base font-bold text-slate-950 dark:text-[#F5F3F1]"
        >
          {renderInline(trimmed.slice(5), `h4-${blocks.length}`)}
        </h4>,
      );
      i++;
      continue;
    }

    if (trimmed.startsWith('### ')) {
      blocks.push(
        <h3
          key={`h3-${blocks.length}`}
          className="pt-2 font-display text-lg font-bold text-slate-950 dark:text-[#F5F3F1]"
        >
          {renderInline(trimmed.slice(4), `h3-${blocks.length}`)}
        </h3>,
      );
      i++;
      continue;
    }

    if (trimmed.startsWith('## ')) {
      blocks.push(
        <h2
          key={`h2-${blocks.length}`}
          className="pt-3 font-display text-xl font-bold text-slate-950 dark:text-[#F5F3F1]"
        >
          {renderInline(trimmed.slice(3), `h2-${blocks.length}`)}
        </h2>,
      );
      i++;
      continue;
    }

    if (trimmed.startsWith('# ')) {
      blocks.push(
        <h2
          key={`h1-${blocks.length}`}
          className="pt-3 font-display text-2xl font-extrabold text-slate-950 dark:text-[#F5F3F1]"
        >
          {renderInline(trimmed.slice(2), `h1-${blocks.length}`)}
        </h2>,
      );
      i++;
      continue;
    }

    // Blockquotes & Callouts (> [!NOTE] / [!TIP] / [!WARNING] / [!IMPORTANT])
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      const calloutMatch = /^\[!(NOTE|TIP|WARNING|IMPORTANT)\]\s*(.*)$/i.exec(
        quoteLines[0] ?? '',
      );
      if (calloutMatch) {
        const kind = calloutMatch[1].toUpperCase() as keyof typeof CALLOUT_STYLES;
        const style = CALLOUT_STYLES[kind];
        const Icon = style.icon;
        const rest = [calloutMatch[2], ...quoteLines.slice(1)].filter((l) => l.trim().length > 0);
        blocks.push(
          <div
            key={`co-${blocks.length}`}
            className={`flex gap-3 rounded-xl border p-4 text-sm leading-relaxed ${style.wrapper}`}
          >
            <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${style.iconColor}`} aria-hidden="true" />
            <div className="min-w-0 space-y-1">
              <p className="text-xs font-bold tracking-wide uppercase">{style.label}</p>
              {rest.map((ql, idx) => (
                <p key={idx}>{renderInline(ql, `co-${blocks.length}-${idx}`)}</p>
              ))}
            </div>
          </div>,
        );
      } else {
        blocks.push(
          <blockquote
            key={`bq-${blocks.length}`}
            className="space-y-1 rounded-r-xl border-l-4 border-[#E25303] bg-slate-50/90 px-4 py-3 text-sm leading-relaxed text-slate-700 dark:border-[#E47735] dark:bg-[#141416] dark:text-[#D2CCC6]"
          >
            {quoteLines.map((ql, idx) =>
              ql.trim() ? (
                <p key={idx}>{renderInline(ql, `bq-${blocks.length}-${idx}`)}</p>
              ) : null,
            )}
          </blockquote>,
        );
      }
      continue;
    }

    // Markdown Tables
    if (
      trimmed.includes('|') &&
      i + 1 < lines.length &&
      isTableSeparatorRow(lines[i + 1])
    ) {
      const headers = splitTableRow(trimmed);
      i += 2;
      const bodyRows: string[][] = [];
      while (i < lines.length && lines[i].trim().includes('|') && lines[i].trim().length > 0) {
        bodyRows.push(splitTableRow(lines[i]));
        i++;
      }
      const tblKey = blocks.length;
      blocks.push(
        <div
          key={`tbl-${tblKey}`}
          className="overflow-x-auto rounded-xl border border-slate-900/10 dark:border-[#302A27]"
        >
          <table className="w-full border-collapse text-left text-xs sm:text-sm">
            <thead className="bg-slate-100/90 text-slate-900 dark:bg-[#202024] dark:text-[#F5F3F1]">
              <tr>
                {headers.map((h, ci) => (
                  <th
                    key={ci}
                    className="border-b border-slate-900/10 px-3.5 py-2.5 font-semibold dark:border-[#302A27]"
                  >
                    {renderInline(h, `th-${tblKey}-${ci}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-900/8 dark:divide-[#302A27]">
              {bodyRows.map((row, ri) => (
                <tr
                  key={ri}
                  className="bg-white/90 text-slate-700 dark:bg-[#19191D] dark:text-[#D2CCC6]"
                >
                  {headers.map((_, ci) => (
                    <td key={ci} className="px-3.5 py-2.5">
                      {renderInline(row[ci] ?? '', `td-${tblKey}-${ri}-${ci}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    // Unordered lists
    if (/^[-*]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*]\s+/, ''));
        i++;
      }
      const ulKey = blocks.length;
      blocks.push(
        <ul
          key={`ul-${ulKey}`}
          className="list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-slate-700 dark:text-[#D2CCC6]"
        >
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item, `ul-${ulKey}-${idx}`)}</li>
          ))}
        </ul>,
      );
      continue;
    }

    // Ordered lists
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
        i++;
      }
      const olKey = blocks.length;
      blocks.push(
        <ol
          key={`ol-${olKey}`}
          className="list-decimal space-y-1.5 pl-5 text-sm leading-relaxed text-slate-700 dark:text-[#D2CCC6]"
        >
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item, `ol-${olKey}-${idx}`)}</li>
          ))}
        </ol>,
      );
      continue;
    }

    // Paragraph (join consecutive non-special lines with <br />)
    const paraLines: string[] = [trimmed];
    i++;
    while (i < lines.length) {
      const next = lines[i].trim();
      if (
        !next ||
        next.startsWith('#') ||
        next.startsWith('```') ||
        next.startsWith('>') ||
        /^[-*]\s+/.test(next) ||
        /^\d+\.\s+/.test(next) ||
        /^(-{3,}|\*{3,}|_{3,})$/.test(next) ||
        /^!\[[^\]]*\]\([^)]+\)$/.test(next)
      ) {
        break;
      }
      if (next.includes('|') && i + 1 < lines.length && isTableSeparatorRow(lines[i + 1])) {
        break;
      }
      paraLines.push(next);
      i++;
    }
    const pKey = blocks.length;
    blocks.push(
      <p
        key={`p-${pKey}`}
        className="text-sm leading-relaxed text-slate-700 dark:text-[#D2CCC6]"
      >
        {paraLines.map((pl, idx) => (
          <span key={idx}>
            {idx > 0 && <br />}
            {renderInline(pl, `p-${pKey}-${idx}`)}
          </span>
        ))}
      </p>,
    );
  }

  return <div className="space-y-3">{blocks}</div>;
}
