# Compiler Output Data Contract

This doc is the shared JSON format between the compiler modules (`lexer/`, upcoming `parser/`, upcoming `semantic/`) and the React UI in `frontend/` ^_^

Keeping every stage as plain JSON objects makes it easy for the frontend team to build AST, symbol table, and error views without waiting on the parser and semantic analyzer to finish :p (sprint or something).

## Pipeline

```text
sourceCode (string)
   -> analyze(sourceCode)          // lexer/analyzer.js
   ├──> parse(lexemes)             // parser/parser.js
   │      -> analyzeSemantics(ast) // semantic/analyzer.js
   └──> parseCST(lexemes)          // cst/parser.js (separate pragmatic CST)
```

When all three stages run together, the combined result looks like this:

```json
{
  "lexemes": [],
  "syntax": {
    "valid": true,
    "ast": {},
    "errors": []
  },
  "semantics": {
    "valid": true,
    "symbolTable": [],
    "errors": []
  }
}
```

## 1. Lexer Output (`lexemes`)

Returned by `analyze(sourceCode)` in [`lexer/analyzer.js`](../lexer/analyzer.js).

`lexemes` is an array of `{ token, value, line, col }` objects:

| Field | Type | Notes |
| :--- | :--- | :--- |
| `token` | `string` | Token name from `Tokens` in [`lexer/tokens.js`](../lexer/tokens.js) (e.g. `KEYWORD`, `IDENTIFIER`, `FLOAT_LIT`, `PLUS_OPERATOR`, `BIDIRECTIONAL_LINK_OPERATOR`, `FLOW_LINK_OPERATOR`, `DELIMITER`, `NEWLINE`, `INDENT`, `DEDENT`, `ERROR`). |
| `value` | `string` | Raw lexeme text. Noise words are already normalized to their short forms (`dimension` -> `dim`, `snapshot` -> `snap`, `binding` -> `bind`, `whenever` -> `when`). |
| `line` | `number` | 1-based line number. |
| `col` | `number` | 1-based column number. |

> Note (o_o!!!): Lexical `ERROR` tokens only have `{ token: "ERROR", value, line, col }`. No `message` field is attached at the lexer stage; descriptive error messages start in `syntax.errors` and `semantics.errors`. When `parse(lexemes)` encounters a lexical `ERROR` token, it records a descriptive entry in `syntax.errors` and continues parsing (panic-mode recovery) so all lexical and syntax errors can be reported in one pass.

## 2. Syntax Output (`syntax`)

Returned by `parse(lexemes)` in [`parser/parser.js`](../parser/parser.js).

```ts
type SyntaxResult = {
  valid: boolean;
  ast: AstNode | null;
  errors: Array<{ line: number; col: number; message: string }>;
};
```

| Field | Type | Notes |
| :--- | :--- | :--- |
| `valid` | `boolean` | `true` if parsing succeeded with no syntax errors. |
| `ast` | `object \| null` | Root `Program` AST node when `valid` is `true`, otherwise `null`. |
| `errors` | `Array` | List of `{ line, col, message }` objects (`[]` if valid). |

Common ScaleMAXXING AST node types:

