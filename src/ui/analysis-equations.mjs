import { numberNode, operation } from './analysis-algebra.mjs';

export function affine(math, expression) {
  const terms = math.polynomial(expression);
  if (terms?.length !== 2 || ![-1, 1].includes(math.sign(terms[1]))) return undefined;
  return { slope: terms[1], shift: terms[0] };
}

export function affineInverse(math, { slope, shift }, value) {
  return math.simplify(`(${math.subtract(value, shift)})/(${slope})`);
}

export function periodicFamily(math, argument, start, period) {
  return {
    start: affineInverse(math, argument, start),
    period: math.simplify(`(${period})/(${math.sign(argument.slope)}*(${argument.slope}))`),
  };
}

function termsOf(node, sign = 1) {
  if (node.child) return termsOf(node.child, node.sign === '-' ? -sign : sign);
  if (node.op === '+' || node.op === '-') {
    return [...termsOf(node.left, sign), ...termsOf(node.right, node.op === '-' ? -sign : sign)];
  }
  return [{ node, sign }];
}

function extractScale(math, node, scale) {
  if (node.child) return extractScale(math, node.child, math.simplify(`${node.sign}(${scale})`));
  if (node.op === '*' || node.op === '/') {
    const left = math.source(node.left), right = math.source(node.right);
    if (math.constant(right)) return extractScale(math, node.left, math.simplify(`(${scale})${node.op}(${right})`));
    if (math.constant(left)) {
      const value = node.op === '/' ? operation('^', node.right, { sign: '-', child: numberNode(1) }) : node.right;
      return extractScale(math, value, math.simplify(`(${scale})*(${left})`));
    }
  }
  return { node, scale };
}

function primitive(math, node, scale) {
  let kind, input, exponent, base;
  if (node.op === '^') {
    const left = math.source(node.left), right = math.source(node.right);
    if (math.constant(left)) { kind = 'exp'; input = node.right; base = math.simplify(left); }
    else { kind = 'power'; input = node.left; exponent = math.rationalParts(right); }
  } else if (node.call === 'sqrt' || node.call === 'nroot') {
    kind = 'power'; input = node.args[0];
    const index = node.call === 'sqrt' ? [2n, 1n] : math.rationalParts(math.source(node.args[1]));
    if (index?.[1] === 1n && index[0] > 0n) exponent = [1n, index[0]];
  } else if (node.call === 'exp') {
    kind = 'exp'; input = node.args[0]; base = 'e';
  } else if (['ln', 'lg', 'log'].includes(node.call)) {
    kind = 'log'; input = node.args.at(-1);
    base = node.call === 'ln' ? 'e' : node.call === 'lg' ? '10' : math.source(node.args[0]);
  } else if (['abs', 'sin', 'cos', 'tan'].includes(node.call)) {
    kind = node.call; input = node.args[0];
  }
  if (!input || math.equals(scale) || (kind === 'power' && (!exponent || exponent[0] === 0n))) return undefined;
  if (base && (math.sign(base) !== 1 || math.equals(base, '1'))) return undefined;
  const expression = math.source(input);
  const argument = affine(math, expression);
  return argument && { kind, input, argument, expression, exponent, base, scale };
}

function decompose(math, tree) {
  const varying = [];
  let offset = '0';
  for (const term of termsOf(tree)) {
    const expression = math.source(term.node);
    if (math.constant(expression)) offset = math.simplify(`(${offset})+(${term.sign})*(${expression})`);
    else {
      const { node, scale } = extractScale(math, term.node, String(term.sign));
      varying.push({ ...term, model: primitive(math, node, scale) });
    }
  }
  return { varying, offset };
}

export function basicModel(math, tree, step) {
  const { varying, offset } = decompose(math, tree);
  if (varying.length === 1 && varying[0].model) return { ...varying[0].model, offset };
  if (varying.length === 2 && varying.every(term => term.model)) {
    const model = harmonic({ math, step }, ...varying.map(term => term.model));
    if (model) return { ...model, offset };
  }
}

