import { useUploadCoachRouteMutation } from '@/api/coach-route';
import { m } from '@/paraglide/messages';
import { Upload } from 'lucide-react';
import { type ReactNode, useRef, useState } from 'react';
import { toast } from 'sonner';

import { MAX_ACTIVITY_FILE_BYTES } from '@openathlete/shared';

import { Button } from '../ui/button';
import { coachRouteError, isRouteLimit } from './upload-error';

/** Keeps the routes of GPX files, one after the other */
export function UploadRoutesButton({ children }: { children?: ReactNode }) {
  const input = useRef<HTMLInputElement>(null);
  const upload = useUploadCoachRouteMutation();
  const [busy, setBusy] = useState(false);
  const [failures, setFailures] = useState<string[]>([]);

  const send = async (files: File[]) => {
    if (!files.length) return;
    setBusy(true);
    const failed: string[] = [];
    let saved = 0;
    for (const file of files) {
      if (file.size > MAX_ACTIVITY_FILE_BYTES) {
        failed.push(`${file.name}: ${m.coach_routes_too_large()}`);
        continue;
      }
      try {
        await upload.mutateAsync(file);
        saved += 1;
      } catch (error) {
        failed.push(`${file.name}: ${coachRouteError(error)}`);
        if (isRouteLimit(error)) break;
      }
    }
    setFailures(failed);
    if (saved) toast.success(m.coach_routes_saved({ count: saved }));
    setBusy(false);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <Button isLoading={busy} onClick={() => input.current?.click()}>
          <Upload />
          {m.coach_routes_upload()}
        </Button>
        {children}
      </div>
      <input
        ref={input}
        type="file"
        className="hidden"
        accept=".gpx,application/gpx+xml"
        multiple
        aria-label={m.coach_routes_upload()}
        onChange={(event) => {
          void send([...(event.target.files ?? [])]);
          // The same file can be chosen again after a failure
          event.target.value = '';
        }}
      />
      <p className="text-sm text-muted-foreground">
        {m.coach_routes_upload_hint()}
      </p>
      {failures.length > 0 && (
        <ul
          role="alert"
          className="space-y-1 text-sm break-words text-destructive-foreground"
        >
          {failures.map((failure, index) => (
            <li key={index}>{failure}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
