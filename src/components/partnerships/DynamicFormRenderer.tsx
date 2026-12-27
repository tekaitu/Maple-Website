import {AlertCircle, Check, FileText, Upload} from 'lucide-react';
import {useState} from 'react';
import {
  isFieldVisibleForContext,
  type PartnershipFormField,
  type PartnershipOrgSize,
} from '../../../shared/partnerships';
import {fileToBase64, partnershipTokenRequest} from '../../lib/partnershipsApi';
import {mpInputClass, mpSelectClass} from './PartnershipsShell';

interface DynamicFormRendererProps {
  fields: PartnershipFormField[];
  orgTypeSlug: string;
  orgSize: PartnershipOrgSize;
  values: Record<string, unknown>;
  onChange: (key: string, value: unknown) => void;
  errors?: Record<string, string>;
  readOnly?: boolean;
  inviteToken?: string;
  senderName?: string;
}

export function isFieldAnswered(field: PartnershipFormField, value: unknown): boolean {
  if (field.type === 'confirmation') return value === true || value === 'true';
  if (field.type === 'multi_select') return Array.isArray(value) && value.length > 0;
  if (field.type === 'file_upload') {
    return Boolean(value && typeof value === 'object' && 'documentId' in value);
  }
  return typeof value === 'string' && value.trim().length > 0;
}

export function computeFormCompletion(
  fields: PartnershipFormField[],
  orgTypeSlug: string,
  orgSize: PartnershipOrgSize,
  values: Record<string, unknown>,
): {visibleCount: number; requiredCount: number; requiredAnswered: number; percent: number} {
  const visible = fields.filter((f) =>
    isFieldVisibleForContext(f, {orgTypeSlug, orgSize, answers: values}),
  );
  const required = visible.filter((f) => f.required);
  const requiredAnswered = required.filter((f) => isFieldAnswered(f, values[f.key])).length;
  const percent =
    required.length === 0 ? 100 : Math.round((requiredAnswered / required.length) * 100);
  return {
    visibleCount: visible.length,
    requiredCount: required.length,
    requiredAnswered,
    percent,
  };
}

