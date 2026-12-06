import { normalizeFormula, parseExpression } from './expression.mjs';
import { createAnalysisMath } from './analysis-algebra.mjs';
import { describeConditions, domainConditions, testConditions } from './analysis-domain.mjs';
import { exactNumerals, expressionText, hasDecimal, toCAS, visit } from './exact-math.mjs';
import { lessonDivisors } from './derivative-model.mjs';

const derivativeVariables = ['x', 'a', 'b', 'c', 'k', 'm', 'n', 'p', 'q', 'r'];
const nonReal = /\b(?:NaN|Infinity|undefined|i)\b|∞/;

function sourceValues(math, source) {
  const conditions = domainConditions(math, [source]);
  const boundaries = [];
  visit(source, node => { if (['abs', 'sgn'].includes(node.call)) boundaries.push(node.args[0]); });
  return {
    conditions,
    at(x) {
      const defined = testConditions(math, conditions, { x });
      if (defined !== true) return { defined };
      const value = math.at(source, { x });
      return nonReal.test(value) ? { defined: false } : { defined, value };
    },
    atBoundary(x) {
      return boundaries.some(node => math.equals(math.at(node, { x })));
    },
  };
}

function derivativeValue(math, derivative, x) {
  const node = parseExpression(expressionText(derivative), derivativeVariables);
  return sourceValues(math, node).at(x);
}

function lineEquation(math, a, y, slope) {
  function difference(variable, value) {
    const sign = math.sign(value);
    if (sign === 0) return variable;
    if (sign === -1) return `${variable} + ${expressionText(math.simplify(`-(${value})`))}`;
    return `${variable} − ${sign === 1 ? expressionText(value) : `(${expressionText(value)})`}`;
  }
  if (math.equals(slope)) return `y = ${expressionText(y)}`;
  const factor = math.equals(slope, '1') ? '' : math.equals(slope, '-1') ? '−'
    : /^-?\d+$/.test(slope) ? slope.replace('-', '−') : `(${expressionText(slope)})`;
  const x = math.equals(a) ? `${factor}x` : `${factor}(${difference('x', a)})`;
  return `${difference('y', y)} = ${x}`;
}

const ruleNames = {
  '+': '和的求导法则', '-': '差的求导法则', '*': '积的求导法则 (uv)′ = u′v + uv′',
  '/': '商的求导法则 (u/v)′ = (u′v − uv′)/v²', '^': '幂函数或指数函数法则，复合时应用链式法则',
  sqrt: '根式求导，复合时乘以内层导数', nroot: '将根式写成幂，再应用链式法则',
  sin: '(sin u)′ = cos(u) · u′', cos: '(cos u)′ = −sin(u) · u′', tan: '(tan u)′ = u′/cos²(u)',
  ln: '(ln u)′ = u′/u', lg: '(lg u)′ = u′/(u ln 10)', log: '换底公式与复合函数求导',
  exp: '(e^u)′ = e^u · u′', abs: '绝对值分段求导，内层为零时需单独讨论',
  asin: '反正弦函数与链式法则', acos: '反余弦函数与链式法则', atan: '反正切函数与链式法则',
};

