# ScaleMAXXING

ScaleMAXXING is a unit-aware programming language built by PPL Group 4 :) Physical units like meters, seconds, and kilograms are tracked by the language, and variables can be linked with one-way flows (`=>`) or two-way constraints (`<=>`) so dependent values stay in sync.

Right now the repo has the Phase 1 Lexical Analyzer (Sebesta Chapter 4, Method 2 programmed DFA), the Phase 2 Syntax Analyzer (`parser/`), and a Vite + React web interface for testing code and inspecting tokens.

## Folder Structure

```text
scalemaxxing/
├── lexer/          # Lexer implementation (analyzer.js, tokens.js)
├── parser/         # Syntax analyzer & AST (parser.js, ast.js, parser.test.mjs)
├── frontend/       # Vite + React UI
├── tests/          # Sample ScaleMAXXING (.xx) test files
├── docs/           # Compiler output contract & team workflow guide
├── .github/        # PR Code Owners
└── README.md
```

## Docs

- [Contributing Guide](docs/CONTRIBUTING.md) - local setup, `main`/`dev` branch rules, and PR workflow
- [Compiler Output Contract](docs/COMPILER_CONTRACT.md) - JSON format for `analyze()`, `parse()`, and `analyzeSemantics()`

## What the Lexer Handles

- Keywords (`dim`, `unit`, `pure`, `weight`, `bind`, `flow`, `when`, `snap`, `halt`, `emit`, plus Python-style control flow like `if`, `elif`, `else`, `for`, `while`, `print`, `input`, `and`, `or`, `not`)
- Noise word reduction (`dimension` -> `dim`, `snapshot` -> `snap`, `binding` -> `bind`, `whenever` -> `when`)
- Specific operator tokens for arithmetic (`+`, `-`, `*`, `/`, `%`, `**`, `//`, `^`), unary (`++`, `--`), assignments (`=`, `+=`, `-=`, `*=`, `/=`, `%=`, `**=`, `//=`), relational (`==`, `!=`, `<`, `>`, `<=`, `>=`), and reactive links (`<=>`, `=>`)
- Integers, floats (including `.5` and scientific notation like `1.5e-6`), single-char literals (`'a'`), strings (`"..."`, `"""..."""`), and Python-style `NEWLINE` / `INDENT` / `DEDENT`
- Comments (`#`, `#* ... *#`, `[# ... #]`) skipped during scanning

## Running the Frontend

```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173`, paste ScaleMAXXING code or upload one of the `.xx` files in `tests/`, and click **Analyze** (or press `Ctrl+Enter`) :>
