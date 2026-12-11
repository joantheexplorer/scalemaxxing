// paano magdagdag ng bagong test case:
// i-copy lang yung template sa baba at idagdag sa loob ng TEST_CASES array, tapos patakbuhin:
//   node semantic/semantic.test.mjs
//
// {
//   name: 'descriptive test name',
//   source: 'dim x = 5 [m]',
//   expectValid: true, // true kung dapat pumasa, false kung dapat may semantic error
//   expectSymbols: [{ name: 'x', type: 'int', unit: 'm', kind: 'dim' }], // optional
//   expectErrorIncludes: 'Unit mismatch', // optional, gamitin pag expectValid ay false
// },

import assert from 'node:assert/strict';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');

const { analyze } = await import(pathToFileURL(resolve(rootDir, 'lexer/analyzer.js')).href);
const { parse } = await import(pathToFileURL(resolve(rootDir, 'parser/parser.js')).href);
const { analyzeSemantics } = await import(pathToFileURL(resolve(__dirname, 'analyzer.js')).href);
const mocks = await import(
  pathToFileURL(resolve(rootDir, 'frontend/src/mocks/mockCompilerData.js')).href
);

// patakbuhin buong pipeline: lexer -> parser -> semantic analyzer
function runPipeline(source) {
  const lexemes = analyze(source);
  const parsed = parse(lexemes);
  const semantics = analyzeSemantics(parsed.ast);
  return { lexemes, parsed, semantics };
}

