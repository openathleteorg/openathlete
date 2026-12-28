// A stand-in for Open-Meteo's forecast, archive and place search APIs for the
// end-to-end tests: the API reaches it through OPEN_METEO_BASE_URL. Every
// hour and every day have the same weather, so tests can assert exact values.
import { createServer } from 'node:http';

const WEATHER = {
  temperature_2m: [15, '°C'],
  apparent_temperature: [14, '°C'],
  relative_humidity_2m: [60, '%'],
  precipitation: [0, 'mm'],
  rain: [0, 'mm'],
  snowfall: [0, 'cm'],
  cloudcover: [25, '%'],
  windspeed_10m: [10, 'km/h'],
  windgusts_10m: [20, 'km/h'],
  shortwave_radiation: [300, 'W/m²'],
  sunshine_duration: [3600, 's'],
  is_day: [1, ''],
};

const DAILY = {
  temperature_2m_max: [18, '°C'],
  temperature_2m_min: [9, '°C'],
  weather_code: [1, 'wmo code'],
};

function send(response, status, body) {
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(JSON.stringify(body));
}

function hoursBetween(startDate, endDate) {
  const hours = [];
  const last = Date.parse(`${endDate}T23:00Z`);
  for (let t = Date.parse(`${startDate}T00:00Z`); t <= last; t += 3600_000) {
    hours.push(new Date(t).toISOString().slice(0, 16));
  }
  return hours;
}

/** The days the API answers: today first, as many as were asked for. */
function daysFromToday(count) {
  const dates = [];
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  for (let i = 0; i < count; i++) {
    dates.push(
      new Date(today.getTime() + i * 86_400_000).toISOString().slice(0, 10),
    );
  }
  return dates;
}

createServer((request, response) => {
  const url = new URL(request.url, 'http://fake-open-meteo');

  if (url.pathname === '/health') return send(response, 200, { ok: true });
  if (url.pathname === '/v1/search') {
    const name = url.searchParams.get('name') ?? '';
    return send(response, 200, {
      results: [
        {
          name,
          latitude: 51.05089,
          longitude: 13.73832,
          admin1: 'Sachsen',
          country: 'Deutschland',
        },
      ],
    });
  }
  if (url.pathname !== '/v1/forecast' && url.pathname !== '/v1/archive')
    return send(response, 404, { error: true, reason: 'Not found' });

  const params = url.searchParams;

  // The calendar asks for daily values only: no hourly, a week from today
  if (params.get('daily')) {
    const dates = daysFromToday(Number(params.get('forecast_days') ?? 7));
    const variables = params
      .get('daily')
      .split(',')
      .filter((name) => name in DAILY);
    return send(response, 200, {
      latitude: Number(params.get('latitude')),
      longitude: Number(params.get('longitude')),
      timezone: params.get('timezone') === 'auto' ? 'Europe/Berlin' : 'UTC',
      daily_units: Object.fromEntries([
        ['time', 'iso8601'],
        ...variables.map((name) => [name, DAILY[name][1]]),
      ]),
      daily: Object.fromEntries([
        ['time', dates],
        ...variables.map((name) => [
          name,
          dates.map(() => DAILY[name][0]),
        ]),
      ]),
    });
  }

  const startDate = params.get('start_date');
  const endDate = params.get('end_date') ?? startDate;
  if (!startDate || Number.isNaN(Date.parse(`${startDate}T00:00Z`)))
    return send(response, 400, { error: true, reason: 'start_date required' });

  const time = hoursBetween(startDate, endDate);
  const variables = (params.get('hourly') ?? '')
    .split(',')
    .filter((name) => name in WEATHER);
  send(response, 200, {
    latitude: Number(params.get('latitude')),
    longitude: Number(params.get('longitude')),
    timezone: 'UTC',
    hourly_units: Object.fromEntries([
      ['time', 'iso8601'],
      ...variables.map((name) => [name, WEATHER[name][1]]),
    ]),
    hourly: Object.fromEntries([
      ['time', time],
      ...variables.map((name) => [name, time.map(() => WEATHER[name][0])]),
    ]),
  });
}).listen(Number(process.env.PORT ?? 8080));
