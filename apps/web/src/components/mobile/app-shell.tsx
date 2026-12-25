import { useSpaceContext } from '@/contexts/space';
import { useAndroidBackButton } from '@/hooks/use-android-back-button';
import { useAppBarConfig } from '@/hooks/use-app-bar';
import { useEdgeSwipeBack } from '@/hooks/use-edge-swipe-back';
import { usePullToRefresh } from '@/hooks/use-pull-to-refresh';
import { useSheetDrag } from '@/hooks/use-sheet-drag';
import { preloadTabs } from '@/routes/preload-tabs';
import { cn } from '@/utils/shadcn';
import { MotionConfig } from 'framer-motion';
import { Loader2 } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom';

import { findTab, getAppTabs, isTabRoot } from './app-navigation';
import { AppTabBar } from './app-tab-bar';
import { AppTopBar } from './app-top-bar';
import {
  PARALLAX,
  forgetScreens,
  keepScreen,
  reducedMotion,
  showScreen,
  slide,
} from './screen-stack';

/**
 * The app on a phone, in a browser as in the iOS and Android apps: tabs at
 * the bottom, a stack of screens above them, and sheets instead of windows.
 */
export function AppShell({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const { pathname, search } = location;
  const navigate = useNavigate();
  const navigationType = useNavigationType();
  const { space } = useSpaceContext();
  const config = useAppBarConfig();
  const tabs = getAppTabs(space);
  const root = isTabRoot(tabs, pathname);
  const pushed = !root;
  const canGoBack = pushed || config.back;
  const tabBarHidden = pushed || config.hideTabBar;

  const goBack = useCallback(() => {
    if (location.key !== 'default') {
      navigate(-1);
    } else {
      navigate(findTab(tabs, pathname)?.path ?? tabs[0].path, {
        replace: true,
      });
    }
  }, [location.key, navigate, pathname, tabs]);

  useAndroidBackButton(root, goBack);
  useSheetDrag();
  useEffect(preloadTabs, []);
  useEffect(() => forgetScreens, []);
  const main = useRef<HTMLElement>(null);
  // The paths opened one after the other, the current one last
  const trail = useRef([pathname]);
  // The swipe already moved the screens: the navigation then only swaps them
  const swiped = useRef(false);
  useEdgeSwipeBack({
    enabled: Boolean(canGoBack),
    screen: main,
    // A step inside the same screen has no picture of the one before
    previousPath: () => (config.onBack ? undefined : trail.current.at(-2)),
    onBack: () => {
      if (config.onBack) {
        config.onBack();
        return;
      }
      swiped.current = true;
      goBack();
    },
  });
  const pull = usePullToRefresh(root && !config.fullHeight);

  // Each screen comes back where it was left
  const scrollPositions = useRef(new Map<string, number>());
  const screen = pathname + search;
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => {
      setScrolled(window.scrollY > 4);
      scrollPositions.current.set(screen, window.scrollY);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [screen]);
  // Runs before the scroll is restored: the screen being left is kept as it was
  const shown = useRef<{
    pathname: string;
    screen: string;
    element: HTMLElement;
    top: number;
  } | null>(null);
  useLayoutEffect(() => {
    const element = main.current;
    const left = shown.current;
    if (!element) return;
    const top = element.offsetTop;
    shown.current = { pathname, screen, element, top };
    if (!left || left.pathname === pathname) return;
    keepScreen(left.pathname, {
      element: left.element,
      scroll: scrollPositions.current.get(left.screen) ?? 0,
      top: left.top,
    });

    const back = trail.current.at(-2) === pathname && navigationType === 'POP';
    if (navigationType === 'REPLACE') trail.current.pop();
    else if (back) trail.current.splice(-2);
    trail.current.push(pathname);

    if (swiped.current) {
      swiped.current = false;
      return;
    }
    if (reducedMotion()) return;
    const sameTab =
      findTab(tabs, left.pathname)?.id === findTab(tabs, pathname)?.id;
    // Changing tab, or section inside a tab, is not going deeper
    if (navigationType === 'REPLACE' || (root && !back) || (root && !sameTab)) {
      element.animate?.([{ opacity: 0 }, { opacity: 1 }], 160);
      return;
    }
    const frame = showScreen(left.pathname, back ? 'above' : 'below');
    const picture = frame?.firstElementChild as HTMLElement | undefined;
    element.classList.add('app-screen-moving');
    const entering = back ? slide(element, -PARALLAX, 0) : slide(element, 1, 0);
    if (frame && picture) {
      if (back) slide(frame, 0, 1);
      else slide(picture, 0, -PARALLAX);
    }
    const end = () => {
      frame?.remove();
      element.classList.remove('app-screen-moving');
    };
    if (entering) entering.onfinish = entering.oncancel = end;
    else end();
    return () => {
      entering?.cancel();
      frame?.remove();
    };
    // Only a change of screen moves the screens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);
  useLayoutEffect(() => {
    const saved =
      navigationType === 'PUSH' && !root
        ? 0
        : (scrollPositions.current.get(screen) ?? 0);
    window.scrollTo(0, saved);
    // A lazy screen has no height yet: once more when it has rendered
    const frame = requestAnimationFrame(() => window.scrollTo(0, saved));
    return () => cancelAnimationFrame(frame);
  }, [screen, navigationType, root]);

  return (
    <MotionConfig reducedMotion="user">
      <div
        data-app-shell
        data-tab-bar={tabBarHidden ? 'hidden' : 'visible'}
        className={cn(
          'flex min-h-dvh w-full min-w-0 flex-col bg-background',
          config.fullHeight && 'h-dvh overflow-hidden',
        )}
      >
        <AppTopBar
          onBack={canGoBack ? goBack : undefined}
          scrolled={scrolled}
        />
        {pull.distance > 0 && (
          <div
            aria-hidden
            className="flex items-end justify-center overflow-hidden text-muted-foreground"
            style={{ height: pull.distance }}
          >
            <Loader2
              className={cn('mb-2 size-5', pull.refreshing && 'animate-spin')}
              style={{ rotate: `${pull.distance * 4}deg` }}
            />
          </div>
        )}
        <main
          key={pathname}
          ref={main}
          className={cn(
            'flex w-full min-w-0 flex-1 flex-col',
            config.fullHeight
              ? 'min-h-0'
              : !tabBarHidden && 'pb-[var(--tab-bar-space)]',
            config.fullHeight && !tabBarHidden && 'mb-[var(--tab-bar-space)]',
            tabBarHidden && !config.fullHeight && 'pb-[var(--safe-bottom)]',
          )}
        >
          {children}
        </main>
        {!tabBarHidden && <AppTabBar />}
      </div>
    </MotionConfig>
  );
}
