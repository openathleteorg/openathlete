import { useUploadCoachRouteMutation } from '@/api/coach-route';
import { m } from '@/paraglide/messages';
import { Upload } from 'lucide-react';
import { type ReactNode, useRef, useState } from 'react';
import { toast } from 'sonner';

import { MAX_ACTIVITY_FILE_BYTES, type RouteSport } from '@openathlete/shared';

import { Button } from '../ui/button';
import { gpxFileSport } from './gpx-file-sport';
import { RouteSportsDialog } from './route-sports-dialog';
import { coachRouteError, isRouteLimit } from './upload-error';

type Chosen = { file: File; name: string; sport: RouteSport | null };

/** Keeps the routes of GPX files, one after the other, once they have a sport */
export function UploadRoutesButton({ children }: { children?: ReactNode }) {
  const input = useRef<HTMLInputElement>(null);
  const upload = useUploadCoachRouteMutation();
  const [busy, setBusy] = useState(false);
  const [failures, setFailures] = useState<string[]>([]);
  const [chosen, setChosen] = useState<Chosen[]>([]);

  const choose = async (files: File[]) => {
    if (!files.length) return;
    setBusy(true);
    const fits = (file: File) => file.size <= MAX_ACTIVITY_FILE_BYTES;
    setFailures(
      files
        .filter((file) => !fits(file))
        .map((file) => `${file.name}: ${m.coach_routes_too_large()}`),
    );
    const read: Chosen[] = [];
    // One at a time: each may take a while to parse
    for (const file of files.filter(fits)) {
      read.push({ file, name: file.name, sport: await gpxFileSport(file) });
    }
    setChosen(read);
    setBusy(false);
  };

  const send = async (sports: RouteSport[]) => {
    setChosen([]);
    setBusy(true);
    const failed: string[] = [];
    let saved = 0;
    for (const [index, { file }] of chosen.entries()) {
      try {
        await upload.mutateAsync({ file, sport: sports[index] });
        saved += 1;
      } catch (error) {
        failed.push(`${file.name}: ${coachRouteError(error)}`);
        if (isRouteLimit(error)) break;
      }
    }
    setFailures((tooLarge) => [...tooLarge, ...failed]);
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
          void choose([...(event.target.files ?? [])]);
          // The same file can be chosen again after a failure
          event.target.value = '';
        }}
      />
      <p className="text-sm text-muted-foreground">
        {m.coach_routes_upload_hint()}
      </p>
      {chosen.length > 0 && (
        <RouteSportsDialog
          title={m.coach_routes_upload()}
          routes={chosen}
          onClose={() => setChosen([])}
          onSave={(sports) => void send(sports)}
        />
      )}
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
