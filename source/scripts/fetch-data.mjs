// Downloads BigSolDB 2.0 (CC BY 4.0, doi:10.5281/zenodo.15094979) into the git-ignored data/ folder.
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';

const url = 'https://zenodo.org/api/records/15094979/files/BigSolDBv2.0.csv/content';
const res = await fetch(url);
if (!res.ok) throw new Error(`Download failed: ${res.status}`);
const body = Buffer.from(await res.arrayBuffer());
const md5 = createHash('md5').update(body).digest('hex');
if (md5 !== '1e6d8a510387746e9faab5f39dc46317') throw new Error(`Unexpected checksum ${md5}`);
await mkdir('data', { recursive: true });
await writeFile('data/BigSolDBv2.0.csv', body);
console.log(`Saved ${body.length} bytes to data/BigSolDBv2.0.csv`);
