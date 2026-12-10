import { visit } from './exact-math.mjs';
import { numberNode, operation, variableNode } from './analysis-algebra.mjs';

export const realLine = { left: null, right: null, leftClosed: false, rightClosed: false };
export const interval = (left, right, leftClosed = false, rightClosed = false) => ({ left, right, leftClosed, rightClosed });
export const singleton = value => interval(value, value, true, true);

export function sampleBetween(math, left, right) {
  if (left === null && right === null) return '0';
  if (left === null) return math.simplify(`(${right})-1`);
  if (right === null) return math.simplify(`(${left})+1`);
  return math.simplify(`((${left})+(${right}))/2`);
}

export function contains(math, range, value) {
  const lower = range.left === null ? 1 : math.compare(value, range.left);
  const upper = range.right === null ? -1 : math.compare(value, range.right);
  return (lower > 0 || (lower === 0 && range.leftClosed)) && (upper < 0 || (upper === 0 && range.rightClosed));
}

export function unionIntervals(math, intervals) {
  const compare = (a, b, infinity) => a === b ? 0 : a === null ? infinity : b === null ? -infinity : math.compare(a, b);
  const ordered = [...intervals].sort((a, b) => compare(a.left, b.left, -1) || Number(b.leftClosed) - Number(a.leftClosed));
  const merged = [];
  for (const next of ordered) {
    const last = merged.at(-1);
    if (!last) { merged.push({ ...next }); continue; }
    const gap = last.right === null || next.left === null ? -1 : math.compare(next.left, last.right);
    if (gap < 0 || (gap === 0 && (last.rightClosed || next.leftClosed))) {
      const ends = compare(last.right, next.right, 1);
      if (ends < 0) { last.right = next.right; last.rightClosed = next.rightClosed; }
      else if (ends === 0) last.rightClosed ||= next.rightClosed;
    } else merged.push({ ...next });
  }
  return merged;
}

export function intervalsText(math, intervals) {
  if (!intervals.length) return { plain: '∅', tex: '\\varnothing' };
  if (intervals.length === 1 && intervals[0].left === null && intervals[0].right === null) return { plain: 'ℝ', tex: '\\mathbb{R}' };
  const format = (range, render, negativeInfinity, positiveInfinity, braces) => {
    if (range.left !== null && range.left === range.right) return `${braces[0]}${render(range.left)}${braces[1]}`;
    const left = range.left === null ? negativeInfinity : render(range.left);
    const right = range.right === null ? positiveInfinity : render(range.right);
    return `${range.leftClosed ? '[' : '('}${left}, ${right}${range.rightClosed ? ']' : ')'}`;
  };
  return {
    plain: intervals.map(range => format(range, value => value, '−∞', '+∞', ['{', '}'])).join(' ∪ '),
    tex: intervals.map(range => format(range, math.tex, '-\\infty', '+\\infty', ['\\{', '\\}'])).join('\\cup '),
  };
}

export function domainConditions(math, trees) {
  const conditions = [];
  const add = (node, relation) => {
    const expression = math.source(node);
    if (!conditions.some(condition => condition.expression === expression && condition.relation === relation)) {
      conditions.push({ node, relation, expression });
    }
  };
  for (const tree of trees) visit(tree, node => {
    if (node.op === '/') add(node.right, '!=');
    if (node.op === '^') {
      const exponent = math.source(node.right);
      const ratio = math.rationalParts(exponent);
      if (!ratio) {
        const positive = math.sign(exponent) === 1;
        add(node.left, positive ? '>=' : '>');
      } else if (ratio[1] % 2n === 0n) add(node.left, ratio[0] > 0n ? '>=' : '>');
      else if (ratio[0] <= 0n) add(node.left, '!=');
    }
    if (node.call === 'sqrt') add(node.args[0], '>=');
    if (node.call === 'nroot') {
      const angle = math.rationalParts(math.source(node.args[1]));
      if (angle?.[1] !== 1n || angle[0] <= 0n) add(node.args[1], 'index');
      if (angle?.[1] === 1n && angle[0] % 2n === 0n) add(node.args[0], '>=');
      if (!angle) conditions.push({ node: node.args[0], index: node.args[1], relation: 'root', expression: math.source(node.args[0]) });
    }
    if (['ln', 'lg', 'log'].includes(node.call)) {
      add(node.args.at(-1), '>');
      if (node.call === 'log') {
        add(node.args[0], '>');
        add(operation('-', node.args[0], numberNode(1)), '!=');
      }
    }
    if (node.call === 'tan') add({ call: 'cos', args: node.args }, '!=');
    if (node.call === 'asin' || node.call === 'acos') {
      add(operation('+', numberNode(1), node.args[0]), '>=');
      add(operation('-', numberNode(1), node.args[0]), '>=');
    }
  });
  return conditions;
}

export function testConditions(math, conditions, variables) {
  try {
    let unknown = false;
    for (const condition of conditions) {
      const value = math.at(condition.node, variables);
      if (condition.relation === 'index') {
        const index = math.rationalParts(value);
        if (!index || index[1] !== 1n || index[0] <= 0n) return false;
        continue;
      }
      const sign = math.sign(value);
      if (sign === undefined) { unknown = true; continue; }
      if (condition.relation === 'root') {
        const index = math.rationalParts(math.at(condition.index, variables));
        if (!index || index[1] !== 1n || index[0] <= 0n || (index[0] % 2n === 0n && sign < 0)) return false;
      } else if (condition.relation === '!=' ? sign === 0 : condition.relation === '>' ? sign <= 0 : sign < 0) return false;
    }
    return unknown ? undefined : true;
  } catch { return false; }
}

export function describeConditions(math, conditions) {
  return conditions.map(({ expression, relation }) => {
    if (relation === 'index') return { plain: `${expression} 为正整数`, tex: `${math.tex(expression)}\\in\\mathbb{Z}_{>0}` };
    if (relation === 'root') return { plain: '根指数为偶数时，被开方数非负', tex: '' };
    const sign = { '!=': '\\ne', '>=': '\\ge', '>': '>' }[relation];
    return { plain: `${expression}${relation}0`, tex: `${math.tex(expression)} ${sign} 0` };
  });
}

export function conditionIntervals(math, conditions) {
  const boundary = [];
  for (const { node, relation, expression } of conditions) {
    if (math.constant(expression)) continue;
    if (relation === 'index' || relation === 'root') return undefined;
    const rational = math.rational(node);
    if (!rational) return undefined;
    for (const part of rational) {
      const solutions = math.solvePolynomial(part);
      if (!solutions?.complete) return undefined;
      boundary.push(...solutions.roots);
    }
  }
  const critical = math.ordered(boundary);
  const ranges = [];
  for (let i = 0; i <= critical.length; i++) {
    const left = critical[i - 1] ?? null, right = critical[i] ?? null;
    const test = testConditions(math, conditions, { x: sampleBetween(math, left, right) });
    if (test === undefined) return undefined;
    if (test) ranges.push(interval(left, right));
  }
  for (const x of critical) {
    const test = testConditions(math, conditions, { x });
    if (test === undefined) return undefined;
    if (test) ranges.push(singleton(x));
  }
  return unionIntervals(math, ranges);
}

export function makeSource(math, formula) {
  const right = formula.right;
  const left = formula.left ?? variableNode('y');
  return {
    ...formula, left,
    expression: math.source(right),
    equation: math.source(operation('-', left, right)),
    conditions: domainConditions(math, [left, right]),
  };
}
