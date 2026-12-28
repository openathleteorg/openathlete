import L from 'leaflet';

import { TILE_ZOOM, groupTiles, tileRects } from '@openathlete/shared';

/** What the layer paints, each a set of tile keys; later ones go on top */
export interface TileShade {
  tiles: ReadonlySet<number>;
  fill: string;
}

/** Below this many pixels a side, a tile gets no outline: it would be all line */
const MIN_OUTLINED_PX = 12;

/**
 * The visited tiles over the map, painted on the map's own tiles: thousands
 * of squares cost a few rectangles per tile on screen, at any zoom.
 */
export class TileExplorerLayer extends L.GridLayer {
  /** The tiles under each map tile, per zoom, reckoned on first use */
  private readonly groups = new Map<number, Map<number, number[]>[]>();

  constructor(
    private readonly shades: TileShade[],
    private readonly outline: string,
  ) {
    super({ updateWhenZooming: false });
  }

  private groupsAt(zoom: number) {
    let groups = this.groups.get(zoom);
    if (!groups) {
      groups = this.shades.map(({ tiles }) => groupTiles(tiles, zoom));
      this.groups.set(zoom, groups);
    }
    return groups;
  }

  override createTile(coords: L.Coords): HTMLElement {
    const canvas = document.createElement('canvas');
    const { x: width, y: height } = this.getTileSize();
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) return canvas;
    const groups = this.groupsAt(coords.z);
    // Zoomed in, a tile of the grid spans several map tiles: only those on
    // its west and north edges carry its outline
    const span = 2 ** Math.max(0, coords.z - TILE_ZOOM);
    this.shades.forEach(({ tiles, fill }, index) => {
      context.fillStyle = fill;
      context.strokeStyle = this.outline;
      for (const { left, top, size } of tileRects(
        coords,
        width,
        tiles,
        groups[index],
      )) {
        context.fillRect(left, top, size, size);
        if (index > 0 || size < MIN_OUTLINED_PX) continue;
        context.beginPath();
        if (coords.x % span === 0) {
          context.moveTo(left + 0.5, top);
          context.lineTo(left + 0.5, top + size);
        }
        if (coords.y % span === 0) {
          context.moveTo(left, top + 0.5);
          context.lineTo(left + size, top + 0.5);
        }
        context.stroke();
      }
    });
    return canvas;
  }
}
