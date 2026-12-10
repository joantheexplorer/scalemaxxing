import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');

const { analyze } = await import(pathToFileURL(resolve(rootDir, 'lexer/analyzer.js')).href);
const { Tokens } = await import(pathToFileURL(resolve(rootDir, 'lexer/tokens.js')).href);
const { parse } = await import(pathToFileURL(resolve(rootDir, 'parser/parser.js')).href);
const { collectTokens, formatCST } = await import(pathToFileURL(resolve(__dirname, 'cst.js')).href);
const { parseCST, CSTParser } = await import(pathToFileURL(resolve(__dirname, 'parser.js')).href);
const mocks = await import(
  pathToFileURL(resolve(rootDir, 'frontend/src/mocks/mockCompilerData.js')).href
);

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`PASS: ${name}`);
}

function findNodes(node, predicate, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (predicate(node)) out.push(node);
  if (Array.isArray(node.children)) {
    for (const child of node.children) {
      findNodes(child, predicate, out);
    }
  }
  return out;
}

function assertParityAndLossless(source, label) {
  const lexemes = analyze(source);
  const astRes = parse(lexemes);
  const cstRes = parseCST(lexemes);

  assert.equal(cstRes.valid, astRes.valid, `${label}: valid mismatch`);
  assert.deepEqual(cstRes.errors, astRes.errors, `${label}: errors mismatch`);
  assert.ok(cstRes.cst && cstRes.cst.kind === 'rule' && cstRes.cst.type === 'Program');
  assert.deepEqual(collectTokens(cstRes.cst), lexemes, `${label}: lossless token stream mismatch`);

  return { lexemes, astRes, cstRes };
}

test('Empty, whitespace-only, and comment-only inputs produce Program CST with ENDMARKER only', () => {
  for (const src of ['', '   \n\t\n', '# just a comment\n#* block *#\n']) {
    const { cstRes } = assertParityAndLossless(src, 'empty/comment');
    assert.equal(cstRes.valid, true);
    assert.equal(cstRes.cst.kind, 'rule');
    assert.equal(cstRes.cst.type, 'Program');
    assert.equal(cstRes.cst.children.length, 1);
    assert.equal(cstRes.cst.children[0].kind, 'token');
    assert.equal(cstRes.cst.children[0].token, Tokens.ENDMARKER);
  }

  // raw empty token array (walang ENDMARKER) ay valid empty Program pa rin
  const rawEmpty = parseCST([]);
  assert.equal(rawEmpty.valid, true);
  assert.deepEqual(rawEmpty.cst, {
    kind: 'rule',
    type: 'Program',
    children: [],
    start: null,
    end: null,
  });
});

test('Contract parity & lossless token stream on all MOCK_*_RESULT payloads', () => {
  const validSrc = [
    'unit Velocity = m / s',
    'dim distance = 100.0 [m]',
    'dim duration = 4.0 [s]',
    'pure scaleFactor = 2.0',
    'flow velocity => distance / duration',
    'bind scaledDist <=> distance * scaleFactor',
  ].join('\n');
  const validOut = assertParityAndLossless(validSrc, 'MOCK_VALID_RESULT');
  assert.equal(validOut.cstRes.valid, true);

  const synErrSrc = 'dim speed = 120.0 [m/s]\nwhen (speed > 100)\n    print("Speed limit exceeded")';
  const synErrOut = assertParityAndLossless(synErrSrc, 'MOCK_SYNTAX_ERROR_RESULT');
  assert.equal(synErrOut.cstRes.valid, false);
  assert.deepEqual(synErrOut.cstRes.errors, mocks.MOCK_SYNTAX_ERROR_RESULT.syntax.errors);

  const semErrSrc = 'dim distance = 50.0 [m]\ndim elapsed = 10.0 [s]\ndim invalidSum = distance + elapsed';
  const semErrOut = assertParityAndLossless(semErrSrc, 'MOCK_SEMANTIC_ERROR_RESULT');
  assert.equal(semErrOut.cstRes.valid, true);
});

test('All PDF grammar constructs parse validly with exact AST parity and lossless tokens', () => {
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
    const { cstRes } = assertParityAndLossless(sample, `sample: ${sample}`);
    assert.equal(cstRes.valid, true);
  }
});

