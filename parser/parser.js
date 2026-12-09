import { Tokens } from '../lexer/tokens.js';
import * as AST from './ast.js';

const ASSIGN_OPERATORS = new Set([
  Tokens.ASSIGNMENT_OPERATOR,
  Tokens.ADD_ASSIGN_OPERATOR,
  Tokens.SUB_ASSIGN_OPERATOR,
  Tokens.MULT_ASSIGN_OPERATOR,
  Tokens.DIV_ASSIGN_OPERATOR,
  Tokens.MOD_ASSIGN_OPERATOR,
  Tokens.EXP_ASSIGN_OPERATOR,
  Tokens.FLOOR_DIV_ASSIGN_OPERATOR,
]);

const COMPARISON_OPERATORS = new Set([
  Tokens.EQUAL_OPERATOR,
  Tokens.NOT_EQUAL_OPERATOR,
  Tokens.LESS_THAN_OPERATOR,
  Tokens.GREATER_THAN_OPERATOR,
  Tokens.LESS_THAN_OR_EQUAL_OPERATOR,
  Tokens.GREATER_THAN_OR_EQUAL_OPERATOR,
]);

const MULTIPLICATIVE_OPERATORS = new Set([
  Tokens.MULTIPLICATION_OPERATOR,
  Tokens.DIVISION_OPERATOR,
  Tokens.FLOOR_DIV_OPERATOR,
  Tokens.MODULO_OPERATOR,
]);

// internal signal lang para sa panic-mode error recovery
class ParseSyncError extends Error {
  constructor() {
    super('ParseSyncError');
  }
}

// gawing readable error message yung raw lexical ERROR token galing lexer
function describeLexicalError(tok) {
  const val = String(tok.value ?? '');
  if (/^[ \t]+$/.test(val)) return 'Invalid indentation level.';
  if (val === '#*' || val === '[#') return `Unterminated block comment starting with '${val}'.`;
  if (val.startsWith('"') || val.startsWith("'")) return `Unterminated or invalid literal ${val}.`;
  if (/^[0-9.]/.test(val)) return `Invalid numeric literal '${val}'.`;
  return `Unexpected lexical token '${val}'.`;
}

// tanggalin yung outer quotes sa regular o triple-quoted string literal
function stripQuotes(raw) {
  if (raw.startsWith('"""') && raw.endsWith('"""') && raw.length >= 6) {
    return raw.slice(3, -3);
  }
  return raw.length >= 2 ? raw.slice(1, -1) : raw;
}

// i-format yung unit ast pabalik sa string na may tamang parentheses (e.g. kg/(m*s^2))
function formatUnitExpression(node, parentOp = null, isRight = false) {
  if (!node) return '';
  if (node.type === 'Identifier') return node.name;
  if (node.type === 'Literal') return String(node.value);
  if (node.type !== 'BinaryExpression') return '';

  const op = node.operator;
  const prec = (o) => (o === '^' || o === '**' ? 2 : 1);
  const expr = `${formatUnitExpression(node.left, op, false)}${op}${formatUnitExpression(node.right, op, true)}`;

  // lagyan ng parens pag mas mababa precedence o nasa kanan ng non-associative op
  if (parentOp) {
    const needParens =
      prec(op) < prec(parentOp) ||
      (isRight &&
        prec(op) === prec(parentOp) &&
        (parentOp === '/' || parentOp === '^' || parentOp === '**'));
    if (needParens) return `(${expr})`;
  }
  return expr;
}

// unwrap unary +/- sa paligid ng quantity para di mawala yung unit ng dim x = -10 [m]
function extractSignedQuantity(node) {
  if (!node) return null;
  if (node.type === 'Quantity') {
    return { valueNode: node.value, unitNode: node.unit };
  }
  if (node.type === 'UnaryExpression' && (node.operator === '+' || node.operator === '-')) {
    const inner = extractSignedQuantity(node.argument);
    if (inner) {
      return {
        valueNode: AST.unaryExpression(node.operator, inner.valueNode, node.prefix, node.line, node.col),
        unitNode: inner.unitNode,
      };
    }
  }
  return null;
}

// recursive-descent parser na bumubuo ng ast at nagre-recover sa syntax errors
export class SyntaxAnalyzer {
  constructor(lexemes) {
    this.tokens = Array.isArray(lexemes) ? lexemes : [];
    this.pos = 0;
    this.errors = [];
  }

  // basic token cursor helpers (ENDMARKER ang tunay na dulo ng token stream)
  isAtEnd() {
    return this.pos >= this.tokens.length || this.tokens[this.pos].token === Tokens.ENDMARKER;
  }

  peek(offset = 0) {
    const idx = this.pos + offset;
    return idx >= 0 && idx < this.tokens.length ? this.tokens[idx] : null;
  }

  advance() {
    return this.isAtEnd() ? null : this.tokens[this.pos++];
  }

  check(tokenType, value = null) {
    const tok = this.peek();
    return Boolean(tok && tok.token === tokenType && (value === null || tok.value === value));
  }

  match(tokenType, value = null) {
    return this.check(tokenType, value) ? this.advance() : null;
  }