| `type` | Example | Main Fields |
| :--- | :--- | :--- |
| `Program` | Whole file | `body` |
| `UnitDeclaration` | `unit Velocity = m / s` | `name`, `expression`, `line`, `col` |
| `DimDeclaration` | `dim distance = 100.0 [m]` | `name`, `value`, `unit`, `line`, `col` |
| `PureDeclaration` | `pure scaleFactor = 2.0` | `name`, `value`, `line`, `col` |
| `WeightDeclaration` | `weight w = 0.8` | `name`, `value`, `line`, `col` |
| `WeightAssignment` | `length.weight = 0.6` | `target`, `value`, `line`, `col` |
| `AssignmentStatement` | `v += 5` | `target`, `operator`, `expression`, `line`, `col` |
| `FlowStatement` | `flow velocity => distance / duration` | `target`, `operator`, `expression`, `line`, `col` |
| `BindStatement` | `bind scaledDist <=> distance * scaleFactor` | `target`, `operator`, `expression`, `line`, `col` |
| `IfStatement` | `if a > 1: ... elif ... else: ...` | `condition`, `consequent`, `elifBranches`, `alternate`, `line`, `col` |
| `WhenStatement` | `when (speed > 100): ...` or `when (a > 1) [...]` | `condition`, `body`, `line`, `col` |
| `ForStatement` | `for i in range(3): ...` | `variable`, `iterable`, `body`, `alternate`, `line`, `col` |
| `WhileStatement` | `while a > 1: a--` | `condition`, `body`, `alternate`, `line`, `col` |
| `HaltStatement` | `halt { a = 5; b = 7 }` | `body`, `line`, `col` |
| `PrintStatement` | `print("Hi")` | `argument`, `line`, `col` |
| `ExpressionStatement` | `emit(area)`, `a--` | `expression`, `line`, `col` |
| `InputExpression` | `float(input())` | `castType`, `line`, `col` |
| `Quantity` | `100.0 [m]`, `float(input()) [m]` | `value`, `unit`, `line`, `col` |
| `BinaryExpression` | `distance / duration` | `operator`, `left`, `right`, `line`, `col` |
| `UnaryExpression` | `-x`, `not flag` | `operator`, `argument`, `prefix`, `line`, `col` |
| `UpdateExpression` | `++x`, `a--` | `operator`, `argument`, `prefix`, `line`, `col` |
| `CallExpression` | `emit(area)`, `snap(a)` | `callee`, `arguments`, `line`, `col` |
| `MemberExpression` | `obj.prop` | `object`, `property`, `line`, `col` |
| `Identifier` | `distance` | `name`, `line`, `col` |
| `Literal` | `100.0`, `"text"`, `'a'`, `True` | `literalType`, `value`, `line`, `col` |

## 3. Semantic Output (`semantics`)

Returned by the upcoming `analyzeSemantics(ast)` module (`semantic/`). Handles scope checks, dimensional unit math (`[m]`, `[s]`, `[m/s]`, `[kg*m/s^2]`), and `<=>` / `=>` link validation.

```ts
type SemanticResult = {
  valid: boolean;
  symbolTable: Array<{
    name: string;
    type: string;
    unit: string | null;
    kind: 'dim' | 'pure' | 'unit' | 'flow' | 'bind';
    line: number;
  }>;
  errors: Array<{ line: number; col: number; message: string }>;
};
```

| Field | Type | Notes |
| :--- | :--- | :--- |
| `valid` | `boolean` | `true` if all type, unit, and link checks pass. |
| `symbolTable` | `Array` | Declared variables, units, and bindings in declaration order. |
| `symbolTable[].name` | `string` | Identifier or unit name. |
| `symbolTable[].type` | `string` | `"int"`, `"float"`, `"string"`, `"char"`, `"bool"`, `"unit"`, or `"unknown"`. |
| `symbolTable[].unit` | `string \| null` | Unit string without brackets (e.g. `"m"`, `"m/s"`), or `null` for `pure` scalars. |
| `symbolTable[].kind` | `string` | `"dim"`, `"pure"`, `"unit"`, `"flow"`, or `"bind"`. |
| `symbolTable[].line` | `number` | 1-based declaration line. |
| `errors` | `Array` | List of `{ line, col, message }` objects (`[]` if valid). |

If `syntax.valid` is `false` (`syntax.ast` is `null`), skip semantic analysis and return:

```json
{
  "valid": false,
  "symbolTable": [],
  "errors": []
}
```

## Examples

Full copy-pasteable payloads live in [`frontend/src/mocks/mockCompilerData.js`](../frontend/src/mocks/mockCompilerData.js).

### Valid Program

```scale
unit Velocity = m / s
dim distance = 100.0 [m]
dim duration = 4.0 [s]
pure scaleFactor = 2.0
flow velocity => distance / duration
bind scaledDist <=> distance * scaleFactor
```

