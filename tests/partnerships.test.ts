import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_MAPLE_FIRST_TERMS,
  DEFAULT_ORG_TYPES,
  SEED_FORM_TEMPLATES,
  SEED_PROPOSAL_TEMPLATES,
  canActivatePartnership,
  canUserAccessPermission,
  interpolateProposalText,
  isFieldVisibleForContext,
  isSafeHttpUrl,
  isSectionVisibleForContext,
  selectDefaultFormTemplateId,
  selectDefaultProposalTemplateId,
  validateDynamicFormSubmission,
  type PartnershipFormField,
  type PartnershipProposalSection,
} from '../shared/partnerships.ts';

test('Classification engine covers all 12 organization categories with Maple-first defaults', () => {
  assert.equal(DEFAULT_ORG_TYPES.length, 12);
  assert.equal(DEFAULT_MAPLE_FIRST_TERMS.exclusivityEnabled, false);
  assert.equal(DEFAULT_MAPLE_FIRST_TERMS.brandAuthorizationRequired, true);
  assert.equal(DEFAULT_MAPLE_FIRST_TERMS.mapleRetainsFinalApproval, true);
  assert.equal(DEFAULT_MAPLE_FIRST_TERMS.partnerCannotModifyMapleBrand, true);
});

test('Template matching adapts distinctly to server, client, community, creator, project, and business types', () => {
  assert.equal(selectDefaultFormTemplateId('minecraft_server'), 'tpl_form_mc_server');
  assert.equal(selectDefaultFormTemplateId('minecraft_client'), 'tpl_form_mc_client');
  assert.equal(selectDefaultFormTemplateId('gaming_community'), 'tpl_form_community');
  assert.equal(selectDefaultFormTemplateId('content_creator'), 'tpl_form_creator');
  assert.equal(selectDefaultFormTemplateId('small_project'), 'tpl_form_project');
  assert.equal(selectDefaultFormTemplateId('large_company'), 'tpl_form_business');
  assert.equal(selectDefaultFormTemplateId('technology_organization'), 'tpl_form_business');

  assert.equal(selectDefaultProposalTemplateId('minecraft_server'), 'tpl_prop_mc_server');
  assert.equal(selectDefaultProposalTemplateId('minecraft_client'), 'tpl_prop_mc_client');
  assert.equal(selectDefaultProposalTemplateId('gaming_community'), 'tpl_prop_community_creator');
  assert.equal(selectDefaultProposalTemplateId('large_company'), 'tpl_prop_business_enterprise');
});

test('Conditional field and proposal section visibility adapts by size, org type, and prior answers', () => {
  const conditionalField: PartnershipFormField = {
    id: 'f1',
    key: 'security_contact',
    label: 'Security Contact',
    type: 'text',
    required: true,
    sortOrder: 10,
    condition: {orgSizes: ['large', 'enterprise'], fieldKey: 'needs_sso', equals: 'yes'},
  };

  assert.equal(
    isFieldVisibleForContext(conditionalField, {
      orgTypeSlug: 'minecraft_server',
      orgSize: 'small',
      answers: {needs_sso: 'yes'},
    }),
    false,
  );
  assert.equal(
    isFieldVisibleForContext(conditionalField, {
      orgTypeSlug: 'minecraft_server',
      orgSize: 'large',
      answers: {needs_sso: 'no'},
    }),
    false,
  );
  assert.equal(
    isFieldVisibleForContext(conditionalField, {
      orgTypeSlug: 'minecraft_server',
      orgSize: 'enterprise',
      answers: {needs_sso: 'yes'},
    }),
    true,
  );

  const enterpriseSection: PartnershipProposalSection = {
    id: 's1',
    key: 'commercial',
    title: 'Commercial Addendum',
    category: 'commercial',
    body: 'Enterprise only.',
    enabled: true,
    sortOrder: 20,
    orgSizes: ['large', 'enterprise'],
  };
  assert.equal(isSectionVisibleForContext(enterpriseSection, {orgTypeSlug: 'small_business', orgSize: 'small'}), false);
  assert.equal(isSectionVisibleForContext(enterpriseSection, {orgTypeSlug: 'large_company', orgSize: 'enterprise'}), true);
  assert.equal(isSectionVisibleForContext({...enterpriseSection, enabled: false}, {orgTypeSlug: 'large_company', orgSize: 'enterprise'}), false);
});

