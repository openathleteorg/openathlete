import phoneBackground from '@/assets/images/auth/background-phone.webp';
import authBackground from '@/assets/images/auth/background.webp';
import whiteLogoSrc from '@/assets/logos/logo_white.svg';
import { LanguageSwitcher } from '@/components/language-switcher';
import { Button } from '@/components/ui/button';
import { m } from '@/paraglide/messages';
import { getPath } from '@/routes/paths';
import { getApiBaseUrl, isCapacitor } from '@/utils/capacitor';
import { openServerSelection } from '@/utils/mobile-server';
import { cn } from '@/utils/shadcn';
import { Link, useLocation } from 'react-router-dom';

interface P {
  children: React.ReactNode;
}

export function AuthLayout({ children }: P) {
  // The website shows prices: the store apps stay away from it (App Store
  // guideline 3.1.1)
  const websiteUrl =
    (!isCapacitor() && import.meta.env.VITE_WEBSITE_URL) || '/';
  const { pathname } = useLocation();
  return (
    <div className="grid min-h-svh lg:grid-cols-2">
      <div className="relative isolate flex flex-col gap-4 p-6 pt-[calc(1.5rem+var(--safe-top))] pb-[calc(1.5rem+var(--safe-bottom))] md:p-10">
        <img
          src={phoneBackground}
          alt=""
          loading="lazy"
          className={cn(
            'absolute inset-x-0 top-0 -z-10 w-full',
            // A longer form starts higher: the picture leaves it the room
            pathname === getPath(['auth', 'createAccount'])
              ? 'h-[25svh]'
              : 'h-[38svh]',
            'object-cover object-[60%_70%] [mask-image:linear-gradient(to_bottom,black_35%,transparent)] lg:hidden dark:brightness-[0.35]',
          )}
        />
        <div className="flex items-center justify-between gap-4">
          <div className="flex flex-1 justify-start gap-2">
            <Link
              to={websiteUrl}
              className="flex items-center gap-2 font-medium"
            >
              <div className="flex h-8 w-8 items-center justify-center rounded-md bg-[var(--oa-bg)] text-primary-foreground">
                <img src={whiteLogoSrc} alt={m.ui_logo()} className="h-6 w-6" />
              </div>
              OpenAthlete
            </Link>
          </div>
          <div className="flex items-center gap-2">
            {isCapacitor() && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={openServerSelection}
              >
                {m.mobile_server_change()}
              </Button>
            )}
            <LanguageSwitcher />
          </div>
        </div>
        <div className="flex flex-1 items-center justify-center max-lg:items-end max-lg:pb-4">
          <div className="w-full max-w-xs space-y-4">
            {isCapacitor() && (
              <p className="truncate text-center text-xs text-muted-foreground">
                {getApiBaseUrl()}
              </p>
            )}
            {children}
          </div>
        </div>
      </div>
      <div className="relative hidden bg-muted lg:block">
        <img
          src={authBackground}
          // Hidden on a phone, which would download it all the same
          loading="lazy"
          alt={m.ui_image()}
          className="absolute inset-0 h-full w-full object-cover dark:brightness-[0.2] dark:grayscale"
        />
      </div>
    </div>
  );
}
