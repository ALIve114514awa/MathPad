export function fractionText(numerator, denominator) {
  if (denominator < 0n) return fractionText(-numerator, -denominator);
  let a = numerator < 0n ? -numerator : numerator;
  let b = denominator;
  while (b) [a, b] = [b, a % b];
  const top = numerator / a, bottom = denominator / a;
  return bottom === 1n ? String(top) : `${top}/${bottom}`;
}

export function exactNumber(text) {
  if (!text.includes('.')) return text;
  const [whole, fraction] = text.split('.');
  const value = fractionText(BigInt((whole || '0') + fraction), 10n ** BigInt(fraction.length));
  return value.includes('/') ? `(${value})` : value;
}

export const expressionText = text => text.replace(/\bpi\b/g, 'π')
  .replace(/\blog\(/g, 'ln(').replace(/\bsign\(/g, 'sgn(')
  .replace(/\b(\d+)\^\(1\/2\)/g, 'sqrt($1)');
export const hasDecimal = text => /(?:\d+\.\d*|\.\d+|\d[eE][+-]\d+)/.test(text);
export const exactNumerals = text => text.replace(/\d+\.\d*|\.\d+/g, exactNumber);

export function visit(node, callback) {
  callback(node);
  if (node.child) visit(node.child, callback);
  if (node.op) { visit(node.left, callback); visit(node.right, callback); }
  if (node.args) for (const argument of node.args) visit(argument, callback);
}

export function toCAS(node, format) {
  const child = part => toCAS(part, format);
  if (node.op) {
    const left = child(node.left), right = child(node.right);
    return node.op === '^' && format?.power ? format.power(left, right) : `(${left}${node.op}${right})`;
  }
  if (node.child) return `(${node.sign}${child(node.child)})`;
  if (node.args) {
    const args = node.args.map(child);
    if (node.call === 'ln') return `log(${args[0]})`;
    if (node.call === 'lg') return `(log(${args[0]})/log(10))`;
    if (node.call === 'log') return `(log(${args[1]})/log(${args[0]}))`;
    if (node.call === 'exp') return `(e^(${args[0]}))`;
    if (node.call === 'nroot') return format?.power
      ? format.power(args[0], `(1/(${args[1]}))`) : `((${args[0]})^(1/(${args[1]})))`;
    return `${node.call === 'sgn' ? 'sign' : node.call}(${args.join(',')})`;
  }
  if (node.variable) return format?.variable?.(node.variable) ?? node.variable;
  if (node.number !== undefined) return exactNumber(node.number);
  return node.constant === 'π' ? 'pi' : 'e';
}
