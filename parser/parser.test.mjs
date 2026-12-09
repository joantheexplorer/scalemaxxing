import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');

// dynamic imports gamit file url para gumana sa kahit anong working directory
const { analyze } = await import(pathToFileURL(resolve(rootDir, 'lexer/analyzer.js')).href);
const { parse } = await import(pathToFileURL(resolve(__dirname, 'parser.js')).href);
const mocks = await import(
  pathToFileURL(resolve(rootDir, 'frontend/src/mocks/mockCompilerData.js')).href
);

// helper runner para sa bawat test case
let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`PASS: ${name}`);
}

// contract parity checks laban sa mockCompilerData.js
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
  assert.deepEqual(res.errors, mocks.MOCK_SYNTAX_ERROR_RESULT.syntax.errors);
});

test('Contract semantic error program matches MOCK_SEMANTIC_ERROR_RESULT', () => {
  const src = 'dim distance = 50.0 [m]\ndim elapsed = 10.0 [s]\ndim invalidSum = distance + elapsed';
  const lexemes = analyze(src);
  assert.deepEqual(lexemes, mocks.MOCK_SEMANTIC_ERROR_RESULT.lexemes);

  const res = parse(lexemes);
  assert.equal(res.valid, true);
  assert.deepEqual(res.ast, mocks.MOCK_SEMANTIC_ERROR_RESULT.syntax.ast);
});

// core grammar coverage para sa lahat ng scalemaxxing at python constructs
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

// check ng operator precedence at unit parentheses formatting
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

test('Empty and comment-only input returns empty Program AST', () => {
  assert.deepEqual(parse([]), { valid: true, ast: { type: 'Program', body: [] }, errors: [] });
  assert.deepEqual(parse(analyze('')), { valid: true, ast: { type: 'Program', body: [] }, errors: [] });
  assert.deepEqual(parse(analyze('# comment only')), { valid: true, ast: { type: 'Program', body: [] }, errors: [] });
});

// check ng mga valid .xx sample files sa tests/
test('Valid .xx test files parse cleanly', () => {
  for (const fname of ['test_01_declarations_units.xx', 'test_03_language_specific_links.xx']) {
    const src = readFileSync(resolve(rootDir, 'tests', fname), 'utf8');
    const res = parse(analyze(src));
    assert.equal(res.valid, true, `${fname} failed: ${JSON.stringify(res.errors)}`);
  }
});

// lexical at syntax error recovery checks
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

// separator check pagkatapos ng halt at inline when
test('Separator enforcement after halt and inline when blocks', () => {
  assert.equal(parse(analyze('halt { a = 1; } b = 2')).valid, false);
  assert.equal(parse(analyze('when (a > 1) [ print(a); ] b = 2')).valid, false);
  assert.equal(parse(analyze('halt { a = 1; }; b = 2')).valid, true);
  assert.equal(parse(analyze('halt { a = 1; }\nb = 2')).valid, true);
  assert.equal(parse(analyze('when (a > 1) [ print(a); ]; b = 2')).valid, true);
});

// .weight reads at general member assignments
test('Reading .weight in expressions and generalized member assignments', () => {
  const readWeight = parse(analyze('pure w = length.weight\nprint(length.weight)'));
  assert.equal(readWeight.valid, true);
  assert.equal(readWeight.ast.body[0].value.type, 'MemberExpression');
  assert.equal(readWeight.ast.body[0].value.property, 'weight');
  assert.equal(readWeight.ast.body[1].arguments[0].property, 'weight');

  const memberAssign = parse(analyze('obj.x = 5\na.b.c += 10\nlength.weight = 1 - other.weight'));
  assert.equal(memberAssign.valid, true);
  assert.equal(memberAssign.ast.body[0].type, 'AssignmentStatement');
  assert.equal(memberAssign.ast.body[0].target.type, 'MemberExpression');
  assert.equal(memberAssign.ast.body[0].target.property, 'x');
  assert.equal(memberAssign.ast.body[1].type, 'AssignmentStatement');
  assert.equal(memberAssign.ast.body[1].operator, '+=');
  assert.equal(memberAssign.ast.body[2].type, 'WeightAssignment');
  assert.equal(memberAssign.ast.body[2].target, 'length');
  assert.equal(memberAssign.ast.body[2].value.type, 'BinaryExpression');
});

