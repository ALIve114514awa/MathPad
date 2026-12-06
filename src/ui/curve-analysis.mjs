import { parseCurveFormula } from './expression.mjs';
import { analysisMethods, functionProperties } from './analysis-options.mjs';
import { createAnalysisMath, operation } from './analysis-algebra.mjs';
import { describeConditions, makeSource, testConditions } from './analysis-domain.mjs';
import { solveExpression } from './analysis-equations.mjs';
import { analyzeGeometry, eliminateEquations } from './analysis-conics.mjs';
import { analyzeFunction, naturalDomain } from './analysis-functions.mjs';

function makeResult(math, preferences, range) {
  const result = { status: 'exact', message: '', answers: [], steps: [], markers: [] };
  const step = (text, tex, plain) => result.steps.push({ text, tex, plain });
  const answer = (label, plain, tex) => result.answers.push({ label, plain, tex });
  const status = (key, message) => { result.status = key; result.message = message; };
  function markPoint(coordinates) {
    const [x, y] = coordinates.map(math.plotValue);
    if (x === undefined || y === undefined || result.markers.some(marker => marker.type === 'point' && marker.x === x && marker.y === y)) return;
    result.markers.push({ type: 'point', x, y });
  }
  function point(coordinates, label) {
    answer(label, ` (${coordinates.join(', ')})`.trim(), `\\left(${coordinates.map(math.tex).join(',\\ ')}\\right)`);
    markPoint(coordinates);
  }
  function markLine(coefficients) {
    const values = coefficients.map(math.plotValue);
    if (values.some(value => value === undefined) || (!values[0] && !values[1])) return;
    const divisor = Math.max(Math.abs(values[0]), Math.abs(values[1]));
    const [a, b, c] = values.map(value => value / divisor);
    if (Number.isFinite(c)) result.markers.push({ type: 'line', a, b, c });
  }
  function line(coefficients, label) {
    const [a, b, c] = coefficients;
    const vertical = math.equals(b);
    const expression = math.simplify(vertical ? `-(${c})/(${a})` : `-(${a})/(${b})*x-(${c})/(${b})`);
    const variable = vertical ? 'x' : 'y';
    answer(label, `${variable} = ${expression}`, `${variable}=${math.tex(expression)}`);
    markLine(coefficients);
  }
  function familyText({ start, period }) {
    return `${math.equals(start) ? '' : `${start} + `}k·${period}`;
  }
  function familyTex({ start, period }) {
    return `${math.equals(start) ? '' : `${math.tex(start)}+`}k${math.equals(period, 'pi') ? '\\pi' : `\\left(${math.tex(period)}\\right)`}`;
  }
  function family(pattern, label, relation = '=') {
    answer(label, `x ${relation === '=' ? '=' : '≠'} ${familyText(pattern)}，k ∈ ℤ`,
      `x${relation}${familyTex(pattern)},\\quad k\\in\\mathbb{Z}`);
  }
  function markFamily({ start, period }, callback) {
    if (!range) return;
    const beginning = math.plotValue(start), span = math.plotValue(period);
    if (!Number.isFinite(beginning) || !(span > 0)) return;
    const first = Math.ceil((range[0] - beginning) / span - 1e-10);
    const last = Math.floor((range[1] - beginning) / span + 1e-10);
    if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last)) return;
    for (let k = first; k <= Math.min(first + 63, last); k++) callback(math.simplify(`(${start})+${k}*(${period})`));
  }
  const partial = message => status('partial', message);
  const noReal = message => status('none', message);
  const infinite = message => status('infinite', message);
  return { math, preferences, result, step, answer, markPoint, markLine, point, line,
    familyText, familyTex, family, markFamily, partial, noReal, infinite };
}

function replaceY(node, value) {
  if (node.variable === 'y') return value;
  if (node.op) return { ...node, left: replaceY(node.left, value), right: replaceY(node.right, value) };
  if (node.child) return { ...node, child: replaceY(node.child, value) };
  if (node.args) return { ...node, args: node.args.map(argument => replaceY(argument, value)) };
  return node;
}

function verifyPoint(math, sources, [x, y]) {
  let unknown = false;
  for (const source of sources) {
    const defined = testConditions(math, source.conditions, { x, y });
    if (defined === false) return false;
    if (defined === undefined) unknown = true;
    try {
      const left = math.at(source.left, { x, y });
      const right = math.at(source.right, { x, y });
      if (math.equals(left, right)) continue;
      if (math.compare(left, right)) return false;
      unknown = true;
    } catch { unknown = true; }
  }
  return unknown ? undefined : true;
}

