'use client';

import { buttonStyles } from '@/components/site/button';
import { Container } from '@/components/site/layout-primitives';
import { useLocale, useMessageLocale } from '@/i18n/client';
import { m } from '@/paraglide/messages';
import { localePath } from '@/utils/locales';
import { ArrowRight } from 'lucide-react';
import Link from 'next/link';

/** A client component: not-found pages receive no params to read the locale from. */
export default function NotFound() {
  const locale = useLocale();
  const ml = useMessageLocale();
  const links = [
    { href: '/tools', label: m.site_nav_tools({}, { locale: ml }) },
    {
      href: '/training-plans',
      label: m.site_nav_training_plans({}, { locale: ml }),
    },
    { href: '/learn', label: m.learn_nav_label({}, { locale: ml }) },
  ];
  return (
    <section className="py-24 sm:py-32">
      <Container size="narrow" className="text-center">
        <p className="font-mono text-6xl font-semibold text-ink/15 sm:text-7xl">
          404
        </p>
        <h1 className="display-2 mt-6 text-ink">
          {m.notfound_title({}, { locale: ml })}
        </h1>
        <p className="lead mx-auto mt-5 max-w-xl">
          {m.notfound_body({}, { locale: ml })}
        </p>
        <Link
          href={localePath(locale)}
          className={buttonStyles({ size: 'lg', className: 'mt-9' })}
        >
          {m.blog_home({}, { locale: ml })}
          <ArrowRight />
        </Link>
        <ul className="mt-8 flex flex-wrap justify-center gap-x-6 gap-y-2">
          {links.map((link) => (
            <li key={link.href}>
              <Link
                href={localePath(locale, link.href)}
                className="text-[0.95rem] font-medium text-ink underline decoration-border underline-offset-4 hover:decoration-ink"
              >
                {link.label}
              </Link>
            </li>
          ))}
        </ul>
      </Container>
    </section>
  );
}
