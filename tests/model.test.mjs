import test from 'node:test';
import assert from 'node:assert/strict';
import { checkDimensions, formatDimension, LIMITS } from '../src/model.mjs';

function ok(bindings, expression) {
  const report = checkDimensions(bindings, expression);
  assert.equal(report.status, 'consistent', `${expression} — ${report.message}`);
  return report.parts.map(part => part.dimension);
}
function problem(bindings, expression, status, token) {
  const report = checkDimensions(bindings, expression);
  assert.equal(report.status, status, `${expression} — ${report.message}`);
  if (token !== undefined) assert.equal(report.at?.token, token);
  return report;
}
const mass = [1, 0, 0, 0, 0, 0, 0];
const length = [0, 1, 0, 0, 0, 0, 0];
const time = [0, 0, 1, 0, 0, 0, 0];
const one = [0, 0, 0, 0, 0, 0, 0];

test('Newton equation reports both sides, with separate symbol and unit namespaces', () => {
  const [left, right] = ok('F = N\nm = kg\na = m/s^2', 'F = m*a');
  assert.deepEqual(left, [1, 1, -2, 0, 0, 0, 0]);
  assert.deepEqual(left, right);
  assert.equal(formatDimension(left), 'M L T^-2');
});
test('addition and subtraction compare their immediate operands', () => {
  const bindings = 'distance = m\ntime = s';
  const report = problem(bindings, 'distance + time', 'mismatch', '+');
  assert.deepEqual(report.parts.map(p => p.dimension), [length, time]);
  assert.deepEqual([report.at.start, report.at.end], [9, 10]);
  const nested = problem(bindings, 'time*(distance-(+time)) = 0', 'mismatch', '-');
  assert.deepEqual(nested.parts.map(p => p.text), ['distance', '(+time)']);
  problem(bindings, 'distance=time', 'mismatch', '=');
  problem(bindings, 'distance+0', 'mismatch', '+');
  problem(bindings, '0=distance', 'mismatch', '=');
});
test('prefixes preserve dimensions and do not convert magnitudes', () => {
  assert.deepEqual(ok('km = km\nm = m', 'km+m'), [length]);
  assert.deepEqual(ok('a=g\nb=kg\nc=mg', 'a+b=c'), [mass, mass]);
  for (const prefix of ['T', 'G', 'M', 'k', 'h', 'da', 'd', 'c', 'm', 'µ', 'μ', 'u', 'n', 'p']) {
    assert.deepEqual(ok(`x=${prefix}m`, 'x'), [length]);
  }
  for (const unit of ['mkg', 'kkm', 'Kg', 'hz']) problem(`x=${unit}`, 'x', 'unknown-unit', unit);
});
test('energy, pressure, frequency and basic electrical identities', () => {
  assert.deepEqual(ok('kg=kg\nm=m\ns=s\nJ=J', 'kg*m^2/s^2=J'), Array.from({ length: 2 }, () => [1, 2, -2, 0, 0, 0, 0]));
  assert.deepEqual(ok('t=s\nf=Hz', 'f*t'), [one]);
  ok('p=Pa\nF=N\nA=m^2', 'p=F/A');
  ok('p=W\nv=V\ni=A', 'p=v*i');
  ok('q=C\nc=F\nv=V', 'q=c*v');
  ok('r=kΩ\nv=V\ni=A', 'r=v/i');
  assert.equal(formatDimension(ok('x=mol*cd*K', 'x')[0]), 'Θ N J');
  assert.equal(formatDimension(ok('x=1\ny=rad', 'x+y')[0]), '1');
});
test('dimensionless constants, signed powers, unary signs and left associativity', () => {
  assert.deepEqual(ok('', '1e-3 + -.25E+2'), [one]);
  assert.deepEqual(ok('x=m\nt=s', '-x/t/t'), [[0, 1, -2, 0, 0, 0, 0]]);
  assert.deepEqual(ok('x=m\nt=s', '+(x/t)^-2'), [[0, -2, 2, 0, 0, 0, 0]]);
  ok('x=(m/s)^+2\ny=m^2/s^2', 'x=y');
  ok('x=m', 'x^0=0');
  ok('', '1/0=20');
});
test('unsupported unit, unknown variable and declaration diagnostics are distinct', () => {
  const unit = problem('m = m\n  x = foo', 'x', 'unknown-unit', 'foo');
  assert.deepEqual(unit.at, { field: 'bindings', line: 2, start: 6, end: 9, token: 'foo' });
  problem('x=m', 'x+y', 'unknown-symbol', 'y');
  problem('x=m', 'X', 'unknown-symbol', 'X');
  problem('x=m', 'N', 'unknown-symbol', 'N');
  problem('x=m\nx=s', 'x', 'syntax', 'x');
  for (const declaration of ['=m', 'x m', '1x=m', 'x=', 'x==m', 'x=2*m', 'x=m+s', 'x=m s', 'x=m²', 'x=m·s']) {
    problem(declaration, 'x', 'syntax');
  }
});
test('offset temperatures are identified even inside compound units', () => {
  for (const symbol of ['°C', '℃', '°F', '℉', 'degC', 'degF', '° C', 'Celsius', 'Fahrenheit']) {
    problem(`t=${symbol}`, 't', 'offset-unit', symbol);
    problem(`t=(${symbol})/s`, 't', 'offset-unit', symbol);
  }
  assert.deepEqual(ok('t=K', 't'), [[0, 0, 0, 0, 1, 0, 0]]);
});
test('the complete expression must parse before its dimensions are checked', () => {
  problem('x=m', 'x+*x', 'syntax', '*');
  for (const expression of ['', 'x+', '(', '(x', 'x)', '()', '2x', 'x(x)', 'x x', 'x^', 'x^--2', 'x^2.0', 'x^1e1', 'x^x', 'x^2^2', 'x=', '=x', 'x=x=x', '(x=x)', 'x=1+', '1e+', 'x;globalThis.pwned=1', '<script>x</script>', 'x/*x*/x', 'x[0]', 'x.y']) {
    problem('x=m', expression, 'syntax');
  }
  problem('x=m\nt=s', 'x+t+)', 'syntax', ')');
  problem('', 'missing+*x', 'syntax', '*');
});
test('bounded input, nesting, literal exponent and exact integer arithmetic', () => {
  const nested = depth => '('.repeat(depth) + 'x' + ')'.repeat(depth);
  ok('x=m', nested(LIMITS.nesting));
  problem('x=m', nested(LIMITS.nesting + 1), 'limit', '(');
  problem('x=m', 'x'.repeat(100000), 'limit');
  problem('x=' + 'm'.repeat(LIMITS.unit + 1), 'x', 'limit');
  problem(' '.repeat(LIMITS.bindings + 1), '1', 'limit');
  problem('\n'.repeat(LIMITS.lines), '1', 'limit');
  ok('x=m', 'x^-12');
  problem('x=m', 'x^-13', 'limit', '13');
  const power = n => '('.repeat(n) + 'x' + ')^12'.repeat(n);
  assert.equal(ok('x=m', power(14))[0][1], 12 ** 14);
  problem('x=m', power(15), 'limit', '^');
  ok('x=m', '-'.repeat(LIMITS.expression - 1) + 'x');
});
