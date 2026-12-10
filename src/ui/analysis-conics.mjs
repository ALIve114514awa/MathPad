function coefficients(math, equation) {
  const inX = math.polynomial(equation, 'x');
  if (!inX || inX.length > 3) return undefined;
  const terms = inX.map(term => math.polynomial(term, 'y'));
  if (terms.some((row, i) => !row || row.length > 3 - i)) return undefined;
  const get = (i, j) => terms[i]?.[j] ?? '0';
  return [get(2, 0), get(1, 1), get(0, 2), get(1, 0), get(0, 1), get(0, 0)];
}

function coordinateFrame(math, cosine, sine, h, k) {
  const origin = [math.simplify(`(${cosine})*(${h})-(${sine})*(${k})`),
    math.simplify(`(${sine})*(${h})+(${cosine})*(${k})`)];
  return {
    origin,
    point(u, v) {
      return [math.simplify(`(${origin[0]})+(${cosine})*(${u})-(${sine})*(${v})`),
        math.simplify(`(${origin[1]})+(${sine})*(${u})+(${cosine})*(${v})`)];
    },
    line(a, b, c) {
      return [math.simplify(`(${a})*(${cosine})-(${b})*(${sine})`),
        math.simplify(`(${a})*(${sine})+(${b})*(${cosine})`),
        math.simplify(`(${c})-(${a})*(${h})-(${b})*(${k})`)];
    },
  };
}

function standardize(ctx, equation) {
  const { math, step } = ctx;
  const terms = coefficients(math, equation);
  if (!terms) return undefined;
  const [A, B, C, D, E, F] = terms;
  step('将原方程移项，按次数合并。', `${math.tex(math.expand(equation))}=0`);
  if ([A, B, C].every(value => math.equals(value))) return { kind: 'line', line: [D, E, F] };
  let cosine = '1', sine = '0', a = A, c = C, d = D, e = E;
  if (!math.equals(B)) {
    const delta = math.simplify(`sqrt((${A}-(${C}))^2+(${B})^2)`);
    const cosineDouble = math.simplify(`((${A})-(${C}))/(${delta})`);
    const sineDouble = math.simplify(`(${B})/(${delta})`);
    const sign = math.sign(B);
    if (sign === undefined) return undefined;
    cosine = math.simplify(`sqrt((1+(${cosineDouble}))/2)`);
    sine = math.simplify(`${sign}*sqrt((1-(${cosineDouble}))/2)`);
    a = math.simplify(`((${A})+(${C})+(${delta}))/2`);
    c = math.simplify(`((${A})+(${C})-(${delta}))/2`);
    d = math.simplify(`(${D})*(${cosine})+(${E})*(${sine})`);
    e = math.simplify(`-(${D})*(${sine})+(${E})*(${cosine})`);
    step('用正交坐标变换消去 xy 项。代入后，uv 的系数为零。',
      `x=u\cos\theta-v\sin\theta,\quad y=u\sin\theta+v\cos\theta`);
    step('用二倍角关系确定旋转角，再用半角关系得到坐标变换的系数。',
      `\cos 2\theta=${math.tex(cosineDouble)},\quad\sin 2\theta=${math.tex(sineDouble)}`);
    step('合并变换后的同类项。', `${math.tex(`(${a})*u^2+(${c})*v^2+(${d})*u+(${e})*v+(${F})`)}=0`);
  }
  const aZero = math.equals(a), cZero = math.equals(c);
  const h = aZero ? '0' : math.simplify(`-(${d})/(2*(${a}))`);
  const k = cZero ? '0' : math.simplify(`-(${e})/(2*(${c}))`);
  const level = math.simplify(`(${a})*(${h})^2+(${c})*(${k})^2-(${F})`);
  if (aZero || cZero) {
    const linear = aZero ? d : e;
    if (math.equals(linear)) return undefined;
    const shift = math.simplify(`(${level})/(${linear})`);
    const frame = coordinateFrame(math, cosine, sine, aZero ? shift : h, cZero ? shift : k);
    const coefficient = math.simplify(`-(${linear})/(${aZero ? c : a})`);
    const axis = aZero ? 'U' : 'V', square = aZero ? 'V' : 'U';
    step('对平方项配方，平移顶点为原点，化为抛物线标准方程。',
      `${square}^2=${math.tex(coefficient)}${axis}`);
    return { kind: 'parabola', frame, axis, parameter: math.simplify(`(${coefficient})/4`) };
  }
  if (math.equals(level)) return undefined;
  const p = math.simplify(`(${level})/(${a})`), q = math.simplify(`(${level})/(${c})`);
  const ps = math.sign(p), qs = math.sign(q);
  if (ps === undefined || qs === undefined || (ps < 0 && qs < 0)) return undefined;
  const kind = ps === qs ? (math.equals(p, q) ? 'circle' : 'ellipse') : 'hyperbola';
  const uFirst = kind === 'hyperbola' ? ps > 0 : math.compare(p, q) >= 0;
  const a2 = uFirst ? p : q;
  const other = uFirst ? q : p;
  const b2 = kind === 'hyperbola' ? math.simplify(`-(${other})`) : other;
  const fraction = (coordinate, denom, direction) => `\\frac{${coordinate}^2}{${math.tex(direction < 0 ? math.simplify(`-(${denom})`) : denom)}}`;
  step('对两项分别配方，以对称中心为原点，将常数项化为 1。',
    `${ps < 0 ? '-' : ''}${fraction('U', p, ps)}${qs < 0 ? '-' : '+'}${fraction('V', q, qs)}=1`);
  if (!math.equals(h) || !math.equals(k)) {
    step('标准方程的 U、V 表示平移后的坐标。', `U=u-(${math.tex(h)}),\quad V=v-(${math.tex(k)})`);
  }
  return { kind, frame: coordinateFrame(math, cosine, sine, h, k), axis: uFirst ? 'U' : 'V', a2, b2 };
}

