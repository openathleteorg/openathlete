# OpenAthlete

Open-source (AGPL-3.0) training platform for endurance athletes and coaches: planning, device sync (Strava, Garmin, Polar, Suunto, Coros), training load, AI coaching.

Two deployments, both first-class:

- **Hosted**: API, worker, web app, website and docs on Coolify (OVH) behind Cloudflare. `.github/workflows/hosted-frontends.yml` builds the API, web app, website and docs images on GitHub and deploys them as Coolify "Docker Image" apps, which swap containers without downtime. PostgreSQL and Redis stay in `docker-compose.coolify.yml`.
- **Self-hosted**: `docker-compose.yml` or the GHCR images. Anything that only makes sense for the hosted instance (analytics, error monitoring, billing, AI keys) must be off unless its environment variable is set. Self-hosted instances must never send data to our services; an E2E test enforces it.

## Repository map

| Path | What | Notes |
| --- | --- | --- |
| `apps/api` | NestJS 11 API and worker | Prisma, BullMQ jobs, Mastra 1 AI agents. See `apps/api/CLAUDE.md` |
| `apps/web` | React 19 + Vite app | React Query, Paraglide i18n, Capacitor iOS/Android. See `apps/web/CLAUDE.md` |
| `apps/website` | Next.js marketing site | Landing pages, blog, legal notices |
| `apps/docs` | Fumadocs (Next.js) | **Standalone**: own `pnpm-lock.yaml`, not in the workspace |
| `libs/shared` | Code shared by API and web | Zod schemas and DTOs, enums, env schema, utils. Consumers use its build |
| `libs/database` | Prisma schema and migrations | Schema split by domain in `prisma/schema/*.prisma` |
| `e2e` | Playwright tests | Run against the production Docker images |
| `scripts/` | Repo tooling | `verify.sh`, translation checks |

## Commands

```bash
# First setup
nvm use && pnpm install
docker compose -f docker-compose.dev.yml up -d  # PostgreSQL (pgvector) and Redis
for f in apps/api apps/web libs/database; do cp $f/.env.example $f/.env; done
pnpm database run db:generate && pnpm shared build && pnpm database run db:deploy

pnpm dev                                     # API on :3000, web on :5173

# Checks, same as CI
scripts/verify.sh                            # lint, types, unit tests, translations
scripts/verify.sh --build                    # + production builds, AI agent tests
scripts/verify.sh --integration              # + PostgreSQL integration tests (Docker)
scripts/verify.sh --e2e                      # + Playwright on the Docker images
scripts/verify.sh --all

# Targeted
pnpm api test src/modules/auth               # Jest unit tests (*.spec.ts)
pnpm web test                                # Vitest (*.test.ts)
pnpm shared build                            # after any change in libs/shared
pnpm database exec prisma migrate dev --create-only --name <change>   # new migration
```

## Definition of done

Run `scripts/verify.sh` for every change, then add the targeted checks:

| Change touches | Also run |
| --- | --- |
| Prisma schema or anything that deletes data | `scripts/verify.sh --integration` |
| AI agents, prompts, structured outputs | `scripts/verify.sh --build` (runs `test:agents`) |
| Dockerfiles, nginx, env vars, auth, routing, a user flow | `scripts/verify.sh --e2e` |
| `apps/docs` | `cd apps/docs && pnpm install --frozen-lockfile && pnpm types:check && pnpm build` |
| Native projects, Capacitor plugins, `apps/web/fastlane` | `cd apps/web && bundle exec fastlane android check && bundle exec fastlane ios check` |

Behaviour changes come with tests at the lowest level that can catch the regression:
- unit tests for logic;
- integration tests for SQL and transactions;
- E2E tests for flows and deployment wiring.

## Conventions

- **Types**: no `any`. Request and response shapes are Zod schemas in `libs/shared`, with their inferred types used on both sides.
- **Environment variables**: declare each new one in four places:
  - the Zod schema in `libs/shared/src/types/config/environments/api.environment.ts` (empty values count as unset);
  - `apps/api/.env.example`;
  - the compose files, if self-hosters need it;
  - the self-hosting docs table.
- **Optional integrations** (Stripe, Resend, Firebase, PostHog): create clients lazily. When the integration is unconfigured, degrade cleanly: feature off, or HTTP 503 on its endpoints. Never crash at boot.
- **AI**: users bring their own keys and models; instance keys are a fallback that depends on the user's plan. All model calls go through `modules/ai` (see `apps/api/CLAUDE.md`).
- **Slow or bulk work** (provider history, AI calls, processing) runs in BullMQ jobs, never in an HTTP request.
- **Translations**: every user-facing string is a Paraglide message in `en`, `fr`, `it`, `es`, `pt-BR`, `de`, `pl`, `nl`, `ja`, `zh-Hant` and `zh-Hans`. `pnpm check:locale-parity` must pass.
- **Privacy and security**:
  - never log full emails (`maskEmail`);
  - auth endpoints use the `RATE_LIMITS` presets;
  - webhooks verify their signature and skip throttling;
  - deleting data goes through `AccountDeletionService` (see `apps/api/CLAUDE.md`).
- **Dates**: store at UTC midnight, bucket under the athlete's local day (`activityDayStart`, `core/helpers/training-load.ts`) — an evening ride counts for the day the rider lived it; `TrainingLoadBackfillService` re-buckets the entries written under the old UTC-day convention once at startup. Tests run in several timezones.
- **Comments**: explain why, not what. Match the density of the surrounding code.

## Supporter perks and early access