  // kunin yung posisyon ng current token o end-of-file pag ubos na tokens
  eofPosition() {
    const last = this.tokens[this.tokens.length - 1];
    if (!last) return { line: 1, col: 1 };
    if (
      last.token === Tokens.ENDMARKER ||
      last.token === Tokens.NEWLINE ||
      last.token === Tokens.INDENT ||
      last.token === Tokens.DEDENT
    ) {
      return { line: last.line, col: last.col };
    }
    return { line: last.line, col: last.col + String(last.value ?? '').length };
  }

  currentPosition() {
    const tok = this.peek();
    return tok ? { line: tok.line, col: tok.col } : this.eofPosition();
  }

  recordError(line, col, message) {
    this.errors.push({ line, col, message });
  }

  // mag-record ng syntax error sa current token at mag-trigger ng recovery
  fail(message) {
    const pos = this.currentPosition();
    this.recordError(pos.line, pos.col, message);
    throw new ParseSyncError();
  }

  // i-convert agad sa syntax error kapag lexical ERROR token yung kasunod
  checkLexicalError() {
    const tok = this.peek();
    if (tok && tok.token === Tokens.ERROR) {
      this.recordError(tok.line, tok.col, describeLexicalError(tok));
      this.advance();
      throw new ParseSyncError();
    }
  }

  // siguraduhin na tugma yung kasunod na token, kung hindi ay mag-error
  expect(tokenType, value, message) {
    this.checkLexicalError();
    if (this.check(tokenType, value)) return this.advance();
    this.fail(message);
  }

  skipNewlines() {
    while (this.check(Tokens.NEWLINE)) {
      this.advance();
    }
  }

  // skip tokens hanggang next statement boundary pag may syntax error
  synchronize(stopOnBracket = false) {
    while (!this.isAtEnd()) {
      const tok = this.peek();
      if (tok.token === Tokens.ERROR) {
        this.recordError(tok.line, tok.col, describeLexicalError(tok));
        this.advance();
        continue;
      }
      if (tok.token === Tokens.NEWLINE || (tok.token === Tokens.DELIMITER && tok.value === ';')) {
        this.advance();
        return;
      }
      if (tok.token === Tokens.DEDENT) return;
      if (stopOnBracket && tok.token === Tokens.DELIMITER && (tok.value === ']' || tok.value === '}')) {
        return;
      }
      this.advance();
    }
  }

  // main entry point na nagpa-parse ng buong program hanggang eof
  parse() {
    const body = [];
    this.skipNewlines();

    while (!this.isAtEnd()) {
      if (this.check(Tokens.ERROR)) {
        const errTok = this.advance();
        this.recordError(errTok.line, errTok.col, describeLexicalError(errTok));
        this.skipNewlines();
        continue;
      }

      if (this.check(Tokens.DEDENT)) {
        const tok = this.advance();
        this.recordError(tok.line, tok.col, 'Unexpected dedent.');
        this.skipNewlines();
        continue;
      }

      // i-parse yung statement at mag-recover pag may syntax error para makuha lahat ng errors
      try {
        body.push(...this.parseStatement());
      } catch (err) {
        if (!(err instanceof ParseSyncError)) throw err;
        this.synchronize();
      }
      this.skipNewlines();
    }

    // i-consume yung trailing ENDMARKER pagkatapos ng lahat ng statements
    if (this.check(Tokens.ENDMARKER)) {
      this.pos++;
    }

    if (this.errors.length > 0) {
      return { valid: false, ast: null, errors: this.errors };
    }
    return { valid: true, ast: AST.program(body), errors: [] };
  }

  // piliin kung compound statement (if/when/for/while/halt) o simple statement
  parseStatement(stopDelimiters = null) {
    this.checkLexicalError();
    const tok = this.peek();
    if (!tok) return [];

    if (tok.token === Tokens.KEYWORD) {
      switch (tok.value) {
        case 'if':
          return [this.parseIfStatement()];
        case 'when':
          return [this.parseWhenStatement()];
        case 'for':
          return [this.parseForStatement()];
        case 'while':
          return [this.parseWhileStatement()];
        case 'halt':
          return [this.parseHaltStatement()];
        default:
          break;
      }
    }

    return this.parseSimpleStatement(stopDelimiters);
  }

  // check kung nasa dulo na ng simple statement (eof, newline, dedent, o closing delimiter)
  isAtStatementEnd(stopDelimiters) {
    return (
      this.isAtEnd() ||
      this.check(Tokens.NEWLINE) ||
      this.check(Tokens.DEDENT) ||
      Boolean(stopDelimiters && stopDelimiters.some((d) => this.check(Tokens.DELIMITER, d)))
    );
  }

