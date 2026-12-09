import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { analyze } from '../lexer/analyzer.js';
import { parseCST } from './parser.js';
import { formatCST } from './cst.js';

function printUsage() {
  console.log(`Usage:
  node cst/cli.mjs <file> [options]
  node cst/cli.mjs --code "<source>" [options]

Options:
  -c, --code <source>   Parse an inline ScaleMAXXING code string
  --json                Output full { valid, cst, errors } JSON
  -h, --help            Show this help message

Examples:
  node cst/cli.mjs tests/test_01_declarations_units.xx
  node cst/cli.mjs --json --code "dim d = 10 [m]"`);
}

function parseArgs(argv) {
  let filePath = null;
  let inlineCode = null;
  let json = false;
  let help = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      help = true;
    } else if (arg === '--json') {
      json = true;
    } else if (arg === '-c' || arg === '--code') {
      if (i + 1 >= argv.length) {
        return { error: `Missing source string after '${arg}'.` };
      }
      inlineCode = argv[++i];
    } else if (arg.startsWith('-')) {
      return { error: `Unknown option '${arg}'.` };
    } else if (filePath === null) {
      filePath = arg;
    } else {
      return { error: `Unexpected extra argument '${arg}'.` };
    }
  }

  return { filePath, inlineCode, json, help };
}

function main() {
  const args = parseArgs(process.argv.slice(2));

  if (args.error) {
    console.error(`Error: ${args.error}\n`);
    printUsage();
    process.exit(1);
  }

  if (args.help) {
    printUsage();
    process.exit(0);
  }

  if (args.filePath !== null && args.inlineCode !== null) {
    console.error('Error: Provide either a file path or --code, not both.\n');
    printUsage();
    process.exit(1);
  }

  if (args.filePath === null && args.inlineCode === null) {
    console.error('Error: Provide a ScaleMAXXING file path or --code "<source>".\n');
    printUsage();
    process.exit(1);
  }

  let source;
  if (args.inlineCode !== null) {
    source = args.inlineCode;
  } else {
    const targetPath = resolve(process.cwd(), args.filePath);
    try {
      source = readFileSync(targetPath, 'utf8');
    } catch (err) {
      console.error(`Error: Could not read file '${args.filePath}': ${err.message}`);
      process.exit(1);
    }
  }

  const lexemes = analyze(source);
  const result = parseCST(lexemes);

  if (args.json) {
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  console.log(formatCST(result.cst));
  console.log('');
  if (result.valid) {
    console.log('Status: valid (0 errors)');
  } else {
    console.log(`Status: invalid (${result.errors.length} error(s))`);
    for (const err of result.errors) {
      console.log(`  - [Line ${err.line}, Col ${err.col}] ${err.message}`);
    }
  }
}

main();
