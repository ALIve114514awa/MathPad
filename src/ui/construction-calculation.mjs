import { createAnalysisMath } from './analysis-algebra.mjs';
import { domainConditions, testConditions } from './analysis-domain.mjs';
import { constructionConditions, constructionFields, coordinateExpression, pointExpressions, twoPointEquation } from './construction.mjs';
import { expressionText } from './exact-math.mjs';
import { compileFormula, parseExpression } from './expression.mjs';

function invalid(field, message) {
  throw Object.assign(new Error(message), { field });
}

function operand(text) {
  return /^(?:\d+|π|e|[xy]_[A-Z]\d*)$/.test(text) ? text : `(${text})`;
}

function construct(math, { type, method, values }, symbols = {}, drawing = false) {
  const fields = constructionFields(type, method);
  if (!fields) throw new Error('请选择绘图类型。');

  function model(raw, exact) {
    const value = math.plotValue(exact);
    if (!Number.isFinite(value)) throw new Error('请输入有限实数。');
    const sign = math.sign(exact) ?? (drawing ? Math.sign(value) : undefined);
    function display(scalar, fallback) {
      const displayText = expressionText(scalar);
      try { parseExpression(displayText, []); return displayText; }
      catch { return fallback; }
    }
    return { value, sign, text: display(exact, raw),
      magnitude: sign < 0 ? display(math.simplify(`-(${exact})`), `-(${raw})`) : display(exact, raw) };
  }

  function scalar(field) {
    if (symbols[field.key]) return { text: symbols[field.key] };
    const raw = values?.[field.key]?.trim();
    if (field.choices) {
      if (!field.choices.some(([key]) => key === raw)) invalid(field.key, `请选择${field.label}。`);
      return raw;
    }
    if (!raw) invalid(field.key, `请输入${field.label}。`);
    try {
      const node = parseExpression(raw, []);
      if (testConditions(math, domainConditions(math, [node]), {}) !== true) throw new Error('表达式须在实数范围内有定义。');
      return model(expressionText(math.source(node)), math.at(node, {}));
    } catch (error) { invalid(field.key, `${field.label}：${error.message}`); }
  }

  const parameters = Object.fromEntries(fields.map(field => [field.key, scalar(field)]));
  const { x, y, h, k, a, b, x1, y1, x2, y2, px, py, axis, direction, period, base, radius, slope, intercept } = parameters;
  if (type === 'point') return { coords: [x.value, y.value], expressions: [x.text, y.text] };

  const calculated = text => /[xy]_/.test(text) ? { text } : model(text, math.at(parseExpression(text, []), {}));
  const difference = (left, right) => right.sign === 0 ? left : calculated(`${operand(left.text)}-${operand(right.text)}`);
  const shift = (expression, amount, direction = 1) => {
    if (amount.sign === 0) return expression;
    const sign = amount.sign ?? 1;
    return `${expression}${sign * direction > 0 ? '+' : '-'}${operand(amount.magnitude ?? amount.text)}`;
  };
  const displaced = (variable, amount) => amount.sign === 0 ? variable : `(${shift(variable, amount, -1)})`;
  const scaled = (factor, expression) => {
    if (factor.sign === 0) return '0';
    if (factor.text === '1') return expression;
    if (factor.text === '-1') return `-${expression}`;
    return `${operand(factor.text)}*${expression}`;
  };
  const requireSign = (value, field, message, allowed = [1]) => {
    if (!allowed.includes(value.sign)) invalid(field, message);
  };

  let formula, condition;
  if (type === 'line' && method === 'slope') {
    formula = `y=${shift(scaled(slope, 'x'), intercept)}`;
  } else if (type === 'line') {
    const dx = difference(x2, x1), dy = difference(y2, y1);
    if (dx.sign === 0 && dy.sign === 0) invalid('x2', '两点重合，请填写两个不同的点。');
    if (dx.sign === undefined || dy.sign === undefined) {
      formula = `${operand(dx.text)}*${displaced('y', y1)}=${operand(dy.text)}*${displaced('x', x1)}`;
      condition = '两点须不同';
    } else if (dx.sign === 0) formula = `x=${x1.text}`;
    else {
      const gradient = calculated(`${operand(dy.text)}/${operand(dx.text)}`);
      formula = `y=${shift(scaled(gradient, displaced('x', x1)), y1)}`;
    }
  } else if (type === 'circle') {
    requireSign(radius, 'radius', '半径须大于 0。');
    formula = `${displaced('x', h)}^2+${displaced('y', k)}^2=${calculated(`${operand(radius.text)}^2`).text}`;
  } else if (type === 'parabola') {
    const vertical = direction === 'up' || direction === 'down';
    const dx = difference(px, h), dy = difference(py, k);
    const run = vertical ? dx : dy;
    const rise = vertical ? dy : dx;
    if (run.sign === 0) invalid(vertical ? 'px' : 'py', '经过点须位于抛物线的对称轴之外。');
    const opensPositive = direction === 'up' || direction === 'right';
    if (rise.sign !== undefined) requireSign(rise, vertical ? 'py' : 'px', '经过点须符合所选开口方向。', [opensPositive ? 1 : -1]);
    if (run.sign === undefined || rise.sign === undefined) condition = `${run.text}≠0，${rise.text}${opensPositive ? '＞' : '＜'}0`;
    const factor = calculated(`${operand(rise.text)}/${operand(run.text)}^2`);
    const square = `${vertical ? displaced('x', h) : displaced('y', k)}^2`;
    formula = `${vertical ? 'y' : 'x'}=${shift(scaled(factor, square), vertical ? k : h)}`;
  } else if (type === 'ellipse' || type === 'hyperbola') {
    requireSign(a, 'a', '半轴长度须大于 0。');
    requireSign(b, 'b', '半轴长度须大于 0。');
    if (type === 'ellipse' && difference(a, b).sign <= 0) invalid('b', '短半轴须小于长半轴。相等时可改选圆。');
    const [along, across] = axis === 'horizontal' ? [displaced('x', h), displaced('y', k)] : [displaced('y', k), displaced('x', h)];
    const squareOf = value => operand(calculated(`${operand(value.text)}^2`).text);
    formula = `${along}^2/${squareOf(a)}${type === 'ellipse' ? '+' : '-'}${across}^2/${squareOf(b)}=1`;
  } else {
    const translated = displaced('x', h);
    requireSign(a, 'a', type === 'sin' || type === 'cos' ? '振幅须大于 0。' : '竖直倍率须为非零实数。',
      type === 'sin' || type === 'cos' ? [1] : [1, -1]);
    let shape;
    if (type === 'absolute') shape = `abs(${translated})`;
    else if (base) {
      if (base.sign !== 1 || difference(base, calculated('1')).sign === 0) invalid('base', '底数须大于 0 且不能等于 1。');
      shape = type === 'exponential' ? `${operand(base.text)}^(${translated})` : `log(${base.text},${translated})`;
    } else {
      requireSign(period, 'period', '周期须大于 0。');
      const frequency = calculated(`${type === 'tan' ? 'π' : '2*π'}/${operand(period.text)}`);
      shape = `${type}(${scaled(frequency, translated)})`;
    }
    formula = `y=${shift(scaled(a, shape), k)}`;
  }
  if (!Object.keys(symbols).length) compileFormula(formula);
  return condition ? { formula, condition } : { formula };
}