  // parse ng isa o higit pang semicolon-separated small statements sa isang linya
  parseSimpleStatement(stopDelimiters = null) {
    const stmts = [...this.parseSmallStatement()];

    while (this.match(Tokens.DELIMITER, ';')) {
      if (this.isAtStatementEnd(stopDelimiters)) break;
      stmts.push(...this.parseSmallStatement());
    }

    // kailangan may newline, dedent, eof, o closing delimiter sa dulo ng simple statement
    if (this.check(Tokens.NEWLINE)) {
      this.advance();
    } else if (!this.isAtStatementEnd(stopDelimiters)) {
      this.checkLexicalError();
      const tok = this.peek();
      this.fail(`Unexpected token '${tok ? tok.value : 'EOF'}'; expected newline or ';'.`);
    }

    return stmts;
  }

  // dispatch ng declarations, print, bind/flow, assignments, o standalone expression
  parseSmallStatement() {
    this.checkLexicalError();
    const tok = this.peek();
    if (!tok || tok.token === Tokens.ENDMARKER) this.fail('Unexpected end of input.');

    if (tok.token === Tokens.KEYWORD) {
      switch (tok.value) {
        case 'dim':
          return this.parseDimDeclaration();
        case 'pure':
          return this.parsePureDeclaration();
        case 'weight':
          return [this.parseWeightDeclaration()];
        case 'unit':
          return [this.parseUnitDeclaration()];
        case 'print':
          return [this.parsePrintStatement()];
        case 'bind':
          return [this.parseLinkStatement('bind', Tokens.BIDIRECTIONAL_LINK_OPERATOR, '<=>', AST.bindStatement)];
        case 'flow':
          return [this.parseLinkStatement('flow', Tokens.FLOW_LINK_OPERATOR, '=>', AST.flowStatement)];
        default:
          break;
      }
    }

    // i-parse muna yung lhs expression para sabay ma-handle identifier, .weight, at member assignments
    const expr = this.parseExpression();
    if (
      (expr.type === 'Identifier' || expr.type === 'MemberExpression') &&
      this.peek() &&
      ASSIGN_OPERATORS.has(this.peek().token)
    ) {
      const opTok = this.advance();
      const rhs = this.parseExpression();

      if (expr.type === 'Identifier') {
        return [AST.assignmentStatement(expr.name, opTok.value, rhs, expr.line, expr.col)];
      }
      if (
        expr.object.type === 'Identifier' &&
        expr.property === 'weight' &&
        opTok.token === Tokens.ASSIGNMENT_OPERATOR
      ) {
        return [AST.weightAssignment(expr.object.name, rhs, expr.object.line, expr.object.col)];
      }

      // hanapin yung leftmost object para accurate yung line at col ng member assignment
      let root = expr;
      while (root.type === 'MemberExpression') root = root.object;
      return [AST.assignmentStatement(expr, opTok.value, rhs, root.line, root.col)];
    }

    return [AST.expressionStatement(expr, expr.line, expr.col)];
  }

  // parse ng dim declarations (explicit unit annotation, inferred quantity, o multi-item)
  parseDimDeclaration() {
    const kw = this.advance();
    const items = [];

    do {
      const idTok = this.expect(Tokens.IDENTIFIER, null, "Expected identifier in 'dim' declaration.");
      let unitStr = null;
      let valueNode = null;

      if (this.match(Tokens.DELIMITER, ':')) {
        unitStr = formatUnitExpression(this.parseUnitAnnotation());
        if (this.match(Tokens.ASSIGNMENT_OPERATOR)) {
          valueNode = this.parseExpression();
        }
      } else {
        this.expect(Tokens.ASSIGNMENT_OPERATOR, null, "Expected '=' or ':' after identifier in 'dim' declaration.");
        const expr = this.parseExpression();
        const extracted = extractSignedQuantity(expr);
        if (extracted) {
          valueNode = extracted.valueNode;
          unitStr = formatUnitExpression(extracted.unitNode);
        } else {
          valueNode = expr;
        }
      }

      items.push(AST.dimDeclaration(idTok.value, valueNode, unitStr, idTok.line, idTok.col));
    } while (this.match(Tokens.DELIMITER, ','));

    // pag isa lang yung item, gamitin yung posisyon ng dim keyword para tugma sa contract
    if (items.length === 1) {
      items[0].line = kw.line;
      items[0].col = kw.col;
    }
    return items;
  }

  // parse ng pure scalar declaration (suportado rin ang comma-separated multi-item)
  parsePureDeclaration() {
    const kw = this.advance();
    const items = [];

    do {
      const idTok = this.expect(Tokens.IDENTIFIER, null, "Expected identifier in 'pure' declaration.");
      this.expect(Tokens.ASSIGNMENT_OPERATOR, null, "Expected '=' after identifier in 'pure' declaration.");
      const expr = this.parseExpression();
      items.push(AST.pureDeclaration(idTok.value, expr, idTok.line, idTok.col));
    } while (this.match(Tokens.DELIMITER, ','));

    if (items.length === 1) {
      items[0].line = kw.line;
      items[0].col = kw.col;
    }
    return items;
  }

