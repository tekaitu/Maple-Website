import {Upload} from 'lucide-react';
import {useState} from 'react';
import {
  isFieldVisibleForContext,
  type PartnershipFormField,
  type PartnershipOrgSize,
} from '../../../shared/partnerships';
import {fileToBase64, partnershipTokenRequest} from '../../lib/partnershipsApi';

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

const inputBase =
  'w-full rounded-xl border border-slate-900/14 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#E25303] focus:outline-none focus:ring-2 focus:ring-[#E25303]/20 dark:border-[#302A27] dark:bg-[#19191D] dark:text-[#F5F3F1] dark:placeholder:text-[#6E6864] dark:focus:border-[#E47735] dark:focus:ring-[#E47735]/25';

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
    <div className="space-y-5">
      {uploadError && (
        <div role="alert" className="rounded-xl border border-red-500/25 bg-red-500/8 px-4 py-2.5 text-sm text-red-700 dark:text-red-300">
          {uploadError}
        </div>
      )}
      {visibleFields.map((field) => {
        const val = values[field.key];
        const fieldError = errors[field.key];
        const fieldId = `mp-field-${field.key}`;

        if (field.type === 'confirmation') {
          return (
            <div key={field.id} className="pt-2">
              <label htmlFor={fieldId} className="flex cursor-pointer items-start gap-3 text-sm text-slate-800 dark:text-[#E5E0DB]">
                <input
                  id={fieldId}
                  type="checkbox"
                  disabled={readOnly}
                  checked={val === true || val === 'true'}
                  onChange={(e) => onChange(field.key, e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-[#E25303]"
                />
                <span>
                  {field.label}
                  {field.required && <span className="ml-1 text-[#E25303]">*</span>}
                </span>
              </label>
              {fieldError && <p className="mt-1.5 text-xs text-red-600 dark:text-red-400">{fieldError}</p>}
            </div>
          );
        }

        return (
          <div key={field.id}>
            <label htmlFor={fieldId} className="mb-1.5 block text-sm font-medium text-slate-900 dark:text-[#F5F3F1]">
              {field.label}
              {field.required && <span className="ml-1 text-[#E25303]">*</span>}
            </label>
            {field.helpText && (
              <p className="mb-2 text-xs text-slate-500 dark:text-[#A5A09B]">{field.helpText}</p>
            )}

            {field.type === 'long_text' && (
              <textarea
                id={fieldId}
                rows={4}
                disabled={readOnly}
                placeholder={field.placeholder ?? ''}
                value={typeof val === 'string' ? val : ''}
                onChange={(e) => onChange(field.key, e.target.value)}
                className={inputBase}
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
                className={inputBase}
              />
            )}

            {field.type === 'date' && (
              <input
                id={fieldId}
                type="date"
                disabled={readOnly}
                value={typeof val === 'string' ? val : ''}
                onChange={(e) => onChange(field.key, e.target.value)}
                className={`${inputBase} max-w-xs font-mono tabular-nums`}
              />
            )}

            {(field.type === 'dropdown' || field.type === 'number_range') && (
              <select
                id={fieldId}
                disabled={readOnly}
                value={typeof val === 'string' ? val : ''}
                onChange={(e) => onChange(field.key, e.target.value)}
                className={inputBase}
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
              <div className="flex flex-wrap gap-2 pt-0.5">
                {(field.options ?? []).map((opt) => {
                  const selected = Array.isArray(val) && val.includes(opt);
                  return (
                    <button
                      key={opt}
                      type="button"
                      disabled={readOnly}
                      onClick={() => {
                        const prev = Array.isArray(val) ? [...val] : [];
                        const next = selected ? prev.filter((item) => item !== opt) : [...prev, opt];
                        onChange(field.key, next);
                      }}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                        selected
                          ? 'border-[#E25303] bg-[#E25303]/10 text-[#C74602] dark:border-[#E47735] dark:bg-[#C65A24]/20 dark:text-[#F09A5A]'
                          : 'border-slate-900/12 bg-white text-slate-700 hover:border-slate-900/25 dark:border-[#302A27] dark:bg-[#19191D] dark:text-[#C8C2BC] dark:hover:border-white/25'
                      }`}
                    >
                      {opt}
                    </button>
                  );
                })}
              </div>
            )}

            {field.type === 'file_upload' && (
              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-900/14 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-[#302A27] dark:bg-[#19191D] dark:text-[#F5F3F1] dark:hover:bg-[#202024]">
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{uploadingKey === field.key ? 'Uploading…' : 'Upload File'}</span>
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
                  <span className="font-mono text-xs text-slate-600 dark:text-[#A5A09B]">
                    Attached: {String((val as {fileName: unknown}).fileName)}
                  </span>
                ) : null}
              </div>
            )}

            {fieldError && <p className="mt-1.5 text-xs text-red-600 dark:text-red-400">{fieldError}</p>}
          </div>
        );
      })}
    </div>
  );
}
