import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Plugin } from 'vite';

/**
 * The World explorer's captures, dev server only: the explorer posts a
 * screenshot and what it knows of the spot (camera, ground, roads, land),
 * saved side by side for a review of the map. Never in a build.
 * WORLD_CAPTURE_DIR sets the folder; /tmp/openathlete-world-captures by default
 */
export function worldCapturePlugin(): Plugin {
  const dir =
    process.env.WORLD_CAPTURE_DIR || '/tmp/openathlete-world-captures';
  return {
    name: 'world-capture',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__world-capture', (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end();
          return;
        }
        const chunks: Buffer[] = [];
        req.on('data', (chunk: Buffer) => chunks.push(chunk));
        req.on('end', () => {
          try {
            const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
              image: string;
              info: Record<string, unknown>;
            };
            mkdirSync(dir, { recursive: true });
            const stamp = new Date().toISOString().replace(/[:.]/g, '-');
            const base = path.join(dir, `capture-${stamp}`);
            const png = body.image.replace(/^data:image\/png;base64,/, '');
            writeFileSync(`${base}.png`, Buffer.from(png, 'base64'));
            writeFileSync(
              `${base}.json`,
              JSON.stringify({ ...body.info, image: `${base}.png` }, null, 2),
            );
            res.setHeader('content-type', 'application/json');
            res.end(JSON.stringify({ saved: `${base}.json` }));
          } catch (error) {
            res.statusCode = 400;
            res.end(String(error));
          }
        });
      });
    },
  };
}
