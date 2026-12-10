import { parseCurveFormula } from './expression.mjs';

export const analysisMethods = {
  analysisQuadratic: ['二次方程', [['factor', '因式分解优先'], ['square', '配方法优先'], ['formula', '求根公式优先']]],
  analysisElimination: ['联立方程', [['substitute', '代入消元优先'], ['eliminate', '加减消元优先']]],
  analysisMonotonicity: ['单调性', [['derivative', '导数符号法'], ['difference', '定义作差优先']]],
  analysisAsymptote: ['双曲线渐近线', [['gap', '同横坐标作差'], ['distance', '点到直线的距离']]],
};

export const functionProperties = [
  ['Root', '零点'], ['Extremum', '局部极值'], ['Domain', '定义域'], ['Range', '值域'],
  ['Monotonicity', '单调性'], ['Parity', '奇偶性'], ['Period', '周期'], ['Asymptote', '渐近线'],
];
const conic = [['Focus', '焦点'], ['Center', '中心'], ['Vertex', '顶点'], ['Axis', '对称轴及轴长'],
  ['Eccentricity', '离心率'], ['Directrix', '准线']];
const geometryProperties = {
  line: [['Slope', '斜率'], ['Intercepts', '坐标轴截距']],
  circle: [['Center', '圆心'], ['Radius', '半径']],
  ellipse: conic,
  hyperbola: [...conic, ['Asymptote', '渐近线']],
  parabola: [['Focus', '焦点'], ['Vertex', '顶点'], ['Directrix', '准线'], ['Axis', '对称轴'], ['Eccentricity', '离心率']],
};

export const plotTypes = new Set(['function', ...Object.keys(geometryProperties)]);

export function supportsExactAnalysis(curve) {
  return curve?.kind !== 'implicit' && plotTypes.has(curve?.type);
}

export function availableProperties(curve) {
  if (!supportsExactAnalysis(curve)) return [];
  if (curve.kind !== 'function') return geometryProperties[curve.type] ?? [];
  const degree = curve.construction?.result.drawFormula
    ? ({ line: 1, parabola: 2 }[curve.construction.type] ?? Infinity)
    : parseCurveFormula(curve.formula).degree;
  if (degree <= 1) return [...functionProperties, ...geometryProperties.line];
  if (degree === 2) return [...functionProperties, ...geometryProperties.parabola];
  return functionProperties;
}