`FEATURES` (`libs/shared/src/types/features.ts`) lists what depends on the user's rights: permanent perks (`supporter`, `coachTools`) and Supporter early access. `featureAccess()` decides, the API sends its answer in `CurrentSubscriptionDto.features`, the app reads it with `useFeature`.

- Every new user-facing feature of some size goes into `FEATURES` with `earlyAccess: { since: <day it reaches the hosted instance> }`, and is wrapped with `useFeature` / `<FeatureGate>` in the web app and `@RequireFeature` in the API. Set `since` on the day of the deploy, not of the merge. After 30 days it is everyone's; a test asks to remove the field 60 days later.
- Never gated: bug fixes, data reliability, device sync and imports, export, calendar and planning basics, sending workouts to watches, activity analysis, training load, security, accessibility, translations, the MCP tools and anything the transparency page lists as free forever.
- Without Stripe, every feature is available, with no lock, chip or Supporter mention. An E2E test checks it on the Docker images.
- A lock stops creating or changing, never what already runs: scheduled messages still go out, saved thresholds and columns stay.
- The server withholds locked data (a `teaser` instead) unless the rule says `serverEnforced: false`.
- `coachTools` and following more than five athletes individually are what the Coach plans sell (Coach: 15 athletes, Coach Pro: no limit), on the web only. Supporter is the athlete's plan and gives neither. Rights are the most generous of what is paid, of a running Coach trial and of what an earlier subscription keeps (`legacy_coaching`, founders): `effectiveEntitlements()`. Never lower a right of a running subscription.
- The demo athlete is where a coach tries what the Coach plans sell: on it alone, the coach tools are open to every coach (`origin: 'DEMO'` in `canAsCoach`, `useCoachFeatureFor` in the app), and its AI digest is a text written in advance, never a model call.
- The coach space sells the Coach plans: an AI action or a locked tool leads there, and the Supporter campaign banner stays out of it, as out of an account's first 14 days (`showsSupportCampaignBanner`).
- A club gives its coaches its collective sessions; following one of its athletes individually (calendar, data, planning for a group) is a `coach_athlete` link the coach makes by choice, and every link counts in the coach's own limit, Club plan included (`followClubAthlete`). Without Stripe, a club still links its staff to every athlete.
- A first Coach plan asks for the card and charges nothing for 30 days, once per account (`coachPlanChargedFrom`); the trials without a card that started before run to their end. An athlete who answers a coach at their limit is neither refused nor linked: the answer waits (`CoachInvitation.awaitingCapacity`), the coach is told, and the link is made once there is room.
- A limit refuses the next addition only: athletes linked during a trial stay after it, and a club over its member limits (30 athletes and 3 staff when free, `club_subscription` for the Club plan) keeps everyone and keeps running.
- The Club plan is the club's, never its owner's: paid once a year through its own checkout (`ClubPlanService`), saved in `club_subscription`, with a Stripe customer of its own (`metadata.clubId`) and its session and subscription marked `kind: club_plan`. It follows the club to a new owner, and its billing stops before the club is deleted.
- The mobile apps sell Supporter only: they hide the locks of coach tools and name no Coach or Club plan (`purchaseChannel() !== 'stripe'`).
- The Android app sells Supporter through Google Play Billing, as the iOS app does through the App Store: it never mentions a web price, a link to the web, or an offer it does not sell. While an instance cannot check Google Play purchases (`playStoreEnabled` is false), it sells nothing: it then hides locked entries and early access from non-Supporters, without mentioning Supporter.

## Git

- Conventional commits: `type(scope): summary` (`feat`, `fix`, `refactor`, `docs`, `test`, `chore`, `build`, `ci`). The body explains the why and the user-visible effect.
- Small, focused commits, each passing CI on its own.
- Never commit secrets or `.env` files, nor `DISCORD_FEEDBACK.md`: it is a local export of community feedback, excluded through `.git/info/exclude`.
- Releases: push a `vX.Y.Z` tag. `.github/workflows/release.yml` publishes multi-arch images to GHCR, uploads the mobile apps to TestFlight and Google Play testing, and creates the GitHub release. See `apps/web/docs/mobile-releases.md`.

## Skills

Project workflows live in `.claude/skills/`:

- `verify`: pick and run the right checks for a change.
- `e2e`: run, debug and extend the Playwright suite.
- `api-endpoint`: add an endpoint end to end, from the shared schema to the web hook.
- `prisma-migration`: change the database schema safely.
- `i18n`: add or change user-facing text in all locales.
- `review-pr`: review and land an external contribution.
- `triage-feedback`: collect GitHub and Discord feedback into priorities and draft replies.
- `release`: cut and verify a release.

## Gotchas

- `libs/shared` is consumed from `dist/`: rebuild it (`pnpm shared build`) before type-checking API or web.
- Jest cannot load Mastra's ESM providers. Agent tests use `node:test` against the build (`pnpm api build && pnpm api test:agents`).
- Paraglide output (`apps/web/src/paraglide`) is generated: recompile after editing `apps/web/messages/*.json`.
- Login is limited to 10 requests per minute per IP. Tests set `X-Forwarded-For`, which the API trusts only from private networks.
- The hosted API, web app, website and docs (`hosted-frontends.yml`) deploy only when the paths listed for them in `scripts/deploy-paths-changed.sh` changed. An app that starts depending on another folder needs it added there, or its deployments will skip that change.
- `apps/docs` must be installed with pnpm 9.15.9 (the root `packageManager` field); pnpm 10 rewrites its lockfile.
