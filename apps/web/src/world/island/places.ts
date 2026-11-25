import { NODES } from './plan';
import type { RoadSegment } from './roads';
import { PLACE_NAMES } from './roadside';
import type { Place } from './segments';

/** The named places riders know, where the roads reach them */
export function placesOf(roads: RoadSegment[]): Place[] {
  return NODES.filter((node) => PLACE_NAMES[node.id]).map((node) => {
    const start = roads.find((road) => road.edge.from === node.id);
    const end = roads.find((road) => road.edge.to === node.id);
    const [x, z] = start
      ? [start.xs[0], start.zs[0]]
      : end
        ? [end.xs[end.xs.length - 1], end.zs[end.zs.length - 1]]
        : node.at;
    return { x, z, name: PLACE_NAMES[node.id], col: node.place === 'col' };
  });
}