test('All 6 tests/*.xx files achieve exact valid/errors parity and lossless tokens', () => {
  const files = [
    'test_01_declarations_units.xx',
    'test_02_operators_maximal_munch.xx',
    'test_03_language_specific_links.xx',
    'test_04_noise_words_and_logic.xx',
    'test_05_comments_and_whitespaces.xx',
    'test_06_lexical_errors.xx',
  ];

  for (const fname of files) {
    const src = readFileSync(resolve(rootDir, 'tests', fname), 'utf8');
    const { cstRes } = assertParityAndLossless(src, fname);
    if (fname === 'test_01_declarations_units.xx' || fname === 'test_03_language_specific_links.xx') {
      assert.equal(cstRes.valid, true, `${fname} should be valid`);
    }
    if (fname === 'test_06_lexical_errors.xx') {
      assert.equal(cstRes.valid, false);
      assert.equal(cstRes.errors.length, 25);
    }
  }
});

test('Pragmatic CST omits empty pass-through precedence wrappers', () => {
  const { cstRes } = assertParityAndLossless('pure k = 3', 'pragmatic bare literal');
  const simple = cstRes.cst.children[0];
  assert.equal(simple.type, 'SimpleStatement');
  const pureDecl = simple.children[0];
  assert.equal(pureDecl.type, 'PureDeclaration');
  const declarator = pureDecl.children[1];
  assert.equal(declarator.type, 'PureDeclarator');
  // direktang [IDENTIFIER('k'), ASSIGNMENT_OPERATOR('='), Literal] na walang sobrang wrapper nodes
  assert.equal(declarator.children.length, 3);
  assert.equal(declarator.children[2].type, 'Literal');
  assert.equal(declarator.children[2].children[0].value, '3');
});

test('Pragmatic CST preserves grouping parentheses in value and unit expressions', () => {
  const valRes = assertParityAndLossless('pure x = (1 + 2) * 3', 'value parens').cstRes;
  const binMul = valRes.cst.children[0].children[0].children[1].children[2];
  assert.equal(binMul.type, 'BinaryExpression');
  assert.equal(binMul.children[0].type, 'ParenthesizedExpression');
  assert.equal(binMul.children[0].children[0].value, '(');
  assert.equal(binMul.children[0].children[1].type, 'BinaryExpression');
  assert.equal(binMul.children[0].children[2].value, ')');

  const unitRes = assertParityAndLossless('dim p = 5.0 [kg / (m * s^2)]', 'unit parens').cstRes;
  const unitAnnot = findNodes(unitRes.cst, (n) => n.type === 'UnitAnnotation')[0];
  assert.ok(unitAnnot);
  assert.equal(unitAnnot.children[0].value, '[');
  assert.equal(unitAnnot.children[2].value, ']');
  const unitDiv = unitAnnot.children[1];
  assert.equal(unitDiv.type, 'UnitBinaryExpression');
  assert.equal(unitDiv.children[2].type, 'ParenthesizedUnitExpression');
  const innerMul = unitDiv.children[2].children[1];
  assert.equal(innerMul.type, 'UnitBinaryExpression');
  assert.equal(innerMul.children[2].type, 'UnitPowerExpression');
});

test('Multi-item dim/pure declarations and semicolon-separated statements stay grouped', () => {
  const dimRes = assertParityAndLossless('dim a = 1 [m], b: [s] = 2', 'multi dim').cstRes;
  const dimDecl = dimRes.cst.children[0].children[0];
  assert.equal(dimDecl.type, 'DimDeclaration');
  assert.equal(dimDecl.children.map((c) => c.type || c.value).join(','), 'dim,DimDeclarator,,,DimDeclarator');

  const pureRes = assertParityAndLossless('pure x = 1, y = 2', 'multi pure').cstRes;
  const pureDecl = pureRes.cst.children[0].children[0];
  assert.equal(pureDecl.type, 'PureDeclaration');
  assert.equal(pureDecl.children.filter((c) => c.type === 'PureDeclarator').length, 2);

  const semiRes = assertParityAndLossless('a = 1; b = 2;', 'semicolons').cstRes;
  const simple = semiRes.cst.children[0];
  assert.equal(simple.type, 'SimpleStatement');
  assert.equal(
    simple.children.filter((c) => c.kind === 'token' && c.value === ';').length,
    2
  );
  assert.equal(
    simple.children.filter((c) => c.kind === 'rule').length,
    2
  );
});