function pairedPoints(ctx, sources, { points, complete, infinite, expression }, label) {
  const { math, step, point, answer } = ctx;
  const seen = [];
  let unknown = false;
  for (const coordinates of points) {
    if (seen.some(earlier => earlier.every((value, i) => math.equals(value, coordinates[i])))) continue;
    seen.push(coordinates);
    const valid = verifyPoint(math, sources, coordinates);
    step(valid ? '回代原式，满足定义域和等式。' : valid === false ? '回代原式，舍去不满足定义域或原等式的候选点。'
      : '当前不能确认此候选点满足原式，留待检验。',
    `\\left(${coordinates.map(math.tex).join(',\\ ')}\\right)`);
    if (valid) point(coordinates, label);
    if (valid === undefined) unknown = true;
  }
  if (infinite) ctx.infinite('两式存在无穷多个公共点。');
  else if (!complete || unknown) {
    if (expression && !math.equals(expression)) answer('待求方程', `${expression}=0`, `${math.tex(expression)}=0`);
    ctx.partial('已化简，仍待求解。');
  } else if (!ctx.result.answers.length) ctx.noReal(label === '交点' ? '联立方程无实解。' : '没有实零点。');
}

function algebraicResult(ctx, sources, tree, explicit) {
  const { math, step } = ctx;
  const solution = solveExpression(ctx, tree);
  const label = sources.length > 1 ? '交点' : '零点';
  const conditions = sources.flatMap(source => source.conditions);
  if (solution.all) {
    const domain = naturalDomain(math, conditions);
    const domains = domain.intervals;
    step('等式在共同定义域内恒成立。');
    if (domains?.length === 0) ctx.noReal('共同定义域为空。');
    else if (domains?.some(range => range.left !== range.right || range.left === null) || domain.holes?.length || !conditions.length) {
      ctx.infinite(label === '交点' ? '两条曲线在共同定义域内重合，有无穷多个交点。' : '定义域内每一点都是零点。');
    } else if (domains) {
      const points = domains.map(range => [range.left, explicit ? math.at(explicit.right, { x: range.left }) : '0']);
      pairedPoints(ctx, sources, { points, complete: true }, label);
    } else {
      ctx.answer('解的条件', '共同定义域内的所有 x。');
      ctx.partial('等式恒成立，解集由原定义域条件确定。');
    }
    return;
  }
  const points = [];
  let uncertain = false;
  for (const x of solution.roots) {
    if (!explicit) { points.push([x, '0']); continue; }
    if (testConditions(math, explicit.conditions, { x }) === false) {
      step('候选值不在原函数定义域内，舍去。', `x=${math.tex(x)}`);
      continue;
    }
    try { points.push([x, math.at(explicit.right, { x })]); }
    catch { uncertain = true; }
  }
  pairedPoints(ctx, sources, { ...solution, points, complete: solution.complete && !uncertain }, label);
  const distinct = [];
  for (const family of solution.families ?? []) {
    if (!distinct.some(other => math.equals(other.period, family.period)
        && math.rationalParts(`(${math.subtract(other.start, family.start)})/(${family.period})`)?.[1] === 1n)) {
      distinct.push(family);
    }
  }
  if (distinct.length) {
    ctx.infinite('通解按周期表示，须满足原式的定义域条件。');
    step('将内层角代回一次式，得到 x 的通解。图上标记计算时可见区间内通过回代的点。');
    for (const family of distinct) {
      ctx.family(family, label + '的横坐标');
      ctx.markFamily(family, x => {
        if (explicit && testConditions(math, explicit.conditions, { x }) !== true) return;
        try {
          const y = explicit ? math.at(explicit.right, { x }) : '0';
          if (verifyPoint(math, sources, [x, y]) === true) ctx.markPoint([x, y]);
        } catch { /* A candidate at a domain boundary can be undefined. */ }
      });
    }
  }
}

