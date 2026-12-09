# ScaleMAXXING Compiler Design

## 1. Front-End Pipeline Overview

ScaleMAXXING is implemented as a three-phase compiler:

```text
sourceCode (string)
  -> analyze(sourceCode)          [Phase 1: lexer/analyzer.js]
  -> parse(lexemes)               [Phase 2: parser/parser.js]
  -> analyzeSemantics(syntax.ast) [Phase 3: semantic/analyzer.js]
```

1. **Lexical Analysis (`analyze`)** transforms raw UTF-8 source text into an array of `{ token, value, line, col }` lexeme objects (`createLexeme` in [`lexer/tokens.js`](../lexer/tokens.js)). Unrecognized characters, malformed numeric literals, unterminated comments/strings, and invalid indentation levels are emitted in-place as `Tokens.ERROR` tokens rather than halting scanning.

2. **Syntax Analysis (`parse`)** consumes the lexeme array via `SyntaxAnalyzer` ([`parser/parser.js`](../parser/parser.js)) and returns `{ valid, ast, errors }`. When `valid` is `true`, `ast` is a root `Program` node constructed through [`parser/ast.js`](../parser/ast.js); when any lexical or syntax error is encountered, panic-mode recovery collects all diagnostics in source order and returns `ast: null`.
3. **Semantic Analysis (`analyzeSemantics`)** invokes `SemanticAnalyzer.analyze(ast)` ([`semantic/analyzer.js`](../semantic/analyzer.js)). If `ast` is `null` or not a `Program` node (e.g., due to upstream syntax errors), semantic analysis short-circuits and returns `{ valid: false, symbolTable: [], errors: [] }`. Otherwise, it traverses the AST in a single top-down pass and returns `{ valid, symbolTable, errors }`.

### Scope Boundary

The implementation is strictly a **front-end static analysis pipeline**. There is no bytecode/IR emitter, runtime interpreter, or constraint solver. Reactive links (`bind` / `flow`), `.weight` assignments, `when` guards, and dimensional expressions are checked statically for scope visibility, primitive type compatibility, physical unit consistency, mutability, and acyclic dataflow.

---

## 2. Phase 1: Lexical Analysis (`lexer/`)

The scanner is implemented in [`lexer/analyzer.js`](../lexer/analyzer.js) (`LexicalAnalyzer`, `CharClasses`) and [`lexer/tokens.js`](../lexer/tokens.js) (`Tokens`, `KEYWORDS`, `NOISE_WORDS`). Following Sebesta (Ch. 4) and Aho et al. (Ch. 3, §3.1–3.4), it is structured as a **direct-coded finite-state scanner** rather than a table-driven generator, giving explicit control over indentation tracking and character-by-character error recovery.

### Character Classification and Direct-Coded Automata

`LexicalAnalyzer.getChar()` reads one character ahead while tracking 1-based line and column numbers (normalizing `\n`, `\r\n`, and `\r`, advancing column by 4 on `\t`, and stripping a leading UTF-8 BOM `0xFEFF`). `classifyChar()` partitions input characters into `CharClasses` (`LETTER`, `DIGIT`, `OPERATOR`, `DELIMITER`, `QUOTE`, `UNKNOWN`, `EOF`), which `lex()` dispatches to specialized state routines:

