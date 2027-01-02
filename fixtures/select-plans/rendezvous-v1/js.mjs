import {readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

const [root, source, output] = process.argv.slice(2);
const frontend = pathToFileURL(join(root, 'src/live-select-compiler-v1.mjs'));
const {compileLiveSelectV1} = await import(frontend);
writeFileSync(output, compileLiveSelectV1(readFileSync(source, 'utf8')), {flag:'wx'});
const guest = await import(pathToFileURL(output));
try {
  console.log(String(await guest.main()));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
