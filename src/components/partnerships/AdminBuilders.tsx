import {
  ArrowDown,
  ArrowUp,
  Eye,
  EyeOff,
  History,
  Plus,
  Save,
  Trash2,
} from 'lucide-react';
import {useState} from 'react';
import {
  DEFAULT_MAPLE_FIRST_TERMS,
  PARTNERSHIP_ORG_SIZES,
  type MapleFirstTermsConfig,
  type PartnershipFormField,
  type PartnershipFormFieldType,
  type PartnershipOrgSize,
  type PartnershipOrgTypeSpec,
  type PartnershipProposalSection,
} from '../../../shared/partnerships';
import {formatShortDate} from '../../lib/partnershipsApi';
import {DynamicFormRenderer} from './DynamicFormRenderer';
import {ProposalDocumentView} from './ProposalDocumentView';

const FIELD_TYPES: ReadonlyArray<{value: PartnershipFormFieldType; label: string}> = [
  {value: 'text', label: 'Short Text'},
  {value: 'long_text', label: 'Long Text'},
  {value: 'url', label: 'URL'},
  {value: 'number_range', label: 'Number Range'},
  {value: 'dropdown', label: 'Dropdown'},
  {value: 'multi_select', label: 'Multi-Select'},
  {value: 'date', label: 'Date'},
  {value: 'file_upload', label: 'File Upload'},
  {value: 'confirmation', label: 'Confirmation Checkbox'},
];

const SECTION_CATEGORIES: ReadonlyArray<{
  value: PartnershipProposalSection['category'];
  label: string;
}> = [
  {value: 'introduction', label: 'Introduction'},
  {value: 'maple_overview', label: 'Maple Ecosystem'},
  {value: 'partner_profile', label: 'Partner Profile'},
  {value: 'objectives', label: 'Objectives'},
  {value: 'collaboration', label: 'Collaboration Scope'},
  {value: 'maple_offers', label: 'What Maple Offers'},
  {value: 'maple_expects', label: 'What Maple Expects'},
  {value: 'responsibilities', label: 'Responsibilities'},
  {value: 'deliverables', label: 'Deliverables'},
  {value: 'marketing', label: 'Visibility & Marketing'},
  {value: 'technical', label: 'Technical Scope'},
  {value: 'resources', label: 'Resources'},
  {value: 'commercial', label: 'Commercial Terms'},
  {value: 'confidentiality', label: 'Confidentiality'},
  {value: 'intellectual_property', label: 'Brand & IP Rights'},
  {value: 'duration_renewal', label: 'Term & Renewal'},
  {value: 'termination', label: 'Termination'},
  {value: 'custom', label: 'Custom Section'},
];

const inputClass =
  'w-full rounded-xl border border-slate-900/14 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#E25303] focus:outline-none focus:ring-2 focus:ring-[#E25303]/20 dark:border-[#302A27] dark:bg-[#19191D] dark:text-[#F5F3F1] dark:placeholder:text-[#6E6864] dark:focus:border-[#E47735]';

export interface FormTemplateDraft {
  id?: string;
  name: string;
  description: string;
  orgTypes: string[];
  orgSizes: PartnershipOrgSize[];
  fields: PartnershipFormField[];
  isActive: boolean;
}

interface FormTemplateEditorProps {
  initial: FormTemplateDraft;
  orgTypes: PartnershipOrgTypeSpec[];
  saving: boolean;
  onSave: (draft: FormTemplateDraft) => Promise<void>;
  onCancel: () => void;
}

