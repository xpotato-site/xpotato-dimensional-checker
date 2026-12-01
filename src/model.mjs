export const LIMITS = Object.freeze({ expression: 512, unit: 512, bindings: 8192, lines: 64, nesting: 32, power: 12 });

// M, L, T, I, Θ, N, J. Only integer exponents are stored.
function vector(m = 0, l = 0, t = 0, i = 0, theta = 0, n = 0, j = 0) {
  return [m, l, t, i, theta, n, j];
}
const ONE = vector();
const MASS = vector(1);
const UNITS = new Map([
  ['m', vector(0, 1)], ['kg', MASS], ['g', MASS], ['s', vector(0, 0, 1)],
  ['A', vector(0, 0, 0, 1)], ['K', vector(0, 0, 0, 0, 1)],
  ['mol', vector(0, 0, 0, 0, 0, 1)], ['cd', vector(0, 0, 0, 0, 0, 0, 1)],
  ['N', vector(1, 1, -2)], ['Pa', vector(1, -1, -2)], ['J', vector(1, 2, -2)],
  ['W', vector(1, 2, -3)], ['Hz', vector(0, 0, -1)], ['C', vector(0, 0, 1, 1)],
  ['V', vector(1, 2, -3, -1)], ['Ω', vector(1, 2, -3, -2)],
  ['F', vector(-1, -2, 4, 2)], ['rad', ONE]
]);
const PREFIXES = ['da', 'T', 'G', 'M', 'k', 'h', 'd', 'c', 'm', 'µ', 'μ', 'u', 'n', 'p'];
const OFFSET = new Set(['°C', '°F', '℃', '℉', 'degC', 'degF', 'deg_C', 'deg_F', 'Celsius', 'Fahrenheit', 'celsius', 'fahrenheit', 'degree_Celsius', 'degree_Fahrenheit']);
const SYMBOL = /^[A-Za-z_][A-Za-z_0-9]*$/;
const AXES = ['M', 'L', 'T', 'I', 'Θ', 'N', 'J'];
export function formatDimension(dimension) {
  return dimension.flatMap((power, index) => {
    if (power === 0) return [];
    return [power === 1 ? AXES[index] : `${AXES[index]}^${power}`];
  }).join(' ') || '1';
}

class InputProblem extends Error {
  constructor(result) {
    super(result.message);
    this.result = result;
  }
}
function fail(status, message, context, token, parts = []) {
  const result = { status, message, parts };
  if (token) {
    result.at = { field: context.field, line: context.line, start: context.base + token.start, end: context.base + token.end, token: token.text };
  }
  throw new InputProblem(result);
}
function tokenAt(kind, text, start) {
  return { kind, text, start, end: start + text.length };
}

