'use client';

import { useCurrentSubscription } from '@/api/subscription';
import { useInstallApp } from '@/components/pwa/use-install-app';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuPortal,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from '@/components/ui/sidebar';
import { useWhatsNew } from '@/components/whats-new/whats-new';
import {
  WhatsNewDialog,
  WhatsNewDot,
} from '@/components/whats-new/whats-new-dialog';
import { useAuthContext } from '@/contexts/auth';
import { useLanguageSync } from '@/hooks/use-language-sync';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { getPath } from '@/routes/paths';
import { SUPPORTED_LOCALES, getLocaleName } from '@/utils/locales';
import { currentPlanOf } from '@/utils/supporter';
import {
  ChevronsUpDown,
  CogIcon,
  Download,
  LogOut,
  Sparkles,
} from 'lucide-react';
import { useTheme } from 'next-themes';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { SubscriptionPlan } from '@openathlete/shared';

const planNameMap: Record<SubscriptionPlan, string> = {
  [SubscriptionPlan.FREE]: m.plan_free_name(),
  [SubscriptionPlan.SUPPORTER]: m.plan_supporter_name(),
  [SubscriptionPlan.COACH]: m.plan_coach_name(),
  [SubscriptionPlan.COACH_PRO]: m.plan_coach_pro_name(),
};

export function NavUser() {
  const { logout, user } = useAuthContext();
  const { data: subscription } = useCurrentSubscription();
  const navigate = useNavigate();
  const { isMobile, setOpenMobile } = useSidebar();
  const { theme, setTheme } = useTheme();
  const { syncLanguage } = useLanguageSync();
  const installApp = useInstallApp();
  const whatsNew = useWhatsNew();
  const [whatsNewOpen, setWhatsNewOpen] = useState(false);
  const hasNews = whatsNew.unread.size > 0;

  const handleNavigation = (path: string) => {
    navigate(path);
    // Close sidebar on mobile when navigating
    if (isMobile) {
      setOpenMobile(false);
    }
  };

  if (!user) {
    return null;
  }

  const fullName = `${user.firstName || ''} ${user.lastName || ''}`;
  const initials =
    `${user.firstName?.charAt(0) ?? ''}${user.lastName?.charAt(0) ?? ''}`.toUpperCase();
  const planName = subscription?.billingEnabled
    ? planNameMap[currentPlanOf(subscription)]
    : null;
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton
              size="lg"
              className="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
            >
              <span className="relative">
                <Avatar className="h-8 w-8 rounded-lg">
                  <AvatarFallback className="rounded-lg">
                    {initials}
                  </AvatarFallback>
                </Avatar>
                {/* On the avatar: it shows with the sidebar collapsed too */}
                {hasNews && (
                  <WhatsNewDot className="absolute -top-0.5 -right-0.5 ring-2 ring-sidebar" />
                )}
              </span>
              <div className="grid flex-1 text-left text-sm leading-tight">
                <span className="truncate font-medium">{fullName}</span>
                <span className="truncate text-xs">{user.email}</span>
              </div>
              <ChevronsUpDown className="ml-auto size-4" />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            className="w-(--radix-dropdown-menu-trigger-width) min-w-64 rounded-lg"
            side={isMobile ? 'bottom' : 'right'}
            align="end"
            sideOffset={4}
          >
            <DropdownMenuLabel className="p-0 font-normal">
              <div className="flex items-center gap-2 px-1 py-1.5 text-left text-sm">
                <Avatar className="h-8 w-8 rounded-lg">
                  <AvatarFallback className="rounded-lg">
                    {initials}
                  </AvatarFallback>
                </Avatar>
                <div className="grid flex-1 text-left text-sm leading-tight">
                  <div className="flex items-center gap-2">
                    <span className="truncate font-medium">{fullName}</span>
                    {planName && (
                      <Badge variant="secondary" className="text-xs">
                        {planName}
                      </Badge>
                    )}
                  </div>
                  <span className="truncate text-xs">{user.email}</span>
                </div>
              </div>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem
                onClick={() =>
                  handleNavigation(getPath(['dashboard', 'settings']))
                }
              >
                <CogIcon />
                {m.settings()}
              </DropdownMenuItem>
              {whatsNew.entries.length > 0 && (
                <DropdownMenuItem
                  data-whats-new-open
                  onClick={() => setWhatsNewOpen(true)}
                >
                  <Sparkles />
                  {m.whats_new_title()}
                  {hasNews && <WhatsNewDot className="ml-auto" />}
                </DropdownMenuItem>
              )}
              {installApp.available && (
                <DropdownMenuItem onClick={installApp.install}>
                  <Download />
                  {m.pwa_install()}
                </DropdownMenuItem>
              )}
            </DropdownMenuGroup>
            <DropdownMenuGroup>
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>{m.language()}</DropdownMenuSubTrigger>
                <DropdownMenuPortal>
                  <DropdownMenuSubContent>
                    {SUPPORTED_LOCALES.map((lang) => (
                      <DropdownMenuItem
                        key={lang}
                        className={getLocale() === lang ? 'font-bold' : ''}
                        onClick={() => {
                          syncLanguage(lang);
                        }}
                      >
                        {getLocaleName(lang)}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuSubContent>
                </DropdownMenuPortal>
              </DropdownMenuSub>
            </DropdownMenuGroup>
            <DropdownMenuGroup>
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>{m.theme()}</DropdownMenuSubTrigger>
                <DropdownMenuPortal>
                  <DropdownMenuSubContent>
                    {['light', 'dark', 'system'].map((themeOption) => (
                      <DropdownMenuItem
                        key={themeOption}
                        className={theme === themeOption ? 'font-bold' : ''}
                        onClick={() => {
                          setTheme(themeOption);
                        }}
                      >
                        {themeOption === 'light'
                          ? m.theme_light()
                          : themeOption === 'dark'
                            ? m.theme_dark()
                            : m.theme_system()}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuSubContent>
                </DropdownMenuPortal>
              </DropdownMenuSub>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={() => {
                logout((path) => navigate(path, { replace: true }));
              }}
            >
              <LogOut />
              {m.log_out()}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        {installApp.dialog}
        <WhatsNewDialog open={whatsNewOpen} onOpenChange={setWhatsNewOpen} />
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