export function calculateConstruction(cas, input) {
  const math = createAnalysisMath(cas);
  const symbols = {}, drawingValues = { ...input.values };
  for (const { coordinates } of constructionConditions(input.type, input.method) ?? []) {
    const point = coordinates && input.references?.[coordinates[0].key];
    if (!point || point.expressions) continue;
    const expressions = pointExpressions(point);
    for (const [index, { key }] of coordinates.entries()) {
      symbols[key] = expressions[index];
      drawingValues[key] = coordinateExpression(point.coords[index]);
    }
  }
  const result = construct(math, input, symbols);
  if (!Object.keys(symbols).length) return result;
  const drawing = construct(math, { ...input, values: drawingValues }, {}, true);
  return { ...result, drawFormula: drawing.formula };
}

export function calculateConnection(cas, { kind, points }) {
  const math = createAnalysisMath(cas);
  const point = ({ expressions }) => expressions.map(text => math.at(parseExpression(text, []), {}));
  const [a, b] = points.map(point);
  const dx = math.simplify(math.subtract(b[0], a[0]));
  const dy = math.simplify(math.subtract(b[1], a[1]));
  const dxSign = math.sign(dx), dySign = math.sign(dy);
  if (dxSign === undefined || dySign === undefined) return { equation: twoPointEquation(kind, points) };
  if (dxSign === 0 && dySign === 0) return { equation: '所选点重合，请移动点后再试。' };

  let equation;
  if (dxSign === 0) equation = `x = ${expressionText(a[0])}`;
  else if (dySign === 0) equation = `y = ${expressionText(a[1])}`;
  else {
    const slope = math.simplify(`(${dy})/(${dx})`);
    const intercept = math.simplify(`(${a[1]})-(${slope})*(${a[0]})`);
    const [numerator, denominator] = math.rationalParts(slope) ?? [];
    const factor = numerator === undefined ? `${operand(expressionText(slope))}x` : (() => {
      const magnitude = numerator < 0n ? -numerator : numerator;
      return `${numerator < 0n ? '−' : ''}${magnitude === 1n ? '' : magnitude}x${denominator === 1n ? '' : `/${denominator}`}`;
    })();
    const sign = math.sign(intercept);
    const offset = sign === 0 ? '' : sign === -1 ? ` − ${expressionText(math.simplify(`-(${intercept})`))}`
      : ` + ${sign === 1 ? expressionText(intercept) : operand(expressionText(intercept))}`;
    equation = `y = ${factor}${offset}`;
  }
  if (kind === 'segment') {
    const axis = dxSign === 0 ? 1 : 0;
    const values = [a[axis], b[axis]];
    if ((axis ? dySign : dxSign) < 0) values.reverse();
    equation += `，${expressionText(values[0])} ≤ ${axis ? 'y' : 'x'} ≤ ${expressionText(values[1])}`;
  }
  return { equation };
}
