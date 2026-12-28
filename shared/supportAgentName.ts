export const SUPPORT_AGENT_DISPLAY_NAME_MIN = 2;
export const SUPPORT_AGENT_DISPLAY_NAME_MAX = 48;

export function stripLeadingAtChars(value: string | null | undefined): string {
  return String(value ?? '').trim().replace(/^@+/, '');
}

/**
 * Validates and normalizes an admin-configured display name for a support agent.
 * Passing null, undefined, or an empty string clears the override so the agent's
 * account handle is used again.
 */
export function normalizeSupportAgentDisplayName(
  raw: unknown,
): {ok: true; displayName: string | null} | {ok: false; error: string} {
  if (raw === null || raw === undefined) {
    return {ok: true, displayName: null};
  }
  if (typeof raw !== 'string') {
    return {ok: false, error: 'Displayed agent name must be a string.'};
  }

  // Reject control characters (including CR/LF/tabs) and angle brackets so names
  // stay single-line plain text across ticket views, signatures, and emails.
  if (/[\u0000-\u001f\u007f<>]/.test(raw)) {
    return {
      ok: false,
      error: 'Displayed agent name cannot contain line breaks, control characters, or angle brackets.',
    };
  }

  const collapsed = raw.trim().replace(/^@+/, '').replace(/\s+/g, ' ').trim();
  if (!collapsed) {
    return {ok: true, displayName: null};
  }

  if (collapsed.length < SUPPORT_AGENT_DISPLAY_NAME_MIN) {
    return {
      ok: false,
      error: `Displayed agent name must be at least ${SUPPORT_AGENT_DISPLAY_NAME_MIN} characters.`,
    };
  }
  if (collapsed.length > SUPPORT_AGENT_DISPLAY_NAME_MAX) {
    return {
      ok: false,
      error: `Displayed agent name must be ${SUPPORT_AGENT_DISPLAY_NAME_MAX} characters or fewer.`,
    };
  }

  return {ok: true, displayName: collapsed};
}

/**
 * Resolves the name displayed for a support agent in tickets, signatures, and emails.
 * Falls back cleanly to the account handle (without leading "@") and then "Maple Support".
 */
export function resolveSupportAgentDisplayName(
  displayName: string | null | undefined,
  handle: string | null | undefined,
): string {
  const custom = stripLeadingAtChars(displayName).replace(/\s+/g, ' ').trim();
  if (custom) return custom;
  const fallbackHandle = stripLeadingAtChars(handle);
  if (fallbackHandle) return fallbackHandle;
  return 'Maple Support';
}
