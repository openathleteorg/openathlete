/**
 * Creates or updates the "Pricing v3" dashboard in PostHog: the funnel from
 * a lock or a mention to a payment, by source and by option, what each
 * source brings in, the mentions in context and the Coach trials.
 * Idempotent: the dashboard and its insights are found again by name.
 *
 *   POSTHOG_PROJECT_ID=... POSTHOG_PERSONAL_API_KEY=phx_... \
 *     node scripts/posthog/setup-pricing-dashboard.ts          # what it would do
 *   ... node scripts/posthog/setup-pricing-dashboard.ts --apply
 *
 * POSTHOG_HOST defaults to the EU cloud. The key needs the dashboard and
 * insight scopes (read and write). Node 22.18 or later runs the TypeScript
 * as is.
 *
 * Reading the funnels: events sent by the browser (locks, paywall, button)
 * exist only for users who accepted analytics, while the server sends
 * subscription_started for everyone. A funnel that starts in the browser
 * therefore counts consenting users only; compare its last step with the
 * "payments" trend, which counts all of them.
 */

const DASHBOARD = {
  name: "Pricing v3",
  description:
    "Du cadenas ou de la relance au paiement : tunnel par source et par option, revenu par source, relances, essais Coach. Les étapes navigateur ne comptent que les utilisateurs qui ont accepté la mesure d'audience ; les paiements viennent du serveur et les comptent tous.",
  tags: ["pricing"],
};

type Json = Record<string, unknown>;

const event = (name: string, extra: Json = {}): Json => ({
  kind: "EventsNode",
  event: name,
  name,
  ...extra,
});

/** A funnel breaks down by one property */
const byEventProperty = (property: string): Json => ({
  breakdown_type: "event",
  breakdown: property,
});

/** A trend takes a list of them */
const byEventProperties = (...properties: string[]): Json => ({
  breakdowns: properties.map((property) => ({ type: "event", property })),
});

function funnel(steps: string[], extra: Json = {}): Json {
  return {
    kind: "InsightVizNode",
    source: {
      kind: "FunnelsQuery",
      series: steps.map((step) => event(step)),
      dateRange: { date_from: "-30d" },
      funnelsFilter: {
        funnelOrderType: "ordered",
        funnelVizType: "steps",
        funnelWindowInterval: 14,
        funnelWindowIntervalUnit: "day",
      },
      ...extra,
    },
  };
}

function trend(series: Json[], extra: Json = {}): Json {
  return {
    kind: "InsightVizNode",
    source: {
      kind: "TrendsQuery",
      series,
      interval: "week",
      dateRange: { date_from: "-90d" },
      trendsFilter: { display: "ActionsBar" },
      ...extra,
    },
  };
}

interface InsightSpec {
  name: string;
  description: string;
  query: Json;
}

const OFFER_STEPS = [
  "supporter_cta_clicked",
  "checkout_started",
  "subscription_started",
];

const INSIGHTS: InsightSpec[] = [
  {
    name: "Pricing v3 · Tunnel cadenas → payé",
    description:
      "Cadenas vu, paywall ouvert, bouton cliqué, page de paiement, payé. Utilisateurs ayant accepté la mesure d'audience.",
    query: funnel([
      "supporter_gate_viewed",
      "paywall_viewed",
      ...OFFER_STEPS,
    ]),
  },
  {
    name: "Pricing v3 · Tunnel de l'offre, par source",
    description:
      "Du clic sur le bouton au paiement, selon l'endroit où l'offre était affichée.",
    query: funnel(OFFER_STEPS, { breakdownFilter: byEventProperty("source") }),
  },
  {
    name: "Pricing v3 · Tunnel de l'offre, par option",
    description:
      "Du clic sur le bouton au paiement, selon l'option choisie : annuel, mensuel ou une fois.",
    query: funnel(OFFER_STEPS, { breakdownFilter: byEventProperty("option") }),
  },
  {
    name: "Pricing v3 · Tunnel de l'offre, par fonction verrouillée",
    description:
      "Du clic sur le bouton au paiement, selon la fonction dont le paywall a mené à l'offre.",
    query: funnel(OFFER_STEPS, {
      breakdownFilter: byEventProperty("feature"),
    }),
  },
  {
    name: "Pricing v3 · Clics sur le bouton, avec ou sans CGV acceptées",
    description:
      "Un clic sans les conditions acceptées affiche le rappel au lieu d'ouvrir le paiement : la friction de la case.",
    query: trend([event("supporter_cta_clicked", { math: "total" })], {
      breakdownFilter: byEventProperties("terms_accepted"),
    }),
  },
  {
    name: "Pricing v3 · Paiements par semaine, par source",
    description:
      "Abonnements et paiements démarrés (serveur, tous les utilisateurs), selon la source passée au paiement.",
    query: trend([event("subscription_started", { math: "total" })], {
      breakdownFilter: byEventProperties("source"),
    }),
  },
  {
    name: "Pricing v3 · Montant démarré par source (centimes)",
    description:
      "Somme des prix des abonnements démarrés, en centimes TTC : un annuel compte pour son prix annuel.",
    query: trend(
      [
        event("subscription_started", {
          math: "sum",
          math_property: "amount_cents",
        }),
      ],
      { breakdownFilter: byEventProperties("source") },
    ),
  },
  {
    name: "Pricing v3 · Paiements par semaine, par offre et intervalle",
    description: "Ce qui se vend : offre, puis mensuel, annuel ou une fois.",
    query: trend([event("subscription_started", { math: "total" })], {
      breakdownFilter: byEventProperties("offer", "interval"),
    }),
  },
  {
    name: "Pricing v3 · Relances : de la vue au clic, par source",
    description:
      "Mentions de Supporter en contexte (course, record, bilan, IA, lettre) : vues puis cliquées.",
    query: funnel(["supporter_nudge_viewed", "supporter_nudge_clicked"], {
      breakdownFilter: byEventProperty("source"),
    }),
  },
  {
    name: "Pricing v3 · Relances vues par semaine, par source",
    description: "Le volume de chaque moment de demande.",
    query: trend([event("supporter_nudge_viewed", { math: "total" })], {
      breakdownFilter: byEventProperties("source"),
    }),
  },
  {
    name: "Pricing v3 · Essais Coach",
    description: "Essais de 30 jours démarrés, convertis et expirés.",
    query: trend([
      event("coach_trial_started", { math: "total" }),
      event("coach_trial_converted", { math: "total" }),
      event("coach_trial_expired", { math: "total" }),
    ]),
  },
  {
    name: "Pricing v3 · Départs par semaine",
    description:
      "Résiliations programmées, abonnements terminés (dont les « une fois » expirés) et remboursements.",
    query: trend([
      event("subscription_cancel_scheduled", { math: "total" }),
      event("subscription_canceled", { math: "total" }),
      event("subscription_refunded", { math: "total" }),
    ]),
  },
];