const TEST_CASES = [
  // python-style control flow, scoping, at iterables
  {
    name: 'Nested if/elif/else block scoping stays isolated',
    source: [
      'pure x = 5',
      'if x > 10:',
      '    pure inner = 1',
      'elif x > 0:',
      '    pure inner = 2',
      'else:',
      '    pure inner = 3',
      'print(x)',
    ].join('\n'),
    expectValid: true,
    expectSymbols: [{ name: 'x', type: 'int', unit: null, kind: 'pure' }],
  },
  {
    name: 'Out-of-scope access to variable declared inside if block fails',
    source: 'if True:\n    pure secret = 1\nprint(secret)',
    expectValid: false,
    expectErrorIncludes: "Undeclared identifier 'secret'",
  },
  {
    name: 'Duplicate declaration in the same scope fails',
    source: 'pure a = 1\npure a = 2',
    expectValid: false,
    expectErrorIncludes: "Duplicate declaration of 'a'",
  },
  {
    name: 'for/else with range() and string iterable succeeds',
    source: [
      'for i in range(5):',
      '    print(i)',
      'else:',
      '    print("done")',
      'for ch in "Scale":',
      '    print(ch)',
    ].join('\n'),
    expectValid: true,
    expectSymbols: [
      { name: 'i', type: 'int', unit: null, kind: 'pure' },
      { name: 'ch', type: 'char', unit: null, kind: 'pure' },
    ],
  },
  {
    name: 'Out-of-scope access to for loop variable fails',
    source: 'for i in range(3):\n    print(i)\nprint(i)',
    expectValid: false,
    expectErrorIncludes: "Undeclared identifier 'i'",
  },
  {
    name: 'Non-iterable float in for loop fails',
    source: 'pure f = 2.5\nfor x in f:\n    print(x)',
    expectValid: false,
    expectErrorIncludes: "'float' is not iterable",
  },
  {
    name: 'Non-iterable dimensional variable in for loop fails',
    source: 'dim d = 5 [m]\nfor x in d:\n    print(x)',
    expectValid: false,
    expectErrorIncludes: "dimensional value '[m]' is not iterable",
  },
  {
    name: 'Non-iterable bool in for loop fails',
    source: 'pure b = True\nfor x in b:\n    print(x)',
    expectValid: false,
    expectErrorIncludes: "'bool' is not iterable",
  },
  {
    name: 'while/else with ++/--, compound ops, and pure counter succeeds',
    source: [
      'pure c = 5',
      'while c > 0:',
      '    c--',
      '    c += 2',
      '    c -= 2',
      'else:',
      '    ++c',
    ].join('\n'),
    expectValid: true,
    expectSymbols: [{ name: 'c', type: 'int', unit: null, kind: 'pure' }],
  },

  // relational, arithmetic, at compound assignment type checks
  {
    name: 'Valid numeric widening, string ordering, and string concat',
    source: 'pure eq = 5 == 5.0\npure ord = "a" < "b"\npure msg = "hi" + "!"',
    expectValid: true,
    expectSymbols: [
      { name: 'eq', type: 'bool', unit: null, kind: 'pure' },
      { name: 'ord', type: 'bool', unit: null, kind: 'pure' },
      { name: 'msg', type: 'string', unit: null, kind: 'pure' },
    ],
  },
  {
    name: 'Ordering int against string fails',
    source: 'pure x = (1 + 2) < "3"',
    expectValid: false,
    expectErrorIncludes: "cannot compare 'int' and 'string'",
  },
  {
    name: 'Equality bool against string fails',
    source: 'pure x = False == "False"',
    expectValid: false,
    expectErrorIncludes: "cannot compare 'bool' and 'string'",
  },
  {
    name: 'Unary minus on string fails',
    source: 'pure x = -"abc"',
    expectValid: false,
    expectErrorIncludes: "cannot apply unary '-' to 'string'",
  },
  {
    name: 'Arithmetic on bool and int fails',
    source: 'pure x = True * 3',
    expectValid: false,
    expectErrorIncludes: "cannot apply '*' to 'bool' and 'int'",
  },
  {
    name: 'Compound assignment string -= int fails',
    source: 'pure s = "hi"\ns -= 2',
    expectValid: false,
    expectErrorIncludes: "cannot apply '-' to 'string' and 'int'",
  },
  {
    name: 'Compound assignment string += int fails',
    source: 'pure s = "hi"\ns += 5',
    expectValid: false,
    expectErrorIncludes: "cannot apply '+' to 'string' and 'int'",
  },
  {
    name: 'Compound assignment bool += int fails',
    source: 'pure b = True\nb += 1',
    expectValid: false,
    expectErrorIncludes: "cannot apply '+' to 'bool' and 'int'",
  },
  {
    name: 'Compound assignment string += string succeeds',
    source: 'pure s = "hi"\ns += "!"',
    expectValid: true,
  },

  // scalemaxxing dim forms, negative quantities, unit algebra, at custom units
  {
    name: 'All 3 dim forms plus negative quantity preserve units',
    source: [
      'dim t: [s]',
      'dim d = -10.5 [m]',
      'dim v: [m/s] = 5',
      'dim speed = d / t',
    ].join('\n'),
    expectValid: true,
    expectSymbols: [
      { name: 't', type: 'unknown', unit: 's', kind: 'dim' },
      { name: 'd', type: 'float', unit: 'm', kind: 'dim' },
      { name: 'v', type: 'int', unit: 'm/s', kind: 'dim' },
      { name: 'speed', type: 'float', unit: 'm/s', kind: 'dim' },
    ],
  },
  {
    name: 'Adding incompatible dimensional units fails',
    source: 'dim d = 5 [m]\ndim t = 2 [s]\ndim bad = d + t',
    expectValid: false,
    expectErrorIncludes: 'Unit mismatch',
  },
  {
    name: 'Custom units, derived units, and parenthesized unit annotations succeed',
    source: [
      'unit Vel = m / s',
      'unit Acc = Vel / s',
      'dim force: [kg*m/(s^2)] = 9.8',
      'dim v: [Vel] = 10 [m/s]',
      'dim g: [Acc] = v / 2 [s]',
    ].join('\n'),
    expectValid: true,
    expectSymbols: [
      { name: 'Vel', type: 'unit', unit: 'm/s', kind: 'unit' },
      { name: 'Acc', type: 'unit', unit: 'm/s^2', kind: 'unit' },
      { name: 'force', type: 'float', unit: 'kg*m/s^2', kind: 'dim' },
      { name: 'g', type: 'float', unit: 'm/s^2', kind: 'dim' },
    ],
  },
  {
    name: 'Self-referential custom unit with parentheses fails',
    source: 'unit A = (m / A)',
    expectValid: false,
    expectErrorIncludes: "Circular unit definition: 'A'",
  },
  {
    name: 'Self-referential custom unit with power fails',
    source: 'unit A = m * A^2',
    expectValid: false,
    expectErrorIncludes: "Circular unit definition: 'A'",
  },
  {
    name: 'Dimensional scaling (*=, /=) and ** 2 expression succeed',
    source: 'dim L = 3 [m]\ndim area = L ** 2\nL *= 2\nL /= 2',
    expectValid: true,
    expectSymbols: [{ name: 'area', type: 'int', unit: 'm^2', kind: 'dim' }],
  },
  {
    name: 'In-place power **= 2 on dimensional variable fails',
    source: 'dim L = 3 [m]\nL **= 2',
    expectValid: false,
    expectErrorIncludes: 'Unit mismatch',
  },
  {
    name: 'Unary ++ on dimensional variable fails',
    source: 'dim d = 5 [m]\nd++',
    expectValid: false,
    expectErrorIncludes: "cannot apply '++' to dimensional value '[m]'",
  },

  // bind, flow, mutability, scope-safe cycle detection, snap(), emit()
  {
    name: 'Mutating one-way flow variable with ++ fails',
    source: 'dim d = 10 [m]\ndim t = 2 [s]\nflow v => d / t\nv++',
    expectValid: false,
    expectErrorIncludes: "Cannot apply '++' to one-way flow variable 'v'",
  },
  {
    name: 'Mutating one-way flow variable with += fails',
    source: 'dim d = 10 [m]\ndim t = 2 [s]\nflow v => d / t\nv += 1 [m/s]',
    expectValid: false,
    expectErrorIncludes: "Cannot assign to one-way flow variable 'v'",
  },
  {
    name: 'Direct self-referencing bind cycle fails',
    source: 'pure a = 1\npure b = 2\nbind a <=> (b + a) * 2',
    expectValid: false,
    expectErrorIncludes: 'Cyclic dependency',
  },
  {
    name: '3-node indirect flow cycle fails',
    source: 'pure a = 1\npure b = 2\npure c = 3\nflow a => b\nflow b => c\nflow c => a',
    expectValid: false,
    expectErrorIncludes: 'Cyclic dependency',
  },
  {
    name: 'Acyclic diamond DAG flow graph succeeds',
    source: 'pure a = 1\nflow b => a * 2\nflow c => a + 3\nflow d => b + c',
    expectValid: true,
  },
  {
    name: 'Inner shadowed variable does not false-cycle outer flow',
    source: [
      'pure a = 1',
      'pure b = 2',
      'flow a => b',
      'if True:',
      '    pure b = 10',
      '    flow b => a',
    ].join('\n'),
    expectValid: true,
  },
  {
    name: 'Real cycle inside shadowed inner block still fails',
    source: [
      'pure b = 2',
      'if True:',
      '    pure b = 10',
      '    pure c = 20',
      '    bind b <=> c',
      '    bind c <=> b',
    ].join('\n'),
    expectValid: false,
    expectErrorIncludes: 'Cyclic dependency',
  },
  {
    name: 'snap() breaks reactive cycle and produces dimensionless copy for pure',
    source: 'dim d = 10 [m]\npure raw = snap(d)\npure a = 1\nflow a => snap(a) + 1',
    expectValid: true,
    expectSymbols: [{ name: 'raw', type: 'int', unit: null, kind: 'pure' }],
  },
  {
    name: 'emit() succeeds on declared variable',
    source: 'dim d = 5 [m]\nemit(d)',
    expectValid: true,
  },
  {
    name: 'emit() on undeclared identifier fails',
    source: 'emit(ghost)',
    expectValid: false,
    expectErrorIncludes: "Undeclared identifier 'ghost'",
  },

  // weight, .weight, when, halt, at noise words
  {
    name: 'weight declaration and .weight within [0, 1] succeed',
    source: 'dim d = 1 [m]\nd.weight = 0\nd.weight = 1\nd.weight = 0.5\nweight w = 0.8',
    expectValid: true,
    expectSymbols: [{ name: 'w', type: 'float', unit: null, kind: 'weight' }],
  },
  {
    name: '.weight out of [0, 1] range fails',
    source: 'dim d = 1 [m]\nd.weight = 1.01',
    expectValid: false,
    expectErrorIncludes: 'must be between 0 and 1',
  },
  {
    name: '.weight on pure variable fails',
    source: 'pure k = 5\nk.weight = 0.5',
    expectValid: false,
    expectErrorIncludes: "Cannot assign weight to pure variable 'k'",
  },
  {
    name: 'weight declaration targeting outer pure variable in nested block fails',
    source: 'pure p = 5\nif True:\n    weight p = 0.5',
    expectValid: false,
    expectErrorIncludes: "Cannot assign weight to pure variable 'p'",
  },
  {
    name: 'when, halt, and noise words (dimension/binding/snapshot/whenever) succeed',
    source: [
      'dimension temp = 100 [K]',
      'binding doubled <=> temp * 2',
      'pure raw = snapshot(temp)',
      'whenever (temp > 80 [K]):',
      '    emit(doubled)',
      'halt {',
      '    print("stopped")',
      '}',
    ].join('\n'),
    expectValid: true,
    expectSymbols: [
      { name: 'temp', type: 'int', unit: 'K', kind: 'dim' },
      { name: 'doubled', type: 'int', unit: 'K', kind: 'bind' },
      { name: 'raw', type: 'int', unit: null, kind: 'pure' },
    ],
  },
  {
    name: 'when condition unit mismatch fails',
    source: 'dim temp = 100 [K]\nwhen (temp > 80 [m]):\n    print(temp)',
    expectValid: false,
    expectErrorIncludes: 'Unit mismatch',
  },
  {
    name: 'halt block keeps inner declarations out of outer scope',
    source: 'halt {\n    pure insideHalt = 1\n}\nprint(insideHalt)',
    expectValid: false,
    expectErrorIncludes: "Undeclared identifier 'insideHalt'",
  },

  // parser sync: multi-arg print, f-strings, multi-arg range, .weight reads, at member assignments
  {
    name: 'Multi-argument print(a, b) succeeds when all args are valid',
    source: 'pure a = 1\ndim b = 2 [m]\nprint(a, b)',
    expectValid: true,
  },
  {
    name: 'Multi-argument print(a, ghost) fails on undeclared second argument',
    source: 'pure a = 1\nprint(a, ghost)',
    expectValid: false,
    expectErrorIncludes: "Undeclared identifier 'ghost'",
  },
  {
    name: 'f-string in variable declaration and print succeeds when placeholders exist',
    source: 'dim velocity = 12 [m/s]\npure msg = f"Velocity: {velocity}"\nprint(f"Result: {msg}")',
    expectValid: true,
    expectSymbols: [{ name: 'msg', type: 'string', unit: null, kind: 'pure' }],
  },
  {
    name: 'f-string placeholder with undeclared identifier fails',
    source: 'print(f"Result: {undeclared}")',
    expectValid: false,
    expectErrorIncludes: "Undeclared identifier 'undeclared'",
  },
  {
    name: 'f-string placeholder referencing a bare unit definition fails',
    source: 'unit Vel = m / s\nprint(f"Unit: {Vel}")',
    expectValid: false,
    expectErrorIncludes: "Unit definition 'Vel' cannot be used as a value",
  },
  {
    name: 'Multi-argument range(1, 5) in for loop and range(1, 10, 2) in expression succeed',
    source: 'pure r = range(1, 10, 2)\nfor i in range(1, 5):\n    print(i)',
    expectValid: true,
    expectSymbols: [
      { name: 'r', type: 'range', unit: null, kind: 'pure' },
      { name: 'i', type: 'int', unit: null, kind: 'pure' },
    ],
  },
  {
    name: 'Multi-argument range(1, 5 [m]) fails on dimensional argument',
    source: 'for i in range(1, 5 [m]):\n    print(i)',
    expectValid: false,
    expectErrorIncludes: "Argument to 'range()' must be dimensionless",
  },
  {
    name: 'Multi-argument range(1, undeclared) fails on undeclared argument',
    source: 'pure r = range(1, undeclared)',
    expectValid: false,
    expectErrorIncludes: "Undeclared identifier 'undeclared'",
  },
  {
    name: 'Reading .weight on dimensional variable in expression and print succeeds',
    source: 'dim length = 5 [m]\npure w = length.weight\nprint(length.weight)',
    expectValid: true,
    expectSymbols: [{ name: 'w', type: 'float', unit: null, kind: 'pure' }],
  },
  {
    name: 'Reading .weight on pure variable fails',
    source: 'pure pureVar = 5\npure bad = pureVar.weight',
    expectValid: false,
    expectErrorIncludes: "Cannot read '.weight' of pure variable 'pureVar'",
  },
  {
    name: 'Reading .weight on unit definition fails',
    source: 'unit Vel = m / s\npure bad = Vel.weight',
    expectValid: false,
    expectErrorIncludes: "Cannot read '.weight' of unit definition 'Vel'",
  },
  {
    name: 'Member assignment obj.x = 5 fails cleanly on undeclared object',
    source: 'obj.x = 5',
    expectValid: false,
    expectErrorIncludes: "Undeclared identifier 'obj'",
  },
  {
    name: 'Member assignment obj.x = 5 fails cleanly with unknown property on declared variable',
    source: 'pure obj = 1\nobj.x = 5',
    expectValid: false,
    expectErrorIncludes: "Unknown property '.x'",
  },
  {
    name: 'Signed unit exponents (s^-1, m * s**-2, s^+2) cancel and match m / s^2',
    source: [
      'unit InvTime = s^-1',
      'unit Acc = m * s**-2',
      'dim t = 2 [s]',
      'dim f = 5 [s^-1]',
      'pure cycles = t * f',
      'dim a1: [m*s^-2] = 9.8',
      'dim a2 = 9.8 [m/s^2]',
      'pure sameAcc = a1 == a2',
      'dim area = 4 [m^+2]',
    ].join('\n'),
    expectValid: true,
    expectSymbols: [
      { name: 'InvTime', type: 'unit', unit: '1/s', kind: 'unit' },
      { name: 'Acc', type: 'unit', unit: 'm/s^2', kind: 'unit' },
      { name: 'cycles', type: 'int', unit: null, kind: 'pure' },
      { name: 'sameAcc', type: 'bool', unit: null, kind: 'pure' },
      { name: 'area', type: 'int', unit: 'm^2', kind: 'dim' },
    ],
  },
  {
    name: 'Expression RHS on .weight assignment (length.weight = 1 - other.weight) succeeds',
    source: 'dim length = 5 [m]\ndim other = 3 [m]\nlength.weight = 1 - other.weight',
    expectValid: true,
  },
  {
    name: 'Negative literal RHS on .weight assignment (d.weight = -0.1) fails bounds check',
    source: 'dim d = 1 [m]\nd.weight = -0.1',
    expectValid: false,
    expectErrorIncludes: 'must be between 0 and 1, got -0.1',
  },
  {
    name: 'Dimensional RHS on .weight assignment (d.weight = 0.5 [m]) fails',
    source: 'dim d = 1 [m]\nd.weight = 0.5 [m]',
    expectValid: false,
    expectErrorIncludes: 'must be a dimensionless number',
  },
  {
    name: 'First-class range variable is iterable in for loop',
    source: 'pure r = range(1, 5)\nfor i in r:\n    print(i)',
    expectValid: true,
    expectSymbols: [
      { name: 'r', type: 'range', unit: null, kind: 'pure' },
      { name: 'i', type: 'int', unit: null, kind: 'pure' },
    ],
  },
  {
    name: 'Arithmetic on range (range(5) + 1) fails',
    source: 'pure bad = range(5) + 1',
    expectValid: false,
    expectErrorIncludes: "cannot apply '+' to 'range' and 'int'",
  },
  {
    name: 'Incrementing range variable (r++) fails',
    source: 'pure r = range(1, 5)\nr++',
    expectValid: false,
    expectErrorIncludes: "cannot apply '++' to 'range'",
  },
  {
    name: 'Unary update on .weight (d.weight++) fails',
    source: 'dim d = 5 [m]\nd.weight++',
    expectValid: false,
    expectErrorIncludes: "Cannot apply '++' to member property '.weight'",
  },
  {
    name: 'Compound assignment on .weight (d.weight += 0.1) fails',
    source: 'dim d = 5 [m]\nd.weight += 0.1',
    expectValid: false,
    expectErrorIncludes: "Cannot apply '+=' to member property '.weight'",
  },
  {
    name: 'Reactive link depending on other.weight succeeds when acyclic',
    source: 'dim a = 5 [m]\ndim other = 2 [m]\nflow scaled => a * (1 - other.weight)',
    expectValid: true,
    expectSymbols: [{ name: 'scaled', type: 'float', unit: 'm', kind: 'flow' }],
  },
  {
    name: 'Reactive link forming a cycle through .weight fails',
    source: 'dim a = 5 [m]\ndim b = 2 [m]\nflow a => b * a.weight',
    expectValid: false,
    expectErrorIncludes: 'Cyclic dependency',
  },
  {
    name: 'Negative .weight assignment (l.weight = -0.5) fails semantic bounds check',
    source: 'dim l = 5 [m]\nl.weight = -0.5',
    expectValid: false,
    expectErrorIncludes: "Weight for 'l' must be between 0 and 1, got -0.5",
  },
  {
    name: 'Negative weight declaration (weight l = -0.5) fails the same semantic bounds check',
    source: 'dim l = 5 [m]\nweight l = -0.5',
    expectValid: false,
    expectErrorIncludes: "Weight for 'l' must be between 0 and 1, got -0.5",
  },
  {
    name: 'Signed weight above 1 (weight l = +1.5) fails semantic bounds check',
    source: 'dim l = 5 [m]\nweight l = +1.5',
    expectValid: false,
    expectErrorIncludes: "Weight for 'l' must be between 0 and 1, got 1.5",
  },
  {
    name: 'Float stop argument in range(1.2) fails int-only check',
    source: 'for i in range(1.2):\n    print(i)',
    expectValid: false,
    expectErrorIncludes: "'range()' arguments must be 'int', got 'float'",
  },
  {
    name: 'Float stop argument in range(1, 5.5) fails int-only check',
    source: 'for i in range(1, 5.5):\n    print(i)',
    expectValid: false,
    expectErrorIncludes: "'range()' arguments must be 'int', got 'float'",
  },
  {
    name: 'Float step argument in range(1, 5, 0.5) fails int-only check',
    source: 'pure r = range(1, 5, 0.5)',
    expectValid: false,
    expectErrorIncludes: "'range()' arguments must be 'int', got 'float'",
  },
  {
    name: 'Non-int string or bool argument in range() fails int-only check',
    source: 'pure r = range(True)',
    expectValid: false,
    expectErrorIncludes: "'range()' arguments must be 'int', got 'bool'",
  },
  {
    name: 'Multi-line when [...] and halt {...} blocks pass full pipeline with ENDMARKER',
    source: [
      'dim temp = 100 [K]',
      'when (temp > 80 [K]) [',
      '    pure flag = True',
      '    print(flag)',
      ']',
      'halt {',
      '    pure done = 1',
      '    print(done)',
      '}',
    ].join('\n'),
    expectValid: true,
  },
];

