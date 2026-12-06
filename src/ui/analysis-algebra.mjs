import { hasDecimal, toCAS } from './exact-math.mjs';

export const numberNode = value => ({ number: String(value) });
export const variableNode = variable => ({ variable });
export const operation = (op, left, right) => ({ op, left, right });

function vector(expression) {
  const text = expression.text();
  if (!text.startsWith('[') || !text.endsWith(']')) return [];
  const values = [];
  let depth = 0, start = 1;
  for (let i = 1; i < text.length - 1; i++) {
    if (text[i] === '(') depth++;
    if (text[i] === ')') depth--;
    if (text[i] === ',' && depth === 0) { values.push(text.slice(start, i).trim()); start = i + 1; }
  }
  const last = text.slice(start, -1).trim();
  if (last) values.push(last);
  return values;
}

export function createAnalysisMath(cas) {
  const simplify = value => {
    const result = cas.simplify(value).text();
    return hasDecimal(result) ? value : result;
  };
  const expand = value => cas(value).expand().text();
  const tex = value => cas(value).toTeX();
  const subtract = (a, b) => `((${a})-(${b}))`;
  const equals = (a, b = '0') => a === b || cas(expand(subtract(a, b))).isZero() || cas(simplify(subtract(a, b))).isZero();
  function sign(value) {
    try {
      const scalar = cas(simplify(value));
      if (scalar.variables().length || scalar.isComplex() || scalar.isInfinity()) return undefined;
      if (scalar.isZero()) return 0;
      if (scalar.gt(0)) return 1;
      if (scalar.lt(0)) return -1;
    } catch { /* The sign is needed for a verified conclusion. */ }
  }
  const compare = (a, b) => sign(subtract(a, b));
  const constant = value => !cas(value).variables().length;
  const rationalParts = value => {
    const expression = cas(simplify(value));
    const p = expression.numerator().text(), q = expression.denominator().text();
    return /^-?\d+$/.test(p) && /^\d+$/.test(q) && q !== '0' ? [BigInt(p), BigInt(q)] : undefined;
  };
  function realPower(base, exponent) {
    const ratio = rationalParts(exponent);
    if (ratio && ratio[1] % 2n === 1n && !constant(base)) return `((${base})^(${exponent}))`;
    if (ratio && ratio[1] % 2n === 1n && sign(base) === -1) {
      return `(${ratio[0] % 2n ? '-' : ''}((-(${base}))^(${exponent})))`;
    }
    return `((${base})^(${exponent}))`;
  }
  const source = node => toCAS(node);
  const substitute = (value, name, replacement) => simplify(cas(value).sub(name, replacement).text());
  function at(node, variables) {
    return simplify(toCAS(node, {
      power: realPower,
      variable: name => variables[name] === undefined ? name : `(${variables[name]})`,
    }));
  }
  function plotValue(value) {
    try {
      const expression = cas(value);
      if (expression.variables().length || expression.isComplex()) return undefined;
      const number = Number(expression.evaluate().toDecimal());
      return Number.isFinite(number) ? number : undefined;
    } catch { return undefined; }
  }
  function polynomial(value, variable = 'x') {
    // Limit expansion in the worker for large user-entered powers.
    if (/\^(?:\()?(?:[3-9]\d|\d{3,})/.test(value)) return undefined;
    let expanded, coefficients;
    try {
      expanded = expand(value);
      coefficients = vector(cas(`coeffs((${expanded}),${variable})`));
    } catch { return undefined; }
    if (coefficients.length > 33 || !coefficients.length || coefficients.some(coefficient => cas(coefficient).variables().includes(variable))) return undefined;
    const rebuilt = coefficients.map((coefficient, index) => `(${coefficient})*${variable}^${index}`).join('+');
    if (!equals(expanded, rebuilt)) return undefined;
    while (coefficients.length > 1 && equals(coefficients.at(-1))) coefficients.pop();
    return coefficients;
  }
  function factored(value) {
    try {
      const result = cas.factor(value).text();
      return !hasDecimal(result) && equals(result, value) ? result : value;
    } catch { return value; }
  }
  function ordered(values) {
    const unique = [];
    for (const value of values) if (!unique.some(previous => equals(value, previous))) unique.push(value);
    return unique.sort((a, b) => {
      const order = compare(a, b);
      if (order === undefined) throw new Error('暂不能确定这些实数的先后顺序。');
      return order;
    });
  }
  function rational(node) {
    if (node.child) {
      const fraction = rational(node.child);
      return fraction && [simplify(`${node.sign}(${fraction[0]})`), fraction[1]];
    }
    if (!node.op) {
      const value = source(node);
      return polynomial(value) ? [expand(value), '1'] : undefined;
    }
    const left = rational(node.left);
    if (!left) return undefined;
    const [a, b] = left;
    if (node.op === '^') {
      const exponent = rationalParts(source(node.right));
      if (exponent?.[1] !== 1n || exponent[0] < -24n || exponent[0] > 24n) return undefined;
      const n = exponent[0];
      const [top, bottom] = n < 0 ? [b, a] : [a, b];
      const power = n < 0 ? -n : n;
      return [expand(`(${top})^${power}`), expand(`(${bottom})^${power}`)];
    }
    const right = rational(node.right);
    if (!right) return undefined;
    const [c, d] = right;
    if (node.op === '*') return [expand(`(${a})*(${c})`), expand(`(${b})*(${d})`)];
    if (node.op === '/') return [expand(`(${a})*(${d})`), expand(`(${b})*(${c})`)];
    if (equals(b, d)) return [expand(`(${a})${node.op}(${c})`), b];
    return [expand(`(${a})*(${d})${node.op}(${c})*(${b})`), expand(`(${b})*(${d})`)];
  }
  function reducedFraction(top, bottom) {
    if (equals(bottom)) return undefined;
    if (constant(bottom)) return [expand(`(${top})/(${bottom})`), '1'];
    // Use an exact polynomial GCD to retain a single quotient, even for sums of fractions.
    let gcd;
    try { gcd = cas(`gcd((${top}),(${bottom}))`).text(); } catch { return [top, bottom]; }
    const divide = polynomial => vector(cas(`div((${polynomial}),(${gcd}))`));
    if (!equals(gcd) && !equals(gcd, '1')) {
      const [numerator, r] = divide(top), [denominator, s] = divide(bottom);
      if (r && s && equals(r) && equals(s) && equals(`(${numerator})*(${gcd})`, top) && equals(`(${denominator})*(${gcd})`, bottom)) {
        return [numerator, denominator];
      }
    }
    return [top, bottom];
  }
  function factorEntries(value, variable) {
    try {
      const entries = vector(cas.polyFactors(value));
      if (!entries.length || !equals(entries.map(part => `(${part})`).join('*'), value)) return [];
      return entries.filter(part => cas(part).variables().includes(variable));
    } catch { return []; }
  }
  function solvePolynomial(value, { variable = 'x', method = 'factor', step } = {}) {
    const coefficients = polynomial(value, variable);
    if (!coefficients) return undefined;
    const expression = expand(value);
    if (coefficients.length === 1) return { roots: [], complete: true, all: equals(coefficients[0]), expression };
    if (coefficients.length === 2) {
      const [c, b] = coefficients;
      const root = simplify(`-(${c})/(${b})`);
      step?.('移项，除以一次项系数。', `${variable}=-\frac{${tex(c)}}{${tex(b)}}=${tex(root)}`);
      return { roots: [root], complete: true, expression };
    }
    if (coefficients.length > 3 || method === 'factor') {
      const factors = factorEntries(expression, variable);
      const parts = factors.map(part => {
        const repeated = part.match(/^\((.+)\)\^\d+$/);
        return repeated ? repeated[1] : part;
      });
      if (parts.length && parts.every(part => (polynomial(part, variable)?.length ?? Infinity) < coefficients.length)) {
        const product = factored(expression);
        step?.('因式分解，由零乘积逐个求解各因式。', `${tex(product)}=0`, `${product}=0`);
        const solutions = parts.map(part => solvePolynomial(part, { variable, method, step }));
        return { roots: ordered(solutions.flatMap(solution => solution?.roots ?? [])),
          complete: solutions.every(solution => solution?.complete), expression: product };
      }
    }
    if (coefficients.length !== 3) {
      const product = factored(expression);
      step?.('将多项式整理为可确定的因式，保留待求解的方程。', `${tex(product)}=0`, `${product}=0`);
      return { roots: [], complete: false, expression: product };
    }
    const [c, b, a] = coefficients;
    const delta = simplify(`(${b})^2-4*(${a})*(${c})`);
    const deltaSign = sign(delta);
    if (deltaSign === undefined) return { roots: [], complete: false, expression };
    if (method === 'square') {
      const shift = simplify(`(${b})/(2*(${a}))`);
      const right = simplify(`(${delta})/(4*(${a})^2)`);
      step?.('两边除以二次项系数，再配成完全平方。', `\left(${tex(`${variable}+(${shift})`)}\right)^2=${tex(right)}`);
    } else {
      step?.(method === 'factor' ? '整式因式分解未拆为一次因式，按求根公式计算判别式。' : '用求根公式前，先计算判别式。',
        `\Delta=b^2-4ac=${tex(delta)}`);
    }
    if (deltaSign < 0) {
      step?.('平方在实数范围内非负，本方程无实根。');
      return { roots: [], complete: true, expression: factored(expression) };
    }
    const roots = ordered([1, -1].map(direction => simplify(`(-(${b})+(${direction})*sqrt(${delta}))/(2*(${a}))`)));
    step?.(method === 'square' ? '两边开方，解出实根。' : '将系数代入求根公式。',
      `${variable}=${roots.map(tex).join('\quad\text{或}\quad ')}`);
    const factors = roots.map(root => `\left(${tex(subtract(variable, root))}\right)`);
    const aText = equals(a, '1') ? '' : tex(a);
    step?.('写成实数范围内的最简因式乘积。', `${aText}${factors.join('')}${roots.length === 1 ? '^2' : ''}=0`);
    return { roots, complete: true, expression: factored(expression) };
  }
  const divide = (a, b) => vector(cas(`div((${a}),(${b}))`));
  return { cas, tex, simplify, expand, subtract, equals, sign, compare, constant, rationalParts, realPower, source,
    substitute, at, plotValue, polynomial, factored, ordered, rational, reducedFraction, solvePolynomial, divide };
}
