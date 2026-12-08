# ScaleMAXXING Concrete Syntax Tree (`cst/`)

A standalone **pragmatic Concrete Syntax Tree (CST)** module for ScaleMAXXING. It runs alongside the existing [lexer/](../lexer), [parser/](../parser) (AST), and [semantic/](../semantic) modules without modifying any of their interfaces or behavior.

---

## Overview & Design Goals

```text
sourceCode (string)
   -> analyze(sourceCode)          // lexer/analyzer.js
   ├──> parse(lexemes)             // parser/parser.js       -> { valid, ast, errors }
   │      -> analyzeSemantics(ast) // semantic/analyzer.js   -> { valid, symbolTable, errors }
   └──> parseCST(lexemes)          // cst/parser.js          -> { valid, cst, errors }
```

- **Separate & non-invasive:** Consumes the exact `{ token, value, line, col }` array returned by `analyze(sourceCode)` in [`lexer/analyzer.js`](../lexer/analyzer.js).
- **Pragmatic granularity:** Omits empty single-child pass-through precedence wrappers (e.g., `pure k = 3` places `Literal` directly inside `PureDeclarator` instead of wrapping it in `Or -> And -> Not -> ... -> Atom`).
- **Lossless over the token stream:** Every emitted lexeme (including keywords, operators, punctuation, layout tokens, and lexical `ERROR` tokens) appears as a terminal `kind: 'token'` leaf in exact source order. Calling `collectTokens(cst)` always reproduces the original `lexemes` array—even when syntax or lexical errors occur.
- **Always returns a tree:** `parseCST(lexemes)` never returns `cst: null`. Errors are embedded directly as `ErrorNode`s inside the CST.

> **Note on trivia & noise words:** Because `cst/` consumes the token stream produced by the untouched `lexer/analyzer.js`, comments (`#`, `#* ... *#`, `[# ... #]`) and horizontal spaces are already skipped during lexing, and noise words (`dimension`, `snapshot`, `binding`, `whenever`) are already normalized to (`dim`, `snap`, `bind`, `when`) before reaching `parseCST(lexemes)`.

---

## CST vs. AST in ScaleMAXXING

| Aspect | AST (`parser/parser.js`) | Pragmatic CST (`cst/parser.js`) |
| :--- | :--- | :--- |
| **Keywords, operators & punctuation** | Mostly discarded (`(`, `)`, `[`, `]`, `{`, `}`, `:`, `,`, `;`, `.`) | Every token preserved as a `kind: 'token'` leaf |
| **Layout tokens** | Consumed (`NEWLINE`, `INDENT`, `DEDENT`) | Preserved in `Program`, `SimpleStatement`, `Block`, `BracketBlock`, `BraceBlock` |
| **Grouping parentheses** | Removed after precedence grouping | Retained as `ParenthesizedExpression` and `ParenthesizedUnitExpression` |
| **Unit expressions** | Flattened into strings (e.g. `"kg/(m*s^2)"`) | Preserved as `UnitAnnotation` with `UnitBinaryExpression` / `UnitPowerExpression` / `UnitIdentifier` |
| **Multi-item declarations** | Split into separate `DimDeclaration` / `PureDeclaration` AST nodes | Grouped under one `DimDeclaration` / `PureDeclaration` with `DimDeclarator` / `PureDeclarator` and `,` tokens |
| **Semicolon-separated lines** | Flattened into statement arrays | Grouped under `SimpleStatement` with `;` delimiter tokens |
| **`when` block variants** | Both map to `WhenStatement.body` | Colon form uses `Block`; inline `[...]` form uses `BracketBlock` |
| **Literals & f-strings** | Coerced to JS numbers/booleans/strings (`FStringLiteral.parts`) | Keeps raw lexeme values (`"100.0"`, `".5"`, `"1.5e-6"`) and two-token `FStringLiteral` (`f` + string) |
| **On syntax/lexical error** | Returns `{ valid: false, ast: null, errors }` | Returns `{ valid: false, cst: Program, errors }` with embedded `ErrorNode`s |

---

## Folder Contents

| File | Purpose |
| :--- | :--- |
| [`cst/cst.js`](./cst.js) | CST node builders (`tokenNode`, `ruleNode`, `errorNode`), `collectTokens()`, and `formatCST()` |
| [`cst/parser.js`](./parser.js) | Recursive-descent `CSTParser` class and `parseCST(lexemes)` entry point |
| [`cst/cli.mjs`](./cli.mjs) | Terminal helper to inspect formatted CSTs or JSON output for `.xx` files and inline code |
| [`cst/cst.test.mjs`](./cst.test.mjs) | Test suite verifying grammar/error parity with `parser/`, spans, `ErrorNode`s, and lossless token preservation |
| [`cst/README.md`](./README.md) | This documentation |

---

## API Reference

### `parseCST(lexemes)` / `new CSTParser(lexemes).parse()`

Parses a lexeme array from `analyze(sourceCode)` and returns:

```ts
type CSTResult = {
  valid: boolean;
  cst: RuleNode; // Always a 'Program' rule node (never null)
  errors: Array<{ line: number; col: number; message: string }>;
};
```

### Node Builders (`cst/cst.js`)

- `tokenNode(lexeme)` — Creates a terminal token node with `start` and `end` positions (`NEWLINE`, `INDENT`, and `DEDENT` have zero-width spans where `end.col === start.col`).
- `ruleNode(type, children)` — Filters falsy entries, computes bounding `{ start, end }` from children, and returns a `kind: 'rule'` node.
- `errorNode(message, children, fallbackPos)` — Creates an `ErrorNode` (`kind: 'error'`) wrapping recovered tokens, or using `fallbackPos` when 0 tokens were consumed (e.g. a missing `:`).