// signed unit exponents at negative/positive quantity preservation
test('Negative and positive exponents in unit expressions', () => {
  const res = parse(
    analyze('unit InvTime = s^-1\nunit Acc = m * s**-2\nunit Pos = s^+2\ndim f = 5 [s^-1]')
  );
  assert.equal(res.valid, true);
  assert.equal(res.ast.body[0].expression.right.value, -1);
  assert.equal(res.ast.body[1].expression.right.right.value, -2);
  assert.equal(res.ast.body[2].expression.right.value, 2);
  assert.equal(res.ast.body[3].unit, 's^-1');
});

test('DimDeclaration preserves unit on signed negative/positive quantities', () => {
  const res = parse(analyze('dim x = -10 [m]\ndim y = +2.5 [m/s]'));
  assert.equal(res.valid, true);
  assert.equal(res.ast.body[0].unit, 'm');
  assert.equal(res.ast.body[0].value.type, 'UnaryExpression');
  assert.equal(res.ast.body[0].value.operator, '-');
  assert.equal(res.ast.body[0].value.argument.value, 10);
  assert.equal(res.ast.body[1].unit, 'm/s');
  assert.equal(res.ast.body[1].value.operator, '+');
});

// per-item column tracking sa multi-item dim at pure
test('Multi-item dim and pure declarations record per-item columns', () => {
  const dimRes = parse(analyze('dim a = 1 [m], b = 2 [s]'));
  assert.equal(dimRes.valid, true);
  assert.equal(dimRes.ast.body[0].col, 5);
  assert.equal(dimRes.ast.body[1].col, 16);

  const pureRes = parse(analyze('pure x = 1, y = 2'));
  assert.equal(pureRes.valid, true);
  assert.equal(pureRes.ast.body[0].col, 6);
  assert.equal(pureRes.ast.body[1].col, 13);
});

// single-error recovery kapag kulang ng ':' bago ang indented block
test('Missing colon on block headers reports single error without cascading INDENT/DEDENT', () => {
  const samples = [
    'when (speed > 100)\n    print(speed)',
    'if a > 1\n    b = 2',
    'if a > 1:\n    b = 2\nelif a == 1\n    b = 3',
    'if a > 1:\n    b = 2\nelse\n    b = 3',
    'for i in range(3)\n    print(i)',
    'while a > 1\n    a--',
  ];

  for (const src of samples) {
    const res = parse(analyze(src));
    assert.equal(res.valid, false, `Expected error for:\n${src}`);
    assert.equal(
      res.errors.length,
      1,
      `Expected exactly 1 error for:\n${src}\nGot: ${JSON.stringify(res.errors)}`
    );
  }
});

// general f-string expressions, range(...) calls, at noise words
test('f-strings work in general expressions and print calls', () => {
  const res = parse(
    analyze(
      'pure msg = f"Velocity: {velocity}"\npure loud = msg + "!"\nprint(f"Result: {loud}", 42)'
    )
  );
  assert.equal(res.valid, true);
  assert.equal(res.ast.body[0].value.type, 'FStringLiteral');
  assert.equal(res.ast.body[0].value.parts.length, 2);
  assert.equal(res.ast.body[0].value.parts[1].name, 'velocity');
  assert.equal(res.ast.body[2].type, 'PrintStatement');
  assert.equal(res.ast.body[2].arguments.length, 2);
});

test('range(...) works as a general call expression with 1 to 3 arguments', () => {
  const valid = parse(
    analyze(
      'pure r1 = range(5)\npure r2 = range(1, 5)\nprint(range(1, 10, 2))\nfor i in range(1, 5):\n    print(i)'
    )
  );
  assert.equal(valid.valid, true);
  assert.equal(valid.ast.body[0].value.type, 'CallExpression');
  assert.equal(valid.ast.body[0].value.arguments.length, 1);
  assert.equal(valid.ast.body[1].value.arguments.length, 2);
  assert.equal(valid.ast.body[2].arguments[0].arguments.length, 3);

  assert.equal(parse(analyze('pure bad0 = range()')).valid, false);
  assert.equal(parse(analyze('pure bad4 = range(1, 2, 3, 4)')).valid, false);
});

