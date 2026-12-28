import {
  AlertTriangle,
  Bold,
  Code,
  Code2,
  Columns2,
  Eye,
  Heading1,
  Heading2,
  Heading3,
  ImagePlus,
  Info,
  Italic,
  Lightbulb,
  Link2,
  List,
  ListOrdered,
  Minus,
  PenLine,
  Quote,
  Strikethrough,
  Table2,
  Underline,
  Upload,
  X,
} from 'lucide-react';
import {KeyboardEvent, useRef, useState} from 'react';
import {SafeArticleContent} from './SafeArticleContent';
import {uploadSupportAttachment} from './SupportBadges';

type EditorMode = 'write' | 'split' | 'preview';

interface RichArticleEditorProps {
  value: string;
  onChange: (nextValue: string) => void;
  onImageUploaded?: (attachmentId: string) => void;
  placeholder?: string;
  required?: boolean;
}

function isSafeInputUrl(url: string): boolean {
  const trimmed = url.trim();
  return (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    (trimmed.startsWith('/') && !trimmed.startsWith('//'))
  );
}

export function RichArticleEditor({
  value,
  onChange,
  onImageUploaded,
  placeholder = 'Write your article using the formatting toolbar above…',
  required = false,
}: RichArticleEditorProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [mode, setMode] = useState<EditorMode>('split');
  const [popover, setPopover] = useState<'none' | 'link' | 'image' | 'callout'>('none');
  const [linkText, setLinkText] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [imageAlt, setImageAlt] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [uploadingImage, setUploadingImage] = useState(false);
  const [inlineError, setInlineError] = useState<string | null>(null);

  const wordCount = value.trim() ? value.trim().split(/\s+/).length : 0;

  const focusAndRestore = (start: number, end: number) => {
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(start, end);
    });
  };

  const wrapSelection = (before: string, after: string, fallback: string) => {
    const el = textareaRef.current;
    const start = el ? el.selectionStart : value.length;
    const end = el ? el.selectionEnd : value.length;
    const selected = value.slice(start, end) || fallback;
    const next = value.slice(0, start) + before + selected + after + value.slice(end);
    onChange(next);
    focusAndRestore(start + before.length, start + before.length + selected.length);
  };

  const prefixSelectedLines = (prefix: string, numbered = false) => {
    const el = textareaRef.current;
    const start = el ? el.selectionStart : value.length;
    const end = el ? el.selectionEnd : value.length;
    const lineStart = value.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
    const nextNewline = value.indexOf('\n', end);
    const lineEnd = nextNewline === -1 ? value.length : nextNewline;
    const block = value.slice(lineStart, lineEnd);
    const lines = block.split('\n');
    const transformed = lines
      .map((line, idx) => `${numbered ? `${idx + 1}. ` : prefix}${line}`)
      .join('\n');
    const next = value.slice(0, lineStart) + transformed + value.slice(lineEnd);
    onChange(next);
    focusAndRestore(lineStart, lineStart + transformed.length);
  };

  const insertBlock = (snippet: string) => {
    const el = textareaRef.current;
    const start = el ? el.selectionStart : value.length;
    const end = el ? el.selectionEnd : value.length;
    const needsLead = start > 0 && !value.slice(0, start).endsWith('\n\n');
    const lead = start === 0 ? '' : value.slice(0, start).endsWith('\n') ? '\n' : '\n\n';
    const trail = value.slice(end).startsWith('\n') ? '\n' : '\n\n';
    const insertion = `${needsLead ? lead : ''}${snippet}${trail}`;
    const next = value.slice(0, start) + insertion + value.slice(end);
    onChange(next);
    const cursor = start + insertion.length;
    focusAndRestore(cursor, cursor);
  };

  const handleOpenLinkPopover = () => {
    setInlineError(null);
    const el = textareaRef.current;
    const selected = el ? value.slice(el.selectionStart, el.selectionEnd) : '';
    setLinkText(selected);
    setLinkUrl('https://');
    setPopover((prev) => (prev === 'link' ? 'none' : 'link'));
  };

  const handleInsertLink = () => {
    const cleanUrl = linkUrl.trim();
    if (!isSafeInputUrl(cleanUrl)) {
      setInlineError('Link URL must start with https://, http://, or /.');
      return;
    }
    const label = linkText.trim() || cleanUrl;
    const el = textareaRef.current;
    const start = el ? el.selectionStart : value.length;
    const end = el ? el.selectionEnd : value.length;
    const md = `[${label}](${cleanUrl})`;
    onChange(value.slice(0, start) + md + value.slice(end));
    setPopover('none');
    setLinkText('');
    setLinkUrl('');
    setInlineError(null);
    focusAndRestore(start + md.length, start + md.length);
  };

  const handleInsertImageUrl = () => {
    const cleanUrl = imageUrl.trim();
    if (!isSafeInputUrl(cleanUrl)) {
      setInlineError('Image URL must start with https://, http://, or /.');
      return;
    }
    const alt = imageAlt.trim() || 'Screenshot';
    insertBlock(`![${alt}](${cleanUrl})`);
    setPopover('none');
    setImageAlt('');
    setImageUrl('');
    setInlineError(null);
  };

  const handleUploadImageFile = async (file: File | undefined) => {
    if (!file) return;
    setInlineError(null);
    if (!file.type.startsWith('image/')) {
      setInlineError('Please choose an image file (PNG, JPG, WebP, or GIF).');
      return;
    }
    setUploadingImage(true);
    const res = await uploadSupportAttachment(file);
    setUploadingImage(false);
    if (!res.ok) {
      setInlineError(res.error);
      return;
    }
    const alt = imageAlt.trim() || file.name.replace(/\.[^.]+$/, '');
    insertBlock(`![${alt}](${res.attachment.downloadUrl})`);
    onImageUploaded?.(res.attachment.id);
    setPopover('none');
    setImageAlt('');
    setImageUrl('');
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (!(e.metaKey || e.ctrlKey)) return;
    const key = e.key.toLowerCase();
    if (key === 'b') {
      e.preventDefault();
      wrapSelection('**', '**', 'bold text');
    } else if (key === 'i') {
      e.preventDefault();
      wrapSelection('*', '*', 'italic text');
    } else if (key === 'u') {
      e.preventDefault();
      wrapSelection('<u>', '</u>', 'underlined text');
    } else if (key === 'k') {
      e.preventDefault();
      handleOpenLinkPopover();
    }
  };

  const toolBtnClass =
    'inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-600 transition-colors hover:bg-slate-200/80 hover:text-slate-950 dark:text-[#A5A09B] dark:hover:bg-[#2A2A30] dark:hover:text-[#F5F3F1]';

  return (
    <div className="overflow-hidden rounded-xl border border-slate-900/12 bg-white dark:border-[#302A27] dark:bg-[#141416]">
      {/* Rich Text Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-900/10 bg-slate-50 px-2.5 py-2 dark:border-[#302A27] dark:bg-[#1D1D22]">
        <div className="flex flex-wrap items-center gap-0.5">
          <button
            type="button"
            title="Heading 1"
            aria-label="Heading 1"
            onClick={() => prefixSelectedLines('# ')}
            className={toolBtnClass}
          >
            <Heading1 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="Heading 2"
            aria-label="Heading 2"
            onClick={() => prefixSelectedLines('## ')}
            className={toolBtnClass}
          >
            <Heading2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="Heading 3"
            aria-label="Heading 3"
            onClick={() => prefixSelectedLines('### ')}
            className={toolBtnClass}
          >
            <Heading3 className="h-3.5 w-3.5" />
          </button>

          <span className="mx-1 h-4 w-px bg-slate-900/12 dark:bg-[#302A27]" aria-hidden="true" />

          <button
            type="button"
            title="Bold (Ctrl+B)"
            aria-label="Bold"
            onClick={() => wrapSelection('**', '**', 'bold text')}
            className={toolBtnClass}
          >
            <Bold className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="Italic (Ctrl+I)"
            aria-label="Italic"
            onClick={() => wrapSelection('*', '*', 'italic text')}
            className={toolBtnClass}
          >
            <Italic className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="Underline (Ctrl+U)"
            aria-label="Underline"
            onClick={() => wrapSelection('<u>', '</u>', 'underlined text')}
            className={toolBtnClass}
          >
            <Underline className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="Strikethrough"
            aria-label="Strikethrough"
            onClick={() => wrapSelection('~~', '~~', 'strikethrough')}
            className={toolBtnClass}
          >
            <Strikethrough className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="Inline Code"
            aria-label="Inline Code"
            onClick={() => wrapSelection('`', '`', 'code')}
            className={toolBtnClass}
          >
            <Code className="h-3.5 w-3.5" />
          </button>

          <span className="mx-1 h-4 w-px bg-slate-900/12 dark:bg-[#302A27]" aria-hidden="true" />

          <button
            type="button"
            title="Bullet List"
            aria-label="Bullet List"
            onClick={() => prefixSelectedLines('- ')}
            className={toolBtnClass}
          >
            <List className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="Numbered List"
            aria-label="Numbered List"
            onClick={() => prefixSelectedLines('', true)}
            className={toolBtnClass}
          >
            <ListOrdered className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="Blockquote"
            aria-label="Blockquote"
            onClick={() => prefixSelectedLines('> ')}
            className={toolBtnClass}
          >
            <Quote className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="Callout Box (Note / Tip / Warning)"
            aria-label="Callout Box"
            onClick={() => {
              setInlineError(null);
              setPopover((p) => (p === 'callout' ? 'none' : 'callout'));
            }}
            className={`${toolBtnClass} ${popover === 'callout' ? 'bg-[#FFF0E6] text-[#B44100] dark:bg-[#C65A24]/25 dark:text-[#F09A5A]' : ''}`}
          >
            <Info className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="Code Block"
            aria-label="Code Block"
            onClick={() => insertBlock('```text\nPaste command or log snippet here\n```')}
            className={toolBtnClass}
          >
            <Code2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="Insert Table"
            aria-label="Insert Table"
            onClick={() =>
              insertBlock('| Column 1 | Column 2 |\n| --- | --- |\n| Value 1 | Value 2 |')
            }
            className={toolBtnClass}
          >
            <Table2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="Horizontal Divider"
            aria-label="Horizontal Divider"
            onClick={() => insertBlock('---')}
            className={toolBtnClass}
          >
            <Minus className="h-3.5 w-3.5" />
          </button>

          <span className="mx-1 h-4 w-px bg-slate-900/12 dark:bg-[#302A27]" aria-hidden="true" />

          <button
            type="button"
            title="Insert Link (Ctrl+K)"
            aria-label="Insert Link"
            onClick={handleOpenLinkPopover}
            className={`${toolBtnClass} ${popover === 'link' ? 'bg-[#FFF0E6] text-[#B44100] dark:bg-[#C65A24]/25 dark:text-[#F09A5A]' : ''}`}
          >
            <Link2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="Insert Image (Upload or URL)"
            aria-label="Insert Image"
            onClick={() => {
              setInlineError(null);
              setPopover((p) => (p === 'image' ? 'none' : 'image'));
            }}
            className={`${toolBtnClass} ${popover === 'image' ? 'bg-[#FFF0E6] text-[#B44100] dark:bg-[#C65A24]/25 dark:text-[#F09A5A]' : ''}`}
          >
            <ImagePlus className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* View Mode Switcher */}
        <div className="inline-flex items-center rounded-lg border border-slate-900/10 bg-white p-0.5 text-[11px] font-semibold dark:border-[#302A27] dark:bg-[#141416]">
          <button
            type="button"
            onClick={() => setMode('write')}
            className={`inline-flex items-center gap-1 rounded-md px-2 py-1 transition-colors ${
              mode === 'write'
                ? 'bg-[#C65A24] text-white'
                : 'text-slate-600 hover:text-slate-950 dark:text-[#A5A09B] dark:hover:text-[#F5F3F1]'
            }`}
          >
            <PenLine className="h-3 w-3" />
            <span>Write</span>
          </button>
          <button
            type="button"
            onClick={() => setMode('split')}
            className={`hidden items-center gap-1 rounded-md px-2 py-1 transition-colors sm:inline-flex ${
              mode === 'split'
                ? 'bg-[#C65A24] text-white'
                : 'text-slate-600 hover:text-slate-950 dark:text-[#A5A09B] dark:hover:text-[#F5F3F1]'
            }`}
          >
            <Columns2 className="h-3 w-3" />
            <span>Split</span>
          </button>
          <button
            type="button"
            onClick={() => setMode('preview')}
            className={`inline-flex items-center gap-1 rounded-md px-2 py-1 transition-colors ${
              mode === 'preview'
                ? 'bg-[#C65A24] text-white'
                : 'text-slate-600 hover:text-slate-950 dark:text-[#A5A09B] dark:hover:text-[#F5F3F1]'
            }`}
          >
            <Eye className="h-3 w-3" />
            <span>Preview</span>
          </button>
        </div>
      </div>

      {/* Inline Tool Popovers */}
      {popover === 'callout' && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-900/10 bg-[#FFF8F4] px-3 py-2 text-xs dark:border-[#302A27] dark:bg-[#19191D]">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold text-slate-700 dark:text-[#D2CCC6]">Insert callout:</span>
            <button
              type="button"
              onClick={() => {
                insertBlock('> [!NOTE]\n> Helpful note for readers.');
                setPopover('none');
              }}
              className="inline-flex items-center gap-1 rounded-md border border-sky-500/35 bg-sky-50 px-2 py-1 text-[11px] font-semibold text-sky-800 dark:bg-sky-950/40 dark:text-sky-200"
            >
              <Info className="h-3 w-3" /> Note
            </button>
            <button
              type="button"
              onClick={() => {
                insertBlock('> [!TIP]\n> Quick tip to solve this faster.');
                setPopover('none');
              }}
              className="inline-flex items-center gap-1 rounded-md border border-emerald-500/35 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200"
            >
              <Lightbulb className="h-3 w-3" /> Tip
            </button>
            <button
              type="button"
              onClick={() => {
                insertBlock('> [!WARNING]\n> Important warning before proceeding.');
                setPopover('none');
              }}
              className="inline-flex items-center gap-1 rounded-md border border-amber-500/40 bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
            >
              <AlertTriangle className="h-3 w-3" /> Warning
            </button>
          </div>
          <button
            type="button"
            onClick={() => setPopover('none')}
            aria-label="Close callout picker"
            className="text-slate-400 hover:text-slate-700 dark:hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {popover === 'link' && (
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-900/10 bg-[#FFF8F4] px-3 py-2 text-xs dark:border-[#302A27] dark:bg-[#19191D]">
          <input
            type="text"
            value={linkText}
            onChange={(e) => setLinkText(e.target.value)}
            placeholder="Link label"
            className="w-40 rounded-md border border-slate-900/12 bg-white px-2.5 py-1 text-xs dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
          />
          <input
            type="url"
            value={linkUrl}
            onChange={(e) => setLinkUrl(e.target.value)}
            placeholder="https://example.com"
            className="min-w-[180px] flex-1 rounded-md border border-slate-900/12 bg-white px-2.5 py-1 font-mono text-xs dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
          />
          <button
            type="button"
            onClick={handleInsertLink}
            className="rounded-md bg-[#C65A24] px-3 py-1 text-xs font-semibold text-white hover:bg-[#8F3518]"
          >
            Insert Link
          </button>
          <button
            type="button"
            onClick={() => {
              setPopover('none');
              setInlineError(null);
            }}
            aria-label="Close link inserter"
            className="text-slate-400 hover:text-slate-700 dark:hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {popover === 'image' && (
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-900/10 bg-[#FFF8F4] px-3 py-2 text-xs dark:border-[#302A27] dark:bg-[#19191D]">
          <input
            type="text"
            value={imageAlt}
            onChange={(e) => setImageAlt(e.target.value)}
            placeholder="Caption / alt text"
            className="w-40 rounded-md border border-slate-900/12 bg-white px-2.5 py-1 text-xs dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
          />
          <input
            type="url"
            value={imageUrl}
            onChange={(e) => setImageUrl(e.target.value)}
            placeholder="https://... image URL"
            className="min-w-[160px] flex-1 rounded-md border border-slate-900/12 bg-white px-2.5 py-1 font-mono text-xs dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
          />
          <button
            type="button"
            onClick={handleInsertImageUrl}
            className="rounded-md bg-[#C65A24] px-3 py-1 text-xs font-semibold text-white hover:bg-[#8F3518]"
          >
            Insert URL
          </button>
          <button
            type="button"
            disabled={uploadingImage}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1 rounded-md border border-slate-900/15 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:hover:bg-[#2A2A31] disabled:opacity-60 dark:border-[#302A27] dark:bg-[#202024] dark:text-[#D2CCC6]"
          >
            <Upload className="h-3 w-3" />
            <span>{uploadingImage ? 'Uploading…' : 'Upload File'}</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            className="hidden"
            onChange={(e) => {
              void handleUploadImageFile(e.target.files?.[0]);
              e.currentTarget.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => {
              setPopover('none');
              setInlineError(null);
            }}
            aria-label="Close image inserter"
            className="text-slate-400 hover:text-slate-700 dark:hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {inlineError && (
        <div className="border-b border-red-500/25 bg-red-50 px-3 py-1.5 text-[11px] font-medium text-red-700 dark:bg-red-950/40 dark:text-red-300">
          {inlineError}
        </div>
      )}

      {/* Editor Body & Live Preview */}
      <div
        className={
          mode === 'split'
            ? 'grid grid-cols-1 divide-y divide-slate-900/10 md:grid-cols-2 md:divide-x md:divide-y-0 dark:divide-[#302A27]'
            : ''
        }
      >
        {mode !== 'preview' && (
          <textarea
            ref={textareaRef}
            required={required}
            rows={12}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={placeholder}
            className="min-h-[280px] w-full resize-y bg-white p-3.5 font-mono text-xs leading-relaxed text-slate-950 focus:outline-none dark:bg-[#141416] dark:text-[#F5F3F1]"
          />
        )}

        {mode !== 'write' && (
          <div className="min-h-[280px] max-h-[460px] overflow-y-auto bg-slate-50/55 p-4 dark:bg-[#19191D]">
            {value.trim() ? (
              <SafeArticleContent content={value} />
            ) : (
              <p className="text-xs italic text-slate-400 dark:text-[#78726D]">
                Live article preview will appear here as you type…
              </p>
            )}
          </div>
        )}
      </div>

      {/* Footer Hints */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-900/10 bg-slate-50 px-3 py-1.5 text-[11px] text-slate-500 dark:border-[#302A27] dark:bg-[#1D1D22] dark:text-[#A5A09B]">
        <span>
          Supports headings, bold, italic, underline, strikethrough, lists, quotes, callouts, tables,
          code blocks, links &amp; images.
        </span>
        <span className="font-mono tabular-nums">
          {wordCount} {wordCount === 1 ? 'word' : 'words'} · {value.length} chars
        </span>
      </div>
    </div>
  );
}
