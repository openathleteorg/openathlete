import { m } from '@/paraglide/messages';
import { reportError } from '@/utils/error-monitoring';
import { Component, type ReactNode } from 'react';

import './world-brand.css';
import { WorldLogo } from './world-logo';

/**
 * World broke while drawing itself. A ride in progress is kept on the
 * device every few seconds (see record/ride-backup.ts), so loading World
 * again offers to pick it up: say so, rather than leave a blank page.
 */
export class WorldErrorBoundary extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    reportError(error);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="w-fallback w-error" role="alert">
        <div>
          <WorldLogo variant="horizontal" className="w-[150px]" decorative />
          <h1>{m.world_error_title()}</h1>
          <p>{m.world_error_detail()}</p>
          <div className="w-error-actions">
            <button type="button" onClick={() => window.location.reload()}>
              {m.world_error_reload()}
            </button>
            <a href="/">{m.world_error_back()}</a>
          </div>
        </div>
      </main>
    );
  }
}
