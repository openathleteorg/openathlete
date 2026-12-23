import whiteLogoSrc from '@/assets/logos/logo_white.svg';
import { Link } from 'react-router-dom';

interface P {
  children: React.ReactNode;
}

/** Pages reached from a link or by mistake: they say whose they are. */
export function CompactLayout({ children }: P) {
  return (
    <div className="relative">
      <Link
        to="/"
        className="absolute inset-x-0 top-[calc(var(--safe-top)+1rem)] z-10 mx-auto flex min-h-11 w-fit items-center gap-2 px-2 font-medium"
      >
        <span className="flex size-8 items-center justify-center rounded-md bg-[var(--oa-bg)]">
          <img src={whiteLogoSrc} alt="" className="size-6" />
        </span>
        OpenAthlete
      </Link>
      {children}
    </div>
  );
}
