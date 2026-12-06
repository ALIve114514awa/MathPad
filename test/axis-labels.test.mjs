import assert from 'node:assert/strict';
import test from 'node:test';
import { getAxisLabels } from '../src/ui/axis-labels.mjs';

test('decimal zoom levels place reduced fractions at the actual tick positions', () => {
  const bounds = { xMin: -1, yMin: -1, width: 800, height: 800, invXscale: 1 / 400, invYscale: 1 / 400 };
  const { distances, labels } = getAxisLabels(bounds);
  assert.deepEqual(distances, [1 / 5, 1 / 5]);
  assert.equal(labels.filter(label => label.text === '0').length, 1);
  assert.ok(labels.some(label => label.text === '1/5' && Math.abs(label.left - 480) < 1e-9 && label.top === 400));
  assert.ok(labels.some(label => label.text === '2/5' && label.left === 400 && Math.abs(label.top - 240) < 1e-9));
  assert.ok(labels.some(label => label.text === '−1/5'));
  assert.ok(labels.every(label => !label.text.includes('.')));
});
