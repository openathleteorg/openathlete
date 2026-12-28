import { readFile } from 'node:fs/promises';

import { reader } from './people';

/** For the tests: the people's files read from the disk, not a server */
export const readFromDisk = () => {
  reader.read = async (url) => new Uint8Array(await readFile(`.${url}`)).buffer;
};
