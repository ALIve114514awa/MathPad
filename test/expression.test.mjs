import assert from 'node:assert/strict';
import test from 'node:test';
import { compileFormula } from '../src/ui/expression.mjs';

test('compiles handwritten and typed notation through the same plot grammar', () => {
  assert.deepEqual(compileFormula('y = x²'), { kind: 'function', polynomial: true, expression: '(x^2)' });
  assert.deepEqual(compileFormula('f(x) = ((1)/(2))x−3'), {
    kind: 'function', polynomial: true, expression: '(((1/2)*x)-3)',
  });
  assert.deepEqual(compileFormula('y=−x²+2x'), {
    kind: 'function', polynomial: true, expression: '((-(x^2))+(2*x))',
  });
  assert.equal(compileFormula('g(x) = |x-1| + log(2,x) + sqrt(x)').polynomial, false);
  assert.equal(compileFormula('y=sin(2πx)').expression, 'sin(((2*π)*x))');
});

test('keeps both variables and the equality in conics', () => {
  assert.deepEqual(compileFormula('x^2/25+y²/9=1'), {
    kind: 'equation', polynomial: true, expression: '(((x^2)/25)+((y^2)/9))=1',
  });
  assert.equal(compileFormula('y² = 4x').kind, 'equation');
  assert.equal(compileFormula('x=3').kind, 'equation');
  assert.equal(compileFormula('y=1/(x-1)').polynomial, false);
});

test('rejects malformed formulas, arbitrary commands and unsupported variables', () => {
  for (const invalid of ['x^', 'y=sin()', 'y=|x', 'y=x=3', 'y=a*x+b', 'Delete(mp1)', 'x+y', '1=1']) {
    assert.throws(() => compileFormula(invalid), invalid);
  }
});

test('compiles general implicit equations with the original denominators and function arguments', () => {
  for (const source of ['tan((x)^(2)+(y)^(2))=1', 'x^3+y^2=0', 'sqrt(x+y)=x-y', 'ln(x-y)=0', '2*x^(-2)+4*y^(-2)=3']) {
    assert.equal(compileFormula(source).kind, 'implicit', source);
  }
  assert.deepEqual(compileFormula('((2)/((x)^(2)))+((4)/((y)^(2)))=3'), {
    kind: 'implicit', polynomial: false, expression: '((2/(x^2))+(4/(y^2)))=3',
  });
  assert.equal(compileFormula('x^2/2+y^2/4=3').kind, 'equation');
  assert.equal(compileFormula('y=2*abs(x)/sqrt(3*x^2-2)').kind, 'function');
  assert.equal(compileFormula('y=-2*abs(x)/sqrt(3*x^2-2)').kind, 'function');
});

test('keeps jumps of the sign function off the implicit plot path', () => {
  assert.throws(() => compileFormula('sgn(x-y)=1/2'), /符号函数的跳变/);
  assert.throws(() => compileFormula('sin(sgn(x+y))=0'), /符号函数的跳变/);
  assert.throws(() => compileFormula('x^2+y^2=sgn(x)^0'), /符号函数的跳变/);
  assert.equal(compileFormula('x^2+y^2=sgn(2)').kind, 'equation');
  assert.equal(compileFormula('y=sgn(x)').kind, 'function');
});
