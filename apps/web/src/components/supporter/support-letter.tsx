import { useCurrentSubscription } from '@/api/subscription';
import { useGetMeQuery, useUpdateAccountMutation } from '@/api/user';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { getPath } from '@/routes/paths';
import { AnalyticsEvent } from '@/utils/analytics-events';
import { purchaseChannel } from '@/utils/capacitor';
import { websiteUrl } from '@/utils/supporter';
import { usePostHog } from 'posthog-js/react';
import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

import {
  BillingInterval,
  COACH_TRIAL_DAYS,
  FREE_PLAN_MAX_ATHLETES,
  Offer,
  PROJECT_LINKS,
  SupportCampaignDto,
  tierPrices,
} from '@openathlete/shared';

import { useYearReviewContext } from '../year-review/year-review-context';

/** Where the offer was reached from (PostHog, and the payment's source) */
export const SUPPORT_LETTER_SOURCE = 'support_letter';

/** Who signs the letter: the one who writes "I" in it */
const SIGNATURE = 'Tristan';

/**
 * The portrait next to the signature, a path under /public (192 px, shown
 * at 48: sharp on dense screens). Null shows the initial instead.
 */
const PORTRAIT: string | null = '/images/tristan.jpg';

/** Lets the page settle before the letter comes up */
const DELAY_MS = 1200;

type Letter = NonNullable<SupportCampaignDto['letter']> & {
  coveragePercent: number | null;
};

/** A price of the offers table, as the app's language writes euros */
function euros(interval: BillingInterval): string {
  const cents = tierPrices(Offer.SUPPORTER, interval)[0] ?? 0;
  return new Intl.NumberFormat(getLocale(), {
    style: 'currency',
    currency: 'EUR',
    minimumFractionDigits: cents % 100 ? 2 : 0,
  }).format(cents / 100);
}

/**
 * The letter of the support campaign: once a year, in full screen, a
 * personal word from whoever builds the app and one ask, then the Coach
 * offer (web only) and where to follow the project. The server decides
 * who is owed it (the letter is out, an account old enough, no Supporter
 * rights, not seen yet); showing it is recorded at once, so it never comes
 * twice. Builds that sell nothing never show it, and it waits for another
 * visit when the year review is being announced. The email of the campaign
 * carries the same text (support-letter.template.ts in the API).
 */