function tokenize(source, unit, context) {
  const number = /(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?/y;
  const name = unit ? /(?:°(?:[ \t]*[A-Za-z]+)?|[℃℉]|[\p{L}_][\p{L}_0-9]*)/uy : /[A-Za-z_][A-Za-z_0-9]*/y;
  const tokens = [];
  let pos = 0;
  while (pos < source.length) {
    const ch = source[pos];
    if (ch === ' ' || ch === '\t') {
      pos++;
      continue;
    }
    let token;
    if ('+-*/^()='.includes(ch)) {
      token = tokenAt(ch, ch, pos);
    } else {
      number.lastIndex = pos;
      name.lastIndex = pos;
      const numeric = number.exec(source);
      const match = numeric || name.exec(source);
      if (!match) {
        const point = String.fromCodePoint(source.codePointAt(pos));
        fail('syntax', 'この文字は入力規則で使えません。', context, tokenAt('invalid', point, pos));
      }
      token = tokenAt(numeric ? 'number' : 'name', match[0], pos);
    }
    tokens.push(token);
    pos = token.end;
  }
  tokens.push(tokenAt('end', '', pos));
  return tokens;
}

// Compile each side to postfix before resolving names or checking dimensions.
// Only parentheses re-enter the grammar. Signs and operator chains use loops.
class Parser {
  constructor(source, unit, context) {
    this.tokens = tokenize(source, unit, context);
    this.unit = unit;
    this.context = context;
    this.index = 0;
    this.code = [];
  }
  peek() { return this.tokens[this.index]; }
  at(kind) { return this.peek().kind === kind; }
  next() { return this.tokens[this.index++]; }
  syntax(message) { fail('syntax', message, this.context, this.peek()); }
  parse() {
    this.sum(0);
    const left = this.code;
    let equal = null;
    let right = null;
    if (!this.unit && this.at('=')) {
      equal = this.next();
      this.code = [];
      this.sum(0);
      right = this.code;
    }
    if (!this.at('end')) this.syntax('演算子の省略、余分な括弧、等号の位置を確認してください。');
    return { left, equal, right };
  }
  sum(depth) {
    this.product(depth);
    while (!this.unit && (this.at('+') || this.at('-'))) {
      const op = this.next();
      this.product(depth);
      this.code.push(op);
    }
  }
  product(depth) {
    this.factor(depth);
    while (this.at('*') || this.at('/')) {
      const op = this.next();
      this.factor(depth);
      this.code.push(op);
    }
  }
  factor(depth) {
    const first = this.peek();
    if (!this.unit) {
      while (this.at('+') || this.at('-')) this.next();
    }
    this.atom(depth);
    if (this.at('^')) {
      const op = this.next();
      let sign = 1;
      if (this.at('-') || this.at('+')) sign = this.next().kind === '-' ? -1 : 1;
      const literal = this.peek();
      if (literal.kind !== 'number' || !/^[0-9]+$/.test(literal.text)) this.syntax('指数には符号付きまたは符号なしの整数を 1 つ指定してください。');
      const power = Number(this.next().text);
      if (power > LIMITS.power) fail('limit', `指数の絶対値は ${LIMITS.power} 以下にしてください。`, this.context, literal);
      this.code.push({ ...op, power: sign * power, powerEnd: literal.end });
    }
    if (first.kind === '+' || first.kind === '-') this.code.push({ kind: 'span', start: first.start });
  }
  atom(depth) {
    if (this.at('(')) {
      const open = this.next();
      if (depth >= LIMITS.nesting) fail('limit', `括弧の深さは ${LIMITS.nesting} 段までです。`, this.context, open);
      this.sum(depth + 1);
      if (!this.at(')')) this.syntax('ここに閉じ括弧 ) が必要です。');
      this.code.push({ kind: 'span', start: open.start, end: this.next().end });
      return;
    }
    if (this.at('name') || this.at('number')) {
      if (this.unit && this.at('number') && this.peek().text !== '1') this.syntax('単位欄で単独の数値に使えるのは無次元の 1 だけです。');
      this.code.push(this.next());
      return;
    }
    this.syntax(this.unit ? 'ここに単位名、1、または括弧で囲んだ単位が必要です。' : 'ここに記号、数値、または括弧で囲んだ式が必要です。');
  }
}

function unitDimension(token, context) {
  const name = token.text;
  if (OFFSET.has(name.replace(/[ \t]/g, ''))) {
    fail('offset-unit', 'この温度単位には対応していません。絶対温度は先にケルビンへ換算し、その値に K を指定してください。温度差は別扱いできません。', context, token);
  }
  if (UNITS.has(name)) return UNITS.get(name);
  for (const prefix of PREFIXES) {
    if (!name.startsWith(prefix)) continue;
    const base = name.slice(prefix.length);
    if (base !== 'kg' && UNITS.has(base)) return UNITS.get(base);
  }
  fail('unknown-unit', 'この単位表記は対応表にありません。単位名・接頭語の大文字と小文字を確認してください。', context, token);
}
function same(a, b) { return a.every((value, index) => value === b[index]); }
function checked(values, context, op) {
  if (!values.every(Number.isSafeInteger)) fail('limit', '次元の指数が正確に扱える整数の範囲を超えました。', context, op);
  return values.map(value => value === 0 ? 0 : value);
}
function part(label, source, item) {
  return { label, text: source.slice(item.start, item.end), dimension: [...item.dimension] };
}
function evaluate(code, source, context, symbols) {
  const stack = [];
  for (const op of code) {
    if (op.kind === 'name' || op.kind === 'number') {
      let dimension = ONE;
      if (op.kind === 'name') {
        if (context.field === 'bindings') dimension = unitDimension(op, context);
        else if (symbols.has(op.text)) dimension = symbols.get(op.text);
        else fail('unknown-symbol', 'この記号の単位が宣言されていません。', context, op);
      }
      stack.push({ start: op.start, end: op.end, dimension });
      continue;
    }
    if (op.kind === 'span') {
      const item = stack.at(-1);
      item.start = op.start;
      if (op.end !== undefined) item.end = op.end;
      continue;
    }
    if (op.kind === '^') {
      const item = stack.at(-1);
      item.dimension = checked(item.dimension.map(value => value * op.power), context, op);
      item.end = op.powerEnd;
      continue;
    }
    const right = stack.pop();
    const left = stack.pop();
    let dimension = left.dimension;
    if (op.kind === '+' || op.kind === '-') {
      if (!same(dimension, right.dimension)) {
        fail('mismatch', `「${op.text}」の左の項と右の項で次元が異なります。和・差には同じ次元が必要です。`, context, op, [part('左の項', source, left), part('右の項', source, right)]);
      }
    } else {
      const sign = op.kind === '*' ? 1 : -1;
      dimension = checked(dimension.map((value, index) => value + sign * right.dimension[index]), context, op);
    }
    stack.push({ start: left.start, end: right.end, dimension });
  }
  return stack[0];
}

function readBindings(text) {
  const symbols = new Map();
  const lines = text.split(/\r\n|\r|\n/);
  if (lines.length > LIMITS.lines) fail('limit', `単位欄は空行を含めて ${LIMITS.lines} 行までです。`);
  for (const [index, line] of lines.entries()) {
    if (!line.trim()) continue;
    const context = { field: 'bindings', line: index + 1, base: 0 };
    const equal = line.indexOf('=');
    if (equal < 0) fail('syntax', '宣言には「記号 = 単位」の等号が必要です。', context, tokenAt('end', '', line.length));
    const name = line.slice(0, equal).trim();
    const nameToken = tokenAt('name', name || '=', name ? line.indexOf(name) : equal);
    if (!SYMBOL.test(name)) fail('syntax', '左辺には半角英字か下線で始まる記号を 1 つ指定してください。', context, nameToken);
    if (symbols.has(name)) fail('syntax', '同じ記号が複数回宣言されています。', context, nameToken);
    const source = line.slice(equal + 1);
    context.base = equal + 1;
    if (source.length > LIMITS.unit) fail('limit', `各単位式は ${LIMITS.unit} 文字までです。`, context, tokenAt('excess', source[LIMITS.unit], LIMITS.unit));
    const program = new Parser(source, true, context).parse();
    symbols.set(name, evaluate(program.left, source, context, symbols).dimension);
  }
  return symbols;
}

export function checkDimensions(bindings, expression) {
  try {
    if (typeof bindings !== 'string' || typeof expression !== 'string') fail('syntax', '単位欄と式にはテキストを入力してください。');
    if (bindings.length > LIMITS.bindings) fail('limit', `単位欄全体は ${LIMITS.bindings} 文字までです。`);
    const context = { field: 'expression', line: 1, base: 0 };
    if (expression.length > LIMITS.expression) fail('limit', `式は ${LIMITS.expression} 文字までです。`, context, tokenAt('excess', expression[LIMITS.expression], LIMITS.expression));
    const symbols = readBindings(bindings);
    const program = new Parser(expression, false, context).parse();
    const left = evaluate(program.left, expression, context, symbols);
    if (!program.equal) return { status: 'consistent', message: '式全体の次元を表示します。', parts: [part('式全体', expression, left)] };
    const right = evaluate(program.right, expression, context, symbols);
    const parts = [part('左辺', expression, left), part('右辺', expression, right)];
    if (!same(left.dimension, right.dimension)) fail('mismatch', '等号の左辺と右辺で次元が異なります。', context, program.equal, parts);
    return { status: 'consistent', message: '等号の左辺と右辺は同じ次元です。', parts };
  } catch (error) {
    if (error instanceof InputProblem) return error.result;
    throw error;
  }
}