function harmonic(ctx, first, second) {
  const { math, step } = ctx;
  const sine = first.kind === 'sin' ? first : second;
  const cosine = first.kind === 'cos' ? first : second;
  if (sine.kind !== 'sin' || cosine.kind !== 'cos' || !math.equals(sine.expression, cosine.expression)) return undefined;
  const a = sine.scale, b = cosine.scale;
  const scale = math.simplify(`sqrt((${a})^2+(${b})^2)`);
  const phase = math.simplify(`atan((${b})/(${a}))${math.sign(a) < 0 ? '+pi' : ''}`);
  const shift = math.simplify(`(${sine.argument.shift})+(${phase})`);
  const expression = math.simplify(`(${sine.expression})+(${phase})`);
  step?.('同角正弦与余弦合并，利用两角和的正弦公式。', `${math.tex(`(${a})*sin(u)+(${b})*cos(u)`)}=${math.tex(scale)}\\sin\\left(${math.tex(`u+(${phase})`)}\\right)`);
  return { ...sine, scale, expression, argument: { ...sine.argument, shift } };
}

function solveBase(ctx, model, target) {
  const { math, step } = ctx;
  const { kind, argument, base, exponent } = model;
  const { tex, simplify, sign } = math;
  const polarity = sign(target);
  if (polarity === undefined) return undefined;
  const fromAngles = (angles, period) => ({
    roots: [], complete: true, families: angles.map(angle => periodicFamily(math, argument, angle, period)),
  });
  const fromValues = values => ({
    roots: math.ordered(values.map(value => affineInverse(math, argument, value))), complete: true, families: [],
  });
  const noReal = reason => {
    step(reason);
    return fromValues([]);
  };
  step('把内层一次式记为 u，移项并除以外层系数。', `u=${tex(model.expression)},\\quad ${kind === 'power' ? tex(`u^(${exponent[0]}/${exponent[1]})`) : kind === 'abs' ? '|u|' : kind === 'exp' ? `\\left(${tex(base)}\\right)^u` : kind === 'log' ? `\\log_{${tex(base)}}u` : `\\${kind} u`}=${tex(target)}`);
  if (kind === 'sin' || kind === 'cos') {
    if (math.compare(target, '-1') < 0 || math.compare(target, '1') > 0) return noReal('正弦、余弦的值域是 [−1, 1]。');
    if (kind === 'sin' && polarity === 0) {
      step('单位圆上纵坐标为零的位置相隔 π。', 'u=k\\pi,\\quad k\\in\\mathbb{Z}');
      return fromAngles(['0'], 'pi');
    }
    const alpha = simplify(`${kind === 'sin' ? 'asin' : 'acos'}(${target})`);
    const other = simplify(kind === 'sin' ? `pi-(${alpha})` : `-(${alpha})`);
    const unique = math.rationalParts(`((${alpha})-(${other}))/(2*pi)`)?.[1] === 1n ? [alpha] : [alpha, other];
    step('用单位圆上的对称位置得到一个周期内的解，再加上整数倍周期。', `\\alpha=${tex(alpha)},\\quad T=2\\pi`);
    return fromAngles(unique, '2*pi');
  }
  if (kind === 'tan') {
    const alpha = simplify(`atan(${target})`);
    step('先取正切在一个基本区间中的解，再加上整数倍 π。', `u=${tex(alpha)}+k\\pi`);
    return fromAngles([alpha], 'pi');
  }
  if (kind === 'exp') {
    if (polarity <= 0) return noReal('指数函数的函数值恒为正。');
    const value = simplify(`log(${target})/log(${base})`);
    step('由指数与对数的互逆关系取对数。', `u=\\log_{${tex(base)}}\\left(${tex(target)}\\right)=${tex(value)}`);
    return fromValues([value]);
  }
  if (kind === 'log') {
    const value = simplify(`(${base})^(${target})`);
    step('把对数式改写成等价的指数式。', `u=${tex(value)}`);
    return fromValues([value]);
  }
  if (kind === 'abs') {
    if (polarity < 0) return noReal('绝对值非负。');
    step('按 u 的正负分两种情况。', `u=\\pm\\left(${tex(target)}\\right)`);
    return fromValues([target, simplify(`-(${target})`)]);
  }
  const [p, q] = exponent;
  if (polarity === 0) return p > 0n ? fromValues(['0']) : noReal('负指数幂在定义域内恒不为零。');
  const signChanges = p % 2n !== 0n && q % 2n !== 0n;
  if (polarity < 0 && !signChanges) return noReal('这个幂在实数定义域内非负。');
  const value = simplify(math.realPower(target, `${q}/(${p})`));
  step('按指数的分子、分母奇偶性取对应的实数根。', `u=${tex(value)}`);
  return p % 2n === 0n && q % 2n !== 0n ? fromValues([value, simplify(`-(${value})`)]) : fromValues([value]);
}

