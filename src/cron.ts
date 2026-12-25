import { formatDateTime, locale, t } from './i18n';

/** Clock time such as "6:00 a.m." in the current language. */
function clock(hour: number, minute: number): string {
  return new Date(2026, 0, 1, hour, minute).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' });
}

const isNumber = (s: string) => /^\d+$/.test(s);

/**
 * Turns a schedule written in "cron" form into plain words, for the common cases.
 * For example "0 6 * * *" becomes "Every day at 6:00 a.m."
 * The export does not say which time zone the schedule uses, so the words say so.
 */
export function scheduleInWords(cron: string | undefined, runOnceAt?: string): string {
  if (runOnceAt) return t('Once, on {when}', { when: formatDateTime(runOnceAt) || runOnceAt });
  if (!cron) return t('No schedule. It runs only when started by hand.');
  const parts = cron.trim().split(/\s+/);
  if (parts.length !== 5) return t('On a custom schedule ({cron})', { cron });
  const [min, hour, dayOfMonth, month, dayOfWeek] = parts;
  const everyN = (field: string) => /^\*\/(\d+)$/.exec(field)?.[1];

  if (everyN(min) && hour === '*' && dayOfMonth === '*' && month === '*' && dayOfWeek === '*') return t('Every {n} minutes', { n: everyN(min)! });
  if (isNumber(min) && hour === '*' && dayOfMonth === '*' && month === '*' && dayOfWeek === '*') return t('Every hour');
  if (isNumber(min) && everyN(hour) && dayOfMonth === '*' && month === '*' && dayOfWeek === '*') return t('Every {n} hours', { n: everyN(hour)! });
  if (!isNumber(min) || !isNumber(hour) || month !== '*') return t('On a custom schedule ({cron})', { cron });

  const at = clock(Number(hour), Number(min));
  if (dayOfMonth === '*' && dayOfWeek === '*') return t('Every day at {time}', { time: at });
  if (dayOfMonth === '*' && dayOfWeek === '1-5') return t('Every weekday at {time}', { time: at });
  if (dayOfMonth === '*' && /^[0-7](,[0-7])*$/.test(dayOfWeek)) {
    // Day 0 and day 7 are both Sunday. January 4, 2026 was a Sunday.
    const names = dayOfWeek.split(',').map((d) => new Date(2026, 0, 4 + (Number(d) % 7)).toLocaleDateString(locale(), { weekday: 'long' }));
    return t('Every {days} at {time}', { days: names.join(', '), time: at });
  }
  if (isNumber(dayOfMonth) && dayOfWeek === '*') return t('On day {day} of every month at {time}', { day: dayOfMonth, time: at });
  return t('On a custom schedule ({cron})', { cron });
}