export function FormTemplateEditor({
  initial,
  orgTypes,
  saving,
  onSave,
  onCancel,
}: FormTemplateEditorProps) {
  const [name, setName] = useState(initial.name);
  const [description, setDescription] = useState(initial.description);
  const [selectedOrgTypes, setSelectedOrgTypes] = useState<string[]>(initial.orgTypes);
  const [selectedOrgSizes, setSelectedOrgSizes] = useState<PartnershipOrgSize[]>(initial.orgSizes);
  const [isActive, setIsActive] = useState(initial.isActive);
  const [fields, setFields] = useState<PartnershipFormField[]>(
    [...initial.fields].sort((a, b) => a.sortOrder - b.sortOrder),
  );
  const [previewMode, setPreviewMode] = useState(false);
  const [previewOrgType, setPreviewOrgType] = useState(
    initial.orgTypes[0] ?? orgTypes[0]?.slug ?? 'minecraft_server',
  );
  const [previewOrgSize, setPreviewOrgSize] = useState<PartnershipOrgSize>(
    initial.orgSizes[0] ?? 'medium',
  );
  const [previewValues, setPreviewValues] = useState<Record<string, unknown>>({});

  const toggleOrgType = (slug: string) => {
    setSelectedOrgTypes((prev) =>
      prev.includes(slug) ? prev.filter((item) => item !== slug) : [...prev, slug],
    );
  };

  const toggleOrgSize = (size: PartnershipOrgSize) => {
    setSelectedOrgSizes((prev) =>
      prev.includes(size) ? prev.filter((item) => item !== size) : [...prev, size],
    );
  };

  const addField = () => {
    const idx = fields.length + 1;
    setFields((prev) => [
      ...prev,
      {
        id: `fld_${Date.now()}_${idx}`,
        key: `custom_field_${idx}`,
        label: `New Question ${idx}`,
        type: 'text',
        required: false,
        placeholder: '',
        helpText: '',
        options: [],
        sortOrder: idx * 10,
      },
    ]);
  };

  const updateField = (index: number, patch: Partial<PartnershipFormField>) => {
    setFields((prev) =>
      prev.map((f, i) => (i === index ? {...f, ...patch} : f)),
    );
  };

  const removeField = (index: number) => {
    setFields((prev) =>
      prev.filter((_, i) => i !== index).map((f, i) => ({...f, sortOrder: (i + 1) * 10})),
    );
  };

  const moveField = (index: number, delta: -1 | 1) => {
    const next = index + delta;
    if (next < 0 || next >= fields.length) return;
    setFields((prev) => {
      const copy = [...prev];
      const tmp = copy[index];
      copy[index] = copy[next];
      copy[next] = tmp;
      return copy.map((f, i) => ({...f, sortOrder: (i + 1) * 10}));
    });
  };

  const handleSave = async () => {
    await onSave({
      id: initial.id,
      name,
      description,
      orgTypes: selectedOrgTypes,
      orgSizes: selectedOrgSizes,
      fields: fields.map((f, i) => ({...f, sortOrder: (i + 1) * 10})),
      isActive,
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-900/10 pb-4 dark:border-[#302A27]">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-950 dark:text-[#F5F3F1]">
            {initial.id ? 'Edit Form Template' : 'New Form Template'}
          </h2>
          <p className="text-xs text-slate-500 dark:text-[#A5A09B]">
            Configure dynamic fields, conditional rules, and target organization profiles.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setPreviewMode((v) => !v)}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-900/12 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-[#302A27] dark:bg-[#19191D] dark:text-[#F5F3F1] dark:hover:bg-[#232329]"
          >
            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{previewMode ? 'Back to Builder' : 'Preview Form'}</span>
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex h-9 items-center rounded-xl border border-slate-900/12 bg-transparent px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-[#302A27] dark:text-[#C8C2BC] dark:hover:bg-white/[0.06]"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving || !name.trim() || fields.length === 0}
            onClick={() => void handleSave()}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#E25303] px-4 text-xs font-semibold text-white hover:bg-[#C74602] disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{saving ? 'Saving…' : 'Save Template'}</span>
          </button>
        </div>
      </div>

      {previewMode ? (
        <div className="rounded-2xl border border-slate-900/10 bg-white p-6 dark:border-[#302A27] dark:bg-[#141418]">
          <div className="mb-5 flex flex-wrap items-center gap-3 border-b border-slate-900/8 pb-4 dark:border-[#302A27]">
            <span className="text-xs font-semibold text-slate-700 dark:text-[#C8C2BC]">
              Preview context:
            </span>
            <select
              value={previewOrgType}
              onChange={(e) => setPreviewOrgType(e.target.value)}
              className="rounded-lg border border-slate-900/14 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-[#302A27] dark:bg-[#19191D] dark:text-[#F5F3F1]"
            >
              {orgTypes.map((ot) => (
                <option key={ot.slug} value={ot.slug}>
                  {ot.name}
                </option>
              ))}
            </select>
            <select
              value={previewOrgSize}
              onChange={(e) => setPreviewOrgSize(e.target.value as PartnershipOrgSize)}
              className="rounded-lg border border-slate-900/14 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-[#302A27] dark:bg-[#19191D] dark:text-[#F5F3F1]"
            >
              {PARTNERSHIP_ORG_SIZES.map((sz) => (
                <option key={sz.id} value={sz.id}>
                  {sz.label}
                </option>
              ))}
            </select>
          </div>
          <DynamicFormRenderer
            fields={fields}
            orgTypeSlug={previewOrgType}
            orgSize={previewOrgSize}
            values={previewValues}
            onChange={(key, value) => setPreviewValues((prev) => ({...prev, [key]: value}))}
          />
        </div>
      ) : (
        <div className="space-y-6">
          <div className="grid gap-4 rounded-2xl border border-slate-900/10 bg-white p-5 sm:grid-cols-2 dark:border-[#302A27] dark:bg-[#141418]">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-[#C8C2BC]">
                Template Name
              </label>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Technology Organization Intake"
                className={inputClass}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-[#C8C2BC]">
                Description
              </label>
              <input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Short internal description"
                className={inputClass}
              />
            </div>
            <div className="sm:col-span-2">
              <div className="mb-1.5 text-xs font-medium text-slate-700 dark:text-[#C8C2BC]">
                Default Organization Types
              </div>
              <div className="flex flex-wrap gap-1.5">
                {orgTypes.map((ot) => {
                  const active = selectedOrgTypes.includes(ot.slug);
                  return (
                    <button
                      key={ot.slug}
                      type="button"
                      onClick={() => toggleOrgType(ot.slug)}
                      className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                        active
                          ? 'border-[#E25303] bg-[#E25303]/10 text-[#C74602] dark:border-[#E47735] dark:bg-[#C65A24]/20 dark:text-[#F09A5A]'
                          : 'border-slate-900/12 text-slate-600 hover:bg-slate-50 dark:border-[#302A27] dark:text-[#A5A09B] dark:hover:bg-white/[0.04]'
                      }`}
                    >
                      {ot.name}
                    </button>
                  );
                })}
              </div>
            </div>
            <div>
              <div className="mb-1.5 text-xs font-medium text-slate-700 dark:text-[#C8C2BC]">
                Applicable Sizes
              </div>
              <div className="flex flex-wrap gap-1.5">
                {PARTNERSHIP_ORG_SIZES.map((sz) => {
                  const active = selectedOrgSizes.includes(sz.id);
                  return (
                    <button
                      key={sz.id}
                      type="button"
                      onClick={() => toggleOrgSize(sz.id)}
                      className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                        active
                          ? 'border-[#E25303] bg-[#E25303]/10 text-[#C74602] dark:border-[#E47735] dark:bg-[#C65A24]/20 dark:text-[#F09A5A]'
                          : 'border-slate-900/12 text-slate-600 hover:bg-slate-50 dark:border-[#302A27] dark:text-[#A5A09B] dark:hover:bg-white/[0.04]'
                      }`}
                    >
                      {sz.label}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="flex items-end">
              <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700 dark:text-[#C8C2BC]">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                  className="h-4 w-4 accent-[#E25303]"
                />
                <span>Template active for new invitations</span>
              </label>
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-[#F5F3F1]">
                Form Questions ({fields.length})
              </h3>
              <button
                type="button"
                onClick={addField}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-900/12 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-[#302A27] dark:bg-[#19191D] dark:text-[#F5F3F1]"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Add Field</span>
              </button>
            </div>

            {fields.map((field, idx) => (
              <div
                key={field.id}
                className="rounded-2xl border border-slate-900/10 bg-white p-4 dark:border-[#302A27] dark:bg-[#141418]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
                  <span className="font-mono text-xs text-slate-500 tabular-nums dark:text-[#A5A09B]">
                    #{String(idx + 1).padStart(2, '0')} · {field.key}
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => moveField(idx, -1)}
                      disabled={idx === 0}
                      aria-label="Move field up"
                      className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 disabled:opacity-30 dark:hover:bg-white/[0.06]"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => moveField(idx, 1)}
                      disabled={idx === fields.length - 1}
                      aria-label="Move field down"
                      className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 disabled:opacity-30 dark:hover:bg-white/[0.06]"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => removeField(idx)}
                      aria-label="Delete field"
                      className="rounded-lg p-1.5 text-red-600 hover:bg-red-500/10 dark:text-red-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-4">
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-[#A5A09B]">
                      Label
                    </label>
                    <input
                      value={field.label}
                      onChange={(e) => updateField(idx, {label: e.target.value})}
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-[#A5A09B]">
                      Field Key
                    </label>
                    <input
                      value={field.key}
                      onChange={(e) =>
                        updateField(idx, {
                          key: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '_'),
                        })
                      }
                      className={`${inputClass} font-mono`}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-[#A5A09B]">
                      Type
                    </label>
                    <select
                      value={field.type}
                      onChange={(e) =>
                        updateField(idx, {type: e.target.value as PartnershipFormFieldType})
                      }
                      className={inputClass}
                    >
                      {FIELD_TYPES.map((ft) => (
                        <option key={ft.value} value={ft.value}>
                          {ft.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {(field.type === 'dropdown' ||
                    field.type === 'multi_select' ||
                    field.type === 'number_range') && (
                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-[#A5A09B]">
                        Options (comma-separated)
                      </label>
                      <input
                        value={(field.options ?? []).join(', ')}
                        onChange={(e) =>
                          updateField(idx, {
                            options: e.target.value
                              .split(',')
                              .map((s) => s.trim())
                              .filter(Boolean),
                          })
                        }
                        placeholder="Option A, Option B, Option C"
                        className={inputClass}
                      />
                    </div>
                  )}

                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-[#A5A09B]">
                      Conditional Sizes (optional, comma-separated: small, medium, large, enterprise)
                    </label>
                    <input
                      value={(field.condition?.orgSizes ?? []).join(', ')}
                      onChange={(e) => {
                        const sizes = e.target.value
                          .split(',')
                          .map((s) => s.trim())
                          .filter((s): s is PartnershipOrgSize =>
                            ['individual', 'small', 'medium', 'large', 'enterprise'].includes(s),
                          );
                        updateField(idx, {
                          condition:
                            sizes.length > 0 || field.condition?.fieldKey
                              ? {...(field.condition ?? {}), orgSizes: sizes.length > 0 ? sizes : undefined}
                              : undefined,
                        });
                      }}
                      placeholder="Show for all sizes"
                      className={inputClass}
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-[#A5A09B]">
                      Show Only If Answer Equals (fieldKey=value)
                    </label>
                    <input
                      value={
                        field.condition?.fieldKey
                          ? `${field.condition.fieldKey}=${field.condition.equals ?? ''}`
                          : ''
                      }
                      onChange={(e) => {
                        const raw = e.target.value.trim();
                        if (!raw || !raw.includes('=')) {
                          const nextCond = {...(field.condition ?? {})};
                          delete nextCond.fieldKey;
                          delete nextCond.equals;
                          updateField(idx, {
                            condition: Object.keys(nextCond).length > 0 ? nextCond : undefined,
                          });
                          return;
                        }
                        const [fk, ...rest] = raw.split('=');
                        updateField(idx, {
                          condition: {
                            ...(field.condition ?? {}),
                            fieldKey: fk.trim(),
                            equals: rest.join('=').trim(),
                          },
                        });
                      }}
                      placeholder="e.g. primary_platform=Discord"
                      className={`${inputClass} font-mono`}
                    />
                  </div>

                  <div className="flex items-end sm:col-span-2">
                    <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700 dark:text-[#C8C2BC]">
                      <input
                        type="checkbox"
                        checked={field.required}
                        onChange={(e) => updateField(idx, {required: e.target.checked})}
                        className="h-4 w-4 accent-[#E25303]"
                      />
                      <span>Required question</span>
                    </label>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export interface ProposalVersionRecord {
  id: string;
  versionNumber: number;
  title: string;
  sections: PartnershipProposalSection[];
  mapleFirstTerms: MapleFirstTermsConfig;
  changeSummary: string;
  authorSide: string;
  authorName: string;
  createdAtIso: string;
}

export interface ProposalDraftPayload {
  title: string;
  subtitle: string;
  sections: PartnershipProposalSection[];
  mapleFirstTerms: MapleFirstTermsConfig;
  changeSummary: string;
}

interface ProposalBuilderEditorProps {
  referenceCode?: string;
  currentVersion: number;
  status: string;
  initialTitle: string;
  initialSubtitle: string;
  initialSections: PartnershipProposalSection[];
  initialTerms: MapleFirstTermsConfig;
  versions: ProposalVersionRecord[];
  saving: boolean;
  onSaveRevision: (payload: ProposalDraftPayload) => Promise<void>;
  onCancel: () => void;
}

export function ProposalBuilderEditor({
  referenceCode,
  currentVersion,
  status,
  initialTitle,
  initialSubtitle,
  initialSections,
  initialTerms,
  versions,
  saving,
  onSaveRevision,
  onCancel,
}: ProposalBuilderEditorProps) {
  const [title, setTitle] = useState(initialTitle);
  const [subtitle, setSubtitle] = useState(initialSubtitle);
  const [changeSummary, setChangeSummary] = useState('');
  const [sections, setSections] = useState<PartnershipProposalSection[]>(
    [...initialSections].sort((a, b) => a.sortOrder - b.sortOrder),
  );
  const [terms, setTerms] = useState<MapleFirstTermsConfig>({
    ...DEFAULT_MAPLE_FIRST_TERMS,
    ...initialTerms,
  });
  const [mode, setMode] = useState<'edit' | 'preview' | 'history'>('edit');

  const updateSection = (idx: number, patch: Partial<PartnershipProposalSection>) => {
    setSections((prev) => prev.map((s, i) => (i === idx ? {...s, ...patch} : s)));
  };

  const moveSection = (idx: number, delta: -1 | 1) => {
    const next = idx + delta;
    if (next < 0 || next >= sections.length) return;
    setSections((prev) => {
      const copy = [...prev];
      const tmp = copy[idx];
      copy[idx] = copy[next];
      copy[next] = tmp;
      return copy.map((s, i) => ({...s, sortOrder: (i + 1) * 10}));
    });
  };

  const addSection = () => {
    const idx = sections.length + 1;
    setSections((prev) => [
      ...prev,
      {
        id: `sec_${Date.now()}_${idx}`,
        key: `custom_${idx}`,
        title: `Custom Section ${idx}`,
        category: 'custom',
        body: '',
        enabled: true,
        sortOrder: idx * 10,
      },
    ]);
  };

  const removeSection = (idx: number) => {
    setSections((prev) =>
      prev.filter((_, i) => i !== idx).map((s, i) => ({...s, sortOrder: (i + 1) * 10})),
    );
  };

  const handleSave = async () => {
    await onSaveRevision({
      title,
      subtitle,
      sections: sections.map((s, i) => ({...s, sortOrder: (i + 1) * 10})),
      mapleFirstTerms: {
        ...terms,
        mapleRetainsFinalApproval: true,
        partnerCannotModifyMapleBrand: true,
      },
      changeSummary: changeSummary.trim() || `Saved revision v${currentVersion + 1}`,
    });
    setChangeSummary('');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-900/10 pb-4 dark:border-[#302A27]">
        <div>
          <div className="flex items-center gap-2 text-xs text-slate-500 font-mono tabular-nums dark:text-[#A5A09B]">
            {referenceCode && <span>{referenceCode}</span>}
            {referenceCode && <span>·</span>}
            <span>Current v{currentVersion}</span>
          </div>
          <h2 className="mt-0.5 font-display text-lg font-bold text-slate-950 dark:text-[#F5F3F1]">
            Proposal Builder
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-slate-900/12 bg-white p-0.5 dark:border-[#302A27] dark:bg-[#19191D]">
            {(
              [
                {id: 'edit', label: 'Builder'},
                {id: 'preview', label: 'Preview'},
                {id: 'history', label: `History (${versions.length})`},
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setMode(item.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  mode === item.id
                    ? 'bg-[#E25303] text-white'
                    : 'text-slate-600 hover:text-slate-950 dark:text-[#A5A09B] dark:hover:text-white'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex h-9 items-center rounded-xl border border-slate-900/12 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-[#302A27] dark:text-[#C8C2BC] dark:hover:bg-white/[0.06]"
          >
            Close
          </button>
          <button
            type="button"
            disabled={saving || !title.trim()}
            onClick={() => void handleSave()}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#E25303] px-4 text-xs font-semibold text-white hover:bg-[#C74602] disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{saving ? 'Saving…' : `Save v${currentVersion + 1}`}</span>
          </button>
        </div>
      </div>

      {mode === 'preview' && (
        <ProposalDocumentView
          title={title}
          subtitle={subtitle}
          version={currentVersion}
          status={status}
          referenceCode={referenceCode}
          sections={sections}
          mapleFirstTerms={terms}
        />
      )}

      {mode === 'history' && (
        <div className="space-y-3">
          {versions.length === 0 ? (
            <div className="rounded-2xl border border-slate-900/10 bg-white p-6 text-sm text-slate-500 dark:border-[#302A27] dark:bg-[#141418] dark:text-[#A5A09B]">
              No version history recorded yet.
            </div>
          ) : (
            versions.map((ver) => (
              <div
                key={ver.id}
                className="rounded-2xl border border-slate-900/10 bg-white p-5 dark:border-[#302A27] dark:bg-[#141418]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <History className="h-4 w-4 text-[#E25303]" aria-hidden="true" />
                    <span className="font-mono text-sm font-semibold text-slate-950 tabular-nums dark:text-[#F5F3F1]">
                      Version {ver.versionNumber}
                    </span>
                    <span className="text-xs text-slate-500 dark:text-[#A5A09B]">
                      by {ver.authorName} · {formatShortDate(ver.createdAtIso)}
                    </span>
                  </div>
                  <span className="text-xs text-slate-500 tabular-nums dark:text-[#A5A09B]">
                    {ver.sections.length} sections
                  </span>
                </div>
                {ver.changeSummary && (
                  <p className="mt-2 text-sm text-slate-700 dark:text-[#D5CFC9]">{ver.changeSummary}</p>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setTitle(ver.title);
                    setSections(ver.sections);
                    setTerms({...DEFAULT_MAPLE_FIRST_TERMS, ...ver.mapleFirstTerms});
                    setChangeSummary(`Restored draft from v${ver.versionNumber}`);
                    setMode('edit');
                  }}
                  className="mt-3 text-xs font-semibold text-[#C74602] hover:underline dark:text-[#F09A5A]"
                >
                  Load into builder as new draft
                </button>
              </div>
            ))
          )}
        </div>
      )}

      {mode === 'edit' && (
        <div className="space-y-6">
          <div className="grid gap-4 rounded-2xl border border-slate-900/10 bg-white p-5 sm:grid-cols-2 dark:border-[#302A27] dark:bg-[#141418]">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-[#C8C2BC]">
                Proposal Title
              </label>
              <input value={title} onChange={(e) => setTitle(e.target.value)} className={inputClass} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-[#C8C2BC]">
                Subtitle
              </label>
              <input value={subtitle} onChange={(e) => setSubtitle(e.target.value)} className={inputClass} />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-[#C8C2BC]">
                Revision Summary (saved in version history)
              </label>
              <input
                value={changeSummary}
                onChange={(e) => setChangeSummary(e.target.value)}
                placeholder="e.g. Updated deliverable timeline following partner feedback"
                className={inputClass}
              />
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-[#F5F3F1]">
                Proposal Sections ({sections.length})
              </h3>
              <button
                type="button"
                onClick={addSection}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-900/12 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-[#302A27] dark:bg-[#19191D] dark:text-[#F5F3F1]"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Add Section</span>
              </button>
            </div>

            {sections.map((sec, idx) => (
              <div
                key={sec.id}
                className={`rounded-2xl border bg-white p-4 transition-opacity dark:bg-[#141418] ${
                  sec.enabled
                    ? 'border-slate-900/10 dark:border-[#302A27]'
                    : 'border-dashed border-slate-900/15 opacity-65 dark:border-[#302A27]'
                }`}
              >
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-xs text-slate-500 tabular-nums dark:text-[#A5A09B]">
                    Section {String(idx + 1).padStart(2, '0')} · {sec.key}
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => updateSection(idx, {enabled: !sec.enabled})}
                      className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-[#A5A09B] dark:hover:bg-white/[0.06]"
                    >
                      {sec.enabled ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                      <span>{sec.enabled ? 'Enabled' : 'Hidden'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => moveSection(idx, -1)}
                      disabled={idx === 0}
                      aria-label="Move section up"
                      className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 disabled:opacity-30 dark:hover:bg-white/[0.06]"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => moveSection(idx, 1)}
                      disabled={idx === sections.length - 1}
                      aria-label="Move section down"
                      className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 disabled:opacity-30 dark:hover:bg-white/[0.06]"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => removeSection(idx)}
                      aria-label="Delete section"
                      className="rounded-lg p-1.5 text-red-600 hover:bg-red-500/10 dark:text-red-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-[#A5A09B]">
                      Section Title
                    </label>
                    <input
                      value={sec.title}
                      onChange={(e) => updateSection(idx, {title: e.target.value})}
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-[#A5A09B]">
                      Category
                    </label>
                    <select
                      value={sec.category}
                      onChange={(e) =>
                        updateSection(idx, {
                          category: e.target.value as PartnershipProposalSection['category'],
                        })
                      }
                      className={inputClass}
                    >
                      {SECTION_CATEGORIES.map((cat) => (
                        <option key={cat.value} value={cat.value}>
                          {cat.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-3">
                    <label className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-[#A5A09B]">
                      Content
                    </label>
                    <textarea
                      rows={4}
                      value={sec.body}
                      onChange={(e) => updateSection(idx, {body: e.target.value})}
                      className={inputClass}
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="rounded-2xl border border-slate-900/10 bg-white p-5 dark:border-[#302A27] dark:bg-[#141418]">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-[#F5F3F1]">
              Maple-First Governance Terms
            </h3>
            <p className="mt-1 text-xs text-slate-500 dark:text-[#A5A09B]">
              Final approval authority and brand protection are enforced automatically on every proposal.
            </p>
            <div className="mt-4 flex flex-wrap gap-6 text-xs text-slate-800 dark:text-[#E5E0DB]">
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={terms.exclusivityEnabled}
                  onChange={(e) => setTerms((t) => ({...t, exclusivityEnabled: e.target.checked}))}
                  className="h-4 w-4 accent-[#E25303]"
                />
                <span>Enable exclusivity clause (off by default)</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={terms.brandAuthorizationRequired}
                  onChange={(e) =>
                    setTerms((t) => ({...t, brandAuthorizationRequired: e.target.checked}))
                  }
                  className="h-4 w-4 accent-[#E25303]"
                />
                <span>Require prior written brand authorization</span>
              </label>
            </div>
            <div className="mt-4">
              <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-[#C8C2BC]">
                Additional Restrictions / Governance Notes
              </label>
              <textarea
                rows={3}
                value={terms.customRestrictions}
                onChange={(e) => setTerms((t) => ({...t, customRestrictions: e.target.value}))}
                className={inputClass}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
