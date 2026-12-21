'use client';

import { useLocale, useMessageLocale } from '@/i18n/client';
import { m } from '@/paraglide/messages';
import { DATE_LOCALES } from '@/utils/locales';
import { useState } from 'react';

import { Field, Segmented } from './fields';
import { formatDuration, formatNumber, paceFromSpeed } from './format';
import {
  INTENSITIES,
  REP_DISTANCES,
  REP_DURATIONS,
  parseVmas,
  repMeters,
  repSeconds,
} from './vma-table';

/** Rep times by VMA at one intensity, for a track session with a group. */
export function VmaPaceTable() {
  const ml = useMessageLocale();
  const locale = DATE_LOCALES[useLocale()];
  // A fixed id: useId drifts between server and client on these pages
  const groupId = 'vma-table-group';
  const [percent, setPercent] = useState('100');
  const [group, setGroup] = useState('');
  const share = Number(percent);
  const cell = 'px-3 py-2.5 text-right font-mono tabular-nums';

  return (
    <div className="overflow-hidden rounded-[1.75rem] border border-border bg-white shadow-[0_40px_80px_-48px_rgb(5_12_52/0.45)]">
      <div className="grid gap-6 p-6 sm:p-9 lg:grid-cols-2">
        <Field label={m.tools_vmatable_intensity({}, { locale: ml })}>
          <Segmented
            label={m.tools_vmatable_intensity({}, { locale: ml })}
            value={percent}
            onChange={setPercent}
            options={INTENSITIES.map((value) => ({
              value: String(value),
              label: `${value}%`,
            }))}
          />
        </Field>
        <Field
          label={m.tools_vmatable_group({}, { locale: ml })}
          hint={m.tools_vmatable_group_hint({}, { locale: ml })}
          htmlFor={groupId}
        >
          <input
            id={groupId}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            value={group}
            placeholder="14, 15.5, 17"
            onChange={(event) => setGroup(event.target.value)}
            className="h-12 w-full rounded-xl border border-input bg-white px-4 font-mono text-[1.05rem] text-ink outline-none focus:border-sky-strong focus:ring-[3px] focus:ring-sky/30"
          />
        </Field>
      </div>
      <div
        className="overflow-x-auto border-t border-border"
        aria-live="polite"
      >
        <table className="w-full min-w-[46rem] text-[0.92rem]">
          <caption className="sr-only">
            {m.tools_vmatable_caption({ percent }, { locale: ml })}
          </caption>
          <thead className="bg-paper text-[0.8rem] text-muted-foreground">
            <tr>
              <th scope="col" className="px-3 py-3 text-left font-semibold">
                VMA (km/h)
              </th>
              <th scope="col" className={`${cell} font-semibold`}>
                {m.tools_common_pace({}, { locale: ml })}{' '}
                {m.tools_common_per_km({}, { locale: ml })}
              </th>
              {REP_DISTANCES.map((meters) => (
                <th
                  key={meters}
                  scope="col"
                  className={`${cell} font-semibold`}
                >
                  {meters} m
                </th>
              ))}
              {REP_DURATIONS.map((seconds) => (
                <th
                  key={seconds}
                  scope="col"
                  className={`${cell} font-semibold`}
                >
                  {seconds === 60 ? '1 min' : `${seconds} s`}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {parseVmas(group).map((vma) => (
              <tr key={vma} className="border-t border-border">
                <th scope="row" className="px-3 py-2.5 text-left font-semibold">
                  {formatNumber(vma, locale, Number.isInteger(vma) ? 0 : 1)}
                </th>
                <td className={cell}>{paceFromSpeed((vma * share) / 100)}</td>
                {REP_DISTANCES.map((meters) => (
                  <td key={meters} className={cell}>
                    {formatDuration(repSeconds(vma, share, meters))}
                  </td>
                ))}
                {REP_DURATIONS.map((seconds) => (
                  <td key={seconds} className={`${cell} text-muted-foreground`}>
                    {Math.round(repMeters(vma, share, seconds))} m
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
