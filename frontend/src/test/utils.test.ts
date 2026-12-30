import { describe, expect, it } from 'vitest';
import {
  buildPublicShareUrl,
  formatCountdown,
  formatPercent,
  formatRelativeTime,
  formatVoteCount,
  toLocalDateTimeInput,
} from '../utils/format';
import { validatePollFormClient } from '../utils/validation';

describe('format utilities', () => {
  it('formats singular and plural vote counts', () => {
    expect(formatVoteCount(0)).toBe('0 votes');
    expect(formatVoteCount(1)).toBe('1 vote');
    expect(formatVoteCount(1250)).toBe('1,250 votes');
  });

  it('computes safe rounded percentages', () => {
    expect(formatPercent(0, 0)).toBe(0);
    expect(formatPercent(1, 3)).toBe(33);
    expect(formatPercent(2, 3)).toBe(67);
    expect(formatPercent(5, 5)).toBe(100);
  });

  it('formats relative times across ranges', () => {
    expect(formatRelativeTime(undefined)).toBe('');
    expect(formatRelativeTime('invalid')).toBe('');
    expect(formatRelativeTime(new Date(Date.now() - 2_000).toISOString())).toBe('just now');
    expect(formatRelativeTime(new Date(Date.now() - 30_000).toISOString())).toBe('30s ago');
    expect(formatRelativeTime(new Date(Date.now() - 5 * 60_000).toISOString())).toBe('5m ago');
    expect(formatRelativeTime(new Date(Date.now() - 3 * 3600_000).toISOString())).toBe('3h ago');
  });

  it('formats closing countdowns cleanly', () => {
    expect(formatCountdown(undefined)).toBeNull();
    expect(formatCountdown('invalid')).toBeNull();
    expect(formatCountdown(new Date(Date.now() - 5_000).toISOString())).toBe('Closing now');
    expect(formatCountdown(new Date(Date.now() + 20_000).toISOString())).toBe('Closes in < 1m');
    expect(formatCountdown(new Date(Date.now() + 15 * 60_000 + 2_000).toISOString())).toBe('Closes in 15m');
    expect(formatCountdown(new Date(Date.now() + 2 * 3600_000 + 30 * 60_000 + 2_000).toISOString())).toBe('Closes in 2h 30m');
    expect(formatCountdown(new Date(Date.now() + 3 * 86400_000 + 4 * 3600_000 + 2_000).toISOString())).toBe('Closes in 3d 4h');
  });

  it('builds encoded public share URL and local datetime input value', () => {
    expect(buildPublicShareUrl('507f1f77bcf86cd799439011')).toContain('/polls/507f1f77bcf86cd799439011');
    expect(toLocalDateTimeInput('not-a-date')).toBe('');
    expect(toLocalDateTimeInput('2030-05-10T14:30:00.000Z')).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
  });
});

describe('validatePollFormClient', () => {
  it('accepts valid poll input', () => {
    const future = toLocalDateTimeInput(new Date(Date.now() + 3600_000).toISOString());
    const errors = validatePollFormClient({
      question: 'Best runtime for real-time APIs?',
      description: 'Vote once.',
      options: ['Go', 'Rust', 'Node'],
      expiresAtLocal: future,
    });
    expect(errors).toEqual({});
  });

  it('rejects bad question, description, duplicates, blank, and past expiry', () => {
    expect(
      validatePollFormClient({
        question: 'Hi',
        description: 'a'.repeat(601),
        options: ['Go', 'go'],
        expiresAtLocal: '2020-01-01T00:00',
      }),
    ).toMatchObject({
      question: expect.stringMatching(/5 and 200/),
      description: expect.stringMatching(/600/),
      options: expect.stringMatching(/Duplicate/i),
      expires_at: expect.stringMatching(/future/i),
    });
  });

  it('allows past expiry when editing and skips options check when locked', () => {
    const errors = validatePollFormClient({
      question: 'Valid locked poll question?',
      description: '',
      options: [],
      expiresAtLocal: '2020-01-01T00:00',
      skipOptionsCheck: true,
      allowPastExpiresAt: true,
    });
    expect(errors).toEqual({});
  });

  it('rejects empty option and out-of-range option count', () => {
    expect(
      validatePollFormClient({
        question: 'Valid question?',
        description: '',
        options: ['One', '   '],
        expiresAtLocal: '',
      }).options,
    ).toMatch(/empty/i);

    expect(
      validatePollFormClient({
        question: 'Valid question?',
        description: '',
        options: ['Only one'],
        expiresAtLocal: '',
      }).options,
    ).toMatch(/2 and 6/);
  });
});
