// Build-time entry point. Only publish output after validation and lowering.
import { readFileSync, writeFileSync } from 'node:fs';
import { lower, bind } from '../frontend.mjs';
import { pathToFileURL } from 'node:url';

const [backend, input, output, values, ...extra] = process.argv.slice(2);
if (!backend || !input || !output || extra.length) throw Error('expected EMITTER.mjs INPUT.atto OUTPUT [SUPERVISOR.json]');
const plan = bind(
  lower(readFileSync(input, 'utf8')),
  values === undefined ? undefined : JSON.parse(readFileSync(values, 'utf8')),
);
const { emit } = await import(pathToFileURL(backend));
writeFileSync(output, emit(plan), { flag: 'wx' });