function lineProperty(ctx, command, [a, b, c]) {
  const { math, step, point, answer } = ctx;
  if (command === 'Slope') {
    if (math.equals(b)) {
      step('横坐标固定，任意两点的横坐标差都是零。');
      answer('', '竖直直线，斜率不存在。');
    } else {
      const slope = math.simplify(`-(${a})/(${b})`);
      step('将 y 项单独放在等号左边，取 x 的系数。', `y=${math.tex(`-(${a})/(${b})*x-(${c})/(${b})`)}`);
      answer('斜率', slope, math.tex(slope));
    }
    return true;
  }
  if (command !== 'Intercepts') return false;
  step('求横截距时令 y=0，求纵截距时令 x=0。');
  if (!math.equals(a)) point([math.simplify(`-(${c})/(${a})`), '0'], '与 x 轴交点');
  else answer('', math.equals(c) ? '与 x 轴重合。' : '与 x 轴没有交点。');
  if (!math.equals(b)) point(['0', math.simplify(`-(${c})/(${b})`)], '与 y 轴交点');
  else answer('', math.equals(c) ? '与 y 轴重合。' : '与 y 轴没有交点。');
  return true;
}

function parabolaProperty(ctx, command, model) {
  const { math, step, point, line, answer } = ctx;
  const { frame, axis, parameter } = model;
  const along = value => axis === 'U' ? frame.point(value, '0') : frame.point('0', value);
  if (command === 'Focus' || command === 'Directrix') {
    step('动点到焦点的距离等于到准线的距离。平方并整理后，标准方程的系数为焦点有向距离的四倍。',
      `4d=4\left(${math.tex(parameter)}\right)`);
    if (command === 'Focus') point(along(parameter), '焦点');
    else line(axis === 'U' ? frame.line('1', '0', parameter) : frame.line('0', '1', parameter), '准线');
  } else if (command === 'Axis') {
    step('平方变量变号时标准方程不变，得到对称轴。');
    line(axis === 'U' ? frame.line('0', '1', '0') : frame.line('1', '0', '0'), '对称轴');
  } else if (command === 'Vertex') {
    step('令平方变量为零，此时轴向坐标也为零。');
    point(frame.origin, '顶点');
  } else if (command === 'Eccentricity') {
    step('抛物线的焦点距离和准线距离相等。', 'e=\\frac{|PF|}{d(P,l)}=1');
    answer('离心率', 'e = 1', 'e=1');
  } else return false;
  return true;
}

