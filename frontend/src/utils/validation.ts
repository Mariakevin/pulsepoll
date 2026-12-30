export function validatePollFormClient(input: {
  question: string;
  description: string;
  options: string[];
  expiresAtLocal: string;
  skipOptionsCheck?: boolean;
  allowPastExpiresAt?: boolean;
}): Record<string, string> {
  const errors: Record<string, string> = {};
  const q = input.question.trim();
  if (q.length < 5 || q.length > 200) {
    errors.question = 'Question must be between 5 and 200 characters.';
  }

  if (input.description.trim().length > 600) {
    errors.description = 'Description must be 600 characters or fewer.';
  }

  if (!input.skipOptionsCheck) {
    const cleaned = input.options.map((o) => o.trim());
    if (cleaned.length < 2 || cleaned.length > 6) {
      errors.options = 'Provide between 2 and 6 options.';
    } else if (cleaned.some((o) => o.length === 0)) {
      errors.options = 'Options cannot be empty.';
    } else if (cleaned.some((o) => o.length > 100)) {
      errors.options = 'Each option must be 100 characters or fewer.';
    } else {
      const seen = new Set<string>();
      for (const opt of cleaned) {
        const lower = opt.toLowerCase();
        if (seen.has(lower)) {
          errors.options = `Duplicate option "${opt}" is not allowed.`;
          break;
        }
        seen.add(lower);
      }
    }
  }

  if (input.expiresAtLocal) {
    const target = new Date(input.expiresAtLocal);
    if (Number.isNaN(target.getTime())) {
      errors.expires_at = 'Enter a valid closing date and time.';
    } else if (!input.allowPastExpiresAt && target.getTime() <= Date.now() + 30_000) {
      errors.expires_at = 'Closing date must be in the future.';
    }
  }

  return errors;
}