test('Preserves when colon vs bracket blocks, halt braces, and INDENT/DEDENT layout tokens', () => {
  const colonWhen = assertParityAndLossless('when (a > 1):\n    print("Hi")', 'when colon').cstRes;
  const whenColonNode = colonWhen.cst.children[0];
  assert.equal(whenColonNode.type, 'WhenStatement');
  assert.ok(whenColonNode.children.some((c) => c.kind === 'token' && c.value === ':'));
  const blockNode = whenColonNode.children.find((c) => c.type === 'Block');
  assert.ok(blockNode);
  assert.ok(blockNode.children.some((c) => c.kind === 'token' && c.token === Tokens.INDENT));
  assert.ok(blockNode.children.some((c) => c.kind === 'token' && c.token === Tokens.DEDENT));

  const bracketWhen = assertParityAndLossless('when (a > 1) [x = 1; y = 2]; b = 3', 'when bracket').cstRes;
  const whenBrNode = bracketWhen.cstRes ? bracketWhen.cstRes.cst.children[0] : bracketWhen.cst.children[0];
  assert.equal(whenBrNode.type, 'WhenStatement');
  assert.ok(whenBrNode.children.some((c) => c.type === 'BracketBlock'));
  assert.ok(whenBrNode.children.some((c) => c.kind === 'token' && c.value === ';'));

  const haltRes = assertParityAndLossless('halt { a = 1; }; b = 2', 'halt brace').cstRes;
  const haltNode = haltRes.cst.children[0];
  assert.equal(haltNode.type, 'HaltStatement');
  assert.ok(haltNode.children.some((c) => c.type === 'BraceBlock'));
  assert.ok(haltNode.children.some((c) => c.kind === 'token' && c.value === ';'));
});

test('Preserves signed quantities, signed unit exponents, .weight, f-strings, input, range, and raw literals', () => {
  const signedQty = assertParityAndLossless('dim x = -10 [m]', 'signed qty').cstRes;
  const expr = signedQty.cst.children[0].children[0].children[1].children[2];
  assert.equal(expr.type, 'UnaryExpression');
  assert.equal(expr.children[1].type, 'QuantityExpression');

  const unitExp = assertParityAndLossless(
    'unit InvTime = s^-1\nunit Acc = m * s**-2\nunit Pos = s^+2',
    'signed unit exp'
  ).cstRes;
  const powerNodes = findNodes(unitExp.cst, (n) => n.type === 'UnitPowerExpression');
  assert.equal(powerNodes.length, 3);
  assert.equal(powerNodes[0].children[2].value, '-');
  assert.equal(powerNodes[1].children[2].value, '-');
  assert.equal(powerNodes[2].children[2].value, '+');

  const weightRes = assertParityAndLossless(
    'weight w = -0.5\nlength.weight = 1 - other.weight\na.b.c += 10',
    'weight & member'
  ).cstRes;
  assert.ok(findNodes(weightRes.cst, (n) => n.type === 'WeightDeclaration').length === 1);
  assert.ok(findNodes(weightRes.cst, (n) => n.type === 'WeightAssignment').length === 1);
  assert.ok(findNodes(weightRes.cst, (n) => n.type === 'AssignmentStatement').length === 1);

  const fstrRes = assertParityAndLossless('pure msg = f"Velocity: {velocity}"', 'f-string').cstRes;
  const fstrNode = findNodes(fstrRes.cst, (n) => n.type === 'FStringLiteral')[0];
  assert.equal(fstrNode.children.length, 2);
  assert.equal(fstrNode.children[0].value, 'f');
  assert.equal(fstrNode.children[1].token, Tokens.STRING_LIT);

  const inputRes = assertParityAndLossless('dim d = float(input()) [m]\npure x = input()', 'input').cstRes;
  assert.equal(findNodes(inputRes.cst, (n) => n.type === 'InputExpression').length, 2);

  const rawLit = assertParityAndLossless('pure a = 100.0\npure b = .5\npure c = 1.5e-6\npure d = """hi"""', 'raw literals').cstRes;
  const litValues = findNodes(rawLit.cst, (n) => n.type === 'Literal').map((n) => n.children[0].value);
  assert.deepEqual(litValues, ['100.0', '.5', '1.5e-6', '"""hi"""']);
});

test('Computes accurate start/end spans on CST nodes', () => {
  const { cstRes } = assertParityAndLossless('dim d = 100.0 [m]', 'spans');
  const root = cstRes.cst;
  assert.deepEqual(root.start, { line: 1, col: 1 });
  assert.deepEqual(root.end, { line: 1, col: 18 });
  const dimDecl = root.children[0].children[0];
  assert.deepEqual(dimDecl.start, { line: 1, col: 1 });
  assert.deepEqual(dimDecl.end, { line: 1, col: 18 });
});

