# Contributing Guide

How we set up the repo, organize branches, and merge PRs for ScaleMAXXING :D

## Table of Contents

- [Prerequisites](#prerequisites)
- [Getting Started & Commands](#getting-started--commands)
- [Project Structure](#project-structure)
- [Workflow](#workflow)
  - [Production and Development Branches](#production-and-development-branches)
  - [Starting Your Own Branch](#starting-your-own-branch)
  - [Pushing Commits](#pushing-commits)
  - [Submitting a Pull Request (PR)](#submitting-a-pull-request-pr)
  - [Approving and Merging a PR](#approving-and-merging-a-pr)

## Prerequisites

Make sure you have these installed before cloning:

- **Git** (latest stable)
- **Node.js LTS** (v20+ or v22+)
- **npm** (comes with Node.js)
- **VS Code** (recommended, or any code editors that support extensions :p but i use this one - joan)

## Getting Started & Commands

Clone the repo, switch to `dev`, and install the frontend packages:

```bash
git clone <repository-url>
cd scalemaxxing
git checkout dev
cd frontend
npm install
```

Run these inside `frontend/`:

| Command | What it does |
| :--- | :--- |
| `npm run dev` | Starts the Vite dev server at `http://localhost:5173` |
| `npm run lint` | Runs `oxlint src` to check for lint issues and unused vars |
| `npm run build` | Builds the production bundle into `frontend/dist/` |
| `npm run preview` | Serves the built bundle locally |

Run `npm run lint` and `npm run build` before opening a PR so we catch broken imports early.

## Project Structure

```text
scalemaxxing/
├── .github/CODEOWNERS           # Auto-assigns PR reviewers by folder
├── docs/
│   ├── COMPILER_CONTRACT.md     # Shared JSON schema for lexer, parser, semantics
│   └── CONTRIBUTING.md          # This guide
├── lexer/                       # Phase 1: Lexical Analyzer (analyzer.js, tokens.js)
├── parser/                      # Phase 2: Syntax Analyzer & AST
├── cst/                         # Standalone Pragmatic Concrete Syntax Tree & CLI helper
├── semantic/                    # Phase 3: Unit & reactive link checker
├── frontend/                    # Vite + React app
│   └── src/mocks/
│       └── mockCompilerData.js  # Mock payloads matching COMPILER_CONTRACT.md
├── tests/                       # Sample .xx programs for testing
└── README.md
```

## Workflow

### Production and Development Branches

| Branch | Purpose | Rules | Maintainers |
| :--- | :--- | :--- | :--- |
| `main` | Production / demo-ready release branch | Direct pushes are blocked. Only updated via reviewed PRs from `dev`. | Project Lead (`@project-lead`) |
| `dev` | Staging / integration branch where all work lands first | All feature/fix PRs target `dev` and need at least 1 approval. | Code Owners (`@owner-lexer`, `@owner-frontend`, `@project-lead`) |

### Starting Your Own Branch

Always branch off `dev`, never off `main`:

```bash
git checkout dev
git pull origin dev
git checkout -b feat/your-task-name
```

Branch naming conventions:

| Prefix | Use for | Example |
| :--- | :--- | :--- |
| `feat/XXX` | New features, compiler phases, or UI additions | `feat/ast-viewer` |
| `fix/XXX` | Bug fixes | `fix/leading-dot-float` |
| `docs/XXX` | Documentation updates | `docs/compiler-contract` |
| `refactor/XXX` | Code cleanup that doesn't change behavior | `refactor/number-automaton` |

### Pushing Commits

- Keep commit messages short and clear (e.g. `Add unit declaration parsing`).
- Try to avoid `"WIP"`, `"test"`, or `"final2"` commits.
- Even when deadlines are tight, squashing or rebasing noisy commits (`git rebase -i origin/dev`) before pushing keeps the history readable and makes PR reviews way faster.

```bash
git push -u origin <your-branch-name>
```

If `dev` moved ahead while you were working:

```bash
git fetch origin
git merge origin/dev
git push origin <your-branch-name>
```

### Submitting a Pull Request (PR)

1. Open a PR on GitHub targeting **`dev`** (not `main`).
2. Add a quick summary of what you changed and confirm `npm run lint` and `npm run build` pass.
3. GitHub will auto-tag the right reviewers from `.github/CODEOWNERS`.
4. Wait for at least **1 approving review** before merging.

### Approving and Merging a PR

When reviewing a teammate's PR:
- Check that the diff matches what the PR says it does.
- If it touches compiler outputs or mocks, verify it still matches [`docs/COMPILER_CONTRACT.md`](./COMPILER_CONTRACT.md).
- Confirm lint and build pass.

> Heads up (>_<!!!!!): **Merging `dev` into `main`:** Only merge `dev` -> `main` after `dev` has been thoroughly reviewed and tested. **Never delete the `dev` branch** after merging it into `main` (only delete temporary feature branches).

> Note (O-O !!!): If you and a partner are both working on the same big module (like the syntax analyzer), create a shared branch for it first (e.g., feat/syntax-analyzer), then make your own separate branches from there for your assigned parts. Merge your finished pieces into the shared branch and pull each other's updates so you can test everything together. Once you have a working version, open a Pull Request from feat/syntax-analyzer to dev for review. 

- joan :3c