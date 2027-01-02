// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { OriginalFilesExport } from './original-files-export';

const api = vi.hoisted(() => ({
  getOriginalFilesSummary: vi.fn(),
  exportOriginalFiles: vi.fn(),
}));
const downloadFile = vi.hoisted(() => vi.fn());
vi.mock('@/api/user/user.api', () => ({ UserAPI: api }));
vi.mock('@/utils/csv', () => ({ downloadFile }));
vi.mock('@/paraglide/messages', () => ({
  m: new Proxy(
    {},
    {
      get: (_, key) => (params?: object) =>
        [String(key), ...Object.values(params ?? {})].join(' '),
    },
  ),
}));
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

describe('Export of the original files', () => {
  let element: HTMLDivElement;
  let root: Root;
  const render = async () => {
    await act(async () => {
      root.render(
        <QueryClientProvider client={new QueryClient()}>
          <OriginalFilesExport />
        </QueryClientProvider>,
      );
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve));
    });
  };
  const click = () =>
    act(async () => {
      element.querySelector('button')?.click();
    });

  beforeEach(() => {
    vi.clearAllMocks();
    element = document.createElement('div');
    document.body.append(element);
    root = createRoot(element);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    element.remove();
  });

  it('is not there without a file to download', async () => {
    api.getOriginalFilesSummary.mockResolvedValue({ count: 0, size: 0 });
    await render();
    expect(element.textContent).toBe('');
  });

  it('says how much there is, and saves the archive', async () => {
    const archive = new Blob(['zip'], { type: 'application/zip' });
    api.getOriginalFilesSummary.mockResolvedValue({
      count: 312,
      size: 27.5 * 1024 * 1024,
    });
    api.exportOriginalFiles.mockResolvedValue(archive);
    await render();
    expect(element.textContent).toContain('312 migration_megabytes 27.5');

    await click();
    expect(downloadFile).toHaveBeenCalledWith(
      expect.stringMatching(
        /^openathlete-original-files-\d{4}-\d\d-\d\d\.zip$/,
      ),
      archive,
    );
  });

  it.each([
    ['is cut', () => Promise.reject(new Error('Network Error'))],
    ['does not fit in the browser', () => Promise.resolve(new Blob([]))],
  ])('saves nothing when the download %s', async (_, download) => {
    api.getOriginalFilesSummary.mockResolvedValue({ count: 1, size: 10 });
    api.exportOriginalFiles.mockImplementation(download);
    await render();
    await click();
    expect(downloadFile).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith('data_export_failed');
  });
});