function solveMatchingBases(ctx, [first, second]) {
  const { math, step, preferences } = ctx;
  if (first.kind !== second.kind || !math.equals(first.scale, `-(${second.scale})`)) return undefined;
  const kind = first.kind;
  const difference = math.subtract(first.expression, second.expression);
  const sum = `(${first.expression})+(${second.expression})`;
  if (['exp', 'log'].includes(kind) && math.equals(first.base, second.base)) {
    step('同底的两个函数严格单调，函数值相等时自变量相等。', `${math.tex(first.expression)}=${math.tex(second.expression)}`);
    return math.solvePolynomial(difference, { method: preferences.analysisQuadratic, step });
  }
  if (!['sin', 'cos', 'tan'].includes(kind)) return undefined;
  const period = kind === 'tan' ? 'pi' : '2*pi';
  const conditions = [[difference, '0']];
  if (kind === 'sin') conditions.push([sum, 'pi']);
  if (kind === 'cos') conditions.push([sum, '0']);
  step('利用单位圆上的对称关系，把三角函数值相等改写为角之间的关系。',
    conditions.map(([expression, start]) => `${math.tex(expression)}=${math.tex(start)}+k\\left(${math.tex(period)}\\right)`).join('\\quad\\text{或}\\quad '));
  const families = [];
  for (const [expression, start] of conditions) {
    const argument = affine(math, expression);
    if (argument) families.push(periodicFamily(math, argument, start, period));
    else if (math.rationalParts(`(${math.subtract(expression, start)})/(${period})`)?.[1] === 1n) {
      return { roots: [], complete: true, all: true };
    }
  }
  return { roots: [], complete: true, families };
}

function solveRadical(ctx, terms, offset) {
  const { math, step, preferences } = ctx;
  const radical = terms.find(term => term.model?.kind === 'power' && term.model.exponent[0] === 1n && term.model.exponent[1] === 2n);
  if (!radical) return undefined;
  const polynomial = terms.filter(term => term !== radical).reduce(
    (sum, term) => `(${sum})+(${term.sign})*(${math.source(term.node)})`, offset);
  if (!math.polynomial(polynomial)) return undefined;
  const { scale, expression } = radical.model;
  const right = math.simplify(`-(${polynomial})/(${scale})`);
  step('移项孤立根式。平方前，根式另一边也需要非负。', `\\sqrt{${math.tex(expression)}}=${math.tex(right)},\\quad ${math.tex(right)}\\ge0`);
  const squared = math.expand(`(${expression})-(${right})^2`);
  step('两边平方，将所得方程的实根作为候选解。', `${math.tex(squared)}=0`);
  return math.solvePolynomial(squared, { method: preferences.analysisQuadratic, step });
}

export function solveExpression(ctx, tree) {
  const { math, step, preferences } = ctx;
  const expression = math.source(tree);
  const rational = math.rational(tree);
  if (rational) {
    const [numerator, denominator] = rational;
    const reduced = math.reducedFraction(numerator, denominator);
    if (reduced) {
      const [p, q] = reduced;
      if (!math.equals(denominator, '1')) {
        step('保留原定义域，通分并约去公因式。分式为零时分子为零。',
          `\\frac{${math.tex(math.factored(p))}}{${math.tex(math.factored(q))}}=0`);
      }
      step('移项并合并同类项，得到一元方程。', `${math.tex(p)}=0`);
      const result = math.solvePolynomial(p, { method: preferences.analysisQuadratic, step });
      if (result) return result;
    }
  }
  const simplified = math.simplify(expression);
  if (math.equals(simplified)) return { roots: [], complete: true, all: true, expression: simplified };
  if (math.constant(simplified) && math.sign(simplified) !== undefined) return { roots: [], complete: true, expression: simplified };
  const { varying, offset } = decompose(math, tree);
  if (varying.length === 1 && varying[0].model) {
    const model = varying[0].model;
    const result = solveBase(ctx, model, math.simplify(`-(${offset})/(${model.scale})`));
    if (result) return { ...result, expression: simplified };
  }
  if (varying.length === 2 && varying.every(term => term.model)) {
    const models = varying.map(term => term.model);
    const model = harmonic(ctx, ...models);
    const result = model ? solveBase(ctx, model, math.simplify(`-(${offset})/(${model.scale})`))
      : math.equals(offset) ? solveMatchingBases(ctx, models) : undefined;
    if (result) return { ...result, expression: result.expression ?? simplified };
  }
  const radical = solveRadical(ctx, varying, offset);
  if (radical) return radical;
  step('合并同类项，保留化简后的精确方程。', `${math.tex(simplified)}=0`, `${simplified}=0`);
  return { roots: [], complete: false, expression: simplified };
}
