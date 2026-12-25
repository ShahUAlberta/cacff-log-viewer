import { fmt, formatDate, locale, plural, t } from '../i18n';
import { fillDays } from '../stats';
import { backend, filters, showBackendError, state } from './app';
import { $, el, svg, table } from './dom';

/** The Summary screen: totals, a chart of messages over time, and tables. */

function dayLabel(day: string, opts: Intl.DateTimeFormatOptions): string {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(locale(), opts);
}

type Bar = { label: string; long: string; count: number };

/** Groups days into weeks or months when there are too many bars to read. */
function bucket(perDay: { day: string; count: number }[]): Bar[] {
  const days = fillDays(perDay);
  if (days.length <= 90) return days.map((d) => ({ label: dayLabel(d.day, { month: 'short', day: 'numeric' }), long: dayLabel(d.day, { dateStyle: 'long' }), count: d.count }));
  const byMonth = days.length > 730;
  const map = new Map<string, Bar>();
  for (const d of days) {
    const [y, m, dd] = d.day.split('-').map(Number);
    const date = new Date(y, m - 1, dd);
    let key: string;
    let label: string;
    let long: string;
    if (byMonth) {
      key = `${y}-${m}`;
      label = date.toLocaleDateString(locale(), { month: 'short', year: 'numeric' });
      long = date.toLocaleDateString(locale(), { month: 'long', year: 'numeric' });
    } else {
      const start = new Date(date);
      start.setDate(date.getDate() - ((date.getDay() + 6) % 7));
      key = start.toDateString();
      label = start.toLocaleDateString(locale(), { month: 'short', day: 'numeric' });
      long = t('Week of {date}', { date: start.toLocaleDateString(locale(), { dateStyle: 'long' }) });
    }
    const cur = map.get(key) ?? { label, long, count: 0 };
    cur.count += d.count;
    map.set(key, cur);
  }
  return [...map.values()];
}

function buildChart(bars: Bar[], unitTitle: string): SVGSVGElement {
  const max = Math.max(1, ...bars.map((b) => b.count));
  const left = 48;
  const gap = 6;
  const barW = Math.max(22, Math.min(60, Math.floor(560 / Math.max(bars.length, 1)) - gap));
  const bottom = 56;
  const top = 16;
  const plotH = 220;
  const width = left + bars.length * (barW + gap) + 24;
  const height = top + plotH + bottom;
  const chart = svg('svg', { class: 'chart', viewBox: `0 0 ${width} ${height}`, width, role: 'img', 'aria-labelledby': 'chart-title chart-desc' });
  chart.append(svg('title', { id: 'chart-title' }, unitTitle));
  const busiest = bars.reduce((a, b) => (b.count > a.count ? b : a), bars[0]);
  chart.append(svg('desc', { id: 'chart-desc' }, t('Bar chart with {n} bars. The busiest was {when} with {count}.', { n: fmt(bars.length), when: busiest?.long ?? '', count: plural(busiest?.count ?? 0, 'message', 'messages') })));
  for (const frac of [0, 0.5, 1]) {
    const y = top + plotH - frac * plotH;
    chart.append(svg('line', { class: frac === 0 ? 'axis' : 'grid', x1: left, x2: width - 8, y1: y, y2: y }));
    chart.append(svg('text', { x: left - 8, y: y + 4, 'text-anchor': 'end' }, fmt(Math.round(max * frac))));
  }
  const every = Math.max(1, Math.ceil(64 / (barW + gap)));
  bars.forEach((b, i) => {
    const h = (b.count / max) * plotH;
    const x = left + i * (barW + gap) + gap / 2;
    const rect = svg('rect', { class: 'bar', x, y: top + plotH - h, width: barW, height: Math.max(h, b.count ? 2 : 0), rx: 3 });
    rect.append(svg('title', {}, `${b.long}: ${plural(b.count, 'message', 'messages')}`));
    chart.append(rect);
    if (i % every === 0) chart.append(svg('text', { x: x + barW / 2, y: top + plotH + 18, 'text-anchor': 'middle' }, b.label));
  });
  return chart;
}

let summarySeq = 0;