### Tree Utilities (`cst/cst.js`)

- `collectTokens(node)` — Pre-order traversal returning `{ token, value, line, col }[]` for every terminal leaf in `node`. For any input `lexemes`, `collectTokens(parseCST(lexemes).cst)` deeply equals `lexemes`.
- `formatCST(node)` — Renders the CST into a deterministic box-drawing tree string (`├──`, `└──`, `│`) showing rule names, error messages, token values, and source spans.

---

## Node JSON Schema

Every CST node has one of three `kind` values:

### 1. Token Leaf (`kind: 'token'`)

```json
{
  "kind": "token",
  "token": "FLOAT_LIT",
  "value": "100.0",
  "line": 1,
  "col": 16,
  "start": { "line": 1, "col": 16 },
  "end": { "line": 1, "col": 21 }
}
```

### 2. Grammar Rule Node (`kind: 'rule'`)

```json
{
  "kind": "rule",
  "type": "DimDeclaration",
  "children": [],
  "start": { "line": 1, "col": 1 },
  "end": { "line": 1, "col": 18 }
}
```

### 3. Error Node (`kind: 'error'`)

```json
{
  "kind": "error",
  "type": "ErrorNode",
  "message": "Expected ':' after condition in 'when' statement.",
  "children": [],
  "start": { "line": 2, "col": 19 },
  "end": { "line": 2, "col": 19 }
}
```

---

## Pragmatic CST Rule Catalog

| Category | Rule `type` values |
| :--- | :--- |
| **Root & Statements** | `Program`, `SimpleStatement`, `ExpressionStatement`, `AssignmentStatement`, `WeightAssignment`, `PrintStatement`, `BindStatement`, `FlowStatement` |
| **Declarations** | `DimDeclaration`, `DimDeclarator`, `PureDeclaration`, `PureDeclarator`, `WeightDeclaration`, `UnitDeclaration` |
| **Control Flow & Blocks** | `IfStatement`, `ElifClause`, `ElseClause`, `WhenStatement`, `ForStatement`, `WhileStatement`, `HaltStatement`, `Block`, `BracketBlock`, `BraceBlock` |
| **Unit Expressions** | `UnitAnnotation`, `UnitBinaryExpression`, `UnitPowerExpression`, `ParenthesizedUnitExpression`, `UnitIdentifier` |
| **Value Expressions** | `BinaryExpression`, `UnaryExpression`, `UpdateExpression`, `QuantityExpression`, `ParenthesizedExpression`, `CallExpression`, `ArgumentList`, `InputExpression`, `MemberExpression`, `FStringLiteral`, `Literal`, `Identifier` |
| **Errors** | `ErrorNode` (`kind: 'error'`) |

---

## Error Recovery Behavior

1. **Missing `:` before an indented block (`if` / `elif` / `else` / `when` / `for` / `while`):**
   Records one syntax error at the missing colon position, inserts a 0-token `ErrorNode` in place of `:`, and continues parsing the indented `Block` cleanly without cascading `INDENT`/`DEDENT` errors.
2. **Panic-mode recovery (`ParseSyncError` + `synchronize()`):**
   Records a checkpoint (`startPos`) before parsing each statement. If a syntax or lexical error is hit, all tokens consumed up to the next statement boundary (`NEWLINE`, `;`, `DEDENT`, or `]`/`}` in delimited blocks) are wrapped inside an `ErrorNode` so zero tokens are dropped or duplicated.
3. **Empty blocks & stray tokens:**
   Empty indented or delimited blocks emit a 0-token `ErrorNode` (`Expected at least one statement...`). Stray top-level `Tokens.ERROR` or `Tokens.DEDENT` tokens are wrapped directly in single-token `ErrorNode`s.

---

## Usage Examples

### Programmatic Usage

```js
import { analyze } from '../lexer/analyzer.js';
import { parseCST } from './parser.js';
import { collectTokens, formatCST } from './cst.js';

const source = 'dim distance = 100.0 [m]';
const lexemes = analyze(source);
const { valid, cst, errors } = parseCST(lexemes);

console.log('Valid:', valid, 'Errors:', errors.length);
console.log(formatCST(cst));
// Lossless check: collectTokens(cst) deep-equals lexemes
console.log('Tokens preserved:', collectTokens(cst).length === lexemes.length);
```

### CLI Helper (`cst/cli.mjs`)

Inspect any `.xx` file or inline snippet from the repo root:

```bash
node cst/cli.mjs tests/test_01_declarations_units.xx
node cst/cli.mjs --code "dim speed = 100 [m/s]"
node cst/cli.mjs --json --code "dim d = 10 [m]"
```

Sample output for `node cst/cli.mjs --code "dim d = 10 [m]"`:

```text
Program [1:1-1:15]
└── SimpleStatement [1:1-1:15]
    └── DimDeclaration [1:1-1:15]
        ├── KEYWORD "dim" (1:1)
        └── DimDeclarator [1:5-1:15]
            ├── IDENTIFIER "d" (1:5)
            ├── ASSIGNMENT_OPERATOR "=" (1:7)
            └── QuantityExpression [1:9-1:15]
                ├── Literal [1:9-1:11]
                │   └── INTEGER_LIT "10" (1:9)
                └── UnitAnnotation [1:12-1:15]
                    ├── DELIMITER "[" (1:12)
                    ├── UnitIdentifier [1:13-1:14]
                    │   └── IDENTIFIER "m" (1:13)
                    └── DELIMITER "]" (1:14)

Status: valid (0 errors)
```

### Running Tests

```bash
node cst/cst.test.mjs
```
