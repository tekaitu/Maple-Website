import {
  Bold,
  Code2,
  Eye,
  Italic,
  List,
  ListOrdered,
  Pencil,
  Underline,
} from 'lucide-react';
import {KeyboardEvent, ReactNode, useRef, useState} from 'react';
import {applyReplyFormat, ReplyFormatKind} from '../../../shared/supportReplyFormat';

interface AgentReplyEditorProps {
  value: string;
  onChange: (nextValue: string) => void;
  placeholder: string;
  rows?: number;
  disabled?: boolean;
}

/**
 * Safe, restricted inline React renderer for the preview tab.
 * Supports ONLY bold (**text**), italic (*text* / _text_), and underline (<u>text</u>).
 * All other syntax (headings, links, images, raw HTML) renders literally as plain text.
 */
function renderRestrictedPreviewInline(text: string, keyPrefix: string): ReactNode[] {
  const parts: ReactNode[] = [];
  const tokenRegex =
    /(<u>[\s\S]*?<\/u>|\*\*[^\s*](?:[^*]*[^\s*])?\*\*|(?<!\*)\*[^\s*](?:[^*]*[^\s*])?\*(?!\*)|(?<=^|[\s(>])_[^\s_](?:[^_]*[^\s_])?_(?=$|[\s).,!?:;<]))/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let counter = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    const key = `${keyPrefix}-${counter++}`;

    if (token.startsWith('<u>') && token.endsWith('</u>')) {
      parts.push(
        <u
          key={key}
          className="underline decoration-[#E25303]/70 underline-offset-2 dark:decoration-[#F09A5A]/70"
        >
          {renderRestrictedPreviewInline(token.slice(3, -4), `${key}-u`)}
        </u>,
      );
    } else if (token.startsWith('**') && token.endsWith('**')) {
      parts.push(
        <strong key={key} className="font-bold text-slate-950 dark:text-[#F5F3F1]">
          {renderRestrictedPreviewInline(token.slice(2, -2), `${key}-b`)}
        </strong>,
      );
    } else if (
      (token.startsWith('*') && token.endsWith('*')) ||
      (token.startsWith('_') && token.endsWith('_'))
    ) {
      parts.push(
        <em key={key} className="italic">
          {token.slice(1, -1)}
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

function RestrictedReplyPreview({content}: {content: string}) {
  const normalized = content.replace(/\r\n/g, '\n').trim();
  if (!normalized) {
    return (
      <p className="text-xs italic text-slate-400 dark:text-[#78716C]">
        Nothing to preview yet.
      </p>
    );
  }

  const lines = normalized.split('\n');
  const blocks: ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const trimmed = lines[i].trim();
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
      if (i < lines.length && lines[i].trim().startsWith('```')) {
        i++;
      }
      blocks.push(
        <pre
          key={`code-${blocks.length}`}
          className="overflow-x-auto rounded-lg border border-zinc-800 bg-zinc-900 p-2.5 font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-words text-zinc-100"
        >
          <code>{codeLines.join('\n')}</code>
        </pre>,
      );
      continue;
    }

    if (/^[-*]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*]\s+/, ''));
        i++;
      }
      const ulKey = blocks.length;
      blocks.push(
        <ul key={`ul-${ulKey}`} className="list-disc space-y-0.5 pl-5 text-xs text-slate-800 dark:text-[#E7E5E4]">
          {items.map((item, idx) => (
            <li key={idx}>{renderRestrictedPreviewInline(item, `ul-${ulKey}-${idx}`)}</li>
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
      const olKey = blocks.length;
      blocks.push(
        <ol key={`ol-${olKey}`} className="list-decimal space-y-0.5 pl-5 text-xs text-slate-800 dark:text-[#E7E5E4]">
          {items.map((item, idx) => (
            <li key={idx}>{renderRestrictedPreviewInline(item, `ol-${olKey}-${idx}`)}</li>
          ))}
        </ol>,
      );
      continue;
    }

    const paraLines: string[] = [lines[i]];
    i++;
    while (i < lines.length) {
      const nextTrimmed = lines[i].trim();
      if (
        !nextTrimmed ||
        nextTrimmed.startsWith('```') ||
        /^[-*]\s+/.test(nextTrimmed) ||
        /^\d+\.\s+/.test(nextTrimmed)
      ) {
        break;
      }
      paraLines.push(lines[i]);
      i++;
    }
    const pKey = blocks.length;
    blocks.push(
      <p key={`p-${pKey}`} className="break-words text-xs leading-relaxed text-slate-800 dark:text-[#E7E5E4]">
        {paraLines.map((pl, idx) => (
          <span key={idx}>
            {idx > 0 && <br />}
            {renderRestrictedPreviewInline(pl, `p-${pKey}-${idx}`)}
          </span>
        ))}
      </p>,
    );
  }

  return <div className="space-y-2">{blocks}</div>;
}

const TOOLBAR_ACTIONS: {
  kind: ReplyFormatKind;
  label: string;
  shortcut?: string;
  icon: typeof Bold;
}[] = [
  {kind: 'bold', label: 'Bold', shortcut: 'Ctrl+B', icon: Bold},
  {kind: 'italic', label: 'Italic', shortcut: 'Ctrl+I', icon: Italic},
  {kind: 'underline', label: 'Underline', shortcut: 'Ctrl+U', icon: Underline},
  {kind: 'bullet_list', label: 'Bullet list', icon: List},
  {kind: 'ordered_list', label: 'Numbered list', icon: ListOrdered},
  {kind: 'code_block', label: 'Code block', icon: Code2},
];

export function AgentReplyEditor({
  value,
  onChange,
  placeholder,
  rows = 5,
  disabled = false,
}: AgentReplyEditorProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [mode, setMode] = useState<'write' | 'preview'>('write');

  const handleApply = (kind: ReplyFormatKind) => {
    if (disabled) return;
    const el = textareaRef.current;
    const selStart = el ? el.selectionStart : value.length;
    const selEnd = el ? el.selectionEnd : value.length;
    const result = applyReplyFormat(value, selStart, selEnd, kind);
    onChange(result.value);
    setMode('write');
    requestAnimationFrame(() => {
      const target = textareaRef.current;
      if (target) {
        target.focus();
        target.setSelectionRange(result.selectionStart, result.selectionEnd);
      }
    });
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey) return;
    const key = e.key.toLowerCase();
    if (key === 'b') {
      e.preventDefault();
      handleApply('bold');
    } else if (key === 'i') {
      e.preventDefault();
      handleApply('italic');
    } else if (key === 'u') {
      e.preventDefault();
      handleApply('underline');
    }
  };

  return (
    <div className="overflow-hidden rounded-xl border border-slate-900/12 bg-white focus-within:border-[#E25303] dark:border-[#302A27] dark:bg-[#141416]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-900/8 bg-slate-50/90 px-2 py-1.5 dark:border-[#302A27] dark:bg-[#19191D]">
        <div
          className="flex flex-wrap items-center gap-0.5"
          role="toolbar"
          aria-label="Reply formatting toolbar"
        >
          {TOOLBAR_ACTIONS.map((action, idx) => {
            const Icon = action.icon;
            return (
              <div key={action.kind} className="inline-flex items-center">
                {idx === 3 && (
                  <span
                    className="mx-1 h-4 w-px bg-slate-900/12 dark:bg-[#302A27]"
                    aria-hidden="true"
                  />
                )}
                {idx === 5 && (
                  <span
                    className="mx-1 h-4 w-px bg-slate-900/12 dark:bg-[#302A27]"
                    aria-hidden="true"
                  />
                )}
                <button
                  type="button"
                  disabled={disabled}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handleApply(action.kind)}
                  title={action.shortcut ? `${action.label} (${action.shortcut})` : action.label}
                  aria-label={action.label}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-700 transition-colors hover:bg-slate-200/80 hover:text-slate-950 disabled:opacity-40 dark:text-[#D2CCC6] dark:hover:bg-[#28282D] dark:hover:text-[#F5F3F1]"
                >
                  <Icon className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })}
        </div>

        <div className="inline-flex items-center rounded-md border border-slate-900/10 bg-white p-0.5 dark:border-[#302A27] dark:bg-[#141416]">
          <button
            type="button"
            onClick={() => setMode('write')}
            className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold transition-colors ${
              mode === 'write'
                ? 'bg-[#E25303] text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-[#A5A09B] dark:hover:text-[#F5F3F1]'
            }`}
          >
            <Pencil className="h-3 w-3" />
            <span>Write</span>
          </button>
          <button
            type="button"
            onClick={() => setMode('preview')}
            className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold transition-colors ${
              mode === 'preview'
                ? 'bg-[#E25303] text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-[#A5A09B] dark:hover:text-[#F5F3F1]'
            }`}
          >
            <Eye className="h-3 w-3" />
            <span>Preview</span>
          </button>
        </div>
      </div>

      {mode === 'write' ? (
        <textarea
          ref={textareaRef}
          rows={rows}
          disabled={disabled}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          className="w-full resize-y bg-transparent px-3 py-2.5 text-xs leading-relaxed text-slate-950 focus:outline-none disabled:opacity-50 dark:text-[#F5F3F1]"
        />
      ) : (
        <div
          className="min-h-[104px] bg-slate-50/40 px-3 py-2.5 dark:bg-[#141416]"
          aria-label="Formatted reply preview"
        >
          <RestrictedReplyPreview content={value} />
        </div>
      )}
    </div>
  );
}
