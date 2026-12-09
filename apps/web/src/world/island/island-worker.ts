import { type IslandMessage, loadIsland, packIsland } from './island-data';

/**
 * Builds the island off the page: a second and a half of work the loading
 * screen used to stand still for. The page hears each stage, then what
 * the land measured, then everything placed on it (see
 * `loadIslandOffPage` in island-data.ts).
 */
const scope = self as unknown as {
  onmessage: ((event: MessageEvent<{ seed: number }>) => void) | null;
  postMessage(message: IslandMessage, transfer?: Transferable[]): void;
};

scope.onmessage = ({ data }) => {
  void loadIsland(
    data.seed,
    (stage) => scope.postMessage({ stage }),
    (land) => scope.postMessage({ land: land.measures() }),
  )
    .then((island) => {
      const dressing = packIsland(island);
      // The worker ends here: its arrays are given, not copied
      const { scenery, farmland, life } = dressing;
      scope.postMessage(
        { dressing },
        [scenery, farmland.trees, farmland.rows, farmland.bales, life]
          .flatMap((packed) => [packed.model.buffer, packed.at.buffer])
          .concat([farmland.walls.starts.buffer, farmland.walls.points.buffer]),
      );
    })
    .catch(() => scope.postMessage({ failed: true }));
};