- **`identifierAutomaton()`**: Scans `[A-Za-z_][A-Za-z0-9_]*` and resolves reserved words in $O(1)$ via table lookup (`KEYWORDS` and `NOISE_WORDS`).
- **`numberAutomaton()`**: Implements numeric literal transitions for integers, floats (including leading-dot floats like `.5` dispatched from `'.'` in `lookup()`), and scientific notation (`e`/`E` with optional `+`/`-`). It explicitly rejects leading zeros on multi-digit integers (e.g., `01`), trailing dots without fractional digits (e.g., `10.`, `10.weight`), multiple decimal points (`consumeInvalidNumericTail()`), and digit-prefixed identifiers (`10x`) by emitting `Tokens.ERROR`.
- **`stringAutomaton()`**: Recognizes single-quoted characters (`CHAR_LIT`, enforcing `charCount === 1`), double-quoted strings, and triple-quoted strings (`"""..."""`), while supporting `\` escapes and flagging unclosed strings at newline or `EOF` as `Tokens.ERROR`.

### Maximal Munch for Multi-Character Operators

`LexicalAnalyzer.lookup()` enforces the **longest-match (Maximal Munch)** principle (Aho et al., Ch. 3; Sebesta, Ch. 4) using nested lookahead branches on shared prefix characters:

- `<` $\to$ `<=` (`LESS_THAN_OR_EQUAL_OPERATOR`) $\to$ `<=>` (`BIDIRECTIONAL_LINK_OPERATOR`)
- `=` $\to$ `==` (`EQUAL_OPERATOR`) or `=>` (`FLOW_LINK_OPERATOR`)
- `*` $\to$ `*=` (`MULT_ASSIGN_OPERATOR`), `**` (`EXPONENTIATION_OPERATOR`), or `**=` (`EXP_ASSIGN_OPERATOR`)
- `/` $\to$ `/=` (`DIV_ASSIGN_OPERATOR`), `//` (`FLOOR_DIV_OPERATOR`), or `//=` (`FLOOR_DIV_ASSIGN_OPERATOR`)
- `+` / `-` $\to$ `++` / `--` (`INCREMENT_OPERATOR` / `DECREMENT_OPERATOR`), `+=` / `-=` (`ADD_ASSIGN_OPERATOR` / `SUB_ASSIGN_OPERATOR`)
- `.` $\to$ delegates to `numberAutomaton(true)` only when followed by an ASCII digit; otherwise emits `Tokens.DELIMITER` (`.`) so member accesses like `length.weight` tokenize cleanly.

### Off-Side Rule Indentation Stack (`INDENT` / `DEDENT` / `NEWLINE`)

ScaleMAXXING adopts Python-style indentation sensitivity based on Landin's (1966) **off-side rule**. `LexicalAnalyzer` maintains `indentStack = [0]`, `atLineStart`, `hasTokensOnLine`, and a `pendingTokens` FIFO queue:

1. When `getNonBlank()` hits a line terminator and `hasTokensOnLine` is `true`, it emits `Tokens.NEWLINE`, resets `hasTokensOnLine`, and calls `handleLineIndentation()`.
2. `handleLineIndentation()` measures leading whitespace (`' '` = 1, `'\t'` = 4). Blank lines and comment-only lines are skipped without altering `indentStack`.
3. If `indentCount > topIndent`, the count is pushed and `Tokens.INDENT` is queued.
4. If `indentCount < topIndent`, any column not present on `indentStack` produces `Tokens.ERROR` (inconsistent dedent); otherwise, `indentStack` pops until matching `indentCount`, queuing one `Tokens.DEDENT` per closed block.
5. At `EOF`, `lex()` flushes a trailing `Tokens.NEWLINE` if needed and pops remaining `indentStack` entries into `Tokens.DEDENT` tokens.

### Comment Stripping and Noise-Word Normalization

- **Comment Stripping (`skipComment()`)**: Supports single-line `# ...` comments and both `#* ... *#` and `[# ... #]` multi-line block comments. Unterminated block comments queue an error token (`#*` or `[#`) at the opening coordinates.
- **Noise-Word Normalization (`NOISE_WORDS` in [`lexer/tokens.js`](../lexer/tokens.js))**: Maps verbose aliases directly to canonical keyword values during `identifierAutomaton()`: `dimension` $\to$ `dim`, `snapshot` $\to$ `snap`, `binding` $\to$ `bind`, and `whenever` $\to$ `when`. Consequently, downstream parser and semantic phases handle only canonical keywords.

---

## 3. Phase 2: Syntax Analysis (`parser/`)

Syntax analysis is implemented as a **recursive-descent LL-style predictive parser** (`SyntaxAnalyzer` in [`parser/parser.js`](../parser/parser.js)) paired with AST constructors in [`parser/ast.js`](../parser/ast.js). This structure directly follows Sebesta (Ch. 4, 4.4) and Aho et al. (Ch. 4, 4.4), where each grammar nonterminal corresponds to a parsing method and operator precedence/associativity are encoded directly in the call hierarchy.

### Statement Dispatch and AST Construction

`SyntaxAnalyzer.parse()` skips leading `NEWLINE` tokens and parses top-level statements until `EOF`. `parseStatement()` distinguishes compound constructs (`if`, `when`, `for`, `while`, `halt`) from semicolon-delimited simple statements (`parseSimpleStatement()`), which delegate to `parseSmallStatement()` for declarations (`dim`, `pure`, `weight`, `unit`), I/O (`print`), reactive links (`bind`, `flow` via `parseLinkStatement()`), assignments, and expression statements.

Key ScaleMAXXING syntactic mechanisms include:

- **Unified Assignment & `.weight` Parsing (`parseSmallStatement()`, `parseName()`, `expectPropertyName()`)**: Instead of brittle multi-token lookahead, `parseSmallStatement()` parses the left-hand side via `parseExpression()`. If followed by any token in `ASSIGN_OPERATORS`:
  - Plain `Identifier` targets produce `AST.assignmentStatement(name, op, rhs, ...)`.
  - `<id>.weight = <expr>` (`MemberExpression` with property `'weight'` and `=`) lowers to `AST.weightAssignment(...)`, accepting arbitrary expressions on the right-hand side.
  - General member targets (e.g., `obj.x = 5`, `a.b.c += 10`, `d.weight += 0.1`) construct `AST.assignmentStatement` with the `MemberExpression` node as `target` so the semantic analyzer can validate property rules.
  - Because `weight` is a `KEYWORD`, `expectPropertyName()` accepts both `Tokens.IDENTIFIER` and `Tokens.KEYWORD` (`'weight'`) after `'.'`, enabling `.weight` reads anywhere in expressions (`pure w = length.weight`).
- **Declarations and Per-Item Source Locations (`parseDimDeclaration()`, `parsePureDeclaration()`)**: Supports uninitialized typed annotations (`dim t: [s]`), initialized typed annotations (`dim v: [m/s] = 5`), inferred quantities (`dim d = -10.5 [m]`), and comma-separated multi-item lists (`dim a = 1 [m], b = 2 [s]`). Multi-item declarations record each item's identifier coordinates, while single-item declarations use the leading keyword position for contract parity. For signed quantities (`dim x = -10 [m]`), `extractSignedQuantity()` unwraps nested unary `+`/`-` around a `Quantity` node so `DimDeclaration.unit` preserves `'m'` while keeping the `UnaryExpression` inside `value`.
- **Unit Expressions (`parseUnitAnnotation()`, `parseUnitExpression()`, `parseUnitTerm()`, `formatUnitExpression()`)**: Parses `[` `<unit_exp>` `]` and `unit <ID> = <unit_exp>` with left-associative `*`/`/`, parenthesized sub-expressions, and higher-precedence `^`/`**` exponents supporting optional signed `+`/`-` integer literals (e.g., `s^-1`, `m * s**-2`). `formatUnitExpression()` serializes unit ASTs canonically with minimal parenthesization for `DimDeclaration.unit`.
- **Delimited & Suite Blocks (`parseBlock()`, `parseDelimitedBlock()`, `expectBlockTerminator()`)**: Both `when (...) [...]` and `halt { ... }` share `parseDelimitedBlock()`, which permits single-line semicolon-separated or multi-line indented statements inside delimiters and invokes `expectBlockTerminator()` to require a trailing `;`, `NEWLINE`, `DEDENT`, `]`, `}`, or `EOF`.
- **First-Class `range(...)` and F-Strings (`parseRangeCall()`, `parseFStringLiteral()`)**: `range(args...)` (1–3 comma-separated expressions) and `f"..."` (`FStringLiteral`) are parsed in `parseAtom()`, making them usable across variable declarations, binary expressions, and `print(...)` arguments (`PrintStatement.arguments`). `parseFStringLiteral()` splits raw template bodies into `Literal` and `{identifier}` `Identifier` nodes in `parts`, rejecting unterminated `{`, stray `}`, or non-identifier placeholders.

### Precedence Climbing Expression Ladder

Operator precedence and associativity (Sebesta, Ch. 3 & Ch. 7; Aho et al., Ch. 4) are encoded by nesting nonterminal methods via `parseLeftBinary()` (left-associative) and right-recursive unary/power rules:

| Precedence (Lowest $\to$ Highest) | Method | Operators | Associativity |
| :-: | :--- | :--- | :--- |
| 1 | `parseOr()` | `or` | Left |
| 2 | `parseAnd()` | `and` | Left |
| 3 | `parseNot()` | `not`, `!` | Right (prefix) |
| 4 | `parseComparison()` | `==`, `!=`, `<`, `>`, `<=`, `>=` | Left |
| 5 | `parseAdditive()` | `+`, `-` | Left |
| 6 | `parseMultiplicative()` | `*`, `/`, `//`, `%` | Left |
| 7 | `parseUnary()` | unary `+`, `-`, prefix `++`, `--` | Right (prefix) |
| 8 | `parsePower()` | `**` | Right (`parseUnary()` RHS) |
| 9 | `parsePostfix()` | postfix `++`, `--` | Left |
| 10 | `parseAtom()` | literals, `f"..."`, quantities `[u]`, `input()`, calls, `(exp)`, member `.` | Primary |

