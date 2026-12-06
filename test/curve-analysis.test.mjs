import assert from 'node:assert/strict';
import test from 'node:test';
import cas from 'nerdamer';
import { createCurveAnalysis } from '../src/ui/curve-analysis.mjs';

const calculate = createCurveAnalysis(cas);
const analyze = (command, formulas, preferences) => calculate({
  command, formulas: [formulas].flat(), preferences, range: [-6, 6],
});
const values = result => result.answers.map(answer => answer.plain);
const proof = result => result.steps.map(step => [step.text, step.tex, step.plain].join(' ')).join('\n');

test('keeps a general implicit plot out of the exact intersection solver', () => {
  assert.throws(() => analyze('Intersect', ['tan(x^2+y^2)=1', 'y=0']), /隐式曲线目前提供绘图/);
});

test('quadratic intersections return exact coordinates and honor the chosen derivation', () => {
  const curves = ['y=x²', 'y=x+2'];
  const byFactor = analyze('Intersect', curves);
  const bySquare = analyze('Intersect', curves, { analysisQuadratic: 'square' });
  const byFormula = analyze('Intersect', curves, { analysisQuadratic: 'formula' });
  for (const result of [byFactor, bySquare, byFormula]) {
    assert.equal(result.status, 'exact');
    assert.deepEqual(values(result), ['(-1, 1)', '(2, 4)']);
    assert.deepEqual(result.markers, [{ type: 'point', x: -1, y: 1 }, { type: 'point', x: 2, y: 4 }]);
    assert.match(proof(result), /回代原式/);
  }
  assert.match(proof(byFactor), /零乘积/);
  assert.match(proof(bySquare), /完全平方/);
  assert.match(proof(byFormula), /判别式/);
});

test('factorization solves higher-degree products and preserves exact fractional and radical roots', () => {
  assert.deepEqual(values(analyze('Root', '(x-1)^2*(x^2-4)')), ['(-2, 0)', '(1, 0)', '(2, 0)']);
  assert.deepEqual(values(analyze('Root', '0.125*x-0.25')), ['(2, 0)']);
  const radicals = analyze('Root', 'x^2-1/2');
  assert.equal(radicals.status, 'exact');
  assert.equal(radicals.markers.length, 2);
  assert.match(radicals.answers[0].tex, /\\sqrt/);
});

test('real solutions exclude holes and roots introduced by squaring', () => {
  const hole = analyze('Intersect', ['y=(x^2-1)/(x-1)', 'y=2']);
  assert.equal(hole.status, 'none');
  assert.equal(hole.markers.length, 0);
  assert.match(proof(hole), /定义域/);
  assert.deepEqual(values(analyze('Range', '(x^2-1)/(x-1)')), ['(−∞, 2) ∪ (2, +∞)']);
  const radical = analyze('Intersect', ['y=sqrt(x)', 'y=x-2']);
  assert.deepEqual(values(radical), ['(4, 2)']);
  assert.match(proof(radical), /两边平方[\s\S]*舍去/);
  assert.deepEqual(values(analyze('Root', 'nroot(x,3)+2')), ['(-8, 0)']);
});

test('systems support substitution and elimination, including vertical equations and exceptional coefficients', () => {
  const circle = 'x^2+y^2=25';
  const bySubstitution = analyze('Intersect', [circle, 'x+y=7']);
  assert.deepEqual(values(bySubstitution), ['(3, 4)', '(4, 3)']);
  assert.deepEqual(values(analyze('Intersect', [circle, 'x=3'])), ['(3, -4)', '(3, 4)']);
  assert.deepEqual(values(analyze('Intersect', ['xy=1', 'xy+x=2'])), ['(1, 1)']);
  const byElimination = analyze('Intersect', [circle, 'x^2+(y-6)^2=25'], { analysisElimination: 'eliminate' });
  assert.deepEqual(values(byElimination), ['(-4, 3)', '(4, 3)']);
  assert.match(proof(byElimination), /相减，消去/);
  assert.equal(analyze('Intersect', ['x=1', 'x=2']).status, 'none');
});

