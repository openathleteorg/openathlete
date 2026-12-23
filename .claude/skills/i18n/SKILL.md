---
name: i18n
description: Add or change user-facing text in OpenAthlete (web app Paraglide catalogs, API emails and push notifications, website) in every supported language. Use for any new or modified UI string, email or notification.
---

# User-facing text

Web app supported languages: English (`en`), French (`fr`), Italian (`it`), Spanish (`es`), Brazilian Portuguese (`pt-BR`), German (`de`), Polish (`pl`), Dutch (`nl`), Japanese (`ja`), Traditional Chinese (`zh-Hant`) and Simplified Chinese (`zh-Hans`). The marketing website (`apps/website`) supports the same languages except Japanese and Chinese (`pt-br` in its URLs): it does not support `zh-Hant`/`zh-Hans` yet. French users use the informal "tu" in AI-generated text and the formal "vous" in the UI, as the existing catalogs do. Brazilian Portuguese uses "você" and natural imperative forms. German uses the informal "du" everywhere, as German sports apps do; keep short labels short (German runs about 30% longer than English and must not break buttons, tabs or table headers). Polish uses the informal "ty" and Dutch the informal "je/jij" everywhere, like German. Japanese uses the polite です・ます form in sentences and plain noun endings for short labels; keep short labels short. Traditional Chinese (`zh-Hant`) uses neutral written Traditional Chinese natural across Hong Kong, Macau and Taiwan (no spoken Cantonese; use `「」` quotes, `網路`, `上傳`, `發布`, `隱私`, `裝置`). Simplified Chinese (`zh-Hans`) uses natural Mainland China written usage (use `“”` quotes, `账号`, `设置`, `登录`, `骑行`, `传感器`, `伤病`, `设备`). Both use the neutral `你` (not `您`), keep short labels concise for mobile screens, and distinguish the four core training concepts consistently: `活動`/`活动` for a recorded activity, `訓練`/`训练` for general or single/completed sessions (and actions like `規劃訓練`/`规划训练` or `編輯訓練`/`编辑训练`), `課表`/`课程` for structured or planned workouts (e.g. pushed to a watch or viewed offline), and `訓練計劃`/`训练计划` for multi-week or season-long training plans.

## Web app

1. Add the key to all eleven catalogs in `apps/web/messages/{en,fr,it,es,pt-BR,de,pl,nl,ja,zh-Hant,zh-Hans}.json`:
   - use snake_case, prefixed by the feature (`full_import_started`, `calendar_day_events_label`);
   - write parameters as `{name}`;
   - add it next to related keys, not only at the end, to limit merge conflicts.
2. Use it as `m.full_import_started({ provider })`, with `import { m } from '@/paraglide/messages'`.
3. Check:
   ```bash
   pnpm check:locale-parity       # same keys in every catalog
   pnpm web exec paraglide-js compile --project ./project.inlang --outdir ./src/paraglide
   ```
   `pnpm find:untranslated` lists keys still in English in other catalogs. `pnpm find:unused-translations` finds dead keys.
4. Write real translations, not copies of the English. Keep the product terms consistent with the existing catalogs (search them first): training load, CTL/ATL/TSB, the names of sports.

## API emails and push notifications

- Email templates in `apps/api/src/modules/notification/emails/templates/` have a `translations` object with `FR`, `EN`, `IT`, `ES`, `PT_BR`, `DE`, `PL` and `NL`. Subjects are in `libs/shared/src/email/email.ts`.
- Push texts: `apps/api/src/modules/notification/push/translations.ts`.
- The user's language is `user.language` (`UserLanguage` enum). Adding a language means a Prisma enum migration (`prisma-migration` skill).

## Website

`apps/website/messages/{en,fr,es,it,pt-BR,de,pl,nl}.json`, compiled by `pnpm website translate`. `pnpm check:locale-parity` covers these catalogs too.

- Server components (pages, layouts, `generateMetadata`) start with `const locale = initLocale((await params).locale)` from `@/i18n/server`, then call `m.key()`: the locale is held per request, never globally.
- Client components take the locale from context and pass it to each message: `const ml = useMessageLocale(); m.key({}, { locale: ml })` (`@/i18n/client`). Don't wrap the catalog in a proxy: it defeats tree-shaking and ships every message to the browser.
- Blog posts live in `apps/website/src/content/blog/`: English and French are required; Spanish, Italian, Portuguese, German, Polish and Dutch (`ContentEs`, `ContentIt`, `ContentPtBr`, `ContentDe`, `ContentPl`, `ContentNl`) are optional, though every post has them today. A missing translation shows the English body, marked `noindex`, and hreflang lists only the real translations.
- Competitor facts and prices are dated (`src/content/pricing.ts`, `src/content/competitors.ts`): update the date with the figures.

## Verify

`scripts/verify.sh` runs the parity check and compiles the catalogs. The E2E test `renders the dashboard in <locale>` checks each locale renders.