test('Missing colon on block headers embeds inline ErrorNode while preserving Block and single error', () => {
  const samples = [
    'when (speed > 100)\n    print(speed)',
    'if a > 1\n    b = 2',
    'if a > 1:\n    b = 2\nelif a == 1\n    b = 3',
    'if a > 1:\n    b = 2\nelse\n    b = 3',
    'for i in range(3)\n    print(i)',
    'while a > 1\n    a--',
  ];

  for (const src of samples) {
    const { cstRes } = assertParityAndLossless(src, `missing colon: ${src}`);
    assert.equal(cstRes.valid, false);
    assert.equal(cstRes.errors.length, 1);
    const errNodes = findNodes(cstRes.cst, (n) => n.kind === 'error');
    assert.equal(errNodes.length, 1);
    assert.equal(errNodes[0].message, cstRes.errors[0].message);
    assert.ok(findNodes(cstRes.cst, (n) => n.type === 'Block').length >= 1);
  }
});

test('ErrorNode recovery preserves all tokens on lexical, syntax, f-string, range, and unclosed block errors', () => {
  const errorCases = [
    'pure b = 5 | 2 & 1',
    'dim = 1\npure x =\ndim y = 10 [m]',
    'if x:\n    halt { a = 1\n}',
    'if x:\n    when (a) [ b = 1\n]',
    'halt { a = 1; } b = 2',
    'when (a > 1) [ print(a); ] b = 2',
    'pure bad = f"hi {1+2}"',
    'pure bad = f"hi {unclosed"',
    'pure bad = f"hi }" ',
    'pure bad0 = range()',
    'pure bad4 = range(1, 2, 3, 4)',
    'print(',
    'foo(',
    'pure r = range(',
    'if x:\n    \n',
    'when (a) []',
    'halt {}',
  ];

  for (const src of errorCases) {
    const { cstRes } = assertParityAndLossless(src, `error recovery: ${src}`);
    assert.equal(cstRes.valid, false);
    assert.ok(cstRes.errors.length >= 1);
    const errNodes = findNodes(cstRes.cst, (n) => n.kind === 'error');
    assert.ok(errNodes.length >= 1, `Expected at least 1 ErrorNode for: ${src}`);
  }

  // sobrang top-level DEDENT edge case
  const strayDedent = [
    { token: Tokens.DEDENT, value: 'DEDENT', line: 1, col: 1 },
  ];
  const astStray = parse(strayDedent);
  const cstStray = new CSTParser(strayDedent).parse();
  assert.equal(cstStray.valid, astStray.valid);
  assert.deepEqual(cstStray.errors, astStray.errors);
  assert.deepEqual(collectTokens(cstStray.cst), strayDedent);
  assert.equal(cstStray.cst.children[0].kind, 'error');
});

test('formatCST renders readable tree output for valid CSTs and ErrorNodes', () => {
  const validTree = formatCST(parseCST(analyze('pure k = 3')).cst);
  assert.ok(validTree.includes('Program'));
  assert.ok(validTree.includes('PureDeclaration'));
  assert.ok(validTree.includes('KEYWORD "pure"'));
  assert.ok(validTree.includes('INTEGER_LIT "3"'));

  const errTree = formatCST(parseCST(analyze('when (speed > 100)\n    print(speed)')).cst);
  assert.ok(errTree.includes('WhenStatement'));
  assert.ok(errTree.includes("ErrorNode: Expected ':' after condition in 'when' statement."));
  assert.ok(errTree.includes('INDENT (2:1)'));
  assert.ok(errTree.includes('ENDMARKER'));
});

// parity check sa invalid inputs at ENDMARKER bilang huling leaf ng Program
test('AST and CST maintain exact error parity and trailing ENDMARKER on edge cases', () => {
  const invalidCases = [
    'print(',
    'foo(',
    'pure r = range(',
    'pure r = range()',
    'pure x =',
    'dim l = 5 [m]\nl weight = -0.5',
    'if a > 1:\n    x = 1\n  y = 2',
  ];

  for (const src of invalidCases) {
    const { cstRes } = assertParityAndLossless(src, `invalid parity: ${src}`);
    assert.equal(cstRes.valid, false);
    const lastChild = cstRes.cst.children[cstRes.cst.children.length - 1];
    assert.equal(lastChild.kind, 'token');
    assert.equal(lastChild.token, Tokens.ENDMARKER);
  }
});

console.log(`\nAll ${passed} CST tests passed.`);
