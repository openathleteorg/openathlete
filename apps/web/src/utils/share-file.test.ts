import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { canSaveFiles, canShareFiles, shareFile } from './share-file';

const platform = vi.hoisted(() => ({ name: 'web' }));
vi.mock('@capacitor/core', () => ({
  Capacitor: {
    getPlatform: () => platform.name,
    isNativePlatform: () => platform.name !== 'web',
  },
}));

const native = vi.hoisted(() => ({
  writeFile: vi.fn(),
  share: vi.fn(),
}));
vi.mock('@capacitor/filesystem', () => ({
  Directory: { Cache: 'CACHE' },
  Filesystem: { writeFile: native.writeFile },
}));
vi.mock('@capacitor/share', () => ({ Share: { share: native.share } }));

const downloadFile = vi.hoisted(() => vi.fn());
vi.mock('./csv', () => ({ downloadFile }));

const image = () =>
  new File([new Uint8Array([137, 80, 78, 71])], 'openathlete-2026.png', {
    type: 'image/png',
  });

function withNavigator(share?: {
  canShare: (data: ShareData) => boolean;
  share?: (data: ShareData) => Promise<void>;
}) {
  vi.stubGlobal('navigator', share ?? {});
}

describe('share-file', () => {
  beforeEach(() => {
    native.writeFile.mockResolvedValue({ uri: 'file:///cache/a.png' });
    native.share.mockResolvedValue({});
  });

  afterEach(() => {
    platform.name = 'web';
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  describe('in the Android and iOS apps', () => {
    beforeEach(() => {
      platform.name = 'android';
      // The Android web view has no Web Share
      withNavigator();
    });

    it('shares and never offers a download, which saves nothing there', () => {
      expect(canShareFiles()).toBe(true);
      expect(canSaveFiles()).toBe(false);
    });

    it('writes the file to the cache and opens the native share sheet', async () => {
      const outcome = await shareFile(image(), {
        title: 'My 2026',
        text: '1,000 km',
      });

      expect(outcome).toBe('shared');
      expect(native.writeFile).toHaveBeenCalledWith({
        path: 'openathlete-2026.png',
        data: btoa(String.fromCharCode(137, 80, 78, 71)),
        directory: 'CACHE',
      });
      expect(native.share).toHaveBeenCalledWith({
        title: 'My 2026',
        text: '1,000 km',
        files: ['file:///cache/a.png'],
        dialogTitle: 'My 2026',
      });
      expect(downloadFile).not.toHaveBeenCalled();
    });

    it.each([
      [
        'android',
        'session.zwo',
        'application/xml',
        new TextEncoder().encode('<workout/>'),
      ],
      [
        'ios',
        'track.gpx',
        'application/gpx+xml',
        new TextEncoder().encode('<gpx/>'),
      ],
      [
        'android',
        'activity.fit',
        'application/octet-stream',
        new Uint8Array([0, 14, 255]),
      ],
      [
        'ios',
        'activity.fit',
        'application/octet-stream',
        new Uint8Array([0, 14, 255]),
      ],
    ])(
      'preserves the filename and bytes on %s for %s',
      async (platformName, name, type, bytes) => {
        platform.name = platformName;
        const file = new File([bytes], name, { type });
        const uri = `file:///cache/${name}`;
        native.writeFile.mockResolvedValueOnce({ uri });
        await expect(shareFile(file, { title: name })).resolves.toBe('shared');
        expect(native.writeFile).toHaveBeenCalledWith({
          path: name,
          data: btoa(String.fromCharCode(...bytes)),
          directory: 'CACHE',
        });
        expect(native.share).toHaveBeenCalledWith(
          expect.objectContaining({ files: [uri] }),
        );
        expect(downloadFile).not.toHaveBeenCalled();
      },
    );

    it('treats a closed sheet as a choice', async () => {
      native.share.mockRejectedValue(new Error('Share canceled'));

      await expect(shareFile(image(), { title: 'My 2026' })).resolves.toBe(
        'cancelled',
      );
    });

    it('reports a failure instead of claiming the image was saved', async () => {
      native.writeFile.mockRejectedValue(new Error('No space left'));

      await expect(shareFile(image(), { title: 'My 2026' })).rejects.toThrow(
        'No space left',
      );
      expect(downloadFile).not.toHaveBeenCalled();
    });
  });

  describe('in a browser', () => {
    it('offers Share only where the browser takes files', () => {
      withNavigator();
      expect(canShareFiles()).toBe(false);

      withNavigator({ canShare: () => false });
      expect(canShareFiles()).toBe(false);

      withNavigator({ canShare: (data) => !!data.files?.length });
      expect(canShareFiles()).toBe(true);
      expect(canSaveFiles()).toBe(true);
    });

    it('hands the file to Web Share', async () => {
      const share = vi.fn().mockResolvedValue(undefined);
      withNavigator({ canShare: () => true, share });
      const file = image();

      await expect(shareFile(file, { title: 'My 2026' })).resolves.toBe(
        'shared',
      );
      expect(share).toHaveBeenCalledWith({
        files: [file],
        title: 'My 2026',
        text: undefined,
      });
      expect(native.share).not.toHaveBeenCalled();
    });

    it('treats a closed sheet as a choice', async () => {
      withNavigator({
        canShare: () => true,
        share: () => Promise.reject(new DOMException('', 'AbortError')),
      });

      await expect(shareFile(image(), { title: 'My 2026' })).resolves.toBe(
        'cancelled',
      );
      expect(downloadFile).not.toHaveBeenCalled();
    });

    it('saves the file when the browser refuses it at the last moment', async () => {
      withNavigator({
        canShare: () => true,
        share: () => Promise.reject(new DOMException('', 'NotAllowedError')),
      });

      await expect(shareFile(image(), { title: 'My 2026' })).resolves.toBe(
        'saved',
      );
      expect(downloadFile).toHaveBeenCalledWith(
        'openathlete-2026.png',
        expect.any(File),
      );
    });
  });
});