test('Dynamic form validation enforces required visible fields, safe URLs, and skips hidden fields', () => {
  const fields: PartnershipFormField[] = [
    {id: '1', key: 'org_name', label: 'Org Name', type: 'text', required: true, sortOrder: 10},
    {id: '2', key: 'site', label: 'Website', type: 'url', required: true, sortOrder: 20},
    {id: '3', key: 'confirm', label: 'Accuracy', type: 'confirmation', required: true, sortOrder: 30},
    {
      id: '4',
      key: 'enterprise_only',
      label: 'Enterprise Code',
      type: 'text',
      required: true,
      condition: {orgSizes: ['enterprise']},
      sortOrder: 40,
    },
  ];

  // Bad URL and missing confirmation should fail.
  const bad = validateDynamicFormSubmission(
    fields,
    {org_name: 'Horizon', site: 'javascript:alert(1)', confirm: false},
    {orgTypeSlug: 'minecraft_server', orgSize: 'small'},
  );
  assert.equal(bad.ok, false);
  if (!bad.ok) {
    assert.ok(bad.errors.site);
    assert.ok(bad.errors.confirm);
    assert.equal(bad.errors.enterprise_only, undefined);
  }

  // Valid small submission skips enterprise_only required field.
  const good = validateDynamicFormSubmission(
    fields,
    {org_name: 'Horizon', site: 'https://horizon.example', confirm: true},
    {orgTypeSlug: 'minecraft_server', orgSize: 'small'},
  );
  assert.equal(good.ok, true);
  if (good.ok) {
    assert.equal(good.cleaned.org_name, 'Horizon');
    assert.equal(good.cleaned.enterprise_only, undefined);
  }

  // Draft mode permits partial input.
  const draft = validateDynamicFormSubmission(
    fields,
    {org_name: 'Partial'},
    {orgTypeSlug: 'minecraft_server', orgSize: 'small'},
    {requireAll: false},
  );
  assert.equal(draft.ok, true);
});

test('URL safety check rejects javascript:, data:, and malformed URLs', () => {
  assert.equal(isSafeHttpUrl('https://mapleclient.net'), true);
  assert.equal(isSafeHttpUrl('http://example.com/path'), true);
  assert.equal(isSafeHttpUrl('javascript:alert(1)'), false);
  assert.equal(isSafeHttpUrl('data:text/html,<script>alert(1)</script>'), false);
  assert.equal(isSafeHttpUrl('not-a-url'), false);
});

test('Proposal interpolation replaces dynamic placeholders safely', () => {
  const out = interpolateProposalText(
    'Prepared for {{organizationName}} ({{orgSize}} {{orgType}}, Ref {{referenceCode}}).',
    {
      organizationName: 'Acme Studio',
      orgSizeLabel: 'Large',
      orgTypeName: 'Technology Organization',
      referenceCode: 'MPL-PRT-ABCD-1234',
    },
  );
  assert.equal(out, 'Prepared for Acme Studio (Large Technology Organization, Ref MPL-PRT-ABCD-1234).');
});

test('Lifecycle activation gate strictly forbids activation without partner acceptance, Maple approval, and completed agreement', () => {
  assert.equal(
    canActivatePartnership({
      proposalAcceptedByPartner: true,
      mapleApproved: false,
      agreementCompleted: false,
      invitationStatus: 'pending_approval',
    }).allowed,
    false,
  );
  assert.equal(
    canActivatePartnership({
      proposalAcceptedByPartner: true,
      mapleApproved: true,
      agreementCompleted: false,
      invitationStatus: 'accepted',
    }).allowed,
    false,
  );
  assert.equal(
    canActivatePartnership({
      proposalAcceptedByPartner: true,
      mapleApproved: true,
      agreementCompleted: true,
      invitationStatus: 'revoked',
    }).allowed,
    false,
  );
  assert.equal(
    canActivatePartnership({
      proposalAcceptedByPartner: true,
      mapleApproved: true,
      agreementCompleted: true,
      invitationStatus: 'accepted',
    }).allowed,
    true,
  );
});

test('RBAC helper and seeded templates integrity check', () => {
  assert.ok(SEED_FORM_TEMPLATES.length >= 6);
  assert.ok(SEED_PROPOSAL_TEMPLATES.length >= 4);
  const limited = new Set(['partnerships.view', 'partnerships.invitations.create']);
  assert.equal(canUserAccessPermission(limited, 'partnerships.view'), true);
  assert.equal(canUserAccessPermission(limited, 'partnerships.approve'), false);
});