### Panic-Mode Error Recovery and Cascading Error Suppression

Following Aho et al. (Ch. 4, §4.1.4), `SyntaxAnalyzer` uses **panic-mode error recovery** backed by an internal `ParseSyncError` sentinel:

- When `expect()`, `fail()`, or `checkLexicalError()` detects a lexical `ERROR` or unexpected token, it appends `{ line, col, message }` to `this.errors` and throws `ParseSyncError`.
- Enclosing `parse()`, `parseBlock()`, and `parseDelimitedBlock()` loops catch `ParseSyncError` and invoke `synchronize(stopOnBracket)`, advancing until the next statement boundary (`NEWLINE`, `;`, `DEDENT`, or closing `]`/`}` in delimited blocks).
- **Missing-Colon Suite Recovery (`expectColonAndParseBlock()`)**: On block headers (`if`, `elif`, `else`, `when`, `for`, `while`), if `:` is absent immediately before `NEWLINE ... INDENT`, `expectColonAndParseBlock()` records the single missing-colon diagnostic and continues into `parseBlock()` instead of throwing immediately. This consumes the matching `INDENT ... DEDENT` suite cleanly, preventing orphaned `Unexpected token 'INDENT'` and `Unexpected dedent.` cascade errors.

---

## 4. Phase 3: Semantic Analysis (`semantic/`)

### Theoretical Motivation Beyond Context-Free Grammars

Context-free BNF grammars capture hierarchical phrase structure, but static constraints such as variable declaration before use, lexical block visibility, type compatibility, dimensional unit consistency, and acyclic reactive dependencies are context-sensitive properties that cannot be expressed in a context-free grammar (Sebesta, Ch. 3, §3.5; Aho et al., Ch. 5; Scott, Ch. 4).

ScaleMAXXING implements these rules as a syntax-directed attribute pass (analogous to L-attributed evaluation with synthesized expression attributes `{ type, unit, constValue, hasError }` and inherited environment/context attributes in `SemanticContext`), organized into four subsystems inside `semantic/`.

### 4.1 Lexical Scope and Symbol Table (`semantic/symbolTable.js`)

In accordance with Sebesta (Ch. 5, §5.5) and Scott (Ch. 3, §3.3), `SemanticContext` implements **nested lexical (static) scoping** using a stack of maps (`this.scopes = [new Map()]`):

- **Scope Transitions**: `visitBlock()` in [`semantic/statementChecker.js`](../semantic/statementChecker.js) and the loop-header scope in `visitForStatement()` call `enterScope()` on entry and `exitScope()` on exit, isolating variables declared inside `if`/`elif`/`else`, `when`, `for`/`else`, `while`/`else`, and `halt` blocks from outer scopes while preserving global scope (`scopes.length > 1` guard in `exitScope()`).
- **Lookup and Shadowing**: `lookup(name)` searches `scopes` from innermost to outermost, enabling inner blocks to shadow outer names without mutating outer bindings, while `declare()` inspects only `currentScope()` so duplicate declarations in the same block fail with line-numbered diagnostics.
- **Mutability and Weight Target Guards**:
  - `requireTarget()` checks identifier existence and prevents bare `unit` definitions (`kind === 'unit'`) from being evaluated or assigned as runtime values.
  - `requireMutableTarget()` rejects mutations (`=`, `+=`, `++`, `--`, etc.) targeting `unit` definitions or one-way `flow` variables (`sym.kind === 'flow' || sym.isFlowTarget`).
  - `checkWeightTarget()` provides a single shared validation point for `visitWeightDeclaration`, `visitWeightAssignment`, and `evaluateMember` (`.weight` reads), restricting weights to `dim`, `bind`, `flow` (and `weight` on reads) while rejecting `pure` scalars and `unit` definitions across outer scopes via `lookup()`.

### 4.2 Type Checking and Expression/Statement Synthesis (`semantic/expressionChecker.js`, `semantic/statementChecker.js`)

Following Sebesta (Ch. 6) and Aho et al. (Ch. 6, §6.5), `evaluateExpression()` synthesizes `{ type, unit, constValue, hasError }` bottom-up:

- **Error Suppression (`hasError` sentinel)**: `makeErrorResult()` tags failed sub-expressions so parent binary/unary/call/assignment nodes abort silently instead of emitting redundant cascading type/unit errors.
- **Numeric Promotion and Relational Compatibility**: `promoteNumericType()` widens `int` + `float` to `float` (and division `/` always yields `float`). `areRelationallyCompatible()` enforces:
  - **Ordering (`<`, `>`, `<=`, `>=`)**: both operands must be numeric (`int`/`float`) or both text (`string`/`char`), rejecting cross-type comparisons such as `5 < "3"` or `True >= "a"`.
  - **Equality (`==`, `!=`)**: permits numeric widening (`5 == 5.0`), `None` (`isNone`), or identical types, while rejecting incompatible pairs like `False == "False"`.
- **Unified Binary & Compound Assignment Checking**: `evaluateBinaryOp()` checks `+` string concatenation vs. numeric arithmetic, unary `+`/`-` numeric requirements (`-"abc"` is rejected), and exponent rules. `visitAssignmentStatement()` strips the trailing `=` from compound operators (`+=`, `-=`, `*=`, `/=`, `//=`, `%=`, `**=`) and delegates directly to `evaluateBinaryOp()` before checking target unit invariance—uniformly catching type mismatches (`s -= 2`, `b += 1`) and unit-changing operations (`dim **= 2`).
- **Update Expressions (`++` / `--`)**: `UpdateExpression` permits only mutable dimensionless numeric scalar identifiers, rejecting `flow` targets, `dim` variables (`d++` implies adding dimensionless `1` to `[m]`), non-numeric types (`s++`), and `MemberExpression` targets (`d.weight++`).
- **`for` Loop Iterables and First-Class `range(...)`**: `evaluateCall()` validates `range(...)` with 1–3 numeric dimensionless arguments and synthesizes type `'range'`. `visitForStatement()` accepts `'range'` (binding the loop variable as `'int'`), dimensionless `'string'` (binding as `'char'`), or `'unknown'` (to suppress cascades), rejecting non-iterables such as `float`, `bool`, `None`, or dimensional quantities.
- **F-Strings, Multi-Arg `print`, `.weight`, and Member Guard**:
  - `FStringLiteral` evaluates every non-literal interpolation in `node.parts` and synthesizes type `'string'`.
  - `visitPrintStatement()` iterates `node.arguments` (with fallback to legacy `node.argument`).
  - `evaluateMember()` resolves `.weight` reads via `checkWeightTarget(..., 'read')` to `{ type: 'float', unit: emptyUnit() }` and flags any unknown property (`.x`), while `visitAssignmentStatement()` catches non-string `MemberExpression` LHS targets cleanly without querying `ctx.lookup()` with an AST object.
  - `checkWeightValue()` verifies that `.weight` / `weight` RHS expressions are dimensionless numbers and within $[0, 1]$ when `constValue` is statically known (e.g., rejecting `-0.1` and `1.01`).

### 4.3 Dimensional Analysis Engine (`semantic/unitEngine.js`)

Physical units implement a compile-time **Abelian group over base unit exponents** (Kennedy, 1994), represented as sparse maps `{ [unitName]: integerExponent }`. Dimensionless values (`pure`, scalars, cancellation results) correspond to the identity element `{}` (`emptyUnit()` / `isDimensionless()`):

- **Algebraic Laws (`combineUnits`, `multiplyUnits`, `divideUnits`, `powerUnit`)**:
  - $U_1 \times U_2$: adds exponents per base unit (`combineUnits(a, b, +1)`), deleting keys that sum to $0$ (so `[s] * [s^-1]` or `[m] / [m]` automatically reduce to dimensionless `{}`).
  - $U_1 / U_2$: subtracts exponents (`combineUnits(a, b, -1)`).
  - $U^k$: multiplies exponents by integer constant $k$ (`powerUnit()`), requiring a constant integer exponent whenever the base is dimensional.
  - $+$, $-$, $\%$, relational comparisons, and assignments require structural equivalence (`unitsEqual()`).
- **Canonical Resolution & Serialization (`evaluateUnitAst()`, `parseUnitString()`, `formatUnit()`)**:
  - `visitUnitDeclaration()` rejects self-referential definitions (`collectUnitIdentifiers()`) before storing custom units in `ctx.unitRegistry`. Custom unit names (e.g., `Velocity`) are expanded recursively into canonical base maps on use (`resolveUnitAtom()`), so `[Velocity]` and `[m/s]` verify as equal (`unitsEqual()`).
  - `parseUnitString()` re-parses serialized `DimDeclaration.unit` strings—including signed exponents like `s^-1` and `m*s^-2`—into canonical maps, and `formatUnit()` produces deterministic sorted strings (`kg*m/s^2`, `1/s`) for symbol table output.