let passed = 0;
let failed = 0;

// helper runner na nagbibilang ng pass at fail bawat test case
function runTest(name, fn) {
  try {
    fn();
    passed++;
    console.log(`PASS: ${name}`);
  } catch (err) {
    failed++;
    console.log(`FAIL: ${name}`);
    console.log(`  ${err.message}`);
  }
}

// contract parity checks laban sa frontend/src/mocks/mockCompilerData.js
runTest('Contract parity: MOCK_VALID_RESULT.semantics', () => {
  const src = [
    'unit Velocity = m / s',
    'dim distance = 100.0 [m]',
    'dim duration = 4.0 [s]',
    'pure scaleFactor = 2.0',
    'flow velocity => distance / duration',
    'bind scaledDist <=> distance * scaleFactor',
  ].join('\n');

  const { parsed, semantics } = runPipeline(src);
  assert.equal(parsed.valid, true);
  assert.deepEqual(semantics, mocks.MOCK_VALID_RESULT.semantics);
});

runTest('Contract parity: MOCK_SYNTAX_ERROR_RESULT.semantics', () => {
  const src = 'dim speed = 120.0 [m/s]\nwhen (speed > 100)\n    print("Speed limit exceeded")';
  const { parsed, semantics } = runPipeline(src);
  assert.equal(parsed.valid, false);
  assert.equal(parsed.ast, null);
  assert.deepEqual(semantics, mocks.MOCK_SYNTAX_ERROR_RESULT.semantics);
});

