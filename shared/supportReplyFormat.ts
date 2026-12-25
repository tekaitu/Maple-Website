/**
 * Restricted rich-text helpers for Maple Support agent replies and email Last Comment blocks.
 *
 * Strictly supports ONLY five formatting constructs:
 *   1. Bold (**text**)
 *   2. Italic (*text* or _text_)
 *   3. Underline / underscore (<u>text</u>)
 *   4. Lists (bulleted `- ` / `* ` and numbered `1. `)
 *   5. Fenced code blocks (```...```)
 *
 * Headings, links, images, tables, blockquotes, and arbitrary HTML are NEVER
 * interpreted and are always rendered as strictly escaped plain text.
 */

export type ReplyFormatKind =
  | 'bold'
  | 'italic'
  | 'underline'
  | 'bullet_list'
  | 'ordered_list'
  | 'code_block';

export function escapeSupportHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/**
 * Formats inline text that has ALREADY been HTML-escaped via escapeSupportHtml.
 * Only converts **bold**, *italic* / _italic_, and escaped &lt;u&gt;...&lt;/u&gt;.
 * All other markup stays escaped verbatim.
 */
function formatEscapedInline(escaped: string): string {
  // Handle underline tags first (matched in their already-escaped form)
  // Using placeholders prevents italic/bold regexes from corrupting HTML tag attributes.
  const tags: string[] = [];
  const stash = (html: string): string => {
    const token = `\u0000M${tags.length}\u0000`;
    tags.push(html);
    return token;
  };

  let out = escaped.replace(
    /&lt;u&gt;([\s\S]*?)&lt;\/u&gt;/g,
    (_m, inner: string) => {
      if (!inner) return _m;
      return stash(
        `<u style="text-decoration:underline;text-underline-offset:2px;">${formatEscapedInline(inner)}</u>`,
      );
    },
  );

  // Bold: **text** (non-empty, non-greedy, no raw newlines across unbalanced pairs)
  out = out.replace(/\*\*([^\s*](?:[^*]*[^\s*])?)\*\*/g, (_m, inner: string) =>
    stash(`<strong style="font-weight:700;color:#0F172A;">${formatEscapedInline(inner)}</strong>`),
  );

  // Italic: *text* (avoid matching list bullets or stray spaces)
  out = out.replace(/(?<!\*)\*([^\s*](?:[^*]*[^\s*])?)\*(?!\*)/g, (_m, inner: string) =>
    stash(`<em style="font-style:italic;">${inner}</em>`),
  );

  // Italic: _text_ (avoid intra-word underscores like maple_user_name)
  out = out.replace(/(^|[\s(>])_([^\s_](?:[^_]*[^\s_])?)_(?=$|[\s).,!?:;<])/g, (_m, prefix: string, inner: string) =>
    `${prefix}${stash(`<em style="font-style:italic;">${inner}</em>`)}`,
  );

  // Restore stashed tags in reverse order (supports nested <u>**bold**</u>, **<u>bold</u>**, etc.)
  for (let i = tags.length - 1; i >= 0; i--) {
    out = out.replaceAll(`\u0000M${i}\u0000`, tags[i]);
  }
  return out;
}

/**
 * Renders a support reply / last comment message into email-safe inline-styled HTML.
 * Escapes ALL untrusted HTML first so XSS and raw HTML injection are impossible.
 */
export function renderRestrictedReplyEmailHtml(raw: string): string {
  const normalized = raw.replace(/\r\n/g, '\n').trim();
  if (!normalized) return '';

  const lines = normalized.split('\n');
  const htmlBlocks: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // 1. Fenced code block (``` ... ```)
    if (trimmed.startsWith('```')) {
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length && lines[i].trim().startsWith('```')) {
        i++;
      }
      const escapedCode = escapeSupportHtml(codeLines.join('\n'));
      htmlBlocks.push(
        `<pre style="margin:8px 0;padding:10px 12px;background-color:#18181B;color:#F4F4F5;border-radius:8px;border:1px solid #27272A;font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;font-size:12px;line-height:1.5;white-space:pre-wrap;word-wrap:break-word;overflow-wrap:anywhere;overflow-x:auto;"><code>${escapedCode}</code></pre>`,
      );
      continue;
    }

    // 2. Unordered list (- item or * item)
    if (/^[-*]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i].trim())) {
        const content = lines[i].trim().replace(/^[-*]\s+/, '');
        items.push(
          `<li style="margin:2px 0;font-size:14px;line-height:1.6;color:#1C1917;word-wrap:break-word;overflow-wrap:anywhere;">${formatEscapedInline(escapeSupportHtml(content))}</li>`,
        );
        i++;
      }
      htmlBlocks.push(
        `<ul style="margin:6px 0;padding-left:20px;list-style-type:disc;color:#1C1917;">${items.join('')}</ul>`,
      );
      continue;
    }

    // 3. Ordered list (1. item)
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        const content = lines[i].trim().replace(/^\d+\.\s+/, '');
        items.push(
          `<li style="margin:2px 0;font-size:14px;line-height:1.6;color:#1C1917;word-wrap:break-word;overflow-wrap:anywhere;">${formatEscapedInline(escapeSupportHtml(content))}</li>`,
        );
        i++;
      }
      htmlBlocks.push(
        `<ol style="margin:6px 0;padding-left:20px;list-style-type:decimal;color:#1C1917;">${items.join('')}</ol>`,
      );
      continue;
    }

    // 4. Paragraph (consecutive non-empty, non-list, non-code-fence lines)
    // Preserve exact line breaks within paragraphs; blank lines become <br /><br /> between paragraphs
    // so simple plain text matches legacy newline rendering cleanly.
    const paraLines: string[] = [formatEscapedInline(escapeSupportHtml(line))];
    i++;
    while (i < lines.length) {
      const nextRaw = lines[i];
      const nextTrimmed = nextRaw.trim();
      if (
        !nextTrimmed ||
        nextTrimmed.startsWith('```') ||
        /^[-*]\s+/.test(nextTrimmed) ||
        /^\d+\.\s+/.test(nextTrimmed)
      ) {
        break;
      }
      paraLines.push(formatEscapedInline(escapeSupportHtml(nextRaw)));
      i++;
    }
    htmlBlocks.push(
      `<p style="margin:0;font-size:14px;line-height:1.65;color:#1C1917;word-wrap:break-word;overflow-wrap:anywhere;word-break:break-word;">${paraLines.join('<br />')}</p>`,
    );
  }

  // Join consecutive <p> blocks with <br /><br /> inside a single clean paragraph look,
  // while keeping spacing clean around <pre>, <ul>, and <ol>.
  const joined: string[] = [];
  for (let idx = 0; idx < htmlBlocks.length; idx++) {
    const cur = htmlBlocks[idx];
    const next = htmlBlocks[idx + 1];
    if (cur.startsWith('<p ') && next && next.startsWith('<p ')) {
      joined.push(cur.replace(/<\/p>$/, '<br /><br />') + next.replace(/^<p [^>]*>/, ''));
      htmlBlocks.splice(idx + 1, 1);
      // Merge any subsequent consecutive <p> blocks too
      let lookAhead = idx + 1;
      while (lookAhead < htmlBlocks.length && htmlBlocks[lookAhead].startsWith('<p ')) {
        joined[joined.length - 1] =
          joined[joined.length - 1].replace(/<\/p>$/, '<br /><br />') +
          htmlBlocks[lookAhead].replace(/^<p [^>]*>/, '');
        htmlBlocks.splice(lookAhead, 1);
      }
    } else {
      joined.push(cur);
    }
  }

  return joined.join('\n');
}

