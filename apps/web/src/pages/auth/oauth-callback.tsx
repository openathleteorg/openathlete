import { ProviderAPI, useSetOAuthTokenMutation } from '@/api/provider';
import { LoadingScreen } from '@/components/loading-screen';
import { Button } from '@/components/ui/button';
import { m } from '@/paraglide/messages';
import { getPath } from '@/routes/paths';
import {
  AnalyticsEvent,
  type OauthConnectSource,
  analyticsErrorCodeFromUnknown,
  consumeOauthConnectSource,
} from '@/utils/analytics-events';
import { isCapacitor } from '@/utils/capacitor';
import { nativeReturnUrl } from '@/utils/native-oauth';
import {
  CONCEPT2_IMPORT_INTENT_KEY,
  ENABLE_DESCRIPTION_AFTER_OAUTH_KEY,
  STATE_PROVIDERS,
  oauthStateKey,
} from '@/utils/oauth';
import { useQueryClient } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
import posthog from 'posthog-js';
import { useEffect, useRef } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';

import {
  ConnectorProvider,
  STRAVA_CONNECTION_LIMIT_ERROR,
} from '@openathlete/shared';

const isStravaConnectionLimit = (error: unknown) =>
  isAxiosError<{ code?: unknown }>(error) &&
  error.response?.data?.code === STRAVA_CONNECTION_LIMIT_ERROR;

/** The user came back from Strava's consent page to turn the analysis on */
function takeDescriptionIntent() {
  try {
    const intent = localStorage.getItem(ENABLE_DESCRIPTION_AFTER_OAUTH_KEY);
    localStorage.removeItem(ENABLE_DESCRIPTION_AFTER_OAUTH_KEY);
    return intent === '1';
  } catch {
    return false;
  }
}

function takeConcept2ImportIntent() {
  const intent = localStorage.getItem(CONCEPT2_IMPORT_INTENT_KEY);
  localStorage.removeItem(CONCEPT2_IMPORT_INTENT_KEY);
  return intent === '1';
}

async function enableActivityDescription(grantedScope: string | null) {
  // Strava lets the user untick write access on its consent page
  if (!grantedScope?.split(/[\s,]+/).includes('activity:write')) {
    toast.warning(m.activity_description_write_refused());
    return;
  }
  try {
    await ProviderAPI.updatePreferences('STRAVA', {
      activityDescriptionEnabled: true,
    });
    toast.success(m.activity_description_enabled());
  } catch {
    toast.error(m.activity_description_update_failed());
  }
}

/** Where the connection was started: the onboarding picks up from there */
function pathAfterConnect(source: OauthConnectSource) {
  return source === 'onboarding'
    ? getPath(['dashboard', 'onboarding'])
    : getPath(['dashboard', 'settings']);
}

/**
 * The in-app browser of the native apps lands here after the consent page:
 * the app, where the user is signed in, finishes the connection.
 */
function ReturnToApp({ url }: { url: string }) {
  useEffect(() => {
    window.location.replace(url);
  }, [url]);

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-4 p-6 text-center">
      <p className="text-muted-foreground">{m.oauth_return_to_app_message()}</p>
      {/* Browsers may block the automatic redirect without a tap */}
      <Button asChild size="lg">
        <a href={url}>{m.oauth_return_to_app_button()}</a>
      </Button>
    </div>
  );
}

export function OAuthCallbackPage() {
  const { provider } = useParams();
  const [searchParams] = useSearchParams();
  const returnUrl = isCapacitor()
    ? null
    : nativeReturnUrl(provider, searchParams.toString());
  if (returnUrl) return <ReturnToApp url={returnUrl} />;
  return <OAuthCallback provider={provider} searchParams={searchParams} />;
}

