/**
 * Creates or updates environment variables of the hosted instance through
 * the Coolify API, then redeploys. The hosted API and worker are one
 * Coolify application (docker-compose.coolify.yml); COOLIFY_APP_UUIDS may
 * still list several, comma-separated.
 *
 *   COOLIFY_URL=https://coolify.example.org COOLIFY_TOKEN=... \
 *   COOLIFY_APP_UUIDS=<uuid> \
 *     node scripts/coolify/set-env.ts SUPPORT_CAMPAIGN_START=2026-12-01 SUPPORT_CAMPAIGN_END=2026-12-31
 *   ... node scripts/coolify/set-env.ts SUPPORT_CAMPAIGN_START=2026-12-01 --apply
 *
 * A name without "=value" takes its value from this process's own
 * environment, so a secret stays out of the shell history:
 *
 *   AI_HOSTED_BUDGET_SHARE_COACH=... node scripts/coolify/set-env.ts AI_HOSTED_BUDGET_SHARE_COACH --apply
 *
 * Without --apply it only says what it would do. Values are never printed.
 * Idempotent: a variable that already has the value is left alone, and
 * nothing is redeployed when nothing changed (--no-deploy: never redeploy;
 * --deploy: redeploy anyway). Only production variables are touched, never
 * the preview ones. A variable must also be passed to the containers by
 * docker-compose.coolify.yml to reach the API and the worker.
 *
 * Endpoints (Coolify 4, https://coolify.io/docs/api): GET, POST and PATCH
 * /api/v1/applications/{uuid}/envs, POST /api/v1/deploy?uuid=. Node 22.18 or
 * later runs the TypeScript as is.
 */

const args = process.argv.slice(2);
const apply = args.includes("--apply");
const neverDeploy = args.includes("--no-deploy");
const alwaysDeploy = args.includes("--deploy");

const base = (process.env.COOLIFY_URL ?? "").replace(/\/$/, "");
const token = process.env.COOLIFY_TOKEN;
const apps = (process.env.COOLIFY_APP_UUIDS ?? "")
  .split(",")
  .map((uuid) => uuid.trim())
  .filter(Boolean);
if (!base || !token || apps.length === 0) {
  console.error("Set COOLIFY_URL, COOLIFY_TOKEN and COOLIFY_APP_UUIDS");
  process.exit(1);
}

const wanted = new Map<string, string>();
for (const arg of args.filter((item) => !item.startsWith("--"))) {
  const at = arg.indexOf("=");
  const key = at === -1 ? arg : arg.slice(0, at);
  const value = at === -1 ? process.env[key] : arg.slice(at + 1);
  if (!/^[A-Z][A-Z0-9_]*$/.test(key)) {
    console.error(`Not a variable name: ${key}`);
    process.exit(1);
  }
  if (value === undefined) {
    console.error(`${key} has no value: pass ${key}=value, or export it`);
    process.exit(1);
  }
  wanted.set(key, value);
}
if (wanted.size === 0 && !alwaysDeploy) {
  console.error("Nothing to set: pass NAME=value (see the top of this file)");
  process.exit(1);
}

interface EnvironmentVariable {
  uuid: string;
  key: string;
  /** One of the two holds the plain value, depending on the version */
  value: string | null;
  real_value?: string | null;
  is_preview: boolean;
}

async function api<T>(method: string, path: string, body?: unknown) {
  const response = await fetch(`${base}/api/v1${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) {
    // The answer may echo a value: its status is enough
    throw new Error(`${method} ${path}: HTTP ${response.status}`);
  }
  return (await response.json()) as T;
}

const done: string[] = [];
const say = (line: string) => {
  done.push(line);
  console.log(`${apply ? "" : "[dry run] "}${line}`);
};

console.log(`Coolify at ${base}, ${apps.length} application(s)`);
const changed: string[] = [];
for (const app of apps) {
  const current = (
    await api<EnvironmentVariable[]>("GET", `/applications/${app}/envs`)
  ).filter((item) => !item.is_preview);
  let touched = false;
  for (const [key, value] of wanted) {
    const existing = current.find((item) => item.key === key);
    if (existing && [existing.value, existing.real_value].includes(value)) {
      console.log(`${app}: ${key} is up to date`);
      continue;
    }
    say(`${app}: ${existing ? "update" : "create"} ${key}`);
    touched = true;
    if (!apply) continue;
    await api(existing ? "PATCH" : "POST", `/applications/${app}/envs`, {
      key,
      value,
      is_preview: false,
    });
  }
  if (touched) changed.push(app);
}

const toDeploy = neverDeploy ? [] : alwaysDeploy ? apps : changed;
if (toDeploy.length > 0) {
  say(`redeploy ${toDeploy.join(", ")}`);
  if (apply) {
    const { deployments } = await api<{
      deployments: { resource_uuid: string; deployment_uuid: string }[];
    }>("POST", `/deploy?uuid=${toDeploy.join(",")}`);
    for (const deployment of deployments) {
      console.log(
        `deployment ${deployment.deployment_uuid} queued for ${deployment.resource_uuid}`,
      );
    }
  }
} else if (changed.length > 0) {
  console.log("Not redeployed (--no-deploy): the next deployment applies it.");
}

console.log(
  done.length === 0
    ? "Nothing to do."
    : apply
      ? `Done: ${done.length} change(s).`
      : `${done.length} change(s) to make: run again with --apply.`,
);
