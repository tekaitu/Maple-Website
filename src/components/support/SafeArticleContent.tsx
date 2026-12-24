import {ReactNode} from 'react';

function isSafeLink(url: string): boolean {
  const trimmed = url.trim();
  return (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    (trimmed.startsWith('/') && !trimmed.startsWith('//'))
  );
}

function renderInline(text: string): ReactNode[] {
  const parts: ReactNode[] = [];
  const tokenRegex = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyCounter = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      parts.push(
        <strong
          key={`b-${keyCounter++}`}
          className="font-semibold text-slate-950 dark:text-[#F5F3F1]"
        >
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      parts.push(
        <code
          key={`c-${keyCounter++}`}
          className="rounded border border-slate-900/10 bg-slate-100 px-1.5 py-0.5 font-mono text-[0.85em] text-[#B44100] dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F09A5A]"
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith('[')) {
      const m = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token);
      if (m && isSafeLink(m[2])) {
        const isExternal = m[2].startsWith('http');
        parts.push(
          <a
            key={`a-${keyCounter++}`}
            href={m[2]}
            target={isExternal ? '_blank' : undefined}
            rel={isExternal ? 'noopener noreferrer' : undefined}
            className="font-semibold text-[#E25303] underline underline-offset-2 hover:text-[#C74602] dark:text-[#F09A5A] dark:hover:text-[#E47735]"
          >
            {m[1]}
          </a>,
        );
      } else {
        parts.push(token);
      }
    }
    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts;
}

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

    if (trimmed.startsWith('```')) {
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      i++;
      blocks.push(
        <pre
          key={`pre-${blocks.length}`}
          className="overflow-x-auto rounded-xl border border-slate-900/10 bg-slate-950 p-4 font-mono text-xs leading-relaxed text-slate-100 dark:border-[#302A27] dark:bg-[#0D0D0F] dark:text-[#F5F3F1]"
        >
          <code>{codeLines.join('\n')}</code>
        </pre>,
      );
      continue;
    }

    if (trimmed.startsWith('### ')) {
      blocks.push(
        <h3
          key={`h3-${blocks.length}`}
          className="pt-2 font-display text-lg font-bold text-slate-950 dark:text-[#F5F3F1]"
        >
          {renderInline(trimmed.slice(4))}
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
          {renderInline(trimmed.slice(3))}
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
          {renderInline(trimmed.slice(2))}
        </h2>,
      );
      i++;
      continue;
    }

    if (/^[-*]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*]\s+/, ''));
        i++;
      }
      blocks.push(
        <ul
          key={`ul-${blocks.length}`}
          className="list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-slate-700 dark:text-[#D2CCC6]"
        >
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item)}</li>
          ))}
        </ul>,
      );
      continue;
    }

    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
        i++;
      }
      blocks.push(
        <ol
          key={`ol-${blocks.length}`}
          className="list-decimal space-y-1.5 pl-5 text-sm leading-relaxed text-slate-700 dark:text-[#D2CCC6]"
        >
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item)}</li>
          ))}
        </ol>,
      );
      continue;
    }

    blocks.push(
      <p
        key={`p-${blocks.length}`}
        className="text-sm leading-relaxed text-slate-700 dark:text-[#D2CCC6]"
      >
        {renderInline(trimmed)}
      </p>,
    );
    i++;
  }

  return <div className="space-y-3">{blocks}</div>;
}
