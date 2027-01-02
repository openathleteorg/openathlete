import { useUnits } from '@/hooks/use-units';
import { m } from '@/paraglide/messages';
import { formatNumber } from '@/utils/number-format';
import { useMemo } from 'react';
import { Line, LineChart, XAxis, YAxis } from 'recharts';

import type { GetEventWeatherResponseDto } from '@openathlete/shared';

import { ChartContainer, ChartTooltip, ChartTooltipContent } from '../ui/chart';

interface P {
  samples: GetEventWeatherResponseDto['samples'];
}

export function WeatherHumidityChart({ samples }: P) {
  const units = useUnits();
  const data = useMemo(
    () => samples.map((s) => ({ x: s.distM, humidityPct: s.humidityPct })),
    [samples],
  );

  const xDomain: [number, number] = useMemo(() => {
    const min = data.length ? data[0].x : 0;
    const max = data.length ? data[data.length - 1].x : 0;
    return [min, max];
  }, [data]);

  return (
    <div className="flex flex-col gap-2">
      <div className="text-sm font-medium text-muted-foreground">
        {m.humidity()}
      </div>
      <ChartContainer config={{}} className="h-[140px] w-full">
        <LineChart data={data} syncId="weather">
          <XAxis
            type="number"
            dataKey="x"
            domain={xDomain}
            allowDataOverflow
            tickFormatter={(v) =>
              `${formatNumber(units.distanceValue(v), 1)} ${units.distanceLabel}`
            }
          />
          <YAxis hide />
          <Line
            type="monotone"
            dataKey="humidityPct"
            stroke="var(--chart-2)"
            dot={false}
            isAnimationActive={false}
          />
          <ChartTooltip
            content={
              <ChartTooltipContent
                formatter={(value) => (
                  <span className="text-foreground tabular-nums">
                    {Number(value).toFixed(0)} %
                  </span>
                )}
              />
            }
          />
        </LineChart>
      </ChartContainer>
    </div>
  );
}
