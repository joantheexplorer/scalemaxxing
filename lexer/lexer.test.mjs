import assert from 'node:assert/strict';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const { analyze } = await import(pathToFileURL(resolve(__dirname, 'analyzer.js')).href);
const { Tokens } = await import(pathToFileURL(resolve(__dirname, 'tokens.js')).href);

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`PASS: ${name}`);
}

// helper para gawing readable list ng token types
function tokenTypes(lexemes) {
  return lexemes.map((t) => t.token);
}

// empty, whitespace-only, at comment-only inputs ay ENDMARKER lang (walang NEWLINE)
test('Empty, whitespace-only, and comment-only inputs emit only ENDMARKER', () => {
  for (const src of ['', '   \n\t\n', '# comment', '  # indented comment\n#* block *#\n']) {
    const lexemes = analyze(src);
    assert.deepEqual(tokenTypes(lexemes), [Tokens.ENDMARKER]);
    assert.equal(lexemes[0].value, 'ENDMARKER');
  }
});

// single-line input na walang Enter: laging may NEWLINE bago ENDMARKER
test('Single-line input without trailing Enter emits NEWLINE then ENDMARKER', () => {
  const lexemes = analyze('print()');
  assert.deepEqual(
    lexemes.map((t) => `${t.token}:${t.value}`),
    ['KEYWORD:print', 'DELIMITER:(', 'DELIMITER:)', 'NEWLINE:NEWLINE', 'ENDMARKER:ENDMARKER']
  );
});

// indented block na walang trailing Enter: NEWLINE -> DEDENT -> ENDMARKER (walang NEWLINE pagkatapos ng DEDENT)
test('Indented block without trailing Enter emits NEWLINE, DEDENT, ENDMARKER', () => {
  const lexemes = analyze('if a > 1:\n    print()');
  const tail = tokenTypes(lexemes).slice(-3);
  assert.deepEqual(tail, [Tokens.NEWLINE, Tokens.DEDENT, Tokens.ENDMARKER]);
});

// nested blocks: i-flush lahat ng open indent levels bilang multiple DEDENTs bago ENDMARKER
test('Nested blocks flush multiple DEDENTs before ENDMARKER', () => {
  const lexemes = analyze('if a:\n    if b:\n        print()');
  const tail = tokenTypes(lexemes).slice(-4);
  assert.deepEqual(tail, [Tokens.NEWLINE, Tokens.DEDENT, Tokens.DEDENT, Tokens.ENDMARKER]);
});

// blank lines at comments sa loob ng indented block ay di dapat mag-trigger ng maagang DEDENT o stray NEWLINE
test('Blank lines and comments inside indented block do not trigger early DEDENT or stray NEWLINE', () => {
  const src = [
    'if a > 1:',
    '    x = 1',
    '',
    '# unindented comment',
    '    # indented comment',
    '    #* block comment *#   ',
    '    y = 2',
  ].join('\n');

  const lexemes = analyze(src);
  const types = tokenTypes(lexemes);
  assert.equal(types.filter((t) => t === Tokens.INDENT).length, 1);
  assert.equal(types.filter((t) => t === Tokens.DEDENT).length, 1);
  assert.equal(types.filter((t) => t === Tokens.NEWLINE).length, 3);
  assert.deepEqual(types.slice(-3), [Tokens.NEWLINE, Tokens.DEDENT, Tokens.ENDMARKER]);
});

// crlf (\r\n) at cr (\r) normalization: dapat kaparehong-kapareho ng \n
test('CRLF and CR line endings tokenize identically to LF with zero stray errors', () => {
  const lf = 'dim d = 5 [m]\nif d > 1 [m]:\n    print(d)\n';
  const crlf = lf.replace(/\n/g, '\r\n');
  const cr = lf.replace(/\n/g, '\r');

  const lfTokens = analyze(lf);
  assert.equal(lfTokens.some((t) => t.token === Tokens.ERROR), false);
  assert.deepEqual(analyze(crlf), lfTokens);
  assert.deepEqual(analyze(cr), lfTokens);
});

// scalemaxxing multi-line when [...] at halt {...}: panatilihin ang NEWLINE, INDENT, DEDENT
test('Multi-line when [...] and halt {...} preserve NEWLINE, INDENT, and DEDENT', () => {
  const whenLex = analyze('when (a > 1) [\n    x = 1\n    y = 2\n]');
  assert.ok(tokenTypes(whenLex).includes(Tokens.INDENT));
  assert.ok(tokenTypes(whenLex).includes(Tokens.DEDENT));
  assert.ok(tokenTypes(whenLex).includes(Tokens.NEWLINE));
  assert.equal(whenLex[whenLex.length - 1].token, Tokens.ENDMARKER);

  const haltLex = analyze('halt {\n    a = 1\n    b = 2\n}');
  assert.ok(tokenTypes(haltLex).includes(Tokens.INDENT));
  assert.ok(tokenTypes(haltLex).includes(Tokens.DEDENT));
  assert.equal(haltLex[haltLex.length - 1].token, Tokens.ENDMARKER);
});

// maling dedent level ay maglalabas ng lexical ERROR token at magtatapos pa rin sa ENDMARKER
test('Mismatched dedent emits lexical ERROR and still closes cleanly with ENDMARKER', () => {
  const lexemes = analyze('if a > 1:\n    x = 1\n  y = 2');
  assert.ok(lexemes.some((t) => t.token === Tokens.ERROR));
  assert.equal(lexemes[lexemes.length - 1].token, Tokens.ENDMARKER);
});

console.log(`\nAll ${passed} lexer tests passed.`);
