import { affine, affineInverse, basicModel, periodicFamily } from './analysis-equations.mjs';
import { conditionIntervals, contains, describeConditions, interval, intervalsText, realLine, sampleBetween,
  singleton, testConditions, unionIntervals } from './analysis-domain.mjs';

const trig = ['sin', 'cos', 'tan'];

export function naturalDomain(math, conditions) {
  const intervals = conditionIntervals(math, conditions);
  if (intervals) return { intervals, holes: [] };
  const holes = [];
  for (const condition of conditions) {
    if (math.constant(condition.expression)) {
      if (testConditions(math, [condition], {}) === false) return { intervals: [], holes: [] };
      continue;
    }
    if (condition.relation !== '!=' || condition.node.call !== 'cos') return {};
    const argument = affine(math, math.source(condition.node.args[0]));
    if (!argument) return {};
    holes.push(periodicFamily(math, argument, 'pi/2', 'pi'));
  }
  return { holes };
}

function showDomain(ctx, domain, conditions) {
  const { math, step, answer } = ctx;
  if (domain.intervals) {
    step(conditions.length ? '联立原式的限制，用各临界点划分区间并检验符号。' : '各项在全体实数上都有定义。');
    const value = intervalsText(math, domain.intervals);
    answer('定义域', value.plain, value.tex);
  } else if (domain.holes?.length) {
    step('正切在余弦为零时无定义，用基本三角方程求出这些点。');
    answer('定义域', '全体实数去掉下列点');
    for (const family of domain.holes) ctx.family(family, '排除', '\\ne');
  } else {
    const restrictions = describeConditions(math, conditions);
    const latex = restrictions.every(rule => rule.tex) ? `\\{x\\in\\mathbb R\\mid ${restrictions.map(rule => rule.tex).join(',\\ ')}\\}` : '';
    answer('定义域条件', restrictions.map(rule => rule.plain).join(' 且 '), latex);
  }
}

function mapInterval(math, range, scale, shift) {
  const image = value => value === null ? null : math.simplify(`(${scale})*(${value})+(${shift})`);
  if (math.sign(scale) > 0) return interval(image(range.left), image(range.right), range.leftClosed, range.rightClosed);
  return interval(image(range.right), image(range.left), range.rightClosed, range.leftClosed);
}

function baseIntervals(model) {
  const branch = (range, sign) => ({ range, sign });
  if (model.kind === 'exp') return { domain: [realLine], range: [interval('0', null)], branches: [branch(realLine, 1)] };
  if (model.kind === 'log') return { domain: [interval('0', null)], range: [realLine], branches: [branch(interval('0', null), 1)] };
  if (model.kind === 'abs') return {
    domain: [realLine], range: [interval('0', null, true)], vertex: true,
    branches: [branch(interval(null, '0', false, true), -1), branch(interval('0', null, true), 1)],
  };
  const [p, q] = model.exponent;
  const odd = p % 2n !== 0n;
  if (q % 2n === 0n) {
    const positive = interval('0', null, p > 0n);
    return { domain: [positive], range: [positive], branches: [branch(positive, p > 0n ? 1 : -1)] };
  }
  if (p > 0n && odd) return { domain: [realLine], range: [realLine], branches: [branch(realLine, 1)] };
  if (p > 0n) return {
    domain: [realLine], range: [interval('0', null, true)], vertex: true,
    branches: [branch(interval(null, '0', false, true), -1), branch(interval('0', null, true), 1)],
  };
  const domain = [interval(null, '0'), interval('0', null)];
  return { domain, range: odd ? domain : [domain[1]], branches: [branch(domain[0], odd ? -1 : 1), branch(domain[1], -1)] };
}

function sameIntervals(math, a, b) {
  return a.length === b.length && a.every((range, i) => Object.keys(range).every(key =>
    range[key] === b[i][key] || (typeof range[key] === 'string' && typeof b[i][key] === 'string' && math.equals(range[key], b[i][key]))));
}