const apply = process.argv.includes("--apply");
const host = (process.env.POSTHOG_HOST || "https://eu.posthog.com").replace(
  /\/$/,
  "",
);
const projectId = process.env.POSTHOG_PROJECT_ID;
const apiKey = process.env.POSTHOG_PERSONAL_API_KEY;
if (!projectId || !apiKey) {
  console.error("Set POSTHOG_PROJECT_ID and POSTHOG_PERSONAL_API_KEY");
  process.exit(1);
}

const done: string[] = [];
const say = (line: string) => {
  done.push(line);
  console.log(`${apply ? "" : "[dry run] "}${line}`);
};

async function api<T>(method: string, path: string, body?: Json): Promise<T> {
  const response = await fetch(`${host}/api/projects/${projectId}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) {
    throw new Error(
      `${method} ${path}: ${response.status} ${(await response.text()).slice(0, 400)}`,
    );
  }
  return (await response.json()) as T;
}

interface Dashboard {
  id: number;
  name: string;
  description: string;
  deleted?: boolean;
  tiles?: { insight: SavedInsight | null }[];
}

interface SavedInsight {
  id: number;
  name: string | null;
  description: string | null;
  query: Json | null;
  deleted?: boolean;
}

/** Same JSON, whatever the order of the keys */
function sameJson(a: unknown, b: unknown): boolean {
  const sorted = (value: unknown): unknown =>
    Array.isArray(value)
      ? value.map(sorted)
      : value && typeof value === "object"
        ? Object.fromEntries(
            Object.entries(value as Json)
              .sort(([x], [y]) => x.localeCompare(y))
              .map(([key, item]) => [key, sorted(item)]),
          )
        : value;
  return JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));
}

console.log(`PostHog project ${projectId} on ${host}`);

const found = await api<{ results: Dashboard[] }>(
  "GET",
  `/dashboards/?search=${encodeURIComponent(DASHBOARD.name)}&limit=100`,
);
let dashboard =
  found.results.find(
    (item) => item.name === DASHBOARD.name && !item.deleted,
  ) ?? null;

if (!dashboard) {
  say(`create dashboard "${DASHBOARD.name}"`);
  if (apply) {
    dashboard = await api<Dashboard>("POST", "/dashboards/", { ...DASHBOARD });
  }
} else if (dashboard.description !== DASHBOARD.description) {
  say(`update the description of dashboard ${dashboard.id}`);
  if (apply) {
    await api("PATCH", `/dashboards/${dashboard.id}/`, {
      description: DASHBOARD.description,
    });
  }
} else {
  console.log(`dashboard "${DASHBOARD.name}" is up to date (${dashboard.id})`);
}

// The dashboard's own insights, to update them in place
const existing = new Map<string, SavedInsight>();
if (dashboard) {
  const full = await api<Dashboard>("GET", `/dashboards/${dashboard.id}/`);
  for (const tile of full.tiles ?? []) {
    if (tile.insight?.name && !tile.insight.deleted) {
      existing.set(tile.insight.name, tile.insight);
    }
  }
}

for (const spec of INSIGHTS) {
  const current = existing.get(spec.name);
  if (!current) {
    say(`create insight "${spec.name}"`);
    if (apply && dashboard) {
      await api("POST", "/insights/", {
        name: spec.name,
        description: spec.description,
        query: spec.query,
        dashboards: [dashboard.id],
      });
    }
    continue;
  }
  // PostHog fills in defaults when it saves a query: compare what we set
  const source = (current.query?.source ?? {}) as Json;
  const wanted = spec.query.source as Json;
  const unchanged =
    current.description === spec.description &&
    Object.entries(wanted).every(([key, value]) =>
      sameJson(source[key], value),
    );
  if (unchanged) {
    console.log(`insight "${spec.name}" is up to date (${current.id})`);
    continue;
  }
  say(`update insight "${spec.name}" (${current.id})`);
  if (apply) {
    await api("PATCH", `/insights/${current.id}/`, {
      description: spec.description,
      query: spec.query,
    });
  }
}

const wantedNames = new Set(INSIGHTS.map((spec) => spec.name));
for (const [name, insight] of existing) {
  if (!wantedNames.has(name)) {
    console.log(
      `insight "${name}" (${insight.id}) is on the dashboard but not in this script: left as is`,
    );
  }
}

console.log(
  done.length === 0
    ? "Nothing to do."
    : apply
      ? `Done: ${done.length} change(s).${dashboard ? ` ${host}/project/${projectId}/dashboard/${dashboard.id}` : ""}`
      : `${done.length} change(s) to make: run again with --apply.`,
);