function centralProperty(ctx, command, model) {
  const { math, step, point, line, answer, preferences } = ctx;
  const { kind, frame, axis, a2, b2 } = model;
  const a = math.simplify(`sqrt(${a2})`), b = math.simplify(`sqrt(${b2})`);
  const horizontal = axis === 'U';
  const along = (main, across = '0') => horizontal ? frame.point(main, across) : frame.point(across, main);
  const localLine = (main, across, constant) => horizontal ? frame.line(main, across, constant) : frame.line(across, main, constant);
  const negative = value => math.simplify(`-(${value})`);
  if (command === 'Center') {
    step('U、V 同时变号后方程不变。将标准方程的原点换回原坐标。');
    point(frame.origin, kind === 'circle' ? '圆心' : '中心');
    return true;
  }
  if (kind === 'circle') {
    if (command !== 'Radius') return false;
    step('圆的标准方程中，等号右边为半径的平方。', `r^2=${math.tex(a2)}`);
    answer('半径', a, math.tex(a));
    return true;
  }
  if (command === 'Vertex') {
    step('令其中一个标准坐标为零，取与对称轴的实交点。');
    for (const value of [negative(a), a]) point(along(value), '顶点');
    if (kind === 'ellipse') for (const value of [negative(b), b]) point(along('0', value), '顶点');
  } else if (command === 'Axis') {
    step('分别将 U、V 变号，标准方程均保持不变。');
    line(localLine('0', '1', '0'), kind === 'ellipse' ? '长轴所在直线' : '实轴所在直线');
    line(localLine('1', '0', '0'), kind === 'ellipse' ? '短轴所在直线' : '虚轴所在直线');
    for (const [label, side] of [['轴长 2a', a], ['轴长 2b', b]]) {
      const length = math.simplify(`2*(${side})`);
      answer(label, length, math.tex(length));
    }
  } else if (command === 'Asymptote' && kind === 'hyperbola') {
    const slope = math.simplify(`(${b})/(${a})`);
    const other = horizontal ? 'V' : 'U';
    if (preferences.analysisAsymptote === 'distance') {
      step('在标准坐标第一象限写出点到候选渐近线的距离。',
        `d=\\frac{|b${axis}-a${other}|}{\\sqrt{a^2+b^2}}=\\frac{a^2b}{\\sqrt{a^2+b^2}\\left(${axis}+\\sqrt{${axis}^2-a^2}\\right)}`);
      step('沿分支走向无穷远，点到直线的距离趋于零。由对称性得到另一条。', 'd\\to0');
    } else {
      step('在同一横向坐标处作差，把根式差有理化。',
        `\\frac ba(${axis}-\\sqrt{${axis}^2-a^2})=\\frac{ab}{${axis}+\\sqrt{${axis}^2-a^2}}\\longrightarrow0`);
      step('差值趋于零，再由中心和轴的对称性得到两条渐近线。');
    }
    for (const factor of [slope, negative(slope)]) line(localLine(negative(factor), '1', '0'), '渐近线');
  } else if (['Focus', 'Directrix', 'Eccentricity'].includes(command)) {
    const ellipse = kind === 'ellipse';
    const sign = ellipse ? '-' : '+';
    const c = math.simplify(`sqrt((${a2})${sign}(${b2}))`);
    step(ellipse ? '短轴端点到两个焦点的距离各为 a。由勾股定理求半焦距。'
      : '由两焦点距离差的定义化成标准方程，虚半轴平方是半焦距平方与实半轴平方的差。',
    `c=\\sqrt{a^2${sign}b^2}=\\sqrt{${math.tex(a2)}${sign}${math.tex(b2)}}=${math.tex(c)}`);
    if (command === 'Focus') for (const value of [negative(c), c]) point(along(value), '焦点');
    if (command === 'Directrix') {
      const offset = math.simplify(`(${a2})/(${c})`);
      step('由焦点到动点的距离与动点到准线的距离之比为 c/a，得到两条准线。',
        `${axis}=\\pm\\frac{a^2}{c}=\\pm${math.tex(offset)}`);
      for (const value of [offset, negative(offset)]) line(localLine('1', '0', value), '准线');
    }
    if (command === 'Eccentricity') {
      const e = math.simplify(`(${c})/(${a})`);
      step('离心率等于焦距与长轴或实轴长度之比。', `e=\\frac{2c}{2a}=${math.tex(e)}`);
      answer('离心率', e, math.tex(e));
    }
  } else return false;
  return true;
}