function basicBehavior(math, model, domain) {
  if (!model) return undefined;
  if (trig.includes(model.kind)) {
    if (model.kind === 'tan') {
      const hole = periodicFamily(math, model.argument, 'pi/2', 'pi');
      if (domain.holes?.length !== 1 || !sameFamily(math, hole, domain.holes[0])) return undefined;
    } else if (!domain.intervals || !sameIntervals(math, domain.intervals, [realLine])) return undefined;
    return model;
  }
  if (!domain.intervals) return undefined;
  const base = baseIntervals(model);
  const inverse = affineInverse(math, model.argument, '0');
  const width = math.simplify(`1/(${model.argument.slope})`);
  const argumentToX = value => mapInterval(math, value, width, inverse);
  const whole = unionIntervals(math, base.domain.map(argumentToX));
  if (!sameIntervals(math, domain.intervals, whole)) return undefined;
  return { ...model, vertex: base.vertex ? inverse : undefined,
    valueRange: unionIntervals(math, base.range.map(value => mapInterval(math, value, model.scale, model.offset))),
    branches: base.branches.map(({ range, sign }) => ({
      range: argumentToX(range), sign: sign * math.sign(model.scale) * math.sign(model.argument.slope) *
        (model.base ? math.compare(model.base, '1') : 1),
    })),
  };
}

function sameFamily(math, first, second) {
  return math.equals(first.period, second.period) &&
    math.rationalParts(`(${math.subtract(first.start, second.start)})/(${first.period})`)?.[1] === 1n;
}

function evaluateParity(ctx, source, domain, model) {
  const { math, step, answer, partial } = ctx;
  const mirrored = domain.intervals?.map(range => mapInterval(math, range, '-1', '0')).reverse();
  const symmetric = mirrored ? sameIntervals(math, domain.intervals, mirrored) : domain.holes?.length
    ? domain.holes.every(hole => domain.holes.some(candidate => sameFamily(math, { ...hole, start: math.simplify(`-(${hole.start})`) }, candidate)))
    : undefined;
  if (symmetric === false) {
    step('先检查定义域。原定义域关于原点不对称。');
    answer('奇偶性', '非奇非偶函数。');
    return;
  }
  if (symmetric === undefined || domain.intervals?.length === 0) {
    partial('需要先确定定义域及其对称性。');
    return;
  }
  const negative = math.substitute(source.expression, 'x', '-x');
  step('定义域关于原点对称，代入 −x 后比较。', `f(-x)=${math.tex(negative)},\\quad f(x)=${math.tex(source.expression)}`);
  let even = math.equals(negative, source.expression), odd = math.equals(negative, `-(${source.expression})`);
  if (model?.kind === 'power' && math.equals(model.argument.shift) && model.exponent[1] % 2n !== 0n) {
    even ||= model.exponent[0] % 2n === 0n;
    odd ||= model.exponent[0] % 2n !== 0n && math.equals(model.offset);
  }
  if (even || odd) {
    answer('奇偶性', even && odd ? '既是奇函数又是偶函数。' : even ? '偶函数。' : '奇函数。',
      even && odd ? 'f(x)=0' : even ? 'f(-x)=f(x)' : 'f(-x)=-f(x)');
    return;
  }
  const rational = math.rational(source.right);
  if (rational) {
    step('将两式通分，分子比较表明两种恒等关系均不成立。');
    answer('奇偶性', '非奇非偶函数。');
    return;
  }
  let failsEven = false, failsOdd = false;
  for (const x of ['1', '2', '1/2', 'pi/2', 'pi/4', '3']) {
    const opposite = `-(${x})`;
    if (!testConditions(math, source.conditions, { x }) || !testConditions(math, source.conditions, { x: opposite })) continue;
    const normal = math.at(source.right, { x }), reflected = math.at(source.right, { x: opposite });
    const evenSign = math.compare(normal, reflected), oddSign = math.compare(normal, `-(${reflected})`);
    if ((evenSign && !failsEven) || (oddSign && !failsOdd)) {
      step('代入定义域中的对称取点检验。', `f(${math.tex(x)})=${math.tex(normal)},\\quad f(-${math.tex(x)})=${math.tex(reflected)}`);
      failsEven ||= Boolean(evenSign); failsOdd ||= Boolean(oddSign);
    }
    if (failsEven && failsOdd) { answer('奇偶性', '非奇非偶函数。'); return; }
  }
  partial('已比较 f(−x) 和 f(x)，等式关系仍待确定。');
}

