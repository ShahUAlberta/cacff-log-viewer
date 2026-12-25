import { describe, expect, it } from 'vitest';
import { scheduleInWords } from '../src/cron';

describe('schedules in plain words', () => {
  it('reads the common schedules', () => {
    expect(scheduleInWords('0 6 * * *')).toBe('Every day at 6:00 a.m.');
    expect(scheduleInWords('30 17 * * 1-5')).toBe('Every weekday at 5:30 p.m.');
    expect(scheduleInWords('0 6 * * 1')).toBe('Every Monday at 6:00 a.m.');
    expect(scheduleInWords('0 9 * * 0,6')).toBe('Every Sunday, Saturday at 9:00 a.m.');
    expect(scheduleInWords('15 8 1 * *')).toBe('On day 1 of every month at 8:15 a.m.');
    expect(scheduleInWords('*/15 * * * *')).toBe('Every 15 minutes');
    expect(scheduleInWords('0 */4 * * *')).toBe('Every 4 hours');
    expect(scheduleInWords('5 * * * *')).toBe('Every hour');
  });

  it('does not guess at unusual schedules', () => {
    expect(scheduleInWords('0 6 1-7 * 1')).toBe('On a custom schedule (0 6 1-7 * 1)');
    expect(scheduleInWords('not a schedule')).toBe('On a custom schedule (not a schedule)');
    expect(scheduleInWords(undefined)).toBe('No schedule. It runs only when started by hand.');
  });

  it('describes a task that runs once', () => {
    expect(scheduleInWords(undefined, '2026-12-25T15:00:00Z')).toBe('Once, on December 25, 2026 at 3:00 p.m.');
  });
});
