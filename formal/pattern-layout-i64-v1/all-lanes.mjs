import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';

// Independent homogeneous three-i64-slot model. No allocation or compiler refinement claim.
const widths = Array.from({length: 11}, (_, i) => 2 ** i);
const cases = [
  ['byte_bounds', 'unsat', '(and (valid i f) (or (< (byte i f) 0) (> (+ (byte i f) 8) (* 8 cap))))'],
  ['byte_disjoint', 'unsat', '(and (valid i f) (valid j g) different (< (byte i f) (+ (byte j g) 8)) (< (byte j g) (+ (byte i f) 8)))'],
  ['inverse_row', 'unsat', '(and (valid i f) (distinct i (+ (* W (div (slot i f) STRIDE)) (mod (slot i f) W))))'],
  ['inverse_field', 'unsat', '(and (valid i f) (distinct f (div (mod (slot i f) STRIDE) W)))'],
  ['padding_disjoint', 'unsat', '(and (valid i f) (<= n j) (< j (* W blocks)) (<= 0 g) (< g 3) (= (slot i f) (slot j g)))'],
  ['store_preserves_other', 'unsat', '(and (valid i f) (valid j g) different (distinct (select (store mem (slot i f) v) (slot j g)) (select mem (slot j g))))'],
  ['roundup_fits_i64', 'unsat', '(> (+ n (- W 1)) 9223372036854775807)'],
  ['mutant_wrong_stride', 'sat', '(and (= n (+ W 1)) (valid i f) (valid j g) different (= (+ (* W (div i W)) (* W f) (mod i W)) (+ (* W (div j W)) (* W g) (mod j W))))'],
];
const results = [];
for (const w of widths) {
  const header = `(set-logic QF_AUFLIA)
(declare-const n Int)
(declare-const i Int)
(declare-const j Int)
(declare-const f Int)
(declare-const g Int)
(declare-const mem (Array Int Int))
(declare-const v Int)
(define-fun W () Int ${w})
(define-fun STRIDE () Int ${3*w})
(define-fun blocks () Int (div (+ n (- W 1)) W))
(define-fun cap () Int (* STRIDE blocks))
(define-fun valid ((r Int) (k Int)) Bool (and (<= 0 r) (< r n) (<= 0 k) (< k 3)))
(define-fun slot ((r Int) (k Int)) Int (+ (* STRIDE (div r W)) (* W k) (mod r W)))
(define-fun byte ((r Int) (k Int)) Int (* 8 (slot r k)))
(define-fun different () Bool (or (distinct i j) (distinct f g)))
(assert (and (<= 0 n) (<= (* 8 cap) 9223372036854775807)))
`;
  const model = header + cases.map(([label, , expr]) => `(echo "${label}")\n(push)(assert ${expr})(check-sat)(pop)\n`).join('');
  const p = spawnSync('z3', ['-in', '-smt2'], {input: model, encoding:'utf8', timeout:60000, maxBuffer:1024*1024});
  assert.equal(p.error, undefined);
  assert.equal(p.signal, null);
  assert.equal(p.status, 0, p.stderr);
  assert.equal(p.stderr, '');
  assert.deepEqual(p.stdout.trim().split(/\r?\n/), cases.flatMap(([label, verdict]) => [label, verdict]), `lane width ${w}`);
  results.push({width:w, sha256:createHash('sha256').update(model).digest('hex'), unsat:7, sat:1});
}
console.log(JSON.stringify({scope:'homogeneous model only; no guest or compiler refinement',results}, null, 2));