function trigonometricBehavior(ctx, command, model, source) {
  const { math, step, answer } = ctx;
  const { kind, argument, scale, offset } = model;
  const intervalPeriod = kind === 'tan' ? 'pi' : '2*pi';
  const family = start => periodicFamily(math, argument, start, intervalPeriod);
  const factor = math.sign(scale) * math.sign(argument.slope);
  if (command === 'Period') {
    const period = family('0').period;
    step('内层角增加一个基本周期，图象重复。最小正周期为基本周期除以内层一次项系数的绝对值。',
      `T_0=${math.tex(intervalPeriod)},\\quad T=\\frac{T_0}{\\left|${math.tex(argument.slope)}\\right|}=${math.tex(period)}`);
    answer('最小正周期', period, math.tex(period));
  } else if (command === 'Range') {
    const parts = kind === 'tan' ? [realLine] : [mapInterval(math, interval('-1', '1', true, true), scale, offset)];
    step('先取基本三角函数的值域，按外层系数伸缩、平移并整理端点。');
    const value = intervalsText(math, parts);
    answer('值域', value.plain, value.tex);
  } else if (command === 'Monotonicity') {
    if (ctx.preferences.analysisMonotonicity === 'difference') {
      step('用诱导公式和单位圆，在基本区间确定增减，再平移到各周期。');
    } else {
      const derivative = math.cas.diff(source.expression, 'x').text();
      step('求导，在一个基本区间内判断导函数符号，再按周期延拓。', `f'(x)=${math.tex(math.factored(derivative))}`);
    }
    const pieces = kind === 'tan' ? [['-pi/2', 'pi/2', 1]]
      : kind === 'sin' ? [['-pi/2', 'pi/2', 1], ['pi/2', '3*pi/2', -1]]
        : [['0', 'pi', -1], ['pi', '2*pi', 1]];
    for (const [low, high, sign] of pieces) {
      const left = math.sign(argument.slope) > 0 ? family(low) : family(high);
      const right = math.sign(argument.slope) > 0 ? family(high) : family(low);
      const begin = ctx.familyTex(left), end = ctx.familyTex(right);
      const edge = kind === 'tan' ? ['(', ')'] : ['[', ']'];
      answer(sign * factor > 0 ? '递增区间' : '递减区间', `${edge[0]}${ctx.familyText(left)}, ${ctx.familyText(right)}${edge[1]}，k ∈ ℤ`,
        `${edge[0]}${begin},\\ ${end}${edge[1]},\\quad k\\in\\mathbb Z`);
    }
  } else if (command === 'Extremum') {
    if (kind === 'tan') {
      step('正切在两个相邻的竖直渐近线之间严格递增。');
      ctx.noReal('没有局部极值。');
    } else {
      const derivative = math.cas.diff(source.expression, 'x').text();
      step('先求导。导数在波峰、波谷两侧分别由正变负、由负变正。', `f'(x)=${math.tex(math.factored(derivative))}`);
      const angles = kind === 'sin' ? ['pi/2', '3*pi/2'] : ['0', 'pi'];
      for (const [i, angle] of angles.entries()) {
        const locations = family(angle);
        const height = math.simplify(`(${offset})${i ? '-' : '+'}(${scale})`);
        const label = math.sign(scale) === (i ? -1 : 1) ? '极大值' : '极小值';
        answer(label, `x = ${ctx.familyText(locations)}，y = ${height}，k ∈ ℤ`,
          `x=${ctx.familyTex(locations)},\\quad y=${math.tex(height)},\\quad k\\in\\mathbb Z`);
        ctx.markFamily(locations, x => ctx.markPoint([x, height]));
      }
    }
  } else if (command === 'Asymptote') {
    if (kind === 'tan') {
      const holes = family('pi/2');
      step('内层角趋近 π/2 的奇数倍时，正弦的绝对值趋近 1，余弦趋近 0，得到竖直渐近线。');
      ctx.family(holes, '渐近线');
      ctx.markFamily(holes, x => ctx.markLine(['1', '0', `-(${x})`]));
    } else {
      step('函数有界，且周期重复取到不同的最大值和最小值。');
      ctx.noReal('没有渐近线。');
    }
  } else return false;
  return true;
}

function showMonotonicity(ctx, intervals, direction) {
  if (!intervals.length) return;
  const value = intervalsText(ctx.math, intervals);
  ctx.answer(direction, value.plain, value.tex);
}

