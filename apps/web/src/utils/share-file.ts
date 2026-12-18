import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

import { isCapacitor } from './capacitor';
import { downloadFile } from './csv';

export type ShareFileOutcome = 'shared' | 'saved' | 'cancelled';

/**
 * Whether a file can go to the system share sheet: always in the iOS and
 * Android apps, through the Share plugin since the Android web view has no
 * Web Share, and in browsers that take files (phones, some desktops).
 */
export function canShareFiles(): boolean {
  if (isCapacitor()) return true;
  const probe = new File([''], 'probe.png', { type: 'image/png' });
  return navigator.canShare?.({ files: [probe] }) ?? false;
}

/**
 * Whether a file can be saved through a download link. The web views of the
 * apps have no download folder: the link does nothing there.
 */
export function canSaveFiles(): boolean {
  return !isCapacitor();
}

/**
 * Hands a file to the system share sheet. A browser that refuses it at the
 * last moment (Safari, when making the file took too long after the tap)
 * saves it instead.
 */
export async function shareFile(
  file: File,
  { title, text }: { title: string; text?: string },
): Promise<ShareFileOutcome> {
  if (isCapacitor()) return shareNatively(file, { title, text });
  try {
    await navigator.share({ files: [file], title, text });
    return 'shared';
  } catch (error) {
    // Closing the sheet is a choice, not a failure
    if (error instanceof DOMException && error.name === 'AbortError') {
      return 'cancelled';
    }
    downloadFile(file.name, file);
    return 'saved';
  }
}

async function shareNatively(
  file: File,
  { title, text }: { title: string; text?: string },
): Promise<ShareFileOutcome> {
  // The plugin shares file URIs: the file goes to the app's cache, where the
  // next one of the same name replaces it
  const { uri } = await Filesystem.writeFile({
    path: file.name,
    data: await toBase64(file),
    directory: Directory.Cache,
  });
  try {
    await Share.share({ title, text, files: [uri], dialogTitle: title });
    return 'shared';
  } catch (error) {
    if (error instanceof Error && /cancel/i.test(error.message)) {
      return 'cancelled';
    }
    throw error;
  }
}

async function toBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  // In slices: spreading a whole image into one call overflows the stack
  for (let start = 0; start < bytes.length; start += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
  }
  return btoa(binary);
}