export function analyzeGeometry(ctx, command, source) {
  const model = standardize(ctx, source.equation);
  if (!model) return false;
  if (model.kind === 'line') return lineProperty(ctx, command, model.line);
  if (model.kind === 'parabola') return parabolaProperty(ctx, command, model);
  return centralProperty(ctx, command, model);
}

export function eliminateEquations(ctx, first, second) {
  const { math, step, preferences } = ctx;
  const curves = [first, second].map(source => math.polynomial(source.equation, 'y'));
  if (curves.some(terms => !terms || terms.length > 3)) return undefined;
  const [p, q] = curves;
  const points = [];
  let complete = true, infinite = false;
  const options = { method: preferences.analysisQuadratic, step };
  function solveY(x) {
    step('将横坐标代回两个原方程，求同一个纵坐标。', `x=${math.tex(x)}`);
    const expressions = [first, second].map(source => math.substitute(source.equation, 'x', x));
    const equation = expressions.find(expression => !math.equals(expression));
    if (!equation) { infinite = true; return; }
    const result = math.solvePolynomial(equation, { ...options, variable: 'y' });
    complete &&= Boolean(result?.complete);
    for (const y of result?.roots ?? []) points.push([x, y]);
  }
  let linear, constant, other;
  const pivot = curves.findIndex(terms => terms.length === 2);
  if (preferences.analysisElimination !== 'eliminate' && pivot >= 0) {
    [constant, linear] = curves[pivot];
    other = curves[1 - pivot];
    step('选出对 y 为一次的方程，移项以备代入。', `(${math.tex(linear)})y=-(${math.tex(constant)})`);
  } else if (p.length === 1 || q.length === 1) {
    [constant] = p.length === 1 ? p : q;
    linear = '0';
    step('先解只含 x 的一个方程。', `${math.tex(constant)}=0`);
  } else if (p.length !== q.length) {
    [constant, linear] = curves[pivot];
    other = curves[1 - pivot];
    step('两式关于 y 的次数不同，先由一次式表示 y，再代入另一式。', `(${math.tex(linear)})y=-(${math.tex(constant)})`);
  } else {
    if (preferences.analysisElimination === 'substitute') step('两式关于 y 均为二次，先用加减消元得到一次式。');
    const [leadP, leadQ] = [p.at(-1), q.at(-1)];
    constant = math.expand(`(${leadQ})*(${p[0]})-(${leadP})*(${q[0]})`);
    linear = p.length === 2 ? '0' : math.expand(`(${leadQ})*(${p[1]})-(${leadP})*(${q[1]})`);
    other = p;
    step('将两式乘以相应系数后相减，消去最高次的 y 项。', `${math.tex(`(${linear})*y+(${constant})`)}=0`);
  }
  if (math.equals(linear)) {
    const solution = math.solvePolynomial(constant, options);
    if (solution?.all) {
      const variableCoefficient = [p.at(-1), q.at(-1)].some(value => !math.constant(value));
      return { points, infinite: !variableCoefficient, complete: !variableCoefficient, expression: constant };
    }
    for (const x of solution?.roots ?? []) solveY(x);
    return { points, infinite, complete: complete && Boolean(solution?.complete), expression: solution?.expression ?? constant };
  }
  const value = `-(${constant})`;
  step('一次项系数非零时解出 y，代入另一式并清除分母。系数为零的情形随后单独检查。',
    `y=\\frac{${math.tex(value)}}{${math.tex(linear)}}`);
  const equation = math.expand(other.map((part, i) => `(${part})*(${value})^${i}*(${linear})^${other.length - 1 - i}`).join('+'));
  const regular = math.solvePolynomial(equation, options);
  if (regular?.all) infinite = true;
  for (const x of regular?.roots ?? []) {
    if (!math.equals(math.substitute(linear, 'x', x))) {
      points.push([x, math.substitute(`(${value})/(${linear})`, 'x', x)]);
    }
  }
  const exceptional = math.solvePolynomial(linear);
  for (const x of exceptional?.roots ?? []) if (math.equals(math.substitute(constant, 'x', x))) solveY(x);
  return { points, infinite, complete: complete && Boolean(regular?.complete && exceptional?.complete), expression: regular?.expression ?? equation };
}