function basicProperties(ctx, command, model, source) {
  const { math, step, answer, point, line, preferences } = ctx;
  if (!model) return false;
  if (trig.includes(model.kind)) return trigonometricBehavior(ctx, command, model, source);
  if (command === 'Range') {
    step('先读出基本函数的值域，再用外层伸缩、翻折和平移换算值域。');
    const value = intervalsText(math, model.valueRange);
    answer('值域', value.plain, value.tex);
  } else if (command === 'Monotonicity' || command === 'Extremum') {
    const derivative = model.kind === 'abs' ? null : math.cas.diff(source.expression, 'x').text();
    if (model.kind === 'abs') {
      step('按内层一次式的正负拆开绝对值。两边各是一次函数，在内层为零的位置比较两侧的增减。');
    } else if (command === 'Monotonicity' && preferences.analysisMonotonicity === 'difference') {
      const reason = model.kind === 'log' ? '作差得到 log_b(v/u)，按底数和比值与 1 的大小判符号。'
        : model.kind === 'exp' ? '将指数函数的差分解为正因子与 b^(v−u)−1 的乘积。'
          : '在同号区间用实数幂的大小关系，按内层一次式及外层系数的符号判断增减。';
      step(reason);
    } else {
      step('在实数可导区间求导，内层为零时分段讨论。', `f'(x)=${math.tex(math.factored(derivative))}`);
    }
    if (command === 'Extremum') {
      if (model.vertex === undefined) ctx.noReal('定义域内没有两侧增减方向相反的点。');
      else point([model.vertex, model.offset], math.sign(model.scale) > 0 ? '极小值点' : '极大值点');
    } else {
      for (const [sign, label] of [[1, '递增区间'], [-1, '递减区间']]) {
        const ranges = model.branches.filter(item => item.sign === sign).map(item => item.range);
        showMonotonicity(ctx, unionIntervals(math, ranges), label);
      }
    }
  } else if (command === 'Period') {
    step('图象在至少一个无界的尾部区间严格单调，可在该区间内比较相差任意正数的两点。');
    ctx.noReal('没有正周期。');
  } else if (command === 'Asymptote') {
    const exponential = model.kind === 'exp', logarithm = model.kind === 'log';
    const negativePower = model.kind === 'power' && model.exponent[0] < 0n;
    if (exponential || negativePower) {
      step(exponential ? '指数趋于使幂趋于零的一端时，函数值趋于平移量。' : '远离内层零点时，负指数幂趋于零。');
      line(['0', '1', `-(${model.offset})`], '水平渐近线');
    }
    if (logarithm || negativePower) {
      step('当内层一次式从定义域一侧趋近零时，函数值的绝对值趋于无穷。');
      line([model.argument.slope, '0', model.argument.shift], '竖直渐近线');
    }
    if (!exponential && !logarithm && !negativePower) return false;
  } else return false;
  return true;
}

function rationalAsymptotes(ctx, [p, q]) {
  const { math, step, line, noReal, partial } = ctx;
  const numerator = math.polynomial(p), denominator = math.polynomial(q);
  if (!numerator || !denominator) return false;
  if (denominator.length === 1) {
    step('约分后的分母是非零常数，排除的点若存在，只是原式的空点。');
    noReal('没有独立的渐近线。');
    return true;
  }
  const poles = math.solvePolynomial(q, { step, method: ctx.preferences.analysisQuadratic });
  step('约分后检查分母的实根。只有分母为零而分子非零时，才为竖直渐近线。', `${math.tex(q)}=0`);
  let count = 0;
  for (const x of poles?.roots ?? []) {
    if (math.sign(math.substitute(p, 'x', x))) {
      line(['1', '0', `-(${x})`], '竖直渐近线');
      count++;
    }
  }
  if (numerator.length - denominator.length <= 1) {
    const [quotient, remainder] = math.divide(p, q);
    const coefficients = quotient !== undefined && math.polynomial(quotient);
    const rest = remainder !== undefined && math.polynomial(remainder);
    if (coefficients && rest && rest.length < denominator.length && math.equals(`(${quotient})*(${q})+(${remainder})`, p)) {
      step('多项式除法将原式写成商加余分式。余式的次数低于分母，沿无穷远趋于零。',
        `f(x)=${math.tex(quotient)}+\\frac{${math.tex(remainder)}}{${math.tex(q)}}`);
      const [b, a = '0'] = coefficients;
      line([a, '-1', b], math.equals(a) ? '水平渐近线' : '斜渐近线');
      count++;
    }
  }
  if (!poles?.complete) partial('分母已化简，尚未确定所有实根。');
  else if (!count) noReal('没有渐近线。');
  return true;
}

