import { normalizeFormula } from './expression.mjs';

const field = (key, label, initial = '') => ({ key, label, initial });
const choice = (key, label, choices) => ({ key, label, choices, initial: choices[0][0] });
const xy = (label, x = 'h', y = 'k') => ({ label, coordinates: [field(x, '横坐标'), field(y, '纵坐标')] });
const center = xy('中心');
const orientation = choice('axis', '轴方向', [['horizontal', '水平'], ['vertical', '竖直']]);
const shifts = [field('h', '横向平移量', '0'), field('k', '纵向平移量', '0')];
const scale = field('a', '竖直倍率', '1');
const period = field('period', '周期');
const base = field('base', '底数');
const sinusoid = [field('a', '振幅'), period, shifts[0], field('k', '中线高度', '0')];

export const curveForms = {
  line: { label: '直线', fields: [xy('第一点', 'x1', 'y1'), xy('第二点', 'x2', 'y2')] },
  circle: { label: '圆', fields: [xy('圆心'), field('radius', '半径')] },
  parabola: { label: '抛物线', fields: [
    xy('顶点'), choice('direction', '开口方向', [['up', '向上'], ['down', '向下'], ['left', '向左'], ['right', '向右']]),
    xy('经过点', 'px', 'py'),
  ] },
  ellipse: { label: '椭圆', fields: [center, field('a', '长半轴'), field('b', '短半轴'), { ...orientation, label: '长轴方向' }] },
  hyperbola: { label: '双曲线', fields: [center, field('a', '实半轴'), field('b', '虚半轴'), { ...orientation, label: '实轴方向' }] },
  absolute: { label: '绝对值函数', fields: [xy('顶点'), scale] },
  exponential: { label: '指数函数', fields: [base, scale, ...shifts] },
  logarithm: { label: '对数函数', fields: [base, scale, ...shifts] },
  sin: { label: '正弦函数', fields: sinusoid },
  cos: { label: '余弦函数', fields: sinusoid },
  tan: { label: '正切函数', fields: [period, scale, ...shifts] },
};

const pointFields = [field('x', '横坐标'), field('y', '纵坐标')];
const slopeFields = [field('slope', '斜率'), field('intercept', '纵截距')];

export function constructionConditions(type, method) {
  if (type === 'point') return pointFields;
  if (type === 'line' && method === 'slope') return slopeFields;
  return Object.hasOwn(curveForms, type) ? curveForms[type].fields : undefined;
}

export function constructionFields(type, method) {
  return constructionConditions(type, method)?.flatMap(({ coordinates, ...condition }) => coordinates
    ? coordinates.map(coordinate => ({ ...coordinate, label: `${condition.label}${coordinate.label}` }))
    : condition);
}

export function coordinateExpression(value) {
  const [mantissa, exponent] = String(value).split('e');
  return exponent === undefined ? mantissa : `${mantissa}*10^(${Number(exponent)})`;
}

export function pointExpressions(point) {
  return point.expressions ?? [`x_${point.label}`, `y_${point.label}`];
}

export function twoPointEquation(kind, [a, b]) {
  const [x1, y1] = pointExpressions(a);
  const [x2, y2] = pointExpressions(b);
  if (kind === 'segment') {
    return `(x, y) = (1 − t)(${x1}, ${y1}) + t(${x2}, ${y2})，0 ≤ t ≤ 1`;
  }
  const term = value => /^\w+$/.test(value) ? value : `(${value})`;
  return `(${term(x2)} − ${term(x1)})(y − ${term(y1)}) = (${term(y2)} − ${term(y1)})(x − ${term(x1)})，${a.label} ≠ ${b.label}`;
}

export function parsePointInput(text) {
  const normalized = normalizeFormula(text);
  if (!normalized.startsWith('(') || !normalized.endsWith(')')) return undefined;
  const coordinates = [];
  let depth = 0;
  let start = 1;
  for (let i = start; i < normalized.length - 1; i++) {
    const char = normalized[i];
    if (char === '(') depth++;
    if (char === ')') depth--;
    if (depth < 0) return undefined;
    if (char === ',' && depth === 0) {
      coordinates.push(normalized.slice(start, i));
      start = i + 1;
    }
  }
  if (depth !== 0 || !coordinates.length) return undefined;
  coordinates.push(normalized.slice(start, -1));
  if (coordinates.length !== 2 || coordinates.some(value => !value)) throw new Error('点须包含两个坐标，例如 (1/2, sqrt(2))。');
  return { x: coordinates[0], y: coordinates[1] };
}

export function connectionState(kind, coords) {
  const [start, end] = [coords[0], coords.at(-1)];
  const [dx, dy] = [end[0] - start[0], end[1] - start[1]];
  const length = Math.hypot(dx, dy);
  if (!Number.isFinite(length) || length === 0) return 'coincident';
  if (kind === 'segment' || kind === 'line') return kind;
  const middle = coords[1];
  const [mx, my] = [middle[0] - start[0], middle[1] - start[1]];
  const distance = Math.hypot(mx, my);
  if (!Number.isFinite(distance) || distance === 0 || (middle[0] === end[0] && middle[1] === end[1])) return 'coincident';
  const cross = (dx / length) * (my / distance) - (dy / length) * (mx / distance);
  if (Math.abs(cross) > 1e-10) return 'arc';
  const projection = (dx / length) * (mx / length) + (dy / length) * (my / length);
  return kind === 'adjustable' && projection > 0 && projection < 1 ? 'segment' : 'collinear';
}
