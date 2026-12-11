# ScaleMAXXING Landing Page Content

landing page stuff just copy the section content for the ScaleMAXXING.

---

## 1. Hero & Overview

### Headline
ScaleMAXXING: A Unit-Aware Programming Language by PPL - Group 4

### Subtitle
A Python-inspired and  dimensionally-aware programming language. This website is a three phase process built to inspect lexical, syntactic, and semantic analysis directly in your browser.

### Overview Copy
ScaleMAXXING treats physical dimensions, constraint weights, and reactive dataflow relationships as first class language constructs checked at compile time. The website runs three phases directly in the browser: lexical scanning, syntax analysis producing both an Abstract Syntax Tree and a Concrete Syntax Tree, and semantic verification with dimensional algebra and dependency cycle detection. Every stage has tables, and plain-text exports designed for interaction and and documentation.

### Primary Call-to-Action Labels
- Primary Button: `Open [insert button idk]`
- Secondary Button: `About the Team`

---

## 2. Design & Inspiration

### Section Heading
Why Physical Dimensions Belong in the Language

### Body Copy
In conventional general purpose languages, physical measurements are stored as plain floating-point numbers while their units live only in variable names or comments. Adding meters to seconds, assigning a dimensional quantity to a scalar constant, or introducing circular update dependencies passes compilation and surfaces only as incorrect numerical output.

ScaleMAXXING addresses this at the language design level by pairing familiar Python-style block structure with domain specific syntax defined.

- **Readable Block Syntax and Reactive Constructs**: Indentation scoped control flow (`if`, `elif`, `else`, `for`, `while`) sits alongside ScaleMAXXING-specific block forms—colon-headed or inline bracket reactive guards (`when (condition):` and `when (condition) [...]`) and atomic update blocks (`halt { ... }`). Optional long-form noise words (`dimension`, `binding`, `snapshot`, `whenever`) are normalized directly in the lexer (`NOISE_WORDS` in `lexer/tokens.js`) to their canonical keywords (`dim`, `bind`, `snap`, `when`).
- **First Class Physical Units**: Custom derived units (`unit Velocity = m / s`, `unit Acc = m * s^-2`) and bracketed unit annotations (`dim distance = 100.0 [m]`, `dim t: [s]`, `dim f = 5 [s^-1]`) attach dimensional metadata directly to declarations and expressions. Dimensionless scalars are separated explicitly through `pure` declarations.
- **Constraint Weights and Reactive Links**: ScaleMAXXING models directional propagation with `flow` (`=>`), bidirectional constraints with `bind` (`<=>`), cycle-breaking static reads with `snap()`, output signaling with `emit()`, and normalized constraint priorities through `weight` declarations and `.weight` member access (`weight w = 0.8`, `length.weight = 1 - other.weight`).
- **Compile-Time Verification Over Runtime Guessing**: Embedding units, weights, and links in the grammar allows the front end to reject incompatible unit arithmetic, dimensional contamination of `pure` scalars, out-of-range weights outside `[0, 1]`, non-integer `range()` bounds, and circular reactive dependencies before any execution engine runs.

---

## 3. Website Features

### Section Heading
Inspect Every Stage of the scale

### 4.1 Source Code Editor and File Validation
- **Line-Numbered Code Editor**: A line number gutter, tab-indentation support, and keyboard execution with  `Analyze` button and live status badge.
- **Source File Upload**: Accepts `insert file extension name here` source files directly from disk via `FileReader`.
- **Phase Gating & Top-to-Bottom Diagnostics**: Errors are displayed top-to-bottom with 1-based line and column coordinates and a pointer to guide fixes. Semantic analyzer doesnt show errors if there are lexical or syntax errors.

### 4.2 Phase 1 - Lexical Analyzer 
- **Category Filter Buttons**
- **Inline Lexical Error Messages**
- **Plain Text Output Export**: Formatted the active token stream to fixed width plain text rows.

### 4.3 Phase 2 - Syntax Analyzer: AST and CST 
  - **Abstract Syntax Tree**
  - **Concrete Syntax Tree**
- **Plain Text ASCII Tree Export**: Both AST and CST views support collapsible plain-text tree output so evaluators can paste exact parse trees directly into documentation.

### 4.4 Phase 3 - Semantic Analyzer
- **Symbol Table**: Displays all declared symbols.
- **Dimensional Unit Algebra Engine**: Represents every physical dimension.
- **Static Language & Reactive Safety Checks**:
- **Plain Text Semantic Export**: Provides formatted plain text summary of symbol-table rows (add more if youre planning to add)
---

## 5. Footer / Project Credits Template

### Project Attribution Copy
**ScaleMAXXING** - A unit-aware programming language developed for **Principles of Programming Languages (PPL)**.

### Footer Links & Metadata Placeholders
- Repository / Documentation Links