export function createCalculator(cas) {
  const math = createAnalysisMath(cas);
  const expression = (text, variables = []) => toCAS(parseExpression(text, variables));
  const exact = (text) => {
    const result = cas(text).text();
    return hasDecimal(result) ? text : result;
  };
  const tex = (text) => {
    const result = math.tex(text);
    return hasDecimal(result) ? undefined : result;
  };
  const entry = (label, text) => ({ label, expression: exact(text), tex: tex(text) });
  const integer = (value) => {
    const count = Number(value);
    if (!Number.isInteger(count) || count < 1 || count > 1000) throw new Error('项数 N 请输入 1 到 1000 的整数。');
    return count;
  };

  function derivative({ formula, order = 1, point = '' }) {
    order = Number(order);
    if (!Number.isInteger(order) || order < 1 || order > 4) throw new Error('求导阶数请选择 1 到 4 阶。');
    const normalized = normalizeFormula(formula).replace(/^(?:y|[a-z]\(x\))=/, '');
    const ast = parseExpression(normalized, derivativeVariables);
    const evaluated = sourceValues(math, ast);
    const source = toCAS(ast);
    const output = { formulas: [entry('原函数 f(x)', source)], steps: [], notices: [], plots: [] };
    const restrictions = evaluated.conditions.filter(condition => testConditions(math, [condition], {}) !== true);
    if (restrictions.length) {
      const conditions = describeConditions(math, restrictions);
      output.constraints = { tex: conditions.every(rule => rule.tex) ? conditions.map(rule => rule.tex).join(',\\ ') : undefined,
        plain: conditions.map(rule => rule.plain.replace('!=', '≠').replace('>=', '≥')).join('，') };
    }
    const seen = new Set();
    visit(ast, (node) => {
      const rule = ruleNames[node.op ?? node.call];
      const body = toCAS(node);
      if (!rule || !/\bx\b/.test(body) || seen.has(body) || output.steps.length >= 10) return;
      seen.add(body);
      let result;
      try { result = cas.diff(body, 'x').text(); } catch { return; }
      const left = tex(body), right = tex(result);
      output.steps.push({ text: rule, tex: left && right ? `\\frac{d}{dx}\\left(${left}\\right)=${right}` : undefined,
        plain: `对 ${body} 求导` });
    });
    let derived = source, firstDerivative;
    for (let index = 1; index <= order; index++) {
      let result;
      try { result = cas.diff(derived, 'x').text(); } catch {}
      if (!result || hasDecimal(result) || /\bdiff\(/.test(result)) {
        output.partial = true;
        output.formulas.push({ label: `第 ${index} 阶导数待化简`, expression: `d/dx [${derived}]`,
          tex: tex(derived) && `\\frac{d}{dx}\\left[${tex(derived)}\\right]` });
        output.notices.push('按原函数的定义域继续运用求导法则。');
        return output;
      }
      derived = math.polynomial(result) ? math.factored(result) : result;
      firstDerivative ??= derived;
      output.formulas.push(entry(index === 1 ? '一阶导函数 f′(x)' : `${index} 阶导函数`, derived));
    }
    output.plots.push({ label: '绘制原函数', formula: exactNumerals(normalized) });
    output.plots.push({ label: '绘制导函数', formula: expressionText(derived) });
    const location = point.trim() ? sourceValues(math, parseExpression(point, [])).at('0') : { defined: true, value: '0' };
    const { value: x0, defined: pointDefined } = location;
    output.teaching = {
      source: exactNumerals(normalized),
      derivative: expressionText(firstDerivative),
      point: pointDefined ? math.plotValue(x0) : undefined,
      pointExpression: pointDefined ? expressionText(x0) : '0',
      order,
    };
    output.notices.push('公式在原函数的实数可导区间成立。a、b、c、k、m、n、p、q、r 视为常数；三角函数使用弧度。');
    if (point.trim()) {
      const hasParameters = cas(source).variables().some((variable) => variable !== 'x');
      try {
        if (!pointDefined) throw new Error('取值点须为实数');
        const original = evaluated.at(x0);
        if (original.defined === false) throw new Error('该点不在原函数实数定义域内');
        if (evaluated.atBoundary(x0)) throw new Error('此点位于绝对值或符号函数的分界，需用导数定义判断');
        const first = derivativeValue(math, firstDerivative, x0);
        const requested = order === 1 ? first : derivativeValue(math, derived, x0);
        if (original.defined !== true || requested.defined !== true || first.defined !== true) {
          throw new Error('需确认原式的定义条件及代入后的导数值');
        }
        output.formulas.push(entry(`x₀ = ${expressionText(x0)} 时的 ${order} 阶导数`, requested.value));
        const tangent = math.simplify(`(${first.value})*(x-(${x0})) + (${original.value})`);
        output.formulas.push(entry('切线方程 y =', tangent));
        output.steps.push({ text: '先求导，再代入 x₀；切线使用一阶导数作为斜率。', tex: `y-f(x_0)=f'(x_0)(x-x_0)` });
        output.plots.push({ label: '绘制切线', formula: expressionText(tangent) });
        if (hasParameters) output.notices.push('点值含参数，需同时满足原函数定义域和该点可导的条件。');
      } catch (error) {
        output.partial = true;
        output.notices.push(`未给出该点的导数与切线。原因是${error.message}。`);
        if (pointDefined) output.steps.push({ text: '代入取值点，先检查原式有定义，再用极限判断可导性。',
          tex: `x_0=${tex(x0)},\\quad f'(x_0)=\\lim_{h\\to0}\\frac{f(x_0+h)-f(x_0)}{h}`,
          plain: `x₀ = ${expressionText(x0)}，f′(x₀) = lim[h→0] (f(x₀+h) − f(x₀))/h` });
      }
    }
    return output;
  }

  function sequence({ mode, first = '1', step = '1', ratio = '2', multiplier = '2', increment = '1', term = 'n^2', count = 10 }) {
    const total = integer(count);
    const output = { formulas: [], steps: [], notices: [], terms: [], plots: [] };
    let general;
    let sum;
    let at, summand, fallbackSum = false;
    if (mode === 'arithmetic') {
      const a = expression(first); const d = expression(step);
      general = exact(`(${a})+(n-1)*(${d})`);
      sum = exact(`n*(2*(${a})+(n-1)*(${d}))/2`);
      output.steps.push({ text: '等差数列：相邻两项的差恒为 d。', tex: 'a_n=a_1+(n-1)d' }, { text: '首尾配对，得到前 n 项和。', tex: 'S_n=\\frac{n(a_1+a_n)}2' });
    } else if (mode === 'geometric') {
      const a = expression(first); const q = expression(ratio);
      if (cas(q).eq(0) || cas(a).eq(0)) throw new Error('等比模式的首项、公比须非零；含零项的情形可用一阶递推模式。');
      general = exact(`(${a})*(${q})^(n-1)`);
      sum = cas(q).eq(1) ? exact(`n*(${a})`) : exact(`(${a})*(1-(${q})^n)/(1-(${q}))`);
      output.steps.push({ text: '等比数列：相邻两项的比恒为 q。', tex: 'a_n=a_1q^{n-1}' }, { text: cas(q).eq(1) ? 'q = 1 时各项相等，直接累加。' : '两式相减（错位相减），消去中间项。', tex: cas(q).eq(1) ? 'S_n=na_1' : '(1-q)S_n=a_1(1-q^n)' });
    } else if (mode === 'recurrence') {
      const a = expression(first); const p = expression(multiplier); const q = expression(increment);
      if (cas(p).eq(0)) {
        at = (n) => n === 1 ? exact(a) : exact(q);
        sum = exact(`(${a})+(n-1)*(${q})`);
        output.notices.push('p = 0：首项为 a₁，从第二项起恒为 q。');
      } else if (cas(p).eq(1)) {
        general = exact(`(${a})+(n-1)*(${q})`);
        sum = exact(`n*(2*(${a})+(n-1)*(${q}))/2`);
        output.steps.push({ text: 'p = 1，递推式化为公差为 q 的等差数列。', tex: 'a_{n+1}-a_n=q' });
      } else {
        const center = exact(`(${q})/(1-(${p}))`);
        general = exact(`((${a})-(${center}))*(${p})^(n-1)+(${center})`);
        sum = exact(`((${a})-(${center}))*(1-(${p})^n)/(1-(${p}))+n*(${center})`);
        output.steps.push({ text: '求不动点 L = q/(1−p)，将递推式平移为等比数列。', tex: `L=${tex(center)},\\quad a_{n+1}-L=p(a_n-L)` }, { text: '先求 aₙ−L 的通项，再加回 L；求和时也分成两部分。', tex: 'a_n=(a_1-L)p^{n-1}+L' });
      }
    } else if (mode === 'general') {
      const normalized = normalizeFormula(term).replace(/^(?:a\(n\)|a_n)=/, '');
      const ast = parseExpression(normalized, ['n']);
      const restrictions = domainConditions(math, [ast]);
      for (let n = 1; restrictions.length && n <= total; n++) {
        const defined = testConditions(math, restrictions, { n: String(n) });
        if (defined === false) throw new Error(`第 ${n} 项在原通项中未定义为实数。`);
        if (defined === undefined) fallbackSum = true;
      }
      if (restrictions.length) {
        const conditions = describeConditions(math, restrictions);
        output.steps.push({ text: '对每一项保留原通项的定义条件。', plain: conditions.map(rule => rule.plain).join('，') });
      }
      general = toCAS(ast);
      const rename = variable => toCAS(ast, { variable: name => name === 'n' ? variable : name });
      summand = rename('k');
      const sumFormula = `sum(${summand},k,1,n)`;
      try {
        const closed = cas.sum(cas(summand), cas('k'), cas('1'), cas('n')).text();
        sum = hasDecimal(closed) ? sumFormula : closed;
      } catch { sum = sumFormula; }
      at = n => testConditions(math, restrictions, { n: String(n) }) === true ? math.at(ast, { n: String(n) }) : rename(String(n));
      output.steps.push({ text: '将通项中的下标换成 k，再从第 1 项累加到第 n 项。', tex: `S_n=\\sum_{k=1}^{n}\\left(${tex(summand)}\\right)` });
      if (/\bsum\(/.test(sum)) {
        visit(ast, (node) => {
          if (!/\bsum\(/.test(sum) || node.op !== '^' || /\bn\b/.test(toCAS(node.left)) || !/\bn\b/.test(toCAS(node.right))) return;
          const q = toCAS(node.left);
          if (cas(q).eq(0) || cas(q).eq(1)) return;
          const coefficient = cas(`(${general})/((${q})^n)`);
          if (!cas.diff(coefficient, 'n', 2).eq(0)) return;
          const a = cas.diff(coefficient, 'n').text();
          const b = coefficient.sub('n', '0').text();
          sum = exact(`(${a})*(${q})*(1-(n+1)*(${q})^n+n*(${q})^(n+1))/(1-(${q}))^2+(${b})*(${q})*(1-(${q})^n)/(1-(${q}))`);
          output.steps.push({ text: '通项是一次式乘等比项，应用错位相减的加权等比求和公式。', tex: '\\sum_{k=1}^{n} kq^k=\\frac{q[1-(n+1)q^n+nq^{n+1}]}{(1-q)^2},\\quad q\\ne1' });
        });
      }
      if (/\bsum\(/.test(sum)) output.notices.push('此通项暂未化出闭式 Sₙ。');
    } else throw new Error('请选择一种数列模式。');

    if (general) output.formulas.push(entry('通项 aₙ =', general));
    if (sum) output.formulas.push(entry('前 n 项和 Sₙ =', sum));
    at ??= (n) => cas(general).sub('n', String(n)).text();
    const nth = at(total);
    let finiteSum = !fallbackSum && sum && !/\bsum\(/.test(sum) ? math.substitute(sum, 'n', String(total)) : undefined;
    if (!finiteSum && !fallbackSum && total <= 100) {
      finiteSum = '0';
      for (let n = 1; n <= total; n++) finiteSum = exact(`(${finiteSum})+(${at(n)})`);
    }
    for (const value of [nth, finiteSum]) {
      if (value !== undefined && nonReal.test(value)) throw new Error('指定项或求和区间内存在未定义的实数项，请检查通项和 N。');
    }
    output.formulas.push(entry(`第 ${total} 项`, nth));
    if (finiteSum) output.formulas.push(entry(`前 ${total} 项和`, finiteSum));
    else {
      output.partial = true;
      output.formulas.push({ label: `前 ${total} 项和的代入式`, expression: `sum(${summand},k,1,${total})`,
        tex: `\\sum_{k=1}^{${total}}\\left(${tex(summand)}\\right)` });
      output.notices.push(fallbackSum ? '先逐项核对原通项的定义条件，再按代入式求和。' : '按代入式将各项相加。');
    }
    for (let n = 1; n <= Math.min(total, 12); n++) {
      const value = at(n);
      output.terms.push({ n, value, tex: tex(value) });
    }
    output.notices.push(`n 从 1 开始，N = ${total}。预览显示前 ${Math.min(total, 12)} 项；分式、根式等保留精确形式。`);
    return output;
  }

  function lesson({ formula, derivative, point, step }) {
    const source = sourceValues(math, parseExpression(normalizeFormula(formula).replace(/^(?:y|[a-z]\(x\))=/, '')));
    const a = sourceValues(math, parseExpression(point, [])).at('0');
    if (a.defined !== true) return { locationDefined: false };
    const x = a.value;
    const original = source.at(x);
    const result = { locationDefined: true, a: expressionText(x), pointDefined: original.defined, sides: [] };
    if (original.defined !== true) return result;
    const y = original.value;
    result.y = expressionText(y);
    function secant(h) {
      const next = source.at(math.simplify(`(${x})+(${h})`));
      if (next.defined !== true) return { defined: next.defined };
      const difference = math.simplify(math.subtract(next.value, y));
      const slope = math.simplify(`(${difference})/(${h})`);
      return { defined: !nonReal.test(slope), difference, slope };
    }
    if (source.atBoundary(x)) result.boundary = true;
    else {
      const tangent = derivativeValue(math, derivative, x);
      result.tangentDefined = tangent.defined;
      if (tangent.defined) {
        result.slope = expressionText(tangent.value);
        result.slopeSign = math.sign(tangent.value);
        result.tangent = lineEquation(math, x, y, tangent.value);
      }
    }
    const h = math.at(parseExpression(step, []), {});
    const current = secant(h);
    result.secantDefined = current.defined;
    if (current.defined) {
      result.deltaY = expressionText(current.difference);
      result.secantSlope = expressionText(current.slope);
      result.secant = lineEquation(math, x, y, current.slope);
    }
    result.sides = lessonDivisors.map(denominator => {
      return [-1, 1].map(direction => {
        const side = secant(`${direction}/${denominator}`);
        return side.defined ? expressionText(side.slope) : side.defined === false ? '未定义' : undefined;
      });
    });
    return result;
  }

  return { derivative, sequence, lesson };
}