function OAuthCallback({
  provider,
  searchParams,
}: {
  provider: string | undefined;
  searchParams: URLSearchParams;
}) {
  const nav = useNavigate();
  const hasInitialized = useRef(false);
  const queryClient = useQueryClient();
  const setOAuthTokenMutation = useSetOAuthTokenMutation({
    onSuccess: async (_, { provider: connected, scope }) => {
      const source = consumeOauthConnectSource();
      const finalProvider = (provider || '').toUpperCase();
      posthog.capture(AnalyticsEvent.provider_connect_completed, {
        provider: finalProvider,
        source,
      });
      toast.success(m.connected_successfully());
      if (connected === 'STRAVA' && takeDescriptionIntent()) {
        await enableActivityDescription(scope ?? null);
        await queryClient.invalidateQueries();
      }
      if (connected === 'CONCEPT2' && takeConcept2ImportIntent()) {
        try {
          await ProviderAPI.updatePreferences('CONCEPT2', {
            importActivitiesEnabled: true,
          });
          await ProviderAPI.importAllActivities('CONCEPT2');
          toast.success(m.full_import_started({ provider: 'Concept2' }));
        } catch {
          toast.error(m.full_import_failed({ provider: 'Concept2' }));
        }
      }
      nav(pathAfterConnect(source));
    },
    onError: (error) => {
      takeDescriptionIntent();
      takeConcept2ImportIntent();
      const source = consumeOauthConnectSource();
      const finalProvider = (provider || '').toUpperCase();
      posthog.capture(AnalyticsEvent.provider_connect_failed, {
        provider: finalProvider,
        source,
        error_code: analyticsErrorCodeFromUnknown(error),
      });
      if (isStravaConnectionLimit(error)) {
        toast.error(m.strava_connection_limit(), { duration: 15_000 });
      } else {
        toast.error(error.message);
      }
      nav(pathAfterConnect(source));
    },
  });

  useEffect(() => {
    // Prevent double execution in React Strict Mode
    if (hasInitialized.current) return;
    hasInitialized.current = true;

    const code = searchParams.get('code');
    const finalProvider = (provider || '').toUpperCase();
    const validProviders = [
      'STRAVA',
      'GARMIN',
      'SUUNTO',
      'COROS',
      'POLAR',
      'CONCEPT2',
    ];

    const failInvalid = () => {
      // Cancelled on the provider's page: a later connection starts afresh
      takeDescriptionIntent();
      if (finalProvider === 'CONCEPT2') takeConcept2ImportIntent();
      const source = consumeOauthConnectSource();
      posthog.capture(AnalyticsEvent.provider_connect_failed, {
        provider: finalProvider || 'unknown',
        source,
        error_code: 'invalid_oauth_callback',
      });
      return source;
    };

    const checksState = STATE_PROVIDERS.includes(finalProvider);
    const expectedState = checksState
      ? localStorage.getItem(oauthStateKey(finalProvider))
      : null;
    if (checksState) localStorage.removeItem(oauthStateKey(finalProvider));

    if (
      !(code && provider && validProviders.includes(finalProvider)) ||
      (checksState &&
        (!expectedState || searchParams.get('state') !== expectedState))
    ) {
      const source = failInvalid();
      nav(pathAfterConnect(source));
      toast.error(m.invalid_provider());
      return;
    }

    // For Garmin (PKCE), retrieve codeVerifier from localStorage
    // Using localStorage instead of sessionStorage to persist across OAuth redirects
    const storageKey = `oauth_code_verifier_${finalProvider}`;
    const codeVerifier = localStorage.getItem(storageKey);

    // Garmin requires codeVerifier for PKCE flow
    if (finalProvider === 'GARMIN' && !codeVerifier) {
      console.error('Garmin OAuth: codeVerifier not found in localStorage');
      const source = consumeOauthConnectSource();
      posthog.capture(AnalyticsEvent.provider_connect_failed, {
        provider: finalProvider,
        source,
        error_code: 'missing_code_verifier',
      });
      toast.error(m.oauth_garmin_code_verifier_missing());
      nav(pathAfterConnect(source));
      return;
    }

    // Clean up localStorage after retrieving
    if (codeVerifier) {
      localStorage.removeItem(storageKey);
    }

    setOAuthTokenMutation.mutate({
      provider: finalProvider as ConnectorProvider,
      code,
      ...(codeVerifier && { codeVerifier }),
      // Strava lists the scopes the user accepted on the redirect only
      ...(searchParams.get('scope') && {
        scope: searchParams.get('scope') ?? undefined,
      }),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [provider, searchParams]);

  return (
    <LoadingScreen
      message={m.importing_data_from_provider({ provider: provider || '' })}
    />
  );
}