  // tanggapin yung optional +/- sign sa weight declaration para sa semantic check mahuli yung negative
  parseWeightDeclaration() {
    const kw = this.advance();
    const idTok = this.expect(Tokens.IDENTIFIER, null, "Expected identifier in 'weight' declaration.");
    this.expect(Tokens.ASSIGNMENT_OPERATOR, null, "Expected '=' after identifier in 'weight' declaration.");
    let numNode;
    if (this.check(Tokens.PLUS_OPERATOR) || this.check(Tokens.MINUS_OPERATOR)) {
      const op = this.advance();
      numNode = AST.unaryExpression(op.value, this.parseNumberLiteral(), true, op.line, op.col);
    } else {
      numNode = this.parseNumberLiteral();
    }
    return AST.weightDeclaration(idTok.value, numNode, kw.line, kw.col);
  }

  // parse ng custom unit definition (e.g. unit Velocity = m / s)
  parseUnitDeclaration() {
    const kw = this.advance();
    const idTok = this.expect(Tokens.IDENTIFIER, null, "Expected unit name after 'unit'.");
    this.expect(Tokens.ASSIGNMENT_OPERATOR, null, "Expected '=' after unit name.");
    const expr = this.parseUnitExpression();
    return AST.unitDeclaration(idTok.value, expr, kw.line, kw.col);
  }

  // parse ng bracketed unit annotation tulad ng [kg*m/s^2]
  parseUnitAnnotation() {
    this.expect(Tokens.DELIMITER, '[', "Expected '[' to start unit annotation.");
    const expr = this.parseUnitExpression();
    this.expect(Tokens.DELIMITER, ']', "Expected ']' to close unit annotation.");
    return expr;
  }

  // parse ng unit expression na may * at / (left-to-right)
  parseUnitExpression() {
    return this.parseLeftBinary(
      () => this.parseUnitTerm(),
      () => this.check(Tokens.MULTIPLICATION_OPERATOR) || this.check(Tokens.DIVISION_OPERATOR)
    );
  }

  // parse ng unit atom o parenthesized group plus optional signed exponent (^ o **)
  parseUnitTerm() {
    this.checkLexicalError();
    let base;

    if (this.match(Tokens.DELIMITER, '(')) {
      base = this.parseUnitExpression();
      this.expect(Tokens.DELIMITER, ')', "Expected ')' in unit expression.");
    } else if (this.check(Tokens.IDENTIFIER) || this.check(Tokens.KEYWORD, 'pure')) {
      const tok = this.advance();
      base = AST.identifier(tok.value, tok.line, tok.col);
    } else {
      this.fail('Expected unit identifier or parenthesized unit expression.');
    }

    // optional signed integer exponent tulad ng s^-1 o s**2
    if (this.check(Tokens.POWER_OPERATOR) || this.check(Tokens.EXPONENTIATION_OPERATOR)) {
      const op = this.advance();
      let sign = 1;
      let signTok = null;
      if (this.check(Tokens.PLUS_OPERATOR) || this.check(Tokens.MINUS_OPERATOR)) {
        signTok = this.advance();
        if (signTok.token === Tokens.MINUS_OPERATOR) sign = -1;
      }
      const expTok = this.expect(
        Tokens.INTEGER_LIT,
        null,
        `Expected integer exponent after '${op.value}' in unit expression.`
      );
      const expNode = AST.literal(
        'int',
        sign * Number(expTok.value),
        signTok ? signTok.line : expTok.line,
        signTok ? signTok.col : expTok.col
      );
      return AST.binaryExpression(op.value, base, expNode, op.line, op.col);
    }

    return base;
  }

  // shared helper para sa comma-separated argument lists sa loob ng (...)
  parseArgList() {
    const args = [];
    const stopArgList =
      this.isAtEnd() ||
      this.check(Tokens.DELIMITER, ')') ||
      this.check(Tokens.NEWLINE) ||
      this.check(Tokens.DEDENT) ||
      this.check(Tokens.DELIMITER, ';') ||
      this.check(Tokens.DELIMITER, ']') ||
      this.check(Tokens.DELIMITER, '}');
    if (!stopArgList) {
      do {
        args.push(this.parseExpression());
      } while (this.match(Tokens.DELIMITER, ','));
    }
    return args;
  }

  // parse ng print(...) statement na pwedeng 0 o higit pang arguments
  parsePrintStatement() {
    const kw = this.advance();
    this.expect(Tokens.DELIMITER, '(', "Expected '(' after 'print'.");
    const args = this.parseArgList();
    this.expect(Tokens.DELIMITER, ')', "Expected ')' after 'print' arguments.");
    return AST.printStatement(args, kw.line, kw.col);
  }

