import { QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from 'next-themes';
import posthog from 'posthog-js';
import { PostHogProvider } from 'posthog-js/react';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { RouterProvider } from 'react-router-dom';

import { ConsentBanner } from './components/consent';
import { ConsentSync } from './components/consent/consent-sync';
import { ServerSelection } from './components/mobile/server-selection';
import { StatusBarThemeSync } from './components/status-bar-theme-sync';
import { Toaster } from './components/ui/sonner';
import { AuthConsumer, AuthProvider } from './contexts/auth';
import { ChatbotProvider } from './contexts/chatbot';
import router from './routes/sections';
import { isCapacitor } from './utils/capacitor';
import { onOpenServerSelection } from './utils/mobile-server';
import { listenForNativeOAuthReturn } from './utils/native-oauth';
import { listenForPushTaps } from './utils/push-notifications';
import { queryClient } from './utils/query-client';
import { toastPosition } from './utils/toast-position';

// The Toaster lives outside the router, so it follows the route by hand
function RouteAwareToaster() {
  const pathname = useSyncExternalStore(
    (onChange) => router.subscribe(onChange),
    () => router.state.location.pathname,
  );
  return <Toaster position={toastPosition(pathname)} />;
}

function AppContent() {
  useEffect(() => {
    if (!isCapacitor()) return;
    const navigate = (path: string) => void router.navigate(path);
    const stopOAuth = listenForNativeOAuthReturn(navigate);
    const stopPush = listenForPushTaps(navigate);
    return () => {
      stopOAuth();
      stopPush();
    };
  }, []);

  return (
    <AuthProvider>
      <QueryClientProvider client={queryClient}>
        <ChatbotProvider>
          <AuthConsumer>
            <RouterProvider router={router} />
            <RouteAwareToaster />
            <ConsentBanner />
            <ConsentSync />
          </AuthConsumer>
        </ChatbotProvider>
      </QueryClientProvider>
    </AuthProvider>
  );
}

function App() {
  const [selectingServer, setSelectingServer] = useState(false);
  useEffect(() => onOpenServerSelection(() => setSelectingServer(true)), []);

  return (
    <PostHogProvider client={posthog}>
      <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
        <StatusBarThemeSync />
        {selectingServer ? (
          <ServerSelection onCancel={() => setSelectingServer(false)} />
        ) : (
          <AppContent />
        )}
      </ThemeProvider>
    </PostHogProvider>
  );
}

export default App;