test('Noise words (dimension, binding, snapshot, whenever) parse cleanly', () => {
  const src = [
    'dimension temp = 100 [K]',
    'binding doubled <=> temp * 2',
    'pure raw = snapshot(temp)',
    'whenever (temp > 80 [K]):',
    '    emit(doubled)',
    'halt {',
    '    print(raw)',
    '}',
  ].join('\n');
  const res = parse(analyze(src));
  assert.equal(res.valid, true);
  assert.equal(res.ast.body[0].type, 'DimDeclaration');
  assert.equal(res.ast.body[1].type, 'BindStatement');
  assert.equal(res.ast.body[2].value.callee.name, 'snap');
  assert.equal(res.ast.body[3].type, 'WhenStatement');
  assert.equal(res.ast.body[4].type, 'HaltStatement');
});

// signed weight declaration at invalid missing-dot weight syntax
test('Signed weight declarations parse while missing-dot weight assignment fails syntax', () => {
  const signed = parse(analyze('weight l = -0.5\nweight m = +1.5'));
  assert.equal(signed.valid, true);
  assert.equal(signed.ast.body[0].type, 'WeightDeclaration');
  assert.equal(signed.ast.body[0].value.type, 'UnaryExpression');
  assert.equal(signed.ast.body[0].value.operator, '-');
  assert.equal(signed.ast.body[1].value.operator, '+');

  const missingDot = parse(analyze('dim l = 5 [m]\nl weight = -0.5'));
  assert.equal(missingDot.valid, false);
  assert.ok(missingDot.errors[0].message.includes("Unexpected token 'weight'"));
});

test("Unclosed calls report missing ')' instead of unexpected NEWLINE", () => {
  const unclosedPrint = parse(analyze('print('));
  assert.equal(unclosedPrint.valid, false);
  assert.equal(unclosedPrint.errors.length, 1);
  assert.deepEqual(unclosedPrint.errors[0], {
    line: 1,
    col: 7,
    message: "Expected ')' after 'print' arguments.",
  });

  const unclosedCall = parse(analyze('foo('));
  assert.equal(unclosedCall.valid, false);
  assert.equal(unclosedCall.errors[0].message, "Expected ')' after call arguments.");

  const unclosedRange = parse(analyze('pure r = range('));
  assert.equal(unclosedRange.valid, false);
  assert.equal(unclosedRange.errors[0].message, "Expected ')' after 'range' arguments.");

  const validEmptyPrint = parse(analyze('print()'));
  assert.equal(validEmptyPrint.valid, true);
});

// missing-expression errors ay dapat malinis na 'Expected expression.' (hindi Unexpected token ENDMARKER)
test('Missing expressions report clean Expected expression error instead of ENDMARKER', () => {
  for (const src of ['pure x =', 'bind a <=>', 'snap()', 'when (): print(1)']) {
    const res = parse(analyze(src));
    assert.equal(res.valid, false, `Expected failure for: ${src}`);
    assert.equal(res.errors[0].message, 'Expected expression.');
  }

  // direct ENDMARKER pagkatapos ng '=' ay dapat 'Expected expression.' din
  const eofExpr = parse([
    { token: 'KEYWORD', value: 'pure', line: 1, col: 1 },
    { token: 'IDENTIFIER', value: 'x', line: 1, col: 6 },
    { token: 'ASSIGNMENT_OPERATOR', value: '=', line: 1, col: 8 },
    { token: 'ENDMARKER', value: 'ENDMARKER', line: 1, col: 9 },
  ]);
  assert.equal(eofExpr.valid, false);
  assert.equal(eofExpr.errors[0].message, 'Expected expression.');
});

console.log(`\nAll ${passed} parser tests passed.`);