- **Explicit vs. Negative Quantities (`visitDimDeclaration()`, `isDimensionlessNumericLiteral()`)**:
  - Dimensionless numeric literals and `input()` expressions (including signed unary forms like `-10`) adopt explicit `[unit]` annotations (`dim v: [m/s] = 5`), whereas non-literal dimensionless expressions (`dim bad: [m] = k + 1`) are rejected as unit mismatches. Explicit unit annotations on expressions like `dim x = -10 [m]` unwrap cleanly through `UnaryExpression` so unit `[m]` is preserved.

### 4.4 Static Dependency Graph and Cycle Detection (`semantic/symbolTable.js`, `semantic/expressionChecker.js`)

Reactive constraints (`bind <target> <=> <expr>` and `flow <target> => <expr>`) are validated statically in `visitLinkStatement()` using a directed dependency graph (`SemanticContext.linkDeps`, typed as `Map<SymbolEntry, Set<SymbolEntry>>`):

- **Symbol-Identity Scoping**: `collectReferencedIdentifiers()` walks the RHS AST (including `BinaryExpression`, `MemberExpression`, `FStringLiteral`, and `CallExpression`) to gather live dependencies, resolving each through `ctx.lookup()` to its exact `SymbolEntry` object. Using symbol identity rather than bare variable names ensures that a shadowed inner declaration (`if True: pure b = 10; flow b => a`) never collides with an outer reactive variable of the same name.
- **`snap()` Cycle Breaking**: When `collectReferencedIdentifiers()` encounters `snap(...)`, it stops recursion on that call subtree because `snap()` produces an instantaneous dimensionless snapshot rather than a live reactive dependency (`flow a => snap(a) + 1` is acyclic and valid).
- **DFS Cycle Detection (`detectLinkCycle()`)**: Before registering edges via `registerLinkDeps()`, `detectLinkCycle(targetSym, depSymbols)` runs a depth-first search from each dependency symbol toward `targetSym` across `this.linkDeps` using a `visited` set for $O(V + E)$ traversal. This catches direct self-references (`bind a <=> (b + a) * 2`), 2-node loops (`bind a <=> b; bind b <=> a`), and $N$-node transitive cycles (`flow a => b; flow b => c; flow c => a`) while accepting acyclic diamond DAGs without false positives.

---

## 5. Error Handling Across Phases

Every diagnostic across Phases 2 and 3 conforms to the unified `{ line, col, message }` shape in [`docs/COMPILER_CONTRACT.md`](./COMPILER_CONTRACT.md) and preserves strict top-to-bottom source ordering:

1. **Phase 1 (`analyze`)**: Never aborts on invalid input; preserves all valid tokens alongside `Tokens.ERROR` markers at exact `{ line, col }` coordinates so lexical structure remains inspectable in UI tables.
2. **Phase 2 (`parse`)**: Consumes lexical tokens sequentially. Any encountered `Tokens.ERROR` is translated via `describeLexicalError()` into `syntax.errors` at its original line/column and triggers `synchronize()` recovery. Recovered errors therefore appear strictly in top-to-bottom scan order (`errors[0]` is always the earliest remaining lexical or syntax defect), and `ast` is withheld (`null`) if `errors.length > 0`.
3. **Phase 3 (`analyzeSemantics`)**: Runs only on a valid `Program` AST (`syntax.valid === true`). `SemanticAnalyzer.analyze()` visits statements in program order, using `hasError` propagation (`makeErrorResult()`) to suppress cascading secondary diagnostics within a broken expression while continuing across subsequent statements to report all independent semantic errors in source order.

---

## 6. References

- Aho, A. V., Lam, M. S., Sethi, R., & Ullman, J. D. (2006). *Compilers: Principles, techniques, and tools* (2nd ed.). Addison-Wesley.
- Kennedy, A. (1994). Dimension types. In D. Sannella (Ed.), *Programming Languages and Systems — ESOP '94* (Lecture Notes in Computer Science, Vol. 788, pp. 348–362). Springer. https://doi.org/10.1007/3-540-57880-3_23
- Landin, P. J. (1966). The next 700 programming languages. *Communications of the ACM*, *9*(3), 157–166. https://doi.org/10.1145/365230.365257
- Scott, M. L. (2015). *Programming language pragmatics* (4th ed.). Morgan Kaufmann.
- Sebesta, R. W. (2016). *Concepts of programming languages* (11th ed.). Pearson.