```json
{
  "lexemes": [
    { "token": "KEYWORD", "value": "unit", "line": 1, "col": 1 },
    { "token": "IDENTIFIER", "value": "Velocity", "line": 1, "col": 6 },
    { "token": "ASSIGNMENT_OPERATOR", "value": "=", "line": 1, "col": 15 },
    { "token": "IDENTIFIER", "value": "m", "line": 1, "col": 17 },
    { "token": "DIVISION_OPERATOR", "value": "/", "line": 1, "col": 19 },
    { "token": "IDENTIFIER", "value": "s", "line": 1, "col": 21 },
    { "token": "NEWLINE", "value": "NEWLINE", "line": 1, "col": 22 }
  ],
  "syntax": {
    "valid": true,
    "ast": {
      "type": "Program",
      "body": [
        {
          "type": "UnitDeclaration",
          "name": "Velocity",
          "expression": {
            "type": "BinaryExpression",
            "operator": "/",
            "left": { "type": "Identifier", "name": "m", "line": 1, "col": 17 },
            "right": { "type": "Identifier", "name": "s", "line": 1, "col": 21 },
            "line": 1,
            "col": 19
          },
          "line": 1,
          "col": 1
        },
        {
          "type": "DimDeclaration",
          "name": "distance",
          "value": { "type": "Literal", "literalType": "float", "value": 100.0, "line": 2, "col": 16 },
          "unit": "m",
          "line": 2,
          "col": 1
        }
      ]
    },
    "errors": []
  },
  "semantics": {
    "valid": true,
    "symbolTable": [
      { "name": "Velocity", "type": "unit", "unit": "m/s", "kind": "unit", "line": 1 },
      { "name": "distance", "type": "float", "unit": "m", "kind": "dim", "line": 2 },
      { "name": "duration", "type": "float", "unit": "s", "kind": "dim", "line": 3 },
      { "name": "scaleFactor", "type": "float", "unit": null, "kind": "pure", "line": 4 },
      { "name": "velocity", "type": "float", "unit": "m/s", "kind": "flow", "line": 5 },
      { "name": "scaledDist", "type": "float", "unit": "m", "kind": "bind", "line": 6 }
    ],
    "errors": []
  }
}
```

### Syntax Error (Missing `:` on `when`)

```scale
dim speed = 120.0 [m/s]
when (speed > 100)
    print("Speed limit exceeded")
```

```json
{
  "syntax": {
    "valid": false,
    "ast": null,
    "errors": [
      {
        "line": 2,
        "col": 19,
        "message": "Expected ':' after condition in 'when' statement."
      }
    ]
  },
  "semantics": {
    "valid": false,
    "symbolTable": [],
    "errors": []
  }
}
```

### Semantic Error (Unit Mismatch)

```scale
dim distance = 50.0 [m]
dim elapsed = 10.0 [s]
dim invalidSum = distance + elapsed
```

```json
{
  "semantics": {
    "valid": false,
    "symbolTable": [
      { "name": "distance", "type": "float", "unit": "m", "kind": "dim", "line": 1 },
      { "name": "elapsed", "type": "float", "unit": "s", "kind": "dim", "line": 2 }
    ],
    "errors": [
      {
        "line": 3,
        "col": 27,
        "message": "Unit mismatch: cannot apply '+' to incompatible units '[m]' and '[s]'."
      }
    ]
  }
}
```

- joan :3c

## 4. Concrete Syntax Tree Output (`cst`)

Returned by `parseCST(lexemes)` in [`cst/parser.js`](../cst/parser.js) as a standalone, pragmatic CST branch parallel to `parse(lexemes)`. It preserves all concrete tokens (keywords, operators, delimiters, parentheses, `NEWLINE`, `INDENT`, `DEDENT`, and lexical `ERROR` tokens) while omitting empty pass-through precedence wrappers.

```ts
type CSTResult = {
  valid: boolean;
  cst: CstRuleNode; // Always a root 'Program' node (never null)
  errors: Array<{ line: number; col: number; message: string }>;
};
```

Each node inside `cst` has one of three `kind` shapes:

| `kind` | Extra Fields | Notes |
| :--- | :--- | :--- |
| `'token'` | `token`, `value`, `line`, `col`, `start`, `end` | Terminal leaf wrapping a lexeme (`NEWLINE`/`INDENT`/`DEDENT` have zero-width spans). |
| `'rule'` | `type`, `children`, `start`, `end` | Non-terminal grammar construct (e.g. `Program`, `DimDeclaration`, `UnitAnnotation`, `Block`). |
| `'error'` | `type: 'ErrorNode'`, `message`, `children`, `start`, `end` | Embedded on lexical or syntax errors so all tokens remain preserved losslessly. |

See [`cst/README.md`](../cst/README.md) for the complete CST rule catalog, utilities (`formatCST`, `collectTokens`), and CLI helper (`cst/cli.mjs`).