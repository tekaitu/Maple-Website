import {
  ArrowDown,
  ArrowUp,
  Columns2,
  Eye,
  EyeOff,
  FileText,
  History,
  Plus,
  RotateCcw,
  Save,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import {useMemo, useState} from 'react';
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
import {
  mpBtnPrimary,
  mpBtnSecondary,
  mpInputClass,
  mpSelectClass,
  mpSurface,
} from './PartnershipsShell';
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
  {value: 'confirmation', label: 'Confirmation'},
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

const REUSABLE_CLAUSE_BLOCKS: ReadonlyArray<{
  label: string;
  category: PartnershipProposalSection['category'];
  title: string;
  body: string;
}> = [
  {
    label: 'Maple Offers',
    category: 'maple_offers',
    title: 'What Maple Offers',
    body: '• Direct coordination channel with an assigned Maple representative.\n• Scoped ecosystem consideration explicitly itemized in this schedule.\n• Approved brand and communication assets following review.',
  },
  {
    label: 'Partner Expectations',
    category: 'maple_expects',
    title: 'What Maple Expects in Return',
    body: '• Accurate representation of Maple using approved guidelines only.\n• Timely delivery of agreed milestones inside the Partner Workspace.\n• Honest communication regarding technical or operational issues.',
  },
  {
    label: 'Deliverables',
    category: 'deliverables',
    title: 'Deliverables & Milestones',
    body: 'Specific milestones, review checkpoints, and completion criteria are confirmed in writing prior to activation. No benefit is implied unless explicitly enumerated here.',
  },
  {
    label: 'Technical Scope',
    category: 'technical',
    title: 'Technical Collaboration Scope',
    body: 'Any interoperability, API usage, or staging validation must be documented with explicit security boundaries, data minimization rules, and testing ownership before work begins.',
  },
  {
    label: 'Commercial Terms',
    category: 'commercial',
    title: 'Commercial & Resource Terms',
    body: 'Commercial consideration, billing schedules, and resource commitments are negotiated individually and attached to the executed agreement schedule.',
  },
  {
    label: 'Confidentiality',
    category: 'confidentiality',
    title: 'Confidentiality & Data Protection',
    body: 'Non-public information exchanged during review or active collaboration is restricted strictly to authorized representatives and protected against unauthorized disclosure.',
  },
  {
    label: 'Brand & IP Rights',
    category: 'intellectual_property',
    title: 'Intellectual Property & Brand Usage',
    body: 'Each party retains full ownership of its pre-existing intellectual property. Maple trademarks and assets require explicit prior written authorization before publication.',
  },
  {
    label: 'Termination',
    category: 'termination',
    title: 'Term, Suspension & Termination',
    body: 'Either party may suspend or terminate this collaboration in accordance with the executed agreement notice period. Maple retains authority to pause brand usage immediately upon breach.',
  },
];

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

/* =========================================================================
   FORM TEMPLATE BUILDER (Split-Pane Outline + Structured Inspector)
   ========================================================================= */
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
  const [activeFieldIdx, setActiveFieldIdx] = useState(0);
  const [mode, setMode] = useState<'build' | 'settings' | 'preview'>('build');
  const [previewOrgType, setPreviewOrgType] = useState(
    initial.orgTypes[0] ?? orgTypes[0]?.slug ?? 'minecraft_server',
  );
  const [previewOrgSize, setPreviewOrgSize] = useState<PartnershipOrgSize>(
    initial.orgSizes[0] ?? 'medium',
  );
  const [previewValues, setPreviewValues] = useState<Record<string, unknown>>({});

  const safeIdx = Math.min(Math.max(activeFieldIdx, 0), Math.max(fields.length - 1, 0));
  const activeField = fields[safeIdx] ?? null;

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

  const addField = (type: PartnershipFormFieldType = 'text') => {
    const idx = fields.length + 1;
    const typeLabel = FIELD_TYPES.find((ft) => ft.value === type)?.label ?? 'Field';
    const nextField: PartnershipFormField = {
      id: `fld_${Date.now()}_${idx}`,
      key: `${type}_${idx}`,
      label: `New ${typeLabel}`,
      type,
      required: false,
      placeholder: '',
      helpText: '',
      options:
        type === 'dropdown' || type === 'multi_select' || type === 'number_range'
          ? ['Option 1', 'Option 2']
          : [],
      sortOrder: idx * 10,
    };
    setFields((prev) => [...prev, nextField]);
    setActiveFieldIdx(fields.length);
    setMode('build');
  };

  const updateField = (index: number, patch: Partial<PartnershipFormField>) => {
    setFields((prev) => prev.map((f, i) => (i === index ? {...f, ...patch} : f)));
  };

  const removeField = (index: number) => {
    setFields((prev) =>
      prev.filter((_, i) => i !== index).map((f, i) => ({...f, sortOrder: (i + 1) * 10})),
    );
    setActiveFieldIdx((prev) => Math.max(0, prev >= index ? prev - 1 : prev));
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
    setActiveFieldIdx(next);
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

  const otherFields = useMemo(
    () => fields.filter((_, i) => i !== safeIdx),
    [fields, safeIdx],
  );

  const selectedConditionField = activeField?.condition?.fieldKey
    ? otherFields.find((f) => f.key === activeField.condition?.fieldKey)
    : undefined;

  return (
    <div className="space-y-5">
      {/* Builder Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-900/[0.08] pb-4 dark:border-white/[0.08]">
        <div className="min-w-0">
          <div className="font-mono text-[11px] uppercase tracking-[0.08em] text-[#C74602] dark:text-[#F09A5A]">
            Form Studio
          </div>
          <h2 className="mt-0.5 truncate font-display text-xl font-bold text-slate-950 dark:text-[#F5F3F1]">
            {name || (initial.id ? 'Edit Form Template' : 'New Form Template')}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-[10px] border border-slate-900/[0.10] bg-white p-0.5 dark:border-white/[0.10] dark:bg-[#141418]">
            {(
              [
                {id: 'build', label: 'Fields', icon: <FileText className="h-3.5 w-3.5" />},
                {id: 'settings', label: 'Targeting', icon: <SlidersHorizontal className="h-3.5 w-3.5" />},
                {id: 'preview', label: 'Preview', icon: <Eye className="h-3.5 w-3.5" />},
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setMode(item.id)}
                className={`inline-flex h-8 items-center gap-1.5 rounded-[8px] px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                  mode === item.id
                    ? 'bg-[#E25303] text-white'
                    : 'text-slate-600 hover:text-slate-950 dark:text-[#A5A09B] dark:hover:text-white'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            ))}
          </div>
          <button type="button" onClick={onCancel} className={mpBtnSecondary}>
            Close
          </button>
          <button
            type="button"
            disabled={saving || !name.trim() || fields.length === 0}
            onClick={() => void handleSave()}
            className={mpBtnPrimary}
          >
            <Save className="h-4 w-4" aria-hidden="true" />
            <span>{saving ? 'Saving…' : 'Save Template'}</span>
          </button>
        </div>
      </div>

      {/* Preview Mode */}
      {mode === 'preview' && (
        <div className={`${mpSurface} overflow-hidden`}>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-900/[0.08] bg-[#FAF8F5] px-6 py-3.5 dark:border-white/[0.08] dark:bg-[#101013]">
            <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500 dark:text-[#8E8883]">
              Interactive Context Preview
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={previewOrgType}
                onChange={(e) => setPreviewOrgType(e.target.value)}
                className="rounded-[8px] border border-slate-900/[0.12] bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-white/[0.12] dark:bg-[#19191D] dark:text-[#F5F3F1]"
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
                className="rounded-[8px] border border-slate-900/[0.12] bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-white/[0.12] dark:bg-[#19191D] dark:text-[#F5F3F1]"
              >
                {PARTNERSHIP_ORG_SIZES.map((sz) => (
                  <option key={sz.id} value={sz.id}>
                    {sz.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="mx-auto max-w-[740px] p-6 sm:p-8">
            <DynamicFormRenderer
              fields={fields}
              orgTypeSlug={previewOrgType}
              orgSize={previewOrgSize}
              values={previewValues}
              onChange={(key, value) => setPreviewValues((prev) => ({...prev, [key]: value}))}
            />
          </div>
        </div>
      )}

      {/* Template Settings & Targeting Mode */}
      {mode === 'settings' && (
        <div className={`${mpSurface} grid gap-6 p-6 sm:grid-cols-2 sm:p-8`}>
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-800 dark:text-[#D5CFC9]">
              Template Name
            </label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Technology Organization Intake"
              className={mpInputClass}
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-800 dark:text-[#D5CFC9]">
              Description
            </label>
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Internal summary of when to use this template"
              className={mpInputClass}
            />
          </div>
          <div className="sm:col-span-2">
            <div className="mb-2 text-xs font-semibold text-slate-800 dark:text-[#D5CFC9]">
              Default Organization Types
            </div>
            <div className="flex flex-wrap gap-2">
              {orgTypes.map((ot) => {
                const active = selectedOrgTypes.includes(ot.slug);
                return (
                  <button
                    key={ot.slug}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleOrgType(ot.slug)}
                    className={`rounded-[9px] border px-3 py-1.5 text-xs font-medium transition-colors ${
                      active
                        ? 'border-[#E25303] bg-[#E25303]/[0.08] text-[#B83E00] dark:border-[#E47735] dark:bg-[#C65A24]/[0.18] dark:text-[#F5A870]'
                        : 'border-slate-900/[0.11] text-slate-600 hover:bg-slate-50 dark:border-white/[0.10] dark:text-[#A5A09B] dark:hover:bg-white/[0.04]'
                    }`}
                  >
                    {ot.name}
                  </button>
                );
              })}
            </div>
          </div>
          <div>
            <div className="mb-2 text-xs font-semibold text-slate-800 dark:text-[#D5CFC9]">
              Applicable Sizes
            </div>
            <div className="flex flex-wrap gap-2">
              {PARTNERSHIP_ORG_SIZES.map((sz) => {
                const active = selectedOrgSizes.includes(sz.id);
                return (
                  <button
                    key={sz.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleOrgSize(sz.id)}
                    className={`rounded-[9px] border px-3 py-1.5 text-xs font-medium transition-colors ${
                      active
                        ? 'border-[#E25303] bg-[#E25303]/[0.08] text-[#B83E00] dark:border-[#E47735] dark:bg-[#C65A24]/[0.18] dark:text-[#F5A870]'
                        : 'border-slate-900/[0.11] text-slate-600 hover:bg-slate-50 dark:border-white/[0.10] dark:text-[#A5A09B] dark:hover:bg-white/[0.04]'
                    }`}
                  >
                    {sz.label}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="flex items-end">
            <label className="flex cursor-pointer items-center gap-2.5 text-sm font-medium text-slate-800 dark:text-[#D5CFC9]">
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
      )}

      {/* Split-Pane Field Studio */}
      {mode === 'build' && (
        <div className="grid gap-5 lg:grid-cols-[290px_minmax(0,1fr)] lg:items-start">
          {/* Left Outline & Quick Adder */}
          <aside className={`${mpSurface} overflow-hidden`}>
            <div className="flex items-center justify-between border-b border-slate-900/[0.08] bg-[#FAF8F5] px-4 py-3 dark:border-white/[0.08] dark:bg-[#101013]">
              <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500 dark:text-[#8E8883]">
                Questions ({fields.length})
              </span>
              <button
                type="button"
                onClick={() => addField('text')}
                className="inline-flex h-7 items-center gap-1 rounded-[7px] bg-[#E25303] px-2.5 text-[11px] font-semibold text-white hover:bg-[#C74602]"
              >
                <Plus className="h-3 w-3" aria-hidden="true" />
                <span>Add</span>
              </button>
            </div>

            <ul className="max-h-[420px] divide-y divide-slate-900/[0.06] overflow-y-auto dark:divide-white/[0.06]">
              {fields.map((f, idx) => {
                const selected = idx === safeIdx;
                return (
                  <li key={f.id}>
                    <button
                      type="button"
                      onClick={() => setActiveFieldIdx(idx)}
                      className={`flex w-full items-start justify-between gap-2 px-4 py-3 text-left transition-colors ${
                        selected
                          ? 'bg-[#E25303]/[0.07] dark:bg-[#C65A24]/[0.14]'
                          : 'hover:bg-slate-900/[0.025] dark:hover:bg-white/[0.03]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-[10px] text-slate-400 tabular-nums dark:text-[#6E6864]">
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                          <span
                            className={`truncate text-xs font-semibold ${
                              selected
                                ? 'text-[#B83E00] dark:text-[#F5A870]'
                                : 'text-slate-900 dark:text-[#E5E0DB]'
                            }`}
                          >
                            {f.label || 'Untitled question'}
                          </span>
                          {f.required && (
                            <span className="text-[10px] text-[#E25303]" aria-label="Required">
                              *
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 font-mono text-[10px] text-slate-400 dark:text-[#78726E]">
                          {FIELD_TYPES.find((ft) => ft.value === f.type)?.label ?? f.type}
                          {f.condition?.orgSizes?.length || f.condition?.fieldKey ? ' · Conditional' : ''}
                        </div>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>

            <div className="border-t border-slate-900/[0.08] bg-[#FAF8F5] p-3.5 dark:border-white/[0.08] dark:bg-[#101013]">
              <div className="mb-2 font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-400 dark:text-[#6E6864]">
                Insert Field Type
              </div>
              <div className="flex flex-wrap gap-1.5">
                {FIELD_TYPES.map((ft) => (
                  <button
                    key={ft.value}
                    type="button"
                    onClick={() => addField(ft.value)}
                    className="rounded-[7px] border border-slate-900/[0.10] bg-white px-2 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:border-[#E25303]/40 hover:text-[#B83E00] dark:border-white/[0.10] dark:bg-[#18181C] dark:text-[#C8C2BC] dark:hover:border-[#E47735]/40 dark:hover:text-[#F5A870]"
                  >
                    + {ft.label}
                  </button>
                ))}
              </div>
            </div>
          </aside>

          {/* Right Focused Inspector */}
          {activeField ? (
            <section className={`${mpSurface} p-6`}>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-900/[0.08] pb-4 dark:border-white/[0.08]">
                <div className="font-mono text-xs text-slate-500 tabular-nums dark:text-[#8E8883]">
                  Question {String(safeIdx + 1).padStart(2, '0')} · {activeField.key}
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => moveField(safeIdx, -1)}
                    disabled={safeIdx === 0}
                    aria-label="Move field up"
                    className="rounded-[8px] p-1.5 text-slate-500 hover:bg-slate-100 disabled:opacity-30 dark:hover:bg-white/[0.06]"
                  >
                    <ArrowUp className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => moveField(safeIdx, 1)}
                    disabled={safeIdx === fields.length - 1}
                    aria-label="Move field down"
                    className="rounded-[8px] p-1.5 text-slate-500 hover:bg-slate-100 disabled:opacity-30 dark:hover:bg-white/[0.06]"
                  >
                    <ArrowDown className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => removeField(safeIdx)}
                    aria-label="Delete field"
                    className="rounded-[8px] p-1.5 text-red-600 hover:bg-red-500/10 dark:text-red-400"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="mt-5 grid gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="mb-1.5 block text-xs font-semibold text-slate-800 dark:text-[#D5CFC9]">
                    Question Label
                  </label>
                  <input
                    value={activeField.label}
                    onChange={(e) => updateField(safeIdx, {label: e.target.value})}
                    className={mpInputClass}
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-800 dark:text-[#D5CFC9]">
                    Field Key
                  </label>
                  <input
                    value={activeField.key}
                    onChange={(e) =>
                      updateField(safeIdx, {
                        key: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '_'),
                      })
                    }
                    className={`${mpInputClass} font-mono`}
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-800 dark:text-[#D5CFC9]">
                    Field Type
                  </label>
                  <select
                    value={activeField.type}
                    onChange={(e) =>
                      updateField(safeIdx, {type: e.target.value as PartnershipFormFieldType})
                    }
                    className={mpSelectClass}
                  >
                    {FIELD_TYPES.map((ft) => (
                      <option key={ft.value} value={ft.value}>
                        {ft.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-800 dark:text-[#D5CFC9]">
                    Placeholder (Optional)
                  </label>
                  <input
                    value={activeField.placeholder ?? ''}
                    onChange={(e) => updateField(safeIdx, {placeholder: e.target.value})}
                    className={mpInputClass}
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-800 dark:text-[#D5CFC9]">
                    Helper Text (Optional)
                  </label>
                  <input
                    value={activeField.helpText ?? ''}
                    onChange={(e) => updateField(safeIdx, {helpText: e.target.value})}
                    className={mpInputClass}
                  />
                </div>

                {(activeField.type === 'dropdown' ||
                  activeField.type === 'multi_select' ||
                  activeField.type === 'number_range') && (
                  <div className="sm:col-span-2">
                    <label className="mb-1.5 block text-xs font-semibold text-slate-800 dark:text-[#D5CFC9]">
                      Options (comma-separated)
                    </label>
                    <input
                      value={(activeField.options ?? []).join(', ')}
                      onChange={(e) =>
                        updateField(safeIdx, {
                          options: e.target.value
                            .split(',')
                            .map((s) => s.trim())
                            .filter(Boolean),
                        })
                      }
                      placeholder="Option A, Option B, Option C"
                      className={mpInputClass}
                    />
                  </div>
                )}

                <div className="sm:col-span-2">
                  <label className="flex cursor-pointer items-center gap-2.5 text-sm font-medium text-slate-800 dark:text-[#D5CFC9]">
                    <input
                      type="checkbox"
                      checked={activeField.required}
                      onChange={(e) => updateField(safeIdx, {required: e.target.checked})}
                      className="h-4 w-4 accent-[#E25303]"
                    />
                    <span>Required question before final submission</span>
                  </label>
                </div>
              </div>

              {/* Structured Conditional Visibility */}
              <div className="mt-6 border-t border-slate-900/[0.08] pt-5 dark:border-white/[0.08]">
                <h3 className="font-display text-sm font-bold text-slate-950 dark:text-[#F5F3F1]">
                  Conditional Visibility Rules
                </h3>
                <p className="mt-1 text-xs text-slate-500 dark:text-[#8E8883]">
                  Leave unselected to display this question for all organization sizes and answers.
                </p>

                <div className="mt-4 space-y-4">
                  <div>
                    <div className="mb-2 text-xs font-semibold text-slate-700 dark:text-[#C8C2BC]">
                      Restrict to Organization Sizes
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {PARTNERSHIP_ORG_SIZES.map((sz) => {
                        const selected = activeField.condition?.orgSizes?.includes(sz.id) ?? false;
                        return (
                          <button
                            key={sz.id}
                            type="button"
                            aria-pressed={selected}
                            onClick={() => {
                              const prevSizes = activeField.condition?.orgSizes ?? [];
                              const nextSizes = selected
                                ? prevSizes.filter((s) => s !== sz.id)
                                : [...prevSizes, sz.id];
                              const nextCond = {
                                ...(activeField.condition ?? {}),
                                orgSizes: nextSizes.length > 0 ? nextSizes : undefined,
                              };
                              if (!nextCond.orgSizes && !nextCond.fieldKey) {
                                updateField(safeIdx, {condition: undefined});
                              } else {
                                updateField(safeIdx, {condition: nextCond});
                              }
                            }}
                            className={`rounded-[8px] border px-3 py-1.5 text-xs font-medium transition-colors ${
                              selected
                                ? 'border-[#E25303] bg-[#E25303]/[0.08] text-[#B83E00] dark:border-[#E47735] dark:bg-[#C65A24]/[0.18] dark:text-[#F5A870]'
                                : 'border-slate-900/[0.11] text-slate-600 hover:bg-slate-50 dark:border-white/[0.10] dark:text-[#A5A09B]'
                            }`}
                          >
                            {sz.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-[#C8C2BC]">
                        Show Only If Question
                      </label>
                      <select
                        value={activeField.condition?.fieldKey ?? ''}
                        onChange={(e) => {
                          const fk = e.target.value;
                          const nextCond = {...(activeField.condition ?? {})};
                          if (!fk) {
                            delete nextCond.fieldKey;
                            delete nextCond.equals;
                          } else {
                            nextCond.fieldKey = fk;
                            nextCond.equals = '';
                          }
                          updateField(safeIdx, {
                            condition: Object.keys(nextCond).length > 0 ? nextCond : undefined,
                          });
                        }}
                        className={mpSelectClass}
                      >
                        <option value="">Always visible</option>
                        {otherFields.map((of) => (
                          <option key={of.id} value={of.key}>
                            {of.label} ({of.key})
                          </option>
                        ))}
                      </select>
                    </div>

                    {activeField.condition?.fieldKey && (
                      <div>
                        <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-[#C8C2BC]">
                          Equals Value
                        </label>
                        {selectedConditionField?.options &&
                        selectedConditionField.options.length > 0 ? (
                          <select
                            value={String(activeField.condition.equals ?? '')}
                            onChange={(e) =>
                              updateField(safeIdx, {
                                condition: {
                                  ...(activeField.condition ?? {}),
                                  equals: e.target.value,
                                },
                              })
                            }
                            className={mpSelectClass}
                          >
                            <option value="">Select value…</option>
                            {selectedConditionField.options.map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <input
                            value={String(activeField.condition.equals ?? '')}
                            onChange={(e) =>
                              updateField(safeIdx, {
                                condition: {
                                  ...(activeField.condition ?? {}),
                                  equals: e.target.value,
                                },
                              })
                            }
                            placeholder="Expected answer"
                            className={mpInputClass}
                          />
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </section>
          ) : (
            <div className={`${mpSurface} flex items-center justify-center p-12 text-sm text-slate-500`}>
              Add a question from the left panel to begin.
            </div>
          )}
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
  organizationName?: string;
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

/* =========================================================================
   PROPOSAL BUILDER STUDIO (Outline + Clause Blocks + Editor + Live Preview)
   ========================================================================= */
export function ProposalBuilderEditor({
  referenceCode,
  organizationName,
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
  const [activeSecIdx, setActiveSecIdx] = useState(0);
  const [mode, setMode] = useState<'split' | 'edit' | 'preview' | 'history'>('split');

  const safeIdx = Math.min(Math.max(activeSecIdx, 0), Math.max(sections.length - 1, 0));
  const activeSec = sections[safeIdx] ?? null;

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
    setActiveSecIdx(next);
  };

  const insertBlock = (block?: (typeof REUSABLE_CLAUSE_BLOCKS)[number]) => {
    const idx = sections.length + 1;
    const newSec: PartnershipProposalSection = {
      id: `sec_${Date.now()}_${idx}`,
      key: `${block?.category ?? 'custom'}_${idx}`,
      title: block?.title ?? `Custom Section ${idx}`,
      category: block?.category ?? 'custom',
      body: block?.body ?? '',
      enabled: true,
      sortOrder: idx * 10,
    };
    setSections((prev) => [...prev, newSec]);
    setActiveSecIdx(sections.length);
    if (mode === 'preview' || mode === 'history') setMode('split');
  };

  const removeSection = (idx: number) => {
    setSections((prev) =>
      prev.filter((_, i) => i !== idx).map((s, i) => ({...s, sortOrder: (i + 1) * 10})),
    );
    setActiveSecIdx((prev) => Math.max(0, prev >= idx ? prev - 1 : prev));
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
    <div className="space-y-5">
      {/* Studio Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-900/[0.08] pb-4 dark:border-white/[0.08]">
        <div className="min-w-0">
          <div className="flex items-center gap-2 font-mono text-[11px] text-slate-500 tabular-nums dark:text-[#8E8883]">
            {referenceCode && (
              <span className="font-medium text-[#C74602] dark:text-[#F09A5A]">{referenceCode}</span>
            )}
            {referenceCode && <span aria-hidden="true">·</span>}
            <span>Version {currentVersion}.0</span>
            {organizationName && (
              <>
                <span aria-hidden="true">·</span>
                <span className="truncate font-sans text-slate-600 dark:text-[#A5A09B]">
                  {organizationName}
                </span>
              </>
            )}
          </div>
          <h2 className="mt-0.5 font-display text-xl font-bold text-slate-950 dark:text-[#F5F3F1]">
            Proposal Studio
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-[10px] border border-slate-900/[0.10] bg-white p-0.5 dark:border-white/[0.10] dark:bg-[#141418]">
            {(
              [
                {id: 'split', label: 'Split', icon: <Columns2 className="h-3.5 w-3.5" />},
                {id: 'edit', label: 'Editor', icon: <FileText className="h-3.5 w-3.5" />},
                {id: 'preview', label: 'Preview', icon: <Eye className="h-3.5 w-3.5" />},
                {
                  id: 'history',
                  label: `History (${versions.length})`,
                  icon: <History className="h-3.5 w-3.5" />,
                },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setMode(item.id)}
                className={`inline-flex h-8 items-center gap-1.5 rounded-[8px] px-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  mode === item.id
                    ? 'bg-[#E25303] text-white'
                    : 'text-slate-600 hover:text-slate-950 dark:text-[#A5A09B] dark:hover:text-white'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            ))}
          </div>
          <button type="button" onClick={onCancel} className={mpBtnSecondary}>
            Close
          </button>
          <button
            type="button"
            disabled={saving || !title.trim()}
            onClick={() => void handleSave()}
            className={mpBtnPrimary}
          >
            <Save className="h-4 w-4" aria-hidden="true" />
            <span>{saving ? 'Saving…' : `Save v${currentVersion + 1}.0`}</span>
          </button>
        </div>
      </div>

      {/* Full Document Preview */}
      {mode === 'preview' && (
        <ProposalDocumentView
          title={title}
          subtitle={subtitle}
          version={currentVersion}
          status={status}
          referenceCode={referenceCode}
          organizationName={organizationName}
          sections={sections}
          mapleFirstTerms={terms}
        />
      )}

      {/* Immutable Version History */}
      {mode === 'history' && (
        <div className={`${mpSurface} divide-y divide-slate-900/[0.07] dark:divide-white/[0.07]`}>
          {versions.length === 0 ? (
            <p className="p-8 text-center text-sm text-slate-500 dark:text-[#8E8883]">
              No version history recorded yet.
            </p>
          ) : (
            versions.map((ver) => (
              <div
                key={ver.id}
                className="flex flex-wrap items-start justify-between gap-4 p-5 sm:p-6"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="font-mono text-sm font-bold text-slate-950 tabular-nums dark:text-[#F5F3F1]">
                      Version {ver.versionNumber}.0
                    </span>
                    <span className="text-xs text-slate-500 tabular-nums dark:text-[#8E8883]">
                      by {ver.authorName} · {formatShortDate(ver.createdAtIso)}
                    </span>
                    <span className="font-mono text-[11px] text-slate-400 tabular-nums dark:text-[#6E6864]">
                      {ver.sections.length} sections
                    </span>
                  </div>
                  <div className="mt-1 text-sm font-medium text-slate-900 dark:text-[#E5E0DB]">
                    {ver.title}
                  </div>
                  {ver.changeSummary && (
                    <p className="mt-1 text-xs text-slate-600 dark:text-[#A5A09B]">
                      {ver.changeSummary}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setTitle(ver.title);
                    setSections(ver.sections);
                    setTerms({...DEFAULT_MAPLE_FIRST_TERMS, ...ver.mapleFirstTerms});
                    setChangeSummary(`Restored draft from v${ver.versionNumber}`);
                    setMode('split');
                  }}
                  className={mpBtnSecondary}
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Restore as Draft</span>
                </button>
              </div>
            ))
          )}
        </div>
      )}

      {/* Split / Edit Studio */}
      {(mode === 'split' || mode === 'edit') && (
        <div className="space-y-5">
          {/* Document Header Strip */}
          <div className={`${mpSurface} grid gap-4 p-5 sm:grid-cols-3`}>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-[#C8C2BC]">
                Proposal Title
              </label>
              <input value={title} onChange={(e) => setTitle(e.target.value)} className={mpInputClass} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-[#C8C2BC]">
                Subtitle
              </label>
              <input
                value={subtitle}
                onChange={(e) => setSubtitle(e.target.value)}
                className={mpInputClass}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-[#C8C2BC]">
                Revision Summary
              </label>
              <input
                value={changeSummary}
                onChange={(e) => setChangeSummary(e.target.value)}
                placeholder="Note for version history"
                className={mpInputClass}
              />
            </div>
          </div>

          <div
            className={`grid gap-5 lg:items-start ${
              mode === 'split'
                ? 'lg:grid-cols-[260px_minmax(0,1fr)] xl:grid-cols-[250px_minmax(0,1fr)_minmax(0,1.02fr)]'
                : 'lg:grid-cols-[280px_minmax(0,1fr)]'
            }`}
          >
            {/* Left Rail: Outline & Reusable Clause Library */}
            <aside className={`${mpSurface} overflow-hidden`}>
              <div className="flex items-center justify-between border-b border-slate-900/[0.08] bg-[#FAF8F5] px-4 py-3 dark:border-white/[0.08] dark:bg-[#101013]">
                <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500 dark:text-[#8E8883]">
                  Sections ({sections.length})
                </span>
                <button
                  type="button"
                  onClick={() => insertBlock()}
                  className="inline-flex h-7 items-center gap-1 rounded-[7px] bg-[#E25303] px-2.5 text-[11px] font-semibold text-white hover:bg-[#C74602]"
                >
                  <Plus className="h-3 w-3" aria-hidden="true" />
                  <span>Add</span>
                </button>
              </div>

              <ul className="max-h-[380px] divide-y divide-slate-900/[0.06] overflow-y-auto dark:divide-white/[0.06]">
                {sections.map((sec, idx) => {
                  const selected = idx === safeIdx;
                  const isOffer = sec.category === 'maple_offers';
                  const isExpect = sec.category === 'maple_expects';
                  return (
                    <li key={sec.id}>
                      <button
                        type="button"
                        onClick={() => setActiveSecIdx(idx)}
                        className={`flex w-full items-start justify-between gap-2 px-4 py-2.5 text-left transition-colors ${
                          selected
                            ? 'bg-[#E25303]/[0.07] dark:bg-[#C65A24]/[0.14]'
                            : 'hover:bg-slate-900/[0.025] dark:hover:bg-white/[0.03]'
                        } ${sec.enabled ? '' : 'opacity-50'}`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-[10px] text-slate-400 tabular-nums dark:text-[#6E6864]">
                              {String(idx + 1).padStart(2, '0')}
                            </span>
                            <span
                              className={`truncate text-xs font-semibold ${
                                selected
                                  ? 'text-[#B83E00] dark:text-[#F5A870]'
                                  : 'text-slate-900 dark:text-[#E5E0DB]'
                              }`}
                            >
                              {sec.title}
                            </span>
                          </div>
                          <div
                            className={`mt-0.5 pl-5 font-mono text-[10px] ${
                              isOffer
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : isExpect
                                  ? 'text-[#C74602] dark:text-[#F09A5A]'
                                  : 'text-slate-400 dark:text-[#6E6864]'
                            }`}
                          >
                            {SECTION_CATEGORIES.find((c) => c.value === sec.category)?.label ??
                              sec.category}
                          </div>
                        </div>
                        {!sec.enabled && (
                          <EyeOff className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>

              <div className="border-t border-slate-900/[0.08] bg-[#FAF8F5] p-3.5 dark:border-white/[0.08] dark:bg-[#101013]">
                <div className="mb-2 font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-400 dark:text-[#6E6864]">
                  Reusable Clause Blocks
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {REUSABLE_CLAUSE_BLOCKS.map((blk) => (
                    <button
                      key={blk.label}
                      type="button"
                      onClick={() => insertBlock(blk)}
                      className="rounded-[7px] border border-slate-900/[0.10] bg-white px-2 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:border-[#E25303]/40 hover:text-[#B83E00] dark:border-white/[0.10] dark:bg-[#18181C] dark:text-[#C8C2BC] dark:hover:border-[#E47735]/40 dark:hover:text-[#F5A870]"
                    >
                      + {blk.label}
                    </button>
                  ))}
                </div>
              </div>
            </aside>

            {/* Center: Focused Section Editor + Governance */}
            <div className="space-y-5">
              {activeSec ? (
                <section className={`${mpSurface} p-5 sm:p-6`}>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-900/[0.08] pb-3.5 dark:border-white/[0.08]">
                    <span className="font-mono text-xs text-slate-500 tabular-nums dark:text-[#8E8883]">
                      Section {String(safeIdx + 1).padStart(2, '0')} · {activeSec.key}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => updateSection(safeIdx, {enabled: !activeSec.enabled})}
                        className="inline-flex h-8 items-center gap-1 rounded-[8px] px-2.5 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-[#A5A09B] dark:hover:bg-white/[0.06]"
                      >
                        {activeSec.enabled ? (
                          <Eye className="h-3.5 w-3.5" />
                        ) : (
                          <EyeOff className="h-3.5 w-3.5" />
                        )}
                        <span>{activeSec.enabled ? 'Visible' : 'Hidden'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => moveSection(safeIdx, -1)}
                        disabled={safeIdx === 0}
                        aria-label="Move section up"
                        className="rounded-[8px] p-1.5 text-slate-500 hover:bg-slate-100 disabled:opacity-30 dark:hover:bg-white/[0.06]"
                      >
                        <ArrowUp className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveSection(safeIdx, 1)}
                        disabled={safeIdx === sections.length - 1}
                        aria-label="Move section down"
                        className="rounded-[8px] p-1.5 text-slate-500 hover:bg-slate-100 disabled:opacity-30 dark:hover:bg-white/[0.06]"
                      >
                        <ArrowDown className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeSection(safeIdx)}
                        aria-label="Delete section"
                        className="rounded-[8px] p-1.5 text-red-600 hover:bg-red-500/10 dark:text-red-400"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  <div className="mt-4 space-y-4">
                    <div className="grid gap-3 sm:grid-cols-[1.4fr_1fr]">
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-[#C8C2BC]">
                          Section Title
                        </label>
                        <input
                          value={activeSec.title}
                          onChange={(e) => updateSection(safeIdx, {title: e.target.value})}
                          className={mpInputClass}
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-[#C8C2BC]">
                          Category
                        </label>
                        <select
                          value={activeSec.category}
                          onChange={(e) =>
                            updateSection(safeIdx, {
                              category: e.target.value as PartnershipProposalSection['category'],
                            })
                          }
                          className={mpSelectClass}
                        >
                          {SECTION_CATEGORIES.map((cat) => (
                            <option key={cat.value} value={cat.value}>
                              {cat.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {(activeSec.category === 'maple_offers' ||
                      activeSec.category === 'maple_expects') && (
                      <div
                        className={`rounded-[10px] border px-3.5 py-2.5 text-xs ${
                          activeSec.category === 'maple_offers'
                            ? 'border-emerald-600/20 bg-emerald-500/[0.04] text-emerald-800 dark:border-emerald-400/20 dark:bg-emerald-500/[0.08] dark:text-emerald-200'
                            : 'border-[#E25303]/20 bg-[#E25303]/[0.04] text-[#9E3500] dark:border-[#E47735]/25 dark:bg-[#C65A24]/[0.10] dark:text-[#F5A870]'
                        }`}
                      >
                        {activeSec.category === 'maple_offers'
                          ? 'Rendered as Maple Commitments in the partner dossier. Use "• " at the start of lines for structured items.'
                          : 'Rendered as Partner Expectations in the partner dossier. Use "• " at the start of lines for structured items.'}
                      </div>
                    )}

                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-[#C8C2BC]">
                        Section Content
                      </label>
                      <textarea
                        rows={10}
                        value={activeSec.body}
                        onChange={(e) => updateSection(safeIdx, {body: e.target.value})}
                        className={`${mpInputClass} leading-[1.68]`}
                      />
                    </div>
                  </div>
                </section>
              ) : (
                <div className={`${mpSurface} p-10 text-center text-sm text-slate-500`}>
                  Add a section or insert a clause block from the left rail.
                </div>
              )}

              {/* Maple-First Governance Terms */}
              <section className={`${mpSurface} p-5`}>
                <div className="flex items-center gap-2">
                  <ShieldCheck
                    className="h-4 w-4 text-[#E25303] dark:text-[#E47735]"
                    aria-hidden="true"
                  />
                  <h3 className="font-display text-sm font-bold text-slate-950 dark:text-[#F5F3F1]">
                    Maple-First Governance Terms
                  </h3>
                </div>
                <div className="mt-3 flex flex-wrap gap-5 text-xs text-slate-700 dark:text-[#D5CFC9]">
                  <label className="flex cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={terms.exclusivityEnabled}
                      onChange={(e) =>
                        setTerms((t) => ({...t, exclusivityEnabled: e.target.checked}))
                      }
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
                    <span>Require written brand authorization</span>
                  </label>
                </div>
                <div className="mt-3">
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-[#A5A09B]">
                    Additional Governance Notes / Restrictions
                  </label>
                  <textarea
                    rows={2}
                    value={terms.customRestrictions}
                    onChange={(e) => setTerms((t) => ({...t, customRestrictions: e.target.value}))}
                    className={mpInputClass}
                  />
                </div>
              </section>
            </div>

            {/* Right Live Preview Pane (Split Mode on xl+) */}
            {mode === 'split' && (
              <div className="hidden xl:sticky xl:top-20 xl:block xl:max-h-[calc(100vh-6rem)] xl:overflow-y-auto">
                <ProposalDocumentView
                  title={title}
                  subtitle={subtitle}
                  version={currentVersion}
                  status={status}
                  referenceCode={referenceCode}
                  organizationName={organizationName}
                  sections={sections}
                  mapleFirstTerms={terms}
                  showToc={false}
                  compact
                />
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