export function SupportLetter() {
  const { data: subscription } = useCurrentSubscription();
  const { data: me } = useGetMeQuery();
  const { mutate: updateAccount } = useUpdateAccountMutation();
  const { announcement } = useYearReviewContext();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const posthog = usePostHog();
  const [letter, setLetter] = useState<Letter | null>(null);
  const [open, setOpen] = useState(false);

  const campaign = subscription?.supportCampaign ?? null;
  const onboarding = pathname.startsWith(getPath(['dashboard', 'onboarding']));
  // One announcement a visit: the year review goes first, the letter waits
  const yielded = useRef(false);
  if (announcement === 'showing') yielded.current = true;
  const due =
    Boolean(campaign?.letter) &&
    purchaseChannel() !== null &&
    !onboarding &&
    announcement === 'none' &&
    letter === null;

  useEffect(() => {
    if (!due || !campaign?.letter) return;
    const owed = campaign.letter;
    const { coveragePercent } = campaign;
    const timer = window.setTimeout(() => {
      if (yielded.current) return;
      // Kept here: once recorded as seen, the server stops sending it
      setLetter({ ...owed, coveragePercent });
      setOpen(true);
      updateAccount({ supportLetterSeen: true });
      posthog?.capture(AnalyticsEvent.supporter_nudge_viewed, {
        source: SUPPORT_LETTER_SOURCE,
      });
    }, DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [due, campaign, updateAccount, posthog]);

  if (!letter) return null;

  const channel = purchaseChannel();
  const year = [
    ...(letter.activities > 0
      ? [
          m.support_letter_synced({
            count: letter.activities.toLocaleString(getLocale()),
          }),
        ]
      : []),
    m.support_letter_funded(),
    ...(letter.coveragePercent !== null
      ? [m.support_letter_coverage({ pct: letter.coveragePercent })]
      : []),
  ].join(' ');
  // The App Store names its own prices, on the offer the button leads to
  const price =
    channel !== 'stripe'
      ? null
      : subscription?.oncePaymentAvailable
        ? m.support_letter_price_year_or_once({
            year: euros(BillingInterval.YEAR),
            once: euros(BillingInterval.ONCE),
          })
        : m.support_letter_price_year({ year: euros(BillingInterval.YEAR) });

  const support = () => {
    posthog?.capture(AnalyticsEvent.supporter_nudge_clicked, {
      source: SUPPORT_LETTER_SOURCE,
    });
    setOpen(false);
    navigate(
      `${getPath(['dashboard', 'settings'])}?tab=subscription&source=${SUPPORT_LETTER_SOURCE}`,
    );
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {/* The whole screen on every device: a letter, not a notice */}
      <DialogContent
        mobileFullscreen
        data-support-letter
        className="top-0 left-0 block h-dvh w-screen max-w-none translate-x-0 translate-y-0 gap-0 rounded-none border-0 p-0 sm:max-w-none"
        style={{ maxHeight: 'none' }}
      >
        <div className="mx-auto flex min-h-full w-full max-w-xl flex-col px-6 sm:justify-center sm:px-8">
          <div className="pt-[calc(3.5rem+var(--safe-top,0px))] pb-6 sm:pt-12">
            <DialogTitle className="text-2xl leading-tight font-semibold tracking-tight text-balance md:text-3xl md:leading-tight">
              {m.support_letter_title()}
            </DialogTitle>
            <DialogDescription
              asChild
              className="mt-6 space-y-4 text-base leading-relaxed text-pretty text-foreground"
            >
              <div>
                {me?.firstName && (
                  <p>{m.support_letter_greeting({ name: me.firstName })}</p>
                )}
                <p>{m.support_letter_intro()}</p>
                <p>{year}</p>
                <p>{m.support_letter_news()}</p>
                <p>
                  {m.support_letter_ask({ nextYear: letter.nextYear })}
                  {price && ` ${price}`}
                </p>
              </div>
            </DialogDescription>
            <div className="mt-6 flex items-center gap-3">
              {PORTRAIT ? (
                <img
                  src={PORTRAIT}
                  alt=""
                  className="size-12 rounded-full object-cover"
                />
              ) : (
                <span
                  aria-hidden
                  className="flex size-12 items-center justify-center rounded-full bg-muted text-lg font-semibold"
                >
                  {SIGNATURE[0]}
                </span>
              )}
              <p className="text-base leading-snug">
                {m.support_letter_thanks()}
                <br />
                <span className="font-semibold">{SIGNATURE}</span>
              </p>
            </div>
            <div className="mt-6 space-y-4 text-base leading-relaxed text-pretty">
              {/* The mobile apps name no Coach plan */}
              {channel === 'stripe' && (
                <p>
                  {m.support_letter_coach({
                    free: FREE_PLAN_MAX_ATHLETES,
                    days: COACH_TRIAL_DAYS,
                  })}{' '}
                  <a
                    href={websiteUrl('/coaches')}
                    target="_blank"
                    rel="noreferrer"
                    className="underline"
                  >
                    {m.support_letter_coach_link()}
                  </a>
                </p>
              )}
              <p>
                {m.support_letter_follow()}{' '}
                <a
                  href={PROJECT_LINKS.youtube}
                  target="_blank"
                  rel="noreferrer"
                  className="underline"
                >
                  YouTube
                </a>{' '}
                {m.support_letter_and()}{' '}
                <a
                  href={PROJECT_LINKS.instagram}
                  target="_blank"
                  rel="noreferrer"
                  className="underline"
                >
                  Instagram
                </a>
                .
              </p>
            </div>
          </div>
          {/* Always within reach, however long the letter in a language.
              On a phone it also covers the sheet's own bottom padding, or
              the text would show under it */}
          <div className="sticky -bottom-[calc(1rem+var(--safe-bottom,0px))] mt-auto bg-background pt-3 pb-[calc(1rem+var(--safe-bottom,0px))] sm:static sm:mt-2 sm:pb-12">
            <button
              type="button"
              className="inline-flex min-h-12 w-full items-center justify-center rounded-full bg-primary px-5 py-3 text-center leading-snug font-semibold text-balance text-primary-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              onClick={support}
            >
              {m.support_letter_cta({ nextYear: letter.nextYear })}
            </button>
            <button
              type="button"
              className="mt-1 min-h-11 w-full rounded-full text-sm text-muted-foreground hover:text-foreground"
              onClick={() => setOpen(false)}
            >
              {m.support_letter_decline()}
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