test('translated, vertical and rotated conics give exact geometry in the original coordinates', () => {
  assert.deepEqual(values(analyze('Focus', 'x^2/25+y^2/9=1')), ['(-4, 0)', '(4, 0)']);
  assert.deepEqual(values(analyze('Focus', 'x^2/9+(y+1)^2/25=1')), ['(0, -5)', '(0, 3)']);
  const rotated = analyze('Focus', 'xy=1');
  assert.equal(rotated.status, 'exact');
  assert.equal(rotated.markers.length, 2);
  assert.match(proof(rotated), /消去 xy 项/);
  assert.match(rotated.answers[0].tex, /\\sqrt\{2\}/);
  assert.deepEqual(values(analyze('Asymptote', 'xy=1')), ['x = 0', 'y = 0']);
  const asymptotes = analyze('Asymptote', 'x^2/4-y^2/9=1', { analysisAsymptote: 'distance' });
  assert.deepEqual(values(asymptotes), ['y = (3/2)*x', 'y = (-3/2)*x']);
  assert.equal(asymptotes.markers.length, 2);
  assert.match(proof(asymptotes), /点到候选渐近线的距离/);
  assert.deepEqual(values(analyze('Focus', 'y=x^2')), ['(0, 1/4)']);
  assert.deepEqual(values(analyze('Directrix', 'y=x^2')), ['y = -1/4']);
  assert.deepEqual(values(analyze('Radius', '(x-3)^2+(y+1)^2=9')), ['3']);
});

test('derivative signs distinguish stationary points, corners and strict extrema', () => {
  assert.deepEqual(values(analyze('Extremum', 'x^3-3*x')), ['(-1, 2)', '(1, -2)']);
  assert.equal(analyze('Extremum', 'x^3').status, 'none');
  assert.deepEqual(values(analyze('Extremum', 'abs(x)')), ['(0, 0)']);
  assert.deepEqual(values(analyze('Monotonicity', 'x^3')), ['ℝ']);
  const difference = analyze('Monotonicity', '(x+1)/(x-1)', { analysisMonotonicity: 'difference' });
  assert.match(proof(difference), /作差、通分/);
  assert.deepEqual(values(difference), ['(−∞, 1) ∪ (1, +∞)']);
});

test('basic functions report exact domains, ranges, parity, periods and asymptotes', () => {
  assert.deepEqual(values(analyze('Domain', 'sqrt(x^2-4)/(x-3)')), ['(−∞, -2] ∪ [2, 3) ∪ (3, +∞)']);
  assert.deepEqual(values(analyze('Range', 'sqrt(x-1)')), ['[0, +∞)']);
  assert.deepEqual(values(analyze('Range', 'x+1/x')), ['(−∞, -2] ∪ [2, +∞)']);
  assert.deepEqual(values(analyze('Range', '-2*cos(2*x)+3')), ['[1, 5]']);
  assert.deepEqual(values(analyze('Parity', 'nroot(x,3)')), ['奇函数。']);
  assert.deepEqual(values(analyze('Period', 'tan(2*x-pi)')), ['(1/2)*pi']);
  assert.deepEqual(values(analyze('Asymptote', 'ln(x-2)+4')), ['x = 2']);
  assert.deepEqual(values(analyze('Asymptote', 'x+1/x')), ['x = 0', 'y = x']);
});

test('general solutions, no real solutions, coincidences and unresolved equations stay distinct', () => {
  const periodic = analyze('Intersect', ['y=sin(x)', 'y=cos(x)']);
  assert.equal(periodic.status, 'infinite');
  assert.match(values(periodic)[0], /\(1\/4\)\*pi \+ k·pi/);
  assert.ok(periodic.markers.every(({ x, y }) => Math.abs(Math.sin(x) - y) < 1e-12 && Math.abs(Math.cos(x) - y) < 1e-12));
  assert.equal(analyze('Root', 'x^2+1').status, 'none');
  assert.equal(analyze('Intersect', ['y=x^2', 'y=x*x']).status, 'infinite');
  const unresolved = analyze('Intersect', ['y=exp(x)', 'y=3*x']);
  assert.equal(unresolved.status, 'partial');
  assert.match(values(unresolved)[0], /e\^x/);
  assert.deepEqual(unresolved.markers, []);
});