export function DynamicFormRenderer({
  fields,
  orgTypeSlug,
  orgSize,
  values,
  onChange,
  errors = {},
  readOnly = false,
  inviteToken,
  senderName,
}: DynamicFormRendererProps) {
  const [uploadingKey, setUploadingKey] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const visibleFields = [...fields]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .filter((f) => isFieldVisibleForContext(f, {orgTypeSlug, orgSize, answers: values}));

  const handleFileChange = async (field: PartnershipFormField, file: File | null) => {
    if (!file || readOnly || !inviteToken) return;
    setUploadError(null);
    setUploadingKey(field.key);
    try {
      const contentBase64 = await fileToBase64(file);
      const res = await partnershipTokenRequest<{document: {id: string; fileName: string}}>(
        '/invite/upload',
        inviteToken,
        {
          method: 'POST',
          body: {
            title: field.label,
            fileName: file.name,
            mimeType: file.type || 'application/octet-stream',
            contentBase64,
            senderName,
          },
        },
      );
      if (!res.ok || !res.data?.document) {
        setUploadError(res.error || 'Unable to upload file.');
      } else {
        onChange(field.key, {
          documentId: res.data.document.id,
          fileName: res.data.document.fileName,
        });
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'File upload failed.');
    } finally {
      setUploadingKey(null);
    }
  };

  return (
    <div className="divide-y divide-slate-900/[0.06] dark:divide-white/[0.06]">
      {uploadError && (
        <div
          role="alert"
          className="mb-4 flex items-center gap-2 rounded-[10px] border border-red-500/25 bg-red-500/8 px-4 py-3 text-sm text-red-700 dark:text-red-300"
        >
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{uploadError}</span>
        </div>
      )}

      {visibleFields.map((field, index) => {
        const val = values[field.key];
        const fieldError = errors[field.key];
        const fieldId = `mp-field-${field.key}`;
        const num = String(index + 1).padStart(2, '0');

        if (field.type === 'confirmation') {
          const checked = val === true || val === 'true';
          return (
            <div key={field.id} className="py-5 first:pt-0 last:pb-0">
              <label
                htmlFor={fieldId}
                className={`flex cursor-pointer items-start gap-3.5 rounded-[12px] border p-4 transition-colors ${
                  checked
                    ? 'border-[#E25303]/35 bg-[#E25303]/[0.04] dark:border-[#E47735]/35 dark:bg-[#C65A24]/[0.08]'
                    : 'border-slate-900/[0.10] bg-[#FAF8F5] hover:border-slate-900/[0.18] dark:border-white/[0.08] dark:bg-[#111114]'
                }`}
              >
                <input
                  id={fieldId}
                  type="checkbox"
                  disabled={readOnly}
                  checked={checked}
                  onChange={(e) => onChange(field.key, e.target.checked)}
                  className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 accent-[#E25303]"
                />
                <div className="min-w-0">
                  <span className="text-sm font-medium leading-relaxed text-slate-900 dark:text-[#F5F3F1]">
                    {field.label}
                    {field.required && (
                      <span className="ml-1 text-[#C74602] dark:text-[#F09A5A]">*</span>
                    )}
                  </span>
                  {field.helpText && (
                    <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-[#8E8883]">
                      {field.helpText}
                    </p>
                  )}
                </div>
              </label>
              {fieldError && (
                <p className="mt-2 flex items-center gap-1.5 text-xs font-medium text-red-600 dark:text-red-400">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{fieldError}</span>
                </p>
              )}
            </div>
          );
        }

        return (
          <div key={field.id} className="py-5 first:pt-0 last:pb-0">
            <div className="mb-2 flex items-baseline gap-2.5">
              <span className="font-mono text-[11px] font-medium text-slate-400 tabular-nums dark:text-[#6E6864]">
                {num}
              </span>
              <div className="min-w-0 flex-1">
                <label
                  htmlFor={fieldId}
                  className="block text-[14px] font-semibold text-slate-950 dark:text-[#F5F3F1]"
                >
                  {field.label}
                  {field.required && (
                    <span className="ml-1 text-[#C74602] dark:text-[#F09A5A]">*</span>
                  )}
                </label>
                {field.helpText && (
                  <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-[#8E8883]">
                    {field.helpText}
                  </p>
                )}
              </div>
            </div>

            <div className="sm:pl-[26px]">
              {field.type === 'long_text' && (
                <textarea
                  id={fieldId}
                  rows={4}
                  disabled={readOnly}
                  placeholder={field.placeholder ?? ''}
                  value={typeof val === 'string' ? val : ''}
                  onChange={(e) => onChange(field.key, e.target.value)}
                  className={`${mpInputClass} leading-relaxed`}
                />
              )}

              {(field.type === 'text' || field.type === 'url') && (
                <input
                  id={fieldId}
                  type={field.type === 'url' ? 'url' : 'text'}
                  disabled={readOnly}
                  placeholder={field.placeholder ?? (field.type === 'url' ? 'https://' : '')}
                  value={typeof val === 'string' ? val : ''}
                  onChange={(e) => onChange(field.key, e.target.value)}
                  className={mpInputClass}
                />
              )}

              {field.type === 'date' && (
                <input
                  id={fieldId}
                  type="date"
                  disabled={readOnly}
                  value={typeof val === 'string' ? val : ''}
                  onChange={(e) => onChange(field.key, e.target.value)}
                  className={`${mpInputClass} max-w-xs font-mono tabular-nums`}
                />
              )}

              {(field.type === 'dropdown' || field.type === 'number_range') && (
                <select
                  id={fieldId}
                  disabled={readOnly}
                  value={typeof val === 'string' ? val : ''}
                  onChange={(e) => onChange(field.key, e.target.value)}
                  className={mpSelectClass}
                >
                  <option value="">Select an option…</option>
                  {(field.options ?? []).map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              )}

              {field.type === 'multi_select' && (
                <div className="grid gap-2 pt-0.5 sm:grid-cols-2">
                  {(field.options ?? []).map((opt) => {
                    const selected = Array.isArray(val) && val.includes(opt);
                    return (
                      <button
                        key={opt}
                        type="button"
                        disabled={readOnly}
                        aria-pressed={selected}
                        onClick={() => {
                          const prev = Array.isArray(val) ? [...val] : [];
                          const next = selected
                            ? prev.filter((item) => item !== opt)
                            : [...prev, opt];
                          onChange(field.key, next);
                        }}
                        className={`flex items-center justify-between gap-2 rounded-[10px] border px-3.5 py-2.5 text-left text-xs font-medium transition-colors ${
                          selected
                            ? 'border-[#E25303] bg-[#E25303]/[0.07] text-[#B83E00] dark:border-[#E47735] dark:bg-[#C65A24]/[0.16] dark:text-[#F5A870]'
                            : 'border-slate-900/[0.11] bg-white text-slate-700 hover:border-slate-900/[0.22] dark:border-white/[0.10] dark:bg-[#19191D] dark:text-[#C8C2BC] dark:hover:border-white/[0.20]'
                        }`}
                      >
                        <span>{opt}</span>
                        {selected && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                      </button>
                    );
                  })}
                </div>
              )}

              {field.type === 'file_upload' && (
                <div className="flex flex-wrap items-center gap-3 rounded-[12px] border border-dashed border-slate-900/[0.16] bg-[#FAF8F5] px-4 py-3.5 dark:border-white/[0.14] dark:bg-[#111114]">
                  <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-[9px] border border-slate-900/[0.12] bg-white px-3.5 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 dark:border-white/[0.12] dark:bg-[#19191D] dark:text-[#F5F3F1] dark:hover:bg-[#222228]">
                    <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{uploadingKey === field.key ? 'Uploading…' : 'Choose File'}</span>
                    <input
                      id={fieldId}
                      type="file"
                      disabled={readOnly || uploadingKey === field.key || !inviteToken}
                      accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.md,.csv,.docx"
                      className="sr-only"
                      onChange={(e) => void handleFileChange(field, e.target.files?.[0] ?? null)}
                    />
                  </label>
                  {val && typeof val === 'object' && 'fileName' in val ? (
                    <span className="inline-flex items-center gap-1.5 font-mono text-xs text-slate-700 dark:text-[#D5CFC9]">
                      <FileText className="h-3.5 w-3.5 text-[#E25303] dark:text-[#E47735]" aria-hidden="true" />
                      <span>{String((val as {fileName: unknown}).fileName)}</span>
                    </span>
                  ) : (
                    <span className="text-xs text-slate-500 dark:text-[#78726E]">
                      PDF, image, DOCX, or text document
                    </span>
                  )}
                </div>
              )}

              {fieldError && (
                <p className="mt-2 flex items-center gap-1.5 text-xs font-medium text-red-600 dark:text-red-400">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{fieldError}</span>
                </p>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