function analyzeIntersection(ctx, sources) {
  const { math, step, preferences } = ctx;
  const [first, second] = sources;
  const explicit = sources.find(source => source.kind === 'function');
  if (explicit) {
    const other = explicit === first ? second : first;
    if (other.kind === 'function') {
      if (preferences.analysisElimination === 'eliminate') step('将两式相减消去 y，再移项求同一个 x。');
      else step('代入另一条函数的 y，令两个函数值相等。');
      algebraicResult(ctx, sources, operation('-', first.right, second.right), explicit);
      return;
    }
    const substituted = operation('-', replaceY(other.left, explicit.right), replaceY(other.right, explicit.right));
    if (preferences.analysisElimination === 'eliminate') {
      step('先由显式函数取得 y。当另一式含 y 的平方或乘积时，用代入法得到一元方程。');
    } else step('把显式函数的 y 代入另一条曲线。', `${math.tex(math.source(substituted))}=0`);
    algebraicResult(ctx, sources, substituted, explicit);
    return;
  }
  const solution = eliminateEquations(ctx, first, second);
  if (solution) pairedPoints(ctx, sources, solution, '交点');
  else ctx.partial('两个方程已整理，仍待完成消元。');
}

const symbolicRules = {
  Intersect: '联立构造方程，用代入或加减消元求出一个坐标，再代回原式并核对两个方程。',
  Slope: '设两点的坐标差为 Δx、Δy。Δx≠0 时用 k=Δy/Δx，判定竖直线时检查 Δx=0。',
  Intercepts: '分别令 y=0 和 x=0，解出横截距和纵截距。',
  Root: '令 f(x)=0，在原式的实数定义域内求解。',
  Derivative: '将构造参数视为常数，对 x 应用求导法则。点处导数用 f′(a)=lim[h→0](f(a+h)−f(a))/h 核对。',
  Extremum: '求 f′(x)=0 或导数未定义的点，再检验这些点两侧的变化方向。',
  Monotonicity: '按定义域分段，在各段内判定 f′(x) 的符号。',
  Domain: '在原式中检查分母、根号和对数的成立条件，取条件的交集。',
  Range: '在定义域内解 y=f(x)，确定哪些 y 存在实数 x 与之对应。',
  Parity: '先确认定义域关于原点对称，再比较 f(−x) 与 f(x)、−f(x)。',
  Period: '在定义域内求满足 f(x+T)=f(x) 的最小正数 T。',
  Asymptote: '把曲线整理为标准式，再检查函数与候选渐近线之差的极限。',
};

export function createCurveAnalysis(cas) {
  const math = createAnalysisMath(cas);
  return function analyze({ command, formulas, symbolic, preferences: saved, range }) {
    if (!Array.isArray(formulas) || formulas.length !== (command === 'Intersect' ? 2 : 1)) {
      throw new Error('请选择适用数量的曲线。');
    }
    const preferences = Object.fromEntries(Object.entries(analysisMethods).map(([key, [, choices]]) => [
      key, choices.find(([value]) => value === saved?.[key])?.[0] ?? choices[0][0],
    ]));
    const ctx = makeResult(math, preferences, range);
    if (symbolic?.some(Boolean)) {
      ctx.partial('构造方程中含图上取点的坐标。代入这些点的精确坐标后，可继续求值。');
      formulas.forEach((formula, index) => ctx.answer('构造条件', [formula, symbolic[index]?.condition].filter(Boolean).join('，')));
      ctx.step(symbolicRules[command] ?? '整理为标准方程，读取所求性质对应的参数，再代入构造条件。');
      return ctx.result;
    }
    const parsed = formulas.map(parseCurveFormula);
    if (parsed.some(formula => formula.kind === 'implicit')) {
      throw new Error('这类隐式曲线目前提供绘图。请选用支持精确分析的曲线。');
    }
    const sources = parsed.map(formula => makeSource(math, formula));
    const original = sources.map(({ left, right }) => `${math.source(left)}=${math.source(right)}`);
    ctx.step('写出原式。', undefined, original.join('，'));
    for (const source of sources) {
      if (source.conditions.length) {
        const rules = describeConditions(math, source.conditions);
        ctx.step('先保留原式的定义条件。', rules.every(rule => rule.tex) ? rules.map(rule => rule.tex).join(',\\ ') : undefined,
          rules.map(rule => rule.plain).join('，'));
      }
    }
    const [source] = sources;
    if (command === 'Intersect') analyzeIntersection(ctx, sources);
    else if (command === 'Root' && source.kind === 'function') {
      ctx.step('函数值为零时，图象在 x 轴上。', `f(x)=${math.tex(source.expression)}=0`);
      algebraicResult(ctx, sources, source.right);
    } else if (source.kind === 'function' && functionProperties.some(([name]) => name === command)) {
      analyzeFunction(ctx, command, source);
    } else if (!analyzeGeometry(ctx, command, source)) {
      ctx.step('将原方程整理为实系数方程。', `${math.tex(math.simplify(source.equation))}=0`);
      ctx.partial('已化简，仍待确定此项几何性质。');
    }
    return ctx.result;
  };
}
