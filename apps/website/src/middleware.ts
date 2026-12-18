import { APP_URL } from '@/config';
import { DEFAULT_LOCALE, isSupportedLocale } from '@/utils/locales';
import { NextRequest, NextResponse } from 'next/server';

/**
 * English pages live at the root, the other languages under /<locale>.
 * Unprefixed paths are always English, whatever the browser asks for:
 * search engines must see one language per URL. Visitors whose browser
 * prefers another language get a banner suggesting it (LocaleSuggestion).
 */
/** Home test variants' route, under the locale (app/[locale]/(experiments)). */
const HOME_TEST_PATH = 'home-v';
const HOME_VARIANTS = ['control', 'b', 'c', 'd'] as const;

/**
 * Visitors are split in four equal groups, one per home hero variant. The
 * split hashes the IP address and browser instead of setting a cookie:
 * nothing is stored on the device, so it needs no consent, covers visitors
 * who refuse cookies, and the variant is in the prerendered HTML (no flicker
 * on the headline).
 * A visitor keeps their variant while their IP and browser stay the same.
 */
export function homeVariant(
  ip: string,
  userAgent: string,
): (typeof HOME_VARIANTS)[number] {
  let hash = 0x811c9dc5;
  for (const char of `${ip}|${userAgent}`) {
    hash = Math.imul(hash ^ char.charCodeAt(0), 0x01000193);
  }
  // FNV alone leaves single bits tied to a few characters: murmur3's
  // finalizer spreads every character over every bit
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
  hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35);
  hash ^= hash >>> 16;
  return HOME_VARIANTS[(hash >>> 0) % HOME_VARIANTS.length];
}

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const segments = pathname.split('/').filter(Boolean);
  const first = segments[0];
  const lowerFirst = first?.toLowerCase();

  // /pt-BR/... and other case variants: one URL per page
  if (first && first !== lowerFirst && isSupportedLocale(lowerFirst)) {
    const url = request.nextUrl.clone();
    url.pathname = `/${[lowerFirst, ...segments.slice(1)].join('/')}`;
    return NextResponse.redirect(url, 308);
  }

  const hasLocale = isSupportedLocale(first);
  const rest = hasLocale ? segments.slice(1) : segments;

  // Old links to the login page
  if (rest.length === 2 && rest[0] === 'auth' && rest[1] === 'login') {
    return NextResponse.redirect(`${APP_URL}/auth/login`, 308);
  }

  // The variants' URLs are not pages of their own
  if (rest[0] === HOME_TEST_PATH) {
    const url = request.nextUrl.clone();
    url.pathname = hasLocale ? `/${first}` : '/';
    return NextResponse.redirect(url, 308);
  }

  // /en/... duplicates the root
  if (first === DEFAULT_LOCALE) {
    const url = request.nextUrl.clone();
    url.pathname = `/${segments.slice(1).join('/')}`;
    return NextResponse.redirect(url, 308);
  }

  const locale = hasLocale ? first : DEFAULT_LOCALE;
  if (rest.length === 0) {
    // Behind Cloudflare, x-forwarded-for names Cloudflare's edge, not the
    // visitor: every visitor of a city would share one variant
    const ip =
      request.headers.get('cf-connecting-ip') ??
      request.headers.get('x-forwarded-for')?.split(',')[0] ??
      '';
    const userAgent = request.headers.get('user-agent') ?? '';
    const variant = homeVariant(ip.trim(), userAgent);
    if (variant !== 'control') {
      const url = request.nextUrl.clone();
      url.pathname = `/${locale}/${HOME_TEST_PATH}/${variant}`;
      return NextResponse.rewrite(url);
    }
  }

  if (hasLocale) return NextResponse.next();

  const url = request.nextUrl.clone();
  url.pathname = `/${DEFAULT_LOCALE}${pathname === '/' ? '' : pathname}`;
  return NextResponse.rewrite(url);
}

export const config = {
  // Pages only: no Next internals, metadata routes, social images or files
  matcher: [
    '/((?!api|_next|og|sitemap.xml|robots.txt|manifest.webmanifest|icon.png|.*\\.[a-zA-Z0-9]+$).*)',
  ],
};
