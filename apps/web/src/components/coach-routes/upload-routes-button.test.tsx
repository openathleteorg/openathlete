// @vitest-environment jsdom
import { CoachRouteAPI } from '@/api/coach-route';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MAX_ACTIVITY_FILE_BYTES } from '@openathlete/shared';

import { UploadRoutesButton } from './upload-routes-button';

const gpx = (name: string, type?: string) => {
  const xml = `<gpx xmlns="http://www.topografix.com/GPX/1/1"><trk>${type ? `<type>${type}</type>` : ''}</trk></gpx>`;
  // jsdom's files cannot be read as text
  return Object.assign(new File([xml], name), {
    text: () => Promise.resolve(xml),
  });
};

describe('uploading routes', () => {
  let root: Root;
  let container: HTMLDivElement;

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    // Not in jsdom, and Radix opens a list with it
    Element.prototype.scrollIntoView = () => undefined;
    Element.prototype.hasPointerCapture = () => false;
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    act(() =>
      root.render(
        <QueryClientProvider client={new QueryClient()}>
          <UploadRoutesButton />
        </QueryClientProvider>,
      ),
    );
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const settle = () =>
    act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
  const choose = async (...files: File[]) => {
    const input =
      container.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, 'files', { value: files, configurable: true });
    act(() => {
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await settle();
  };
  const save = () =>
    document.querySelector<HTMLButtonElement>('[data-save-sports]');
  const fields = () => [
    ...document.querySelectorAll<HTMLButtonElement>(
      '[role="dialog"] [role="combobox"]',
    ),
  ];
  const pick = async (field: HTMLElement, sport: string) => {
    act(() => {
      field.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
      );
    });
    await settle();
    const option = [
      ...document.querySelectorAll<HTMLElement>('[role="option"]'),
    ].find(({ textContent }) => textContent === sport)!;
    act(() => {
      option.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
      );
    });
    await settle();
  };

  it('starts from the sport the file names, and sends it', async () => {
    const upload = vi.spyOn(CoachRouteAPI, 'upload').mockResolvedValue({
      coachRouteId: 1,
    } as never);
    const file = gpx('Loop.gpx', 'gravel_cycling');
    await choose(file);
    expect(upload).not.toHaveBeenCalled();
    expect(fields().map((field) => field.textContent)).toEqual(['Gravel Ride']);
    await act(async () => save()!.click());
    await settle();
    expect(upload.mock.calls[0][0]).toEqual({ file, sport: 'GRAVEL_RIDE' });
    expect(save()).toBeNull();
  });

  it('waits for a sport for every file, chosen for all at once', async () => {
    const upload = vi.spyOn(CoachRouteAPI, 'upload').mockResolvedValue({
      coachRouteId: 1,
    } as never);
    // A virtual ride is on no road
    await choose(gpx('A.gpx', 'running'), gpx('B.gpx', 'virtual_ride'));
    expect(save()!.disabled).toBe(true);
    expect(fields()).toHaveLength(3);
    await pick(fields()[0], 'Cycling');
    expect(save()!.disabled).toBe(false);
    await act(async () => save()!.click());
    await settle();
    expect(upload.mock.calls.map(([{ sport }]) => sport)).toEqual([
      'CYCLING',
      'CYCLING',
    ]);
  });

  it('says which file is too large without asking for its sport', async () => {
    const large = gpx('Large.gpx');
    Object.defineProperty(large, 'size', {
      value: MAX_ACTIVITY_FILE_BYTES + 1,
    });
    await choose(large);
    expect(save()).toBeNull();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      'Large.gpx',
    );
  });
});