function derivativePieces(ctx, p, q, domain, command) {
  const { math, step, preferences } = ctx;
  if (!domain.intervals) return undefined;
  const numerator = math.polynomial(p), denominator = math.polynomial(q);
  if (!numerator || !denominator) return undefined;
  const byDifference = command === 'Monotonicity' && preferences.analysisMonotonicity === 'difference';
  let signExpression;
  if (byDifference && ((denominator.length === 1 && numerator.length <= 3) || (denominator.length === 2 && numerator.length <= 2))) {
    const [p0, p1 = '0', p2 = '0'] = numerator;
    const [q0, q1 = '0'] = denominator;
    signExpression = math.expand(`(${q0})*(${p1})-(${p0})*(${q1})+2*(${q0})*(${p2})*x`);
    const factor = math.expand(`(${q0})*(${p1})-(${p0})*(${q1})+(${q0})*(${p2})*(u+v)`);
    step('取同一区间内 u<v。作差、通分后提取正因子 v−u。分母同号，判剩余因子的符号。', 
      `f(v)-f(u)=\\frac{(v-u)\\left(${math.tex(factor)}\\right)}{Q(u)Q(v)},\\quad Q(x)=${math.tex(q)}`);
  } else {
    if (byDifference) step('当前式子的作差结果无法直接判号，使用导数符号法。');
    const dp = math.cas.diff(p, 'x').text(), dq = math.cas.diff(q, 'x').text();
    signExpression = math.expand(`(${dp})*(${q})-(${p})*(${dq})`);
    const factored = math.factored(signExpression);
    step(denominator.length === 1 ? '求导并整理因式，按因式判断导数符号。' : '用商的求导法则，分母平方为正，判断分子的符号。',
      `f'(x)=${denominator.length === 1 ? math.tex(math.factored(`(${factored})/(${q})^2`))
        : `\\frac{${math.tex(factored)}}{\\left(${math.tex(q)}\\right)^2}`}`);
  }
  const turning = math.solvePolynomial(signExpression, { method: preferences.analysisQuadratic, step });
  if (!turning?.complete) {
    ctx.partial('已整理符号表达式，仍需确定它的全部实零点。');
    ctx.answer('待判号', math.factored(signExpression), math.tex(math.factored(signExpression)));
    return undefined;
  }
  const pieces = [];
  for (const range of domain.intervals) {
    const inner = turning.roots.filter(root => contains(math, interval(range.left, range.right), root));
    const edges = [range.left, ...inner, range.right];
    for (let i = 0; i < edges.length - 1; i++) {
      const left = edges[i], right = edges[i + 1];
      const sign = left !== null && math.equals(left, right) ? 0
        : math.sign(math.substitute(signExpression, 'x', sampleBetween(math, left, right)));
      if (sign === undefined) return undefined;
      pieces.push({ range: interval(left, right, i > 0 || range.leftClosed, i < inner.length || range.rightClosed), sign });
    }
  }
  for (const { sign, range } of pieces) {
    const value = intervalsText(math, [range]);
    const state = sign > 0 ? '正，递增' : sign < 0 ? '负，递减' : '函数值恒定';
    step(`在此区间内的符号及变化：${state}。`, value.tex, value.plain);
  }
  return pieces;
}

function rationalLimit(math, p, q, x, direction) {
  const numerator = math.polynomial(p), denominator = math.polynomial(q);
  if (math.equals(p)) return '0';
  if (x === null) {
    const degree = numerator.length - denominator.length;
    if (degree < 0) return '0';
    const ratio = math.simplify(`(${numerator.at(-1)})/(${denominator.at(-1)})`);
    if (!degree) return ratio;
    const sign = math.sign(ratio) * (degree % 2 ? direction : 1);
    return sign > 0 ? '+∞' : '−∞';
  }
  const firstNonzero = value => {
    let degree = 0, at = math.substitute(value, 'x', x);
    while (math.equals(at) && !math.constant(value)) {
      value = math.cas.diff(value, 'x').text();
      at = math.substitute(value, 'x', x);
      degree++;
    }
    return { degree, value: at };
  };
  const a = firstNonzero(p), b = firstNonzero(q);
  if (a.degree > b.degree) return '0';
  const value = math.simplify(`(${a.value})/(${b.value})`);
  if (a.degree === b.degree) return value;
  const sign = math.sign(value) * ((b.degree - a.degree) % 2 ? direction : 1);
  return sign > 0 ? '+∞' : '−∞';
}

