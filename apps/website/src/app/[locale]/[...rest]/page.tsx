import { notFound } from 'next/navigation';

/**
 * Unknown paths: without this page they fall outside the locale layout and
 * get Next's bare English 404. Here they get the site's own, in its language.
 */
export default function UnknownPage() {
  notFound();
}
