/** An event of an iCalendar file (.ics), as a calendar app exports a plan */
export interface IcsEvent {
  uid: string | null;
  /** YYYY-MM-DD */
  date: string;
  /** Local HH:mm, for an event with a floating time */
  time: string | null;
  summary: string;
  description: string;
  categories: string;
}

/**
 * Reads the VEVENTs of an iCalendar file (RFC 5545): folded lines, escaped
 * text, all-day and timed starts, as the calendar's own .ics import does
 * (`ics-plan.ts` in the web app): a time with a TZID is the athlete's
 * local time, cancelled events stay out.
 * shortcut: a start in UTC keeps its day and drops its time; convert it
 * with the athlete's time zone if such plans come in
 */
export function parseIcs(text: string): IcsEvent[] {
  const lines = text.replace(/\r?\n[ \t]/g, '').split(/\r?\n/);
  const events: IcsEvent[] = [];
  let fields: Map<string, string> | null = null;
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') {
      fields = new Map();
      continue;
    }
    if (line === 'END:VEVENT' && fields) {
      const start = fields.get('DTSTART');
      const found = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2}))?/.exec(
        start ?? '',
      );
      if (found) {
        const local = found[4] !== undefined && !start!.endsWith('Z');
        const cancelled = /^cancelled$/i.test(fields.get('STATUS') ?? '');
        if (!cancelled)
          events.push({
            uid: fields.get('UID') ?? null,
            date: `${found[1]}-${found[2]}-${found[3]}`,
            time: local ? `${found[4]}:${found[5]}` : null,
            summary: unescape(fields.get('SUMMARY') ?? ''),
            description: unescape(fields.get('DESCRIPTION') ?? ''),
            categories: unescape(fields.get('CATEGORIES') ?? ''),
          });
      }
      fields = null;
      continue;
    }
    if (!fields) continue;
    const colon = line.indexOf(':');
    if (colon < 0) continue;
    const name = line.slice(0, colon).split(';')[0].toUpperCase();
    // Only the first of each property counts, as in calendar apps
    if (!fields.has(name)) fields.set(name, line.slice(colon + 1));
  }
  return events;
}

function unescape(text: string): string {
  return text
    .replace(/\\[nN]/g, '\n')
    .replace(/\\([,;\\])/g, '$1')
    .trim();
}
