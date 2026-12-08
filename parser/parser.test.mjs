import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');

const { analyze } = await import(pathToFileURL(resolve(rootDir, 'lexer/analyzer.js')).href);
const { parse } = await import(pathToFileURL(resolve(__dirname, 'parser.js')).href);
const mocks = await import(
  pathToFileURL(resolve(rootDir, 'frontend/src/mocks/mockCompilerData.js')).href
);

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`PASS: ${name}`);
}

test('Contract valid program matches MOCK_VALID_RESULT', () => {
  const src = [
    'unit Velocity = m / s',
    'dim distance = 100.0 [m]',
    'dim duration = 4.0 [s]',
    'pure scaleFactor = 2.0',
    'flow velocity => distance / duration',
    'bind scaledDist <=> distance * scaleFactor',
  ].join('\n');

  const lexemes = analyze(src);
  assert.deepEqual(lexemes, mocks.MOCK_VALID_RESULT.lexemes);

  const res = parse(lexemes);
  assert.equal(res.valid, true);
  assert.deepEqual(res.errors, []);
  assert.deepEqual(res.ast, mocks.MOCK_VALID_RESULT.syntax.ast);
});

test('Contract syntax error matches MOCK_SYNTAX_ERROR_RESULT', () => {
  const src = 'dim speed = 120.0 [m/s]\nwhen (speed > 100)\n    print("Speed limit exceeded")';
  const lexemes = analyze(src);
  assert.deepEqual(lexemes, mocks.MOCK_SYNTAX_ERROR_RESULT.lexemes);

  const res = parse(lexemes);
  assert.equal(res.valid, false);
  assert.equal(res.ast, null);
  assert.deepEqual(res.errors[0], mocks.MOCK_SYNTAX_ERROR_RESULT.syntax.errors[0]);
});

test('Contract semantic error program matches MOCK_SEMANTIC_ERROR_RESULT', () => {
  const src = 'dim distance = 50.0 [m]\ndim elapsed = 10.0 [s]\ndim invalidSum = distance + elapsed';
  const lexemes = analyze(src);
  assert.deepEqual(lexemes, mocks.MOCK_SEMANTIC_ERROR_RESULT.lexemes);

  const res = parse(lexemes);
  assert.equal(res.valid, true);
  assert.deepEqual(res.ast, mocks.MOCK_SEMANTIC_ERROR_RESULT.syntax.ast);
});

test('All PDF grammar constructs parse validly', () => {
  const samples = [
    'pure k = 3',
    'dim t: [s]',
    'dim d = 2.5 [m]',
    'unit v = m / s',
    'weight w = 0.8',
    'pure a = 1, b = 2',
    'dim d = float(input()) [m]',
    'pure x = input()',
    'print("Hi")',
    'print(d)',
    'print()',
    'v += 5',
    'bind a <=> l * w',
    'flow v => d / t',
    'l.weight = 0.6',
    'emit(c)',
    'pure s = snap(a)',
    'halt {a = 5; b = 7}',
    's = "Hi"',
    'if a > 1:\n    b = 2\nelif a == 1:\n    b = 1\nelse:\n    b = 3',
    'when (a > 1) [print("Hi");]',
    'when (a > 1) [\n    x = 1\n    y = 2\n]',
    'when (a > 1):\n    print("Hi")',
    'whenever (a > 1) [x = 1; y = 2]',
    'for i in range(3): print(i)',
    'for ch in "abc":\n    print(ch)\nelse:\n    print("done")',
    'while a > 1: a--',
    'pure p = 1 + 2 * 3 ** 2',
    'pure q = not flag and x >= 0 or y != 1',
    '++x; y--',
  ];

  for (const sample of samples) {
    const res = parse(analyze(sample));
    assert.equal(
      res.valid,
      true,
      `Expected valid parse for:\n${sample}\nErrors: ${JSON.stringify(res.errors)}`
    );
    assert.ok(res.ast && res.ast.body.length > 0);
  }
});

test('Operator precedence and unit parentheses are preserved', () => {
  const expr = parse(analyze('pure p = 1 + 2 * 3 ** 2')).ast.body[0].value;
  assert.equal(expr.operator, '+');
  assert.equal(expr.right.operator, '*');
  assert.equal(expr.right.right.operator, '**');

  const unitParen = parse(analyze('dim p = 5.0 [kg / (m * s^2)]')).ast.body[0];
  assert.equal(unitParen.unit, 'kg/(m*s^2)');

  const unitFlat = parse(analyze('dim p = 5.0 [kg / m * s^2]')).ast.body[0];
  assert.equal(unitFlat.unit, 'kg/m*s^2');
});

test('Empty input returns empty Program AST', () => {
  assert.deepEqual(parse([]), { valid: true, ast: { type: 'Program', body: [] }, errors: [] });
});

test('Valid .xx test files parse cleanly', () => {
  for (const fname of ['test_01_declarations_units.xx', 'test_03_language_specific_links.xx']) {
    const src = readFileSync(resolve(rootDir, 'tests', fname), 'utf8');
    const res = parse(analyze(src));
    assert.equal(res.valid, true, `${fname} failed: ${JSON.stringify(res.errors)}`);
  }
});

test('Lexical errors and syntax errors are reported with recovery', () => {
  const lexErrSrc = readFileSync(resolve(rootDir, 'tests/test_06_lexical_errors.xx'), 'utf8');
  const lexErrRes = parse(analyze(lexErrSrc));
  assert.equal(lexErrRes.valid, false);
  assert.equal(lexErrRes.ast, null);
  assert.equal(lexErrRes.errors.length, 25);

  const sameLine = parse(analyze('pure b = 5 | 2 & 1'));
  assert.equal(sameLine.valid, false);
  assert.equal(sameLine.errors.length, 2);

  const multiSyn = parse(analyze('dim = 1\npure x =\ndim y = 10 [m]'));
  assert.equal(multiSyn.valid, false);
  assert.equal(multiSyn.errors.length, 2);

  const unclosedHalt = parse(analyze('if x:\n    halt { a = 1\n}'));
  assert.equal(unclosedHalt.valid, false);
  assert.ok(unclosedHalt.errors.length >= 1);

  const unclosedWhen = parse(analyze('if x:\n    when (a) [ b = 1\n]'));
  assert.equal(unclosedWhen.valid, false);
  assert.ok(unclosedWhen.errors.length >= 1);
});



console.log(`\n${passed} out of 8 parser tests passed.`);