export interface ReplyFormatResult {
  value: string;
  selectionStart: number;
  selectionEnd: number;
}

/**
 * Applies one of the 6 restricted formatting actions to a textarea value and selection.
 */
export function applyReplyFormat(
  value: string,
  selectionStart: number,
  selectionEnd: number,
  format: ReplyFormatKind,
): ReplyFormatResult {
  const start = Math.max(0, Math.min(selectionStart, value.length));
  const end = Math.max(start, Math.min(selectionEnd, value.length));
  const before = value.slice(0, start);
  const selected = value.slice(start, end);
  const after = value.slice(end);

  if (format === 'bold' || format === 'italic' || format === 'underline') {
    const open = format === 'bold' ? '**' : format === 'italic' ? '*' : '<u>';
    const close = format === 'bold' ? '**' : format === 'italic' ? '*' : '</u>';
    const placeholder =
      format === 'bold' ? 'bold text' : format === 'italic' ? 'italic text' : 'underlined text';
    if (selected.length > 0) {
      // Toggle off if already wrapped
      if (selected.startsWith(open) && selected.endsWith(close) && selected.length > open.length + close.length) {
        const inner = selected.slice(open.length, selected.length - close.length);
        return {
          value: `${before}${inner}${after}`,
          selectionStart: start,
          selectionEnd: start + inner.length,
        };
      }
      const wrapped = `${open}${selected}${close}`;
      return {
        value: `${before}${wrapped}${after}`,
        selectionStart: start + open.length,
        selectionEnd: start + open.length + selected.length,
      };
    }
    const inserted = `${open}${placeholder}${close}`;
    return {
      value: `${before}${inserted}${after}`,
      selectionStart: start + open.length,
      selectionEnd: start + open.length + placeholder.length,
    };
  }

  if (format === 'bullet_list' || format === 'ordered_list') {
    const needsLeadingNewline = before.length > 0 && !before.endsWith('\n');
    const prefix = needsLeadingNewline ? '\n' : '';
    const source = selected.length > 0 ? selected : 'List item';
    const lines = source.split('\n');
    const formatted = lines
      .map((line, idx) => {
        const cleaned = line.replace(/^\s*(?:[-*]|\d+\.)\s+/, '');
        return format === 'bullet_list' ? `- ${cleaned}` : `${idx + 1}. ${cleaned}`;
      })
      .join('\n');
    const needsTrailingNewline = after.length > 0 && !after.startsWith('\n');
    const suffix = needsTrailingNewline ? '\n' : '';
    const nextValue = `${before}${prefix}${formatted}${suffix}${after}`;
    const selStart = before.length + prefix.length;
    return {
      value: nextValue,
      selectionStart: selStart,
      selectionEnd: selStart + formatted.length,
    };
  }

  // code_block
  const needsLeadingNewline = before.length > 0 && !before.endsWith('\n');
  const prefix = needsLeadingNewline ? '\n' : '';
  const body = selected.length > 0 ? selected : 'code here';
  const block = `\`\`\`\n${body}\n\`\`\``;
  const needsTrailingNewline = after.length > 0 && !after.startsWith('\n');
  const suffix = needsTrailingNewline ? '\n' : '';
  const innerStart = before.length + prefix.length + 4; // after "```\n"
  return {
    value: `${before}${prefix}${block}${suffix}${after}`,
    selectionStart: innerStart,
    selectionEnd: innerStart + body.length,
  };
}
