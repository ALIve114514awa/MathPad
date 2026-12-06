import { visit } from './exact-math.mjs';

const functions = {
  sqrt: 1, nroot: 2, abs: 1, exp: 1,
  ln: 1, lg: 1, log: [1, 2],
  sin: 1, cos: 1, tan: 1,
  asin: 1, acos: 1, atan: 1, sgn: 1,
};

const tokenPattern = /\d+(?:\.\d*)?|\.\d+|nroot|sqrt|abs|exp|log|ln|lg|asin|acos|atan|sin|cos|tan|sgn|pi|[a-zπℯ+*/^(),-]/gy;
const superscript = '⁰¹²³⁴⁵⁶⁷⁸⁹';

export function normalizeFormula(text) {
  let openAbsolute = false;
  const normalized = text
    .replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻]+/g, (match) => `^(${Array.from(match, (char) => char === '⁻' ? '-' : superscript.indexOf(char)).join('')})`)
    .normalize('NFKC')
    .replace(/[−–]/g, '-').replace(/[×·⋅\u2062]/g, '*').replace(/÷/g, '/')
    .replace(/[\u2061\u2063]/g, '').replace(/\s/g, '').replace(/√(?=\()/g, 'sqrt')
    .replace(/\|/g, () => (openAbsolute = !openAbsolute) ? 'abs(' : ')');
  if (openAbsolute) throw new Error('请补全绝对值的竖线。');
  return normalized;
}

function parse(input, variables = ['x', 'y']) {
  const tokens = [];
  tokenPattern.lastIndex = 0;
  while (tokenPattern.lastIndex < input.length) {
    const index = tokenPattern.lastIndex;
    const match = tokenPattern.exec(input);
    if (!match) throw new Error(`暂不支持「${input.slice(index, index + 12)}」。请检查变量和函数名称。`);
    tokens.push(match[0]);
  }

  let index = 0;
  const peek = () => tokens[index];
  const take = () => tokens[index++];

  function expect(token) {
    if (peek() !== token) throw new Error(`公式缺少「${token}」。`);
    take();
  }

  function atom() {
    const token = take();
    if (token === '(') {
      const expression = sum();
      expect(')');
      return expression;
    }
    if (Object.hasOwn(functions, token)) {
      expect('(');
      const args = [sum()];
      while (peek() === ',') {
        take();
        args.push(sum());
      }
      expect(')');
      const arity = functions[token];
      if (![arity].flat().includes(args.length)) throw new Error(`${token} 的参数数量有误。`);
      return { call: token === 'log' && args.length === 1 ? 'lg' : token, args };
    }
    if (token && /^[\d.]/.test(token) && Number.isFinite(Number(token))) return { number: token };
    if (variables.includes(token)) return { variable: token };
    if (['π', 'pi', 'e', 'ℯ'].includes(token)) return { constant: token === 'pi' || token === 'π' ? 'π' : 'ℯ' };
    throw new Error('公式不完整。请检查括号和运算符。');
  }

  function unary() {
    if (peek() === '+' || peek() === '-') return { sign: take(), child: unary() };
    const base = atom();
    if (peek() !== '^') return base;
    take();
    return { op: '^', left: base, right: unary() };
  }

  function product() {
    let left = unary();
    while (peek()) {
      const next = peek();
      if (next === '*' || next === '/') {
        left = { op: take(), left, right: unary() };
      } else if (next === '(' || /^[a-zπℯ]$/.test(next) || next === 'pi' || Object.hasOwn(functions, next)) {
        left = { op: '*', left, right: unary() };
      } else break;
    }
    return left;
  }

  function sum() {
    let left = product();
    while (peek() === '+' || peek() === '-') left = { op: take(), left, right: product() };
    return left;
  }

  const result = sum();
  if (index !== tokens.length) throw new Error(`请检查「${peek()}」前后的运算符或括号。`);
  return result;
}

export function parseExpression(text, variables = ['x']) {
  if (typeof text !== 'string' || text.length > 350) throw new Error('表达式过长，请控制在 350 个字符以内。');
  const normalized = normalizeFormula(text);
  if (!normalized) throw new Error('请输入表达式。');
  return parse(normalized, variables);
}

export { emit as emitExpression };

function usesY(node) {
  if (node.variable) return node.variable === 'y';
  if (node.args) return node.args.some(usesY);
  if (node.child) return usesY(node.child);
  return node.op ? usesY(node.left) || usesY(node.right) : false;
}

function degree(node) {
  if (node.variable) return 1;
  if (node.child) return degree(node.child);
  if (node.args) return node.args.every((arg) => degree(arg) === 0) ? 0 : Infinity;
  if (!node.op) return 0;
  const left = degree(node.left);
  const right = degree(node.right);
  if (left === 0 && right === 0) return 0;
  if (node.op === '+' || node.op === '-') return Math.max(left, right);
  if (node.op === '*') return left + right;
  if (node.op === '/') return right === 0 ? left : Infinity;
  const exponent = Number(node.right.number);
  return Number.isSafeInteger(exponent) && exponent >= 0 ? (exponent === 0 ? 0 : left * exponent) : Infinity;
}

function variableDenominator(node) {
  if (node.op === '/' && degree(node.right) > 0) return true;
  if (node.op === '^' && degree(node.left) > 0 && node.right.sign === '-' && Number(node.right.child?.number) > 0) return true;
  return Boolean((node.child && variableDenominator(node.child)) ||
    (node.args && node.args.some(variableDenominator)) ||
    (node.op && (variableDenominator(node.left) || variableDenominator(node.right))));
}

function emit(node) {
  if (node.op) return `(${emit(node.left)}${node.op}${emit(node.right)})`;
  if (node.child) return `(${node.sign}${emit(node.child)})`;
  if (node.args) return `${node.call}(${node.args.map(emit).join(',')})`;
  return node.variable ?? node.number ?? node.constant;
}

export function parseCurveFormula(text) {
  if (text.length > 350) throw new Error('公式过长，请分成多条曲线输入。');
  const normalized = normalizeFormula(text);
  if (!normalized) throw new Error('请输入公式。');
  const parts = normalized.split('=');
  if (parts.length > 2) throw new Error('每次请输入一个函数或方程。');
  const right = parse(parts.at(-1));
  const functionName = /^[a-z][a-z\d]*\(x\)$/.test(parts[0]);
  if (parts.length === 1 || (parts[0] === 'y' && !usesY(right)) || functionName) {
    if (usesY(right)) throw new Error('请写成 y=f(x)，或输入含 x、y 的等式。');
    return { kind: 'function', right, degree: degree(right) };
  }
  const left = parse(parts[0]);
  const maxDegree = Math.max(degree(left), degree(right));
  if (!maxDegree) throw new Error('请在等式中使用 x 或 y，以便在坐标系中绘图。');
  const checkJump = node => {
    if (node.call === 'sgn' && degree(node.args[0]) > 0) {
      throw new Error('该隐式方程包含符号函数的跳变。请按符号函数的取值分段后分别绘图。');
    }
  };
  visit(left, checkJump);
  visit(right, checkJump);
  const generalImplicit = maxDegree > 2 || variableDenominator(left) || variableDenominator(right);
  return { kind: generalImplicit ? 'implicit' : 'equation', left, right, degree: maxDegree };
}

export function compileFormula(text) {
  const formula = parseCurveFormula(text);
  const { kind, left, right } = formula;
  return {
    kind, polynomial: Number.isFinite(formula.degree),
    expression: left ? `${emit(left)}=${emit(right)}` : emit(right),
  };
}
