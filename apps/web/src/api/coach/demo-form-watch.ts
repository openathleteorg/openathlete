export interface DemoFormWatch {
  /** Whether to ask the dashboard again */
  pending: boolean;
  forms: string;
  polls: number;
}

export const DEMO_FORM_SETTLED: DemoFormWatch = {
  pending: false,
  forms: '',
  polls: 0,
};

/** One minute at one answer every three seconds */
const MAX_POLLS = 20;

/**
 * A demo athlete's load is computed by background jobs, one activity at a
 * time, just after it is added: its form is empty, then partial, then right.
 * The dashboard is asked again from the empty form until two answers agree.
 */
export function nextDemoFormWatch(
  previous: DemoFormWatch,
  athletes: { demo?: boolean; form: unknown }[],
): DemoFormWatch {
  const demo = athletes.filter((row) => row.demo);
  const forms = JSON.stringify(demo.map((row) => row.form));
  const moving =
    demo.some((row) => row.form === null) ||
    (previous.pending && forms !== previous.forms);
  const polls = moving ? previous.polls + 1 : 0;
  return { pending: moving && polls <= MAX_POLLS, forms, polls };
}
