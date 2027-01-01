import { type RouteSport, gpxSport, isRouteSport } from '@openathlete/shared';

/** The sport a GPX file names, if it is one with routes: to start from */
export async function gpxFileSport(file: File): Promise<RouteSport | null> {
  try {
    const gpx = new DOMParser().parseFromString(
      await file.text(),
      'application/xml',
    );
    // The API takes a track before a route too
    const type =
      gpx.querySelector('trk > type') ?? gpx.querySelector('rte > type');
    const sport = gpxSport(type?.textContent ?? undefined);
    return sport && isRouteSport(sport) ? sport : null;
  } catch {
    // Unreadable here: the API says why
    return null;
  }
}
