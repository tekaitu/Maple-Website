export const UNINSTALL_FEEDBACK_DETAILS_MAX_LENGTH = 1500;

export const UNINSTALL_FEEDBACK_REASONS = [
  {code: 'performance_issues', label: 'Performance issues'},
  {code: 'bugs_or_crashes', label: 'Bugs or crashes'},
  {code: 'installation_or_update_problems', label: 'Installation or update problems'},
  {code: 'ui_design_problems', label: 'UI/design problems'},
  {code: 'missing_features', label: 'Missing features'},
  {code: 'social_features_not_working', label: 'Social features not working as expected'},
  {code: 'compatibility_problems', label: 'Compatibility problems'},
  {code: 'found_another_client', label: 'I found another client'},
  {code: 'other', label: 'Other'},
] as const;

export type UninstallFeedbackReasonCode = (typeof UNINSTALL_FEEDBACK_REASONS)[number]['code'];

export type UninstallFeedbackSource = 'web' | 'uninstaller' | 'launcher';

export const UNINSTALL_REASON_CODE_SET = new Set<string>(
  UNINSTALL_FEEDBACK_REASONS.map((r) => r.code),
);

export const UNINSTALL_REASON_LABEL_MAP: Record<UninstallFeedbackReasonCode, string> =
  Object.fromEntries(UNINSTALL_FEEDBACK_REASONS.map((r) => [r.code, r.label])) as Record<
    UninstallFeedbackReasonCode,
    string
  >;
