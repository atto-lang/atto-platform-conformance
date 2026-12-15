import test from 'node:test';
import assert from 'node:assert/strict';
import {qualifyCapacityCertificate} from '../formal/capacity-certificate-v1.mjs';
test('closed atomic bundle capacity certificate agrees with independent graph oracle',()=>{assert.deepEqual(qualifyCapacityCertificate(),{"scope":"MODEL_ONLY","graphs":64,"certificates":1728,"dag":25,"accepted":123,"negative":20});});
