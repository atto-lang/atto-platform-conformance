import {readFileSync, mkdirSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';

const template = readFileSync(new URL('../fixtures/borrowed-string-extraction-v1/explicit.atto', import.meta.url), 'utf8');
const operations = [
  ['copy', 'return copy! self.name;', 'run'],
  ['deep', 'return copy!! self.name;', 'run'],
  ['snapshot', 'val String s = copy! self.name; return s;', 'run'],
  ['compare', 'if self.name == "Ada"; then return copy! self.name; fi return "bad";', 'run'],
  ['grouped', 'return copy! (self.name);', 'run'],
  ['implicit', 'return self.name;', 'borrowed_field'],
  ['local', 'val String s = self.name; return s;', 'borrowed_field'],
  ['inferred', 'val s = self.name; return s;', 'borrowed_field'],
  ['cast', 'return self.name as String;', 'borrowed_field'],
  ['branch', 'if self.age == 42; then return self.name; fi return "bad";', 'borrowed_field'],
  ['take', 'return take! self.name;', 'transfer'],
  ['move', 'return move! self.name;', 'transfer'],
  ['share', 'return share! self.name;', 'share'],
  ['legacy-share', 'return rt share self.name;', 'share'],
];

export function cases() {
  const out = [];
  for (const field of ['val', 'let']) {
    for (const receiver of ['implicit', 'exclusive']) {
      for (const [op, body, verdict] of operations) {
        const source = template.replace('pub val String name', 'pub ' + field + ' String name')
          .replace('pub label()', receiver === 'exclusive' ? 'pub label(mut self)()' : 'pub label()')
          .replace('val Profile p', 'let mut Profile p')
          .replace('return copy! self.name;', body);
        out.push({id: [verdict, field, receiver, op].join('-'), source,
          expected: verdict === 'run' ? {exit: 42} : {reject: verdict, phase: 'ownership', artifact: false}});
      }
    }
  }
  if (new Set(out.map(c => c.source)).size !== 56) throw Error('Missing or duplicate variants');
  return out;
}

export function expandedCases() {
  return ['Ada', '', 'café東京'].flatMap((value, index) =>
    cases().map(({id, source, expected}) => ({
      id: id + '-' + index,
      source: source.replaceAll('"Ada"', JSON.stringify(value)),
      expected,
    })));
}

// Pass --expanded after the new directory to materialize all 168 Java inputs.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = process.argv[2];
  if (!dir) throw Error('Supply a new output directory');
  mkdirSync(dir);
  const entries = (process.argv[3] === "--expanded" ? expandedCases() : cases()).map(({id, source, expected}) => {
    writeFileSync(join(dir, id + '.atto'), source);
    return {id, path: id + '.atto', expected};
  });
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify(entries, null, 2) + '\n');
}
