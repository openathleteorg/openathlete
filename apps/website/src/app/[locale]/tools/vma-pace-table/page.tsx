import { ToolPage } from '@/components/tools/tool-page';
import { VmaPaceTable } from '@/components/tools/vma-pace-table';
import { initLocale } from '@/i18n/server';
import { m } from '@/paraglide/messages';
import { localePath } from '@/utils/locales';
import { ArrowRight } from 'lucide-react';
import Link from 'next/link';

import { generateMetadata as pageMetadata } from '../../../metadata';

type Props = { params: Promise<{ locale: string }> };

// eslint-disable-next-line react-refresh/only-export-components
export async function generateMetadata({ params }: Props) {
  const locale = initLocale((await params).locale);
  return pageMetadata({
    locale,
    path: '/tools/vma-pace-table',
    title: m.tools_vmatable_seo_title(),
    description: m.tools_vmatable_seo_description(),
  });
}

export default async function Page({ params }: Props) {
  const locale = initLocale((await params).locale);
  return (
    <ToolPage
      locale={locale}
      slug="vma-pace-table"
      title={m.tools_vmatable_h1()}
      lead={m.tools_vmatable_lead()}
      description={m.tools_vmatable_seo_description()}
      calculator={<VmaPaceTable />}
      method={
        <>
          <p>{m.tools_vmatable_how_body()}</p>
          <p>{m.tools_vmatable_how_example()}</p>
        </>
      }
      extra={
        <Link
          href={localePath(locale, '/clubs')}
          className="group mt-8 inline-flex items-center gap-1.5 text-[0.98rem] font-medium text-ink underline decoration-border underline-offset-4 transition-colors hover:decoration-ink"
        >
          {m.tools_vmatable_clubs_link()}
          <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
        </Link>
      }
      faq={[
        {
          question: m.tools_vmatable_faq1_q(),
          answer: m.tools_vmatable_faq1_a(),
        },
        {
          question: m.tools_vmatable_faq2_q(),
          answer: m.tools_vmatable_faq2_a(),
        },
        {
          question: m.tools_vmatable_faq3_q(),
          answer: m.tools_vmatable_faq3_a(),
        },
      ]}
    />
  );
}
