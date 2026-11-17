import { useEffect, useState, useSyncExternalStore } from 'react';

import { VirtualTrainer, VirtualTransport } from '../devices/virtual';
import { WebBluetoothTransport } from '../devices/web-bluetooth';
import { sensorHub } from '../hub';

/**
 * Dev mode, in development builds only (the page imports this file behind
 * import.meta.env.DEV, so production bundles do not contain it). It swaps
 * Bluetooth for virtual devices that speak real FTMS, and drives the legs:
 * sliders, or Page Up/Page Down for ±10 W (the arrows belong to the HUD).
 */
const trainer = new VirtualTrainer();
let ticker: ReturnType<typeof setInterval> | null = null;
const listeners = new Set<() => void>();
let version = 0;
const changed = () => {
  version += 1;
  listeners.forEach((listener) => listener());
};

function setVirtual(on: boolean) {
  if (ticker) clearInterval(ticker);
  ticker = null;
  if (on) {
    sensorHub.setTransport(new VirtualTransport(trainer));
    // Real trainers send Indoor Bike Data about 4 times a second
    ticker = setInterval(() => {
      trainer.tick(0.25);
      // The panel shows what the trainer was told (ERG, SIM)
      changed();
    }, 250);
  } else {
    sensorHub.setTransport(new WebBluetoothTransport());
  }
  changed();
}

function Slider({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}) {
  return (
    <label className="flex items-center gap-2">
      <span className="w-14">{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        value={value}
        onChange={(event) => {
          onChange(Number(event.target.value));
          changed();
        }}
        className="flex-1"
      />
      <span className="w-10 text-right tabular-nums">{value}</span>
    </label>
  );
}

export default function DevPanel() {
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => version,
  );
  const [open, setOpen] = useState(() =>
    new URLSearchParams(location.search).has('dev'),
  );
  const virtual = sensorHub.transportKind === 'virtual';

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.shiftKey && event.altKey && event.code === 'KeyD') {
        setOpen((value) => !value);
        return;
      }
      if (!virtual) return;
      if (event.code === 'PageUp' || event.code === 'PageDown') {
        event.preventDefault();
        const delta = event.code === 'PageUp' ? 10 : -10;
        trainer.state.powerW = Math.max(0, trainer.state.powerW + delta);
        changed();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [virtual]);

  if (!open) return null;
  const state = trainer.state;
  return (
    <div className="fixed top-1/2 right-4 z-50 -translate-y-1/2 w-72 space-y-2 rounded-lg bg-black/80 p-3 font-mono text-xs text-white shadow-lg">
      <div className="flex items-center justify-between">
        <span className="font-semibold">DEV · virtual devices</span>
        <button
          type="button"
          className="rounded bg-white/15 px-2 py-0.5"
          onClick={() => setVirtual(!virtual)}
        >
          {virtual ? 'on' : 'off'}
        </button>
      </div>
      {virtual && (
        <>
          <Slider
            label="power"
            value={state.powerW}
            min={0}
            max={1200}
            onChange={(v) => (state.powerW = v)}
          />
          <Slider
            label="cadence"
            value={state.cadenceRpm}
            min={0}
            max={140}
            onChange={(v) => (state.cadenceRpm = v)}
          />
          <Slider
            label="hr"
            value={state.heartRateBpm}
            min={40}
            max={210}
            onChange={(v) => (state.heartRateBpm = v)}
          />
          <div className="text-white/60">
            ERG {state.targetPowerW ?? '–'} W · SIM {state.gradePercent} % ·
            PgUp/PgDn ±10 W
          </div>
        </>
      )}
    </div>
  );
}
