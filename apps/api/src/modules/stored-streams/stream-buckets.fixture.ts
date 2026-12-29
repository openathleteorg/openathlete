import { type Server, createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

/** The few S3 calls StreamBucketsService makes, kept in memory */
export class FakeS3 {
  readonly objects = new Map<string, Buffer>();
  /** Refuses every request */
  failing = false;
  /** Keeps something else than what was sent */
  altering = false;

  private readonly server: Server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      const body = Buffer.concat(chunks);
      const key = request.url!.split('?')[0].replace('/bucket/', '');
      const answer = (status: number, data: Buffer | string = '') =>
        response.writeHead(status).end(data);
      if (this.failing) return answer(403);
      if (request.method === 'PUT') {
        this.objects.set(key, this.altering ? Buffer.from('other') : body);
        return answer(200);
      }
      if (request.method === 'POST') {
        for (const [, name] of body.toString().matchAll(/<Key>(.*?)<\/Key>/g))
          this.objects.delete(name);
        return answer(200, '<DeleteResult></DeleteResult>');
      }
      const object = this.objects.get(key);
      return object ? answer(200, object) : answer(404);
    });
  });

  start = () =>
    new Promise<void>((resolve) => this.server.listen(0, '127.0.0.1', resolve));

  stop = () => {
    this.server.closeAllConnections();
    return new Promise((resolve) => this.server.close(resolve));
  };

  reset() {
    this.objects.clear();
    this.failing = false;
    this.altering = false;
  }

  env(prefix: string): Record<string, string> {
    const { port } = this.server.address() as AddressInfo;
    return {
      [`${prefix}_BUCKET`]: 'bucket',
      [`${prefix}_ACCESS_KEY_ID`]: 'key',
      [`${prefix}_SECRET_ACCESS_KEY`]: 'secret',
      [`${prefix}_ENDPOINT`]: `http://127.0.0.1:${port}`,
      [`${prefix}_REGION`]: 'test',
    };
  }
}