export async function renderSummary(): Promise<void> {
  const has = state.index.length > 0;
  $('no-data-summary').hidden = has;
  const out = $('summary-body');
  if (!has) {
    out.replaceChildren();
    return;
  }
  const seq = ++summarySeq;
  let s;
  try {
    s = await backend.stats(filters.from, filters.to);
  } catch (err) {
    showBackendError(err);
    return;
  }
  if (seq !== summarySeq) return;
  const nodes: Node[] = [];
  if (filters.from || filters.to) {
    const range = filters.from && filters.to ? t('from {from} to {to}', { from: formatDate(filters.from + 'T12:00:00'), to: formatDate(filters.to + 'T12:00:00') }) : filters.from ? t('from {from}', { from: formatDate(filters.from + 'T12:00:00') }) : t('up to {to}', { to: formatDate(filters.to + 'T12:00:00') });
    nodes.push(el('p', { class: 'notice warn', text: t('These numbers only count messages {range}, because a date filter is turned on in Conversations.', { range }) }));
  }
  const stat = (value: number, label: string) => el('li', { class: 'stat' }, el('span', { class: 'stat-value', text: fmt(value) }), el('span', { class: 'stat-label', text: label }));
  nodes.push(
    el(
      'ul',
      { class: 'stat-grid', attrs: { 'aria-label': t('Totals') } },
      stat(s.conversations, s.conversations === 1 ? t('Conversation') : t('Conversations')),
      stat(s.userMessages, t('Messages you sent')),
      stat(s.assistantMessages, t('Replies from Claude')),
      stat(s.toolCalls, t('Times Claude used a tool')),
      stat(s.perDay.length, s.perDay.length === 1 ? t('Day with messages') : t('Days with messages')),
    ),
  );
  if (s.emptyReplies) {
    nodes.push(el('p', { class: 'msg-note', text: s.emptyReplies === 1 ? t('1 reply was stopped or empty. It is not counted above.') : t('{n} replies were stopped or empty. They are not counted above.', { n: fmt(s.emptyReplies) }) }));
  }
  if (s.firstDay && s.lastDay) {
    nodes.push(el('p', { text: t('First message: {first}. Last message: {last}.', { first: dayLabel(s.firstDay, { dateStyle: 'long' }), last: dayLabel(s.lastDay, { dateStyle: 'long' }) }) }));
  }

  nodes.push(el('h2', { text: t('Messages over time') }));
  if (s.perDay.length) {
    const days = fillDays(s.perDay).length;
    const unit = days <= 90 ? 'day' : days > 730 ? 'month' : 'week';
    const bars = bucket(s.perDay);
    const intro = unit === 'day' ? t('Each bar shows how many messages were sent in one day.') : unit === 'week' ? t('Each bar shows how many messages were sent in one week.') : t('Each bar shows how many messages were sent in one month.');
    nodes.push(el('p', { text: `${intro} ${t("This counts your messages and Claude's replies.")}` }));
    const title = unit === 'day' ? t('Messages per day') : unit === 'week' ? t('Messages per week') : t('Messages per month');
    nodes.push(el('div', { class: 'chart-wrap', attrs: { tabindex: '0', role: 'group', 'aria-label': title } }, buildChart(bars, title)));
    nodes.push(
      el(
        'details',
        { class: 'table-details' },
        el('summary', { text: t('Show the chart as a table') }),
        table([unit === 'day' ? t('Date') : unit === 'week' ? t('Week') : t('Month'), t('Messages')], bars.filter((b) => b.count > 0).map((b) => [b.long, b.count]), [1]),
      ),
    );
  } else {
    nodes.push(el('p', { class: 'empty', text: t('These conversations have no dates, so there is no chart.') }));
  }

  nodes.push(el('h2', { text: t('Tools Claude used') }));
  if (s.tools.length) {
    nodes.push(el('p', { text: t('Tools are actions Claude took for you, like searching the web or reading a file.') }));
    nodes.push(table([t('Tool'), t('Times used')], s.tools.slice(0, 15).map((x) => [x.name, x.count]), [1]));
    if (s.tools.length > 15) nodes.push(el('p', { class: 'msg-note', text: t('Plus {n}.', { n: plural(s.tools.length - 15, 'other tool', 'other tools') }) }));
  } else {
    nodes.push(el('p', { class: 'empty', text: t('Claude did not use any tools in these conversations.') }));
  }

  if (s.apps.length) {
    nodes.push(el('h2', { text: t('Connected apps Claude used') }));
    nodes.push(el('p', { text: t('These are apps you connected to Claude, such as your email or calendar. What they sent back can include other people\'s information.') }));
    nodes.push(table([t('App'), t('Times used')], s.apps.slice(0, 15).map((x) => [x.name, x.count]), [1]));
  }

  nodes.push(el('h2', { text: t('How much text Claude read and wrote') }));
  if (s.hasTokens) {
    nodes.push(el('p', { text: t('Claude counts text in small pieces called tokens. One token is about four letters of English. These numbers come from Claude Code logs. The Claude website export does not include them.') }));
    nodes.push(
      table(
        [t('What'), t('Tokens')],
        [
          [t('Text Claude read (input)'), s.tokens.input],
          [t('Text Claude wrote (output)'), s.tokens.output],
          [t('Text re-used from memory (cache read)'), s.tokens.cacheRead],
          [t('Text saved to memory (cache write)'), s.tokens.cacheWrite],
          [t('Total'), s.tokens.input + s.tokens.output + s.tokens.cacheRead + s.tokens.cacheWrite],
        ],
        [1],
      ),
    );
  } else {
    nodes.push(el('p', { class: 'empty', text: t('These files do not include token counts. Only Claude Code logs have them.') }));
  }

  if (s.models.length) {
    nodes.push(el('h2', { text: t('Claude versions used') }));
    nodes.push(table([t('Version'), t('Replies')], s.models.map((m) => [m.name, m.count]), [1]));
  }
  out.replaceChildren(...nodes);
}
