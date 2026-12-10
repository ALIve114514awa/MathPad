import assert from 'node:assert/strict';
import test from 'node:test';
import cas from 'nerdamer';
import { connectionState, parsePointInput, twoPointEquation } from '../src/ui/construction.mjs';
import { calculateConnection, calculateConstruction } from '../src/ui/construction-calculation.mjs';

function calculate(type, values, method) {
  return calculateConstruction(cas, { type, method, values });
}

test('point notation separates only the outer coordinates and retains real exact inputs', () => {
  const point = parsePointInput('（1/2，sqrt(2)）');
  assert.deepEqual(point, { x: '1/2', y: 'sqrt(2)' });
  assert.equal(parsePointInput('(log(2, 8))'), undefined);
  assert.equal(parsePointInput('(x+1)*(log(2, 8)+x)'), undefined);
  assert.deepEqual(parsePointInput('(log(2, 8), pi)'), { x: 'log(2,8)', y: 'pi' });
  assert.throws(() => parsePointInput('(1,2,3)'), /两个坐标/);
  const result = calculate('point', point);
  assert.equal(result.coords[0], 0.5);
  assert.ok(Math.abs(result.coords[1] - Math.sqrt(2)) < 1e-12);
  assert.deepEqual(result.expressions, ['1/2', 'sqrt(2)']);
  assert.deepEqual(calculate('point', { x: '0.125', y: '-.2' }).expressions, ['1/8', '-1/5']);
  for (const x of ['x', 'sqrt(-1)', '1/0', 'tan(pi/2)']) {
    assert.throws(() => calculate('point', { x, y: '1' }), { field: 'x' });
  }
});

test('construction conditions produce equations in the existing plot syntax', () => {
  const centered = { h: '0', k: '0' };
  const examples = [
    ['line', { x1: '0', y1: '0', x2: '0', y2: '1' }, 'x=0'],
    ['line', { slope: '-2', intercept: '3' }, 'y=(-2)*x+3', 'slope'],
    ['circle', { h: '1', k: '-1', radius: 'sqrt(2)' }, '(x-1)^2+(y+1)^2=2'],
    ['parabola', { h: '1', k: '2', direction: 'up', px: '3', py: '6' }, 'y=(x-1)^2+2'],
    ['parabola', { ...centered, direction: 'left', px: '-1', py: '1' }, 'x=-y^2'],
    ['ellipse', { ...centered, a: '5', b: '3', axis: 'horizontal' }, 'x^2/25+y^2/9=1'],
    ['hyperbola', { ...centered, a: '3', b: '2', axis: 'vertical' }, 'y^2/9-x^2/4=1'],
    ['absolute', { h: '1', k: '-2', a: '1' }, 'y=abs((x-1))-2'],
    ['exponential', { ...centered, base: '2', a: '1' }, 'y=2^(x)'],
    ['logarithm', { ...centered, base: '2', a: '1' }, 'y=log(2,x)'],
    ['sin', { ...centered, k: '1', a: '2', period: 'π' }, 'y=2*sin(2*x)+1'],
    ['cos', { ...centered, a: '1', period: '2*π' }, 'y=cos(x)'],
    ['tan', { ...centered, a: '1', period: 'π' }, 'y=tan(x)'],
  ];
  for (const [kind, values, expected, method] of examples) {
    assert.equal(calculate(kind, values, method).formula, expected, kind);
  }
});

test('inconsistent construction conditions identify the field to correct', () => {
  const origin = { h: '0', k: '0' };
  assert.throws(() => calculate('line', { x1: '1/2', x2: '0.5', y1: '1', y2: '1' }), { field: 'x2' });
  assert.throws(() => calculate('circle', { ...origin, radius: '-1' }), { field: 'radius' });
  assert.throws(() => calculate('parabola', { ...origin, direction: 'up', px: '1', py: '-1' }), { field: 'py' });
  assert.throws(() => calculate('ellipse', { ...origin, a: '2', b: '2', axis: 'vertical' }), { field: 'b' });
  assert.throws(() => calculate('logarithm', { ...origin, a: '1', base: '1' }), { field: 'base' });
  assert.throws(() => calculate('cos', { ...origin, a: '1', period: '0' }), { field: 'period' });
});

test('adjustable arcs become segments only when the control point lies between distinct endpoints', () => {
  const a = [-1, 0], b = [1, 0];
  assert.equal(connectionState('line', [a, b]), 'line');
  assert.equal(connectionState('adjustable', [a, [0, 0], b]), 'segment');
  assert.equal(connectionState('adjustable', [a, [0, 1], b]), 'arc');
  assert.equal(connectionState('adjustable', [a, [2, 0], b]), 'collinear');
  assert.equal(connectionState('arc', [a, [0, 0], b]), 'collinear');
  assert.equal(connectionState('arc', [a, b, b]), 'coincident');
});

test('line and segment share exact slope and intercept, including vertical lines and reversed bounds', () => {
  const equation = (kind, a, b) => calculateConnection(cas, { kind, points: [{ label: 'A', expressions: a }, { label: 'B', expressions: b }] }).equation;
  assert.equal(equation('line', ['0', '0'], ['3', '1']), 'y = x/3');
  assert.equal(equation('segment', ['3', '1'], ['0', '0']), 'y = x/3，0 ≤ x ≤ 3');
  assert.equal(equation('segment', ['1/8', 'sqrt(2)'], ['1/8', '-1']), 'x = 1/8，-1 ≤ y ≤ sqrt(2)');
  assert.match(equation('line', ['0', '1/8'], ['0', '0.125']), /重合/);
  assert.equal(equation('segment', ['1000000000000000', '1'], ['1000000000000001', '2']),
    'y = x − 999999999999999，1000000000000000 ≤ x ≤ 1000000000000001');
});

test('graph-only positions contribute symbolic coordinates and a separate drawing formula', () => {
  const b = { label: 'B', coords: [3.12345, 1.6789] };
  const a = { label: 'A', expressions: ['0', '0'] };
  assert.match(twoPointEquation('line', [a, b]), /x_B.*y_B.*A ≠ B/);
  assert.equal(twoPointEquation('segment', [a, b]), '(x, y) = (1 − t)(0, 0) + t(x_B, y_B)，0 ≤ t ≤ 1');
  const result = calculateConstruction(cas, {
    type: 'circle', values: { radius: '0.125' }, references: { h: b },
  });
  assert.equal(result.formula, '(x-x_B)^2+(y-y_B)^2=1/64');
  assert.doesNotMatch(result.drawFormula, /[xy]_B/);
});
