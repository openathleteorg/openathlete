import { useUnits } from '@/hooks/use-units';
import { m } from '@/paraglide/messages';

import { speedToPace } from '@openathlete/shared';

import { formatCompactDuration } from '../calendar/utils/week-summary';
import { formatPace } from '../training-zone-editor/zone-profiles';
import type { SessionPreset } from './session-preset';

/** What the form was filled with, and where in the session it comes from */
export function SessionSummary({ preset }: { preset: SessionPreset }) {
  const units = useUnits();
  const { length, ascent, trailSport, words } = preset;

  const lengthText = () => {
    if (!length) return m.route_plan_session_none();
    const value = Math.round(units.distanceValue(length.metres) * 10) / 10;
    const distance = `${value} ${units.distanceUnit}`;
    if (length.from !== 'duration')
      return length.from === 'goal'
        ? m.route_plan_session_goal({ distance })
        : m.route_plan_session_workout({ distance });
    const values = {
      distance,
      duration: formatCompactDuration(length.duration),
      pace: `${formatPace(speedToPace(length.speed) * units.paceFactor)} ${units.perDistanceLabel}`,
    };
    return length.usual
      ? m.route_plan_session_usual(values)
      : m.route_plan_session_default(values);
  };

  const ascentText = () => {
    if (!ascent) return null;
    const { min, max } = ascent;
    const [from, to] = [min, max].map((metres) =>
      metres === undefined ? undefined : units.elevation(metres),
    );
    const figures =
      from === undefined
        ? `≤ ${to}`
        : to === undefined
          ? `≥ ${from}`
          : `${from}–${to}`;
    const range = `${figures} ${units.elevationLabel}`;
    return ascent.from === 'goal'
      ? m.route_plan_session_ascent({ range })
      : m.route_plan_session_ascent_text({ range });
  };

  const lines = [
    lengthText(),
    ascentText(),
    trailSport && m.route_plan_session_trail(),
    words.length > 0 && m.route_plan_session_words({ words: words.join(', ') }),
  ].filter((line) => typeof line === 'string');

  return (
    <section
      className="space-y-2 rounded-lg border bg-muted/50 p-3 text-sm"
      data-session-summary
    >
      <h3 className="font-medium">{m.route_plan_session_title()}</h3>
      <ul className="list-disc space-y-1 pl-4">
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <p className="text-muted-foreground">{m.route_plan_session_change()}</p>
    </section>
  );
}
