import { readFile } from 'fs/promises';
import { dirname, resolve } from 'path';
import { fileURLToPath } from 'node:url';

const dir = dirname(fileURLToPath(import.meta.url));
console.log((await readFile(resolve(dir, 'asset.txt'), 'utf8')).trim());