function rationalProperties(ctx, command, fraction, domain) {
  const { math, step, answer, noReal, point } = ctx;
  if (command === 'Asymptote') return rationalAsymptotes(ctx, fraction);
  if (command === 'Period') {
    if (!domain.intervals?.length) return false;
    if (math.constant(`(${fraction[0]})/(${fraction[1]})`) && sameIntervals(math, domain.intervals, [realLine])) {
      step('常函数对任意平移保持同一个函数值。');
      answer('周期', '任意正数都是周期，没有最小正周期。');
    } else {
      step('有理函数的定义域若存在有限个空点，任意非零平移都无法保持空点集合。全实轴上的非常值有理函数在远处有严格单调区间。');
      noReal('没有正周期。');
    }
    return true;
  }
  const pieces = derivativePieces(ctx, ...fraction, domain, command);
  if (!pieces) return ctx.result.status === 'partial';
  if (command === 'Monotonicity') {
    for (const [sign, label] of [[1, '递增区间'], [-1, '递减区间'], [0, '常值区间']]) {
      const ranges = pieces.filter(item => item.sign === sign).map(item => item.range);
      showMonotonicity(ctx, unionIntervals(math, ranges), label);
    }
  } else if (command === 'Extremum') {
    let count = 0;
    for (let i = 1; i < pieces.length; i++) {
      const previous = pieces[i - 1], current = pieces[i], x = current.range.left;
      if (x !== null && previous.range.right !== null && math.equals(previous.range.right, x) &&
          current.range.leftClosed && previous.sign * current.sign === -1) {
        const value = math.substitute(`(${fraction[0]})/(${fraction[1]})`, 'x', x);
        step(previous.sign > 0 ? '先递增后递减，得到极大值点。' : '先递减后递增，得到极小值点。', `x=${math.tex(x)}`);
        point([x, value], previous.sign > 0 ? '极大值点' : '极小值点');
        count++;
      }
    }
    if (!count) noReal('定义域内没有两侧增减方向相反的点。');
  } else if (command === 'Range') {
    const limits = pieces.map(({ range, sign }) => {
      if (!sign) return singleton(math.substitute(`(${fraction[0]})/(${fraction[1]})`, 'x', range.left ?? '0'));
      const low = rationalLimit(math, ...fraction, range.left, range.left === null ? -1 : 1);
      const high = rationalLimit(math, ...fraction, range.right, range.right === null ? 1 : -1);
      const [a, b, closedA, closedB] = sign > 0 ? [low, high, range.leftClosed, range.rightClosed]
        : [high, low, range.rightClosed, range.leftClosed];
      return interval(a === '−∞' ? null : a, b === '+∞' ? null : b, closedA, closedB);
    });
    step('逐段比较端点值或端点趋近时的值。端点属于定义域时取闭端点，最后把各段值域合并。');
    const result = intervalsText(math, unionIntervals(math, limits));
    answer('值域', result.plain, result.tex);
  } else return false;
  return true;
}

export function analyzeFunction(ctx, command, source) {
  const { math, step, partial, noReal } = ctx;
  const domain = naturalDomain(math, source.conditions);
  if (command === 'Domain') { showDomain(ctx, domain, source.conditions); return; }
  if (domain.intervals?.length === 0) {
    step('各项定义条件的交集为空集。');
    noReal('原式没有实数定义域。');
    return;
  }
  const model = basicModel(math, source.right, step);
  if (command === 'Parity') { evaluateParity(ctx, source, domain, model); return; }
  const rational = math.rational(source.right);
  const fraction = rational && math.reducedFraction(...rational);
  if (fraction) {
    if (!math.equals(rational[1], '1')) {
      step('保留原定义域，用公因式约分并整理分子和分母。', `f(x)=\\frac{${math.tex(math.factored(fraction[0]))}}{${math.tex(math.factored(fraction[1]))}}`);
    }
    if (rationalProperties(ctx, command, fraction, domain)) return;
  }
  if (basicProperties(ctx, command, basicBehavior(math, model, domain), source)) return;
  const simplified = math.simplify(source.expression);
  step('保留原定义条件并整理解析式。', `f(x)=${math.tex(simplified)}`);
  partial('已整理解析式，此项性质仍待推导。');
}