  // check kung magsisimula ng f-string (f"..." na magkadikit sa parehong linya)
  isFStringStart() {
    const tok = this.peek();
    if (!tok) return false;
    if (tok.token === Tokens.STRING_LIT && /^[fF]("""|"|')/.test(String(tok.value))) return true;
    if (tok.token === Tokens.IDENTIFIER && (tok.value === 'f' || tok.value === 'F')) {
      const next = this.peek(1);
      return Boolean(
        next && next.token === Tokens.STRING_LIT && next.line === tok.line && next.col === tok.col + 1
      );
    }
    return false;
  }

  // parse ng f-string at hatiin sa text literals at {id} placeholders
  parseFStringLiteral() {
    const startTok = this.advance();
    const strTok = startTok.token === Tokens.STRING_LIT ? startTok : this.advance();
    const prefixOffset = startTok.token === Tokens.STRING_LIT ? 1 : 0;
    const raw = String(strTok.value).slice(prefixOffset);
    const rawCol = strTok.col + prefixOffset;

    const quoteLen = raw.startsWith('"""') && raw.length >= 6 ? 3 : 1;
    const body = raw.slice(quoteLen, raw.length - quoteLen);
    const colOf = (idx) => rawCol + quoteLen + idx;

    const parts = [];
    let text = '';
    let textStart = 0;

    const flush = () => {
      if (text) parts.push(AST.literal('string', text, strTok.line, colOf(textStart)));
      text = '';
    };

    // i-scan yung laman ng f-string para paghiwalayin yung plain text at {identifier}
    let i = 0;
    while (i < body.length) {
      const ch = body[i];

      // hanapin yung closing brace at siguraduhin na single identifier lang yung nasa loob
      if (ch === '{') {
        const close = body.indexOf('}', i + 1);
        if (close === -1) {
          this.recordError(strTok.line, colOf(i), "Unterminated '{' in f-string.");
          throw new ParseSyncError();
        }

        const name = body.slice(i + 1, close);
        if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
          this.recordError(
            strTok.line,
            colOf(i),
            `Invalid f-string placeholder '{${name}}'; expected a single identifier such as {velocity}.`
          );
          throw new ParseSyncError();
        }

        flush();
        parts.push(AST.identifier(name, strTok.line, colOf(i + 1)));
        i = close + 1;
        continue;
      }

      if (ch === '}') {
        this.recordError(strTok.line, colOf(i), "Unexpected '}' in f-string.");
        throw new ParseSyncError();
      }

      if (!text) textStart = i;
      text += ch;
      i++;
    }

    flush();
    return AST.fstringLiteral(parts, startTok.line, startTok.col);
  }

  // shared parser para sa bind (<=>) at flow (=>) reactive link statements
  parseLinkStatement(kind, opToken, opSymbol, builder) {
    const kw = this.advance();
    const idTok = this.expect(Tokens.IDENTIFIER, null, `Expected target identifier after '${kind}'.`);
    const opTok = this.expect(opToken, null, `Expected '${opSymbol}' in '${kind}' statement.`);
    const expr = this.parseExpression();
    return builder(idTok.value, opTok.value, expr, kw.line, kw.col);
  }

  // check ng ':' bago ang block; pag kulang bago ang indent, i-consume pa rin yung suite para walang cascading errors
  expectColonAndParseBlock(message, contextName) {
    this.checkLexicalError();
    if (this.match(Tokens.DELIMITER, ':')) {
      return this.parseBlock(contextName);
    }

    const pos = this.currentPosition();
    this.recordError(pos.line, pos.col, message);

    if (this.check(Tokens.NEWLINE)) {
      let look = 1;
      while (this.peek(look)?.token === Tokens.NEWLINE) look++;
      if (this.peek(look)?.token === Tokens.INDENT) {
        return this.parseBlock(contextName);
      }
    }

    throw new ParseSyncError();
  }

  // parse ng indented suite o single-line simple statement pagkatapos ng ':'
  parseBlock(contextName) {
    this.checkLexicalError();
    if (!this.match(Tokens.NEWLINE)) {
      return this.parseSimpleStatement();
    }

    this.skipNewlines();
    this.expect(Tokens.INDENT, null, `Expected indented block in '${contextName}' statement.`);
    const stmts = [];
    this.skipNewlines();

    while (!this.isAtEnd() && !this.check(Tokens.DEDENT)) {
      if (this.check(Tokens.ERROR)) {
        const errTok = this.advance();
        this.recordError(errTok.line, errTok.col, describeLexicalError(errTok));
        this.skipNewlines();
        continue;
      }
      try {
        stmts.push(...this.parseStatement());
      } catch (err) {
        if (!(err instanceof ParseSyncError)) throw err;
        this.synchronize();
      }
      this.skipNewlines();
    }

    if (stmts.length === 0) {
      const pos = this.currentPosition();
      this.recordError(pos.line, pos.col, `Expected at least one statement in '${contextName}' block.`);
    }

    this.expect(Tokens.DEDENT, null, `Expected dedent to close '${contextName}' block.`);
    return stmts;
  }

  // shared parser para sa delimited blocks: when (...) [...] at halt { ... }
  parseDelimitedBlock(closeDelim, contextName, emptyMessage) {
    const body = [];
    this.skipNewlines();
    const hasIndent = Boolean(this.match(Tokens.INDENT));
    this.skipNewlines();

    while (!this.isAtEnd() && !this.check(Tokens.DELIMITER, closeDelim)) {
      if (this.check(Tokens.DEDENT)) {
        if (hasIndent) {
          this.advance();
          this.skipNewlines();
        }
        break;
      }
      if (this.check(Tokens.ERROR)) {
        const errTok = this.advance();
        this.recordError(errTok.line, errTok.col, describeLexicalError(errTok));
        this.skipNewlines();
        continue;
      }
      const posBefore = this.pos;
      try {
        body.push(...this.parseStatement([closeDelim]));
      } catch (err) {
        if (!(err instanceof ParseSyncError)) throw err;
        this.synchronize(true);
      }
      if (this.pos === posBefore && !this.isAtEnd()) this.advance();
      this.skipNewlines();
    }

    if (body.length === 0) {
      const pos = this.currentPosition();
      this.recordError(pos.line, pos.col, emptyMessage);
    }

    this.expect(Tokens.DELIMITER, closeDelim, `Expected '${closeDelim}' to close '${contextName}' block.`);
    this.expectBlockTerminator(contextName);
    return body;
  }

  // check kung may newline, semicolon, dedent, o closing delimiter pagkatapos ng halt / inline when
  expectBlockTerminator(contextName) {
    if (this.match(Tokens.DELIMITER, ';')) {
      this.match(Tokens.NEWLINE);
      return;
    }
    if (this.match(Tokens.NEWLINE)) return;
    if (
      this.isAtEnd() ||
      this.check(Tokens.DEDENT) ||
      this.check(Tokens.DELIMITER, ']') ||
      this.check(Tokens.DELIMITER, '}')
    ) {
      return;
    }

    this.checkLexicalError();
    const tok = this.peek();
    this.fail(`Unexpected token '${tok.value}' after '${contextName}' block; expected newline or ';'.`);
  }

  // shared parser para sa optional else branch ng if, for, at while
  parseOptionalElse() {
    if (!this.match(Tokens.KEYWORD, 'else')) return null;
    return this.expectColonAndParseBlock("Expected ':' after 'else'.", 'else');
  }

  // parse ng if / elif / else statement
  parseIfStatement() {
    const kw = this.advance();
    const condition = this.parseExpression();
    const consequent = this.expectColonAndParseBlock("Expected ':' after condition in 'if' statement.", 'if');

    const elifBranches = [];
    while (this.check(Tokens.KEYWORD, 'elif')) {
      const elifTok = this.advance();
      const elifCond = this.parseExpression();
      const elifBody = this.expectColonAndParseBlock("Expected ':' after condition in 'elif' clause.", 'elif');
      elifBranches.push({
        condition: elifCond,
        consequent: elifBody,
        line: elifTok.line,
        col: elifTok.col,
      });
    }

    const alternate = this.parseOptionalElse();
    return AST.ifStatement(condition, consequent, elifBranches, alternate, kw.line, kw.col);
  }

  // parse ng when / whenever statement (parehong colon block at inline [...] block)
  parseWhenStatement() {
    const kw = this.advance();
    this.expect(Tokens.DELIMITER, '(', "Expected '(' after 'when'.");
    const condition = this.parseExpression();
    this.expect(Tokens.DELIMITER, ')', "Expected ')' after condition in 'when' statement.");

    const body = this.match(Tokens.DELIMITER, '[')
      ? this.parseDelimitedBlock(']', 'when', "Expected at least one statement inside 'when' '[...]' block.")
      : this.expectColonAndParseBlock("Expected ':' after condition in 'when' statement.", 'when');

    return AST.whenStatement(condition, body, kw.line, kw.col);
  }

  // parse ng range(...) call na tumatanggap ng 1 hanggang 3 arguments
  parseRangeCall() {
    const rangeTok = this.advance();
    this.expect(Tokens.DELIMITER, '(', "Expected '(' after 'range'.");
    const args = this.parseArgList();
    this.expect(Tokens.DELIMITER, ')', "Expected ')' after 'range' arguments.");

    if (args.length < 1 || args.length > 3) {
      this.fail("'range(...)' expects between 1 and 3 arguments.");
    }

    return AST.callExpression(
      AST.identifier('range', rangeTok.line, rangeTok.col),
      args,
      rangeTok.line,
      rangeTok.col
    );
  }

  // parse ng for ... in ... loop na may optional else block
  parseForStatement() {
    const kw = this.advance();
    const varTok = this.expect(Tokens.IDENTIFIER, null, "Expected loop variable after 'for'.");
    this.expect(Tokens.KEYWORD, 'in', "Expected 'in' after loop variable in 'for' statement.");

    let iterable;
    this.checkLexicalError();

    // tanggapin yung range(), string literal, o identifier bilang iterable sa for header
    if (this.check(Tokens.KEYWORD, 'range')) {
      iterable = this.parseRangeCall();
    } else if (this.check(Tokens.STRING_LIT)) {
      const strTok = this.advance();
      iterable = AST.literal('string', stripQuotes(strTok.value), strTok.line, strTok.col);
    } else if (this.check(Tokens.IDENTIFIER)) {
      const idTok = this.advance();
      iterable = AST.identifier(idTok.value, idTok.line, idTok.col);
    } else {
      this.fail("Expected 'range(...)', string literal, or identifier after 'in'.");
    }

    const body = this.expectColonAndParseBlock("Expected ':' after 'for' header.", 'for');
    const alternate = this.parseOptionalElse();
    return AST.forStatement(varTok.value, iterable, body, alternate, kw.line, kw.col);
  }

  // parse ng while loop na may optional else block
  parseWhileStatement() {
    const kw = this.advance();
    const condition = this.parseExpression();
    const body = this.expectColonAndParseBlock("Expected ':' after condition in 'while' statement.", 'while');
    const alternate = this.parseOptionalElse();
    return AST.whileStatement(condition, body, alternate, kw.line, kw.col);
  }

  // parse ng halt { ... } block
  parseHaltStatement() {
    const kw = this.advance();
    this.expect(Tokens.DELIMITER, '{', "Expected '{' after 'halt'.");
    const body = this.parseDelimitedBlock('}', 'halt', "Expected at least one statement inside 'halt' block.");
    return AST.haltStatement(body, kw.line, kw.col);
  }

  // shared helper para sa mga left-associative binary expression levels
  parseLeftBinary(parseOperand, matchOp) {
    let left = parseOperand();
    while (matchOp()) {
      const op = this.advance();
      const right = parseOperand();
      left = AST.binaryExpression(op.value, left, right, op.line, op.col);
    }
    return left;
  }

  // expression precedence ladder: or -> and -> not -> comparison -> additive -> multiplicative -> unary -> power -> postfix -> atom
  parseExpression() {
    return this.parseOr();
  }

  parseOr() {
    return this.parseLeftBinary(() => this.parseAnd(), () => this.check(Tokens.KEYWORD, 'or'));
  }

  parseAnd() {
    return this.parseLeftBinary(() => this.parseNot(), () => this.check(Tokens.KEYWORD, 'and'));
  }

  parseNot() {
    this.checkLexicalError();
    if (this.check(Tokens.KEYWORD, 'not') || this.check(Tokens.NOT_OPERATOR)) {
      const op = this.advance();
      return AST.unaryExpression(op.value, this.parseNot(), true, op.line, op.col);
    }
    return this.parseComparison();
  }

  parseComparison() {
    return this.parseLeftBinary(
      () => this.parseAdditive(),
      () => Boolean(this.peek() && COMPARISON_OPERATORS.has(this.peek().token))
    );
  }

  parseAdditive() {
    return this.parseLeftBinary(
      () => this.parseMultiplicative(),
      () => this.check(Tokens.PLUS_OPERATOR) || this.check(Tokens.MINUS_OPERATOR)
    );
  }

  parseMultiplicative() {
    return this.parseLeftBinary(
      () => this.parseUnary(),
      () => Boolean(this.peek() && MULTIPLICATIVE_OPERATORS.has(this.peek().token))
    );
  }

  // unary +/- at prefix ++/--
  parseUnary() {
    this.checkLexicalError();

    if (this.check(Tokens.PLUS_OPERATOR) || this.check(Tokens.MINUS_OPERATOR)) {
      const op = this.advance();
      return AST.unaryExpression(op.value, this.parseUnary(), true, op.line, op.col);
    }
    if (this.check(Tokens.INCREMENT_OPERATOR) || this.check(Tokens.DECREMENT_OPERATOR)) {
      const op = this.advance();
      return AST.updateExpression(op.value, this.parseName(), true, op.line, op.col);
    }
    return this.parsePower();
  }

  // right-associative exponentiation (**)
  parsePower() {
    const left = this.parsePostfix();
    if (this.check(Tokens.EXPONENTIATION_OPERATOR)) {
      const op = this.advance();
      return AST.binaryExpression(op.value, left, this.parseUnary(), op.line, op.col);
    }
    return left;
  }

  // postfix ++/-- para sa identifier o member access
  parsePostfix() {
    const node = this.parseAtom();
    if (
      (node.type === 'Identifier' || node.type === 'MemberExpression') &&
      (this.check(Tokens.INCREMENT_OPERATOR) || this.check(Tokens.DECREMENT_OPERATOR))
    ) {
      const op = this.advance();
      return AST.updateExpression(op.value, node, false, op.line, op.col);
    }
    return node;
  }

  // tanggapin yung normal identifier o keyword na weight pagkatapos ng '.'
  expectPropertyName() {
    this.checkLexicalError();
    const tok = this.peek();
    if (
      tok &&
      (tok.token === Tokens.IDENTIFIER || (tok.token === Tokens.KEYWORD && tok.value === 'weight'))
    ) {
      return this.advance();
    }
    this.fail("Expected property identifier after '.'.");
  }

  // parse ng identifier at chained member access (e.g. a.b.weight)
  parseName() {
    const idTok = this.expect(Tokens.IDENTIFIER, null, 'Expected identifier.');
    let node = AST.identifier(idTok.value, idTok.line, idTok.col);
    while (this.match(Tokens.DELIMITER, '.')) {
      const prop = this.expectPropertyName();
      node = AST.memberExpression(node, prop.value, prop.line, prop.col);
    }
    return node;
  }

  // parse ng int o float literal
  parseNumberLiteral() {
    this.checkLexicalError();
    if (this.check(Tokens.INTEGER_LIT)) {
      const tok = this.advance();
      return AST.literal('int', Number(tok.value), tok.line, tok.col);
    }
    if (this.check(Tokens.FLOAT_LIT)) {
      const tok = this.advance();
      return AST.literal('float', Number(tok.value), tok.line, tok.col);
    }
    this.fail('Expected numeric literal.');
  }

  // parse ng input() at cast form tulad ng int(input()) o float(input())
  parseInputExpression() {
    if (this.check(Tokens.KEYWORD, 'input')) {
      const kw = this.advance();
      this.expect(Tokens.DELIMITER, '(', "Expected '(' after 'input'.");
      this.expect(Tokens.DELIMITER, ')', "Expected ')' after 'input('.");
      return AST.inputExpression(null, kw.line, kw.col);
    }

    const castTok = this.advance();
    this.expect(Tokens.DELIMITER, '(', `Expected '(' after '${castTok.value}'.`);
    this.expect(Tokens.KEYWORD, 'input', `Expected 'input()' inside '${castTok.value}(...)'.`);
    this.expect(Tokens.DELIMITER, '(', "Expected '(' after 'input'.");
    this.expect(Tokens.DELIMITER, ')', "Expected ')' after 'input('.");
    this.expect(Tokens.DELIMITER, ')', `Expected ')' to close '${castTok.value}(input())'.`);
    return AST.inputExpression(castTok.value, castTok.line, castTok.col);
  }

  // balutin sa Quantity node kapag may kasunod na [unit] annotation
  maybeWrapQuantity(node) {
    if (!this.check(Tokens.DELIMITER, '[')) return node;
    return AST.quantity(node, this.parseUnitAnnotation(), node.line, node.col);
  }

  // check kung int(input()) o float(input()) yung kasunod
  isInputStart(tok) {
    return (
      (tok.token === Tokens.KEYWORD && tok.value === 'input') ||
      (tok.token === Tokens.IDENTIFIER &&
        (tok.value === 'int' || tok.value === 'float') &&
        this.peek(1)?.token === Tokens.DELIMITER &&
        this.peek(1)?.value === '(' &&
        this.peek(2)?.token === Tokens.KEYWORD &&
        this.peek(2)?.value === 'input')
    );
  }

  // parse ng primary expression (literals, f-strings, quantities, input, calls, parens)
  parseAtom() {
    this.checkLexicalError();
    const tok = this.peek();
    if (
      !tok ||
      tok.token === Tokens.ENDMARKER ||
      tok.token === Tokens.NEWLINE ||
      tok.token === Tokens.DEDENT ||
      (tok.token === Tokens.DELIMITER &&
        (tok.value === ')' || tok.value === ']' || tok.value === '}'))
    ) {
      this.fail('Expected expression.');
    }

    if (this.isFStringStart()) {
      return this.parseFStringLiteral();
    }

    if (tok.token === Tokens.INTEGER_LIT || tok.token === Tokens.FLOAT_LIT) {
      return this.maybeWrapQuantity(this.parseNumberLiteral());
    }

    if (this.isInputStart(tok)) {
      return this.maybeWrapQuantity(this.parseInputExpression());
    }

    if (tok.token === Tokens.STRING_LIT) {
      this.advance();
      return AST.literal('string', stripQuotes(tok.value), tok.line, tok.col);
    }

    if (tok.token === Tokens.CHAR_LIT) {
      this.advance();
      return AST.literal('char', stripQuotes(tok.value), tok.line, tok.col);
    }

    // keyword atoms: True, False, None, range(...), snap(...), emit(...)
    if (tok.token === Tokens.KEYWORD) {
      if (tok.value === 'True' || tok.value === 'False') {
        this.advance();
        return AST.literal('bool', tok.value === 'True', tok.line, tok.col);
      }
      if (tok.value === 'None') {
        this.advance();
        return AST.literal('none', null, tok.line, tok.col);
      }
      if (tok.value === 'range') {
        return this.parseRangeCall();
      }
      if (tok.value === 'snap' || tok.value === 'emit') {
        const kw = this.advance();
        this.expect(Tokens.DELIMITER, '(', `Expected '(' after '${kw.value}'.`);
        const arg = this.parseExpression();
        this.expect(Tokens.DELIMITER, ')', `Expected ')' after '${kw.value}' argument.`);
        return AST.callExpression(AST.identifier(kw.value, kw.line, kw.col), [arg], kw.line, kw.col);
      }
    }

    // identifier, member access, o function call
    if (tok.token === Tokens.IDENTIFIER) {
      const nameNode = this.parseName();
      if (this.match(Tokens.DELIMITER, '(')) {
        const args = this.parseArgList();
        this.expect(Tokens.DELIMITER, ')', "Expected ')' after call arguments.");
        return AST.callExpression(nameNode, args, nameNode.line, nameNode.col);
      }
      return nameNode;
    }

    if (this.match(Tokens.DELIMITER, '(')) {
      const expr = this.parseExpression();
      this.expect(Tokens.DELIMITER, ')', "Expected ')' after expression.");
      return expr;
    }

    this.fail(`Unexpected token '${tok.value}' in expression.`);
  }
}

// public entry point na hinihingi ng compiler pipeline
export function parse(lexemes) {
  return new SyntaxAnalyzer(lexemes).parse();
}

export default parse;