runTest('Contract parity: MOCK_SEMANTIC_ERROR_RESULT.semantics', () => {
  const src = 'dim distance = 50.0 [m]\ndim elapsed = 10.0 [s]\ndim invalidSum = distance + elapsed';
  const { parsed, semantics } = runPipeline(src);
  assert.equal(parsed.valid, true);
  assert.deepEqual(semantics, mocks.MOCK_SEMANTIC_ERROR_RESULT.semantics);
});

// patakbuhin lahat ng data-driven cases sa TEST_CASES
for (const tc of TEST_CASES) {
  runTest(tc.name, () => {
    const { parsed, semantics } = runPipeline(tc.source);
    assert.equal(
      parsed.valid,
      true,
      `Unexpected parser error(s): ${JSON.stringify(parsed.errors)}`
    );
    assert.equal(
      semantics.valid,
      tc.expectValid,
      `Expected valid=${tc.expectValid}, got valid=${semantics.valid}. Errors: ${JSON.stringify(semantics.errors)}`
    );

    if (tc.expectSymbols) {
      for (const expected of tc.expectSymbols) {
        const found = semantics.symbolTable.find((s) => s.name === expected.name);
        assert.ok(found, `Expected symbol '${expected.name}' in symbolTable`);
        for (const [key, val] of Object.entries(expected)) {
          assert.equal(
            found[key],
            val,
            `Symbol '${expected.name}'.${key}: expected ${JSON.stringify(val)}, got ${JSON.stringify(found[key])}`
          );
        }
      }
    }

    if (tc.expectErrorIncludes) {
      assert.ok(
        semantics.errors.some((e) => e.message.includes(tc.expectErrorIncludes)),
        `Expected error containing ${JSON.stringify(tc.expectErrorIncludes)}, got: ${JSON.stringify(semantics.errors)}`
      );
    }
  });
}

console.log(`\nSummary: ${passed}/${passed + failed} semantic tests passed, ${failed} failed.`);
process.exit(failed === 0 ? 0 : 1);
