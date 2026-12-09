import { Tokens } from '../lexer/tokens.js';
import * as CST from './cst.js';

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

class ParseSyncError extends Error {
  constructor() {
    super('ParseSyncError');
  }
}

function describeLexicalError(tok) {
  const val = String(tok.value ?? '');
  if (/^[ \t]+$/.test(val)) return 'Invalid indentation level.';
  if (val === '#*' || val === '[#') return `Unterminated block comment starting with '${val}'.`;
  if (val.startsWith('"') || val.startsWith("'")) return `Unterminated or invalid literal ${val}.`;
  if (/^[0-9.]/.test(val)) return `Invalid numeric literal '${val}'.`;
  return `Unexpected lexical token '${val}'.`;
}

/**
 * Pragmatic recursive-descent CST parser consuming lexer tokens while preserving
 * every concrete token (including punctuation, layout tokens, and ErrorNodes).
 */
export class CSTParser {
  constructor(lexemes) {
    this.tokens = Array.isArray(lexemes) ? lexemes : [];
    this.pos = 0;
    this.errors = [];
  }

  // ENDMARKER ang tunay na dulo ng token stream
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

  consumeToken() {
    const tok = this.advance();
    return tok ? CST.tokenNode(tok) : null;
  }

  check(tokenType, value = null) {
    const tok = this.peek();
    return Boolean(tok && tok.token === tokenType && (value === null || tok.value === value));
  }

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

  fail(message) {
    const pos = this.currentPosition();
    this.recordError(pos.line, pos.col, message);
    throw new ParseSyncError();
  }

  checkLexicalError() {
    const tok = this.peek();
    if (tok && tok.token === Tokens.ERROR) {
      this.recordError(tok.line, tok.col, describeLexicalError(tok));
      this.advance();
      throw new ParseSyncError();
    }
  }

  consumeExpect(tokenType, value, message) {
    this.checkLexicalError();
    if (this.check(tokenType, value)) return this.consumeToken();
    this.fail(message);
  }

  consumeNewlines(targetChildren) {
    while (this.check(Tokens.NEWLINE)) {
      targetChildren.push(this.consumeToken());
    }
  }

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

  parse() {
    const children = [];
    this.consumeNewlines(children);

    while (!this.isAtEnd()) {
      if (this.check(Tokens.ERROR)) {
        const errTok = this.advance();
        const msg = describeLexicalError(errTok);
        this.recordError(errTok.line, errTok.col, msg);
        children.push(CST.errorNode(msg, [CST.tokenNode(errTok)]));
        this.consumeNewlines(children);
        continue;
      }

      if (this.check(Tokens.DEDENT)) {
        const tok = this.advance();
        const msg = 'Unexpected dedent.';
        this.recordError(tok.line, tok.col, msg);
        children.push(CST.errorNode(msg, [CST.tokenNode(tok)]));
        this.consumeNewlines(children);
        continue;
      }

      const startPos = this.pos;
      const errIdx = this.errors.length;
      try {
        children.push(this.parseStatement());
      } catch (err) {
        if (!(err instanceof ParseSyncError)) throw err;
        this.synchronize();
        const recovered = this.tokens.slice(startPos, this.pos).map(CST.tokenNode);
        const primaryErr = this.errors[errIdx] || {
          ...this.currentPosition(),
          message: 'Syntax error.',
        };
        children.push(CST.errorNode(primaryErr.message, recovered, primaryErr));
      }
      this.consumeNewlines(children);
    }

    // i-attach yung ENDMARKER bilang huling terminal leaf ng Program node
    if (this.check(Tokens.ENDMARKER)) {
      children.push(CST.tokenNode(this.tokens[this.pos++]));
    }

    return {
      valid: this.errors.length === 0,
      cst: CST.ruleNode('Program', children),
      errors: this.errors,
    };
  }

  parseStatement(stopDelimiters = null) {
    this.checkLexicalError();
    const tok = this.peek();
    if (!tok) return null;

    if (tok.token === Tokens.KEYWORD) {
      switch (tok.value) {
        case 'if':
          return this.parseIfStatement();
        case 'when':
          return this.parseWhenStatement();
        case 'for':
          return this.parseForStatement();
        case 'while':
          return this.parseWhileStatement();
        case 'halt':
          return this.parseHaltStatement();
        default:
          break;
      }
    }

    return this.parseSimpleStatement(stopDelimiters);
  }

  isAtStatementEnd(stopDelimiters) {
    return (
      this.isAtEnd() ||
      this.check(Tokens.NEWLINE) ||
      this.check(Tokens.DEDENT) ||
      Boolean(stopDelimiters && stopDelimiters.some((d) => this.check(Tokens.DELIMITER, d)))
    );
  }

  parseSimpleStatement(stopDelimiters = null) {
    const children = [this.parseSmallStatement()];

    while (this.check(Tokens.DELIMITER, ';')) {
      children.push(this.consumeToken());
      if (this.isAtStatementEnd(stopDelimiters)) break;
      children.push(this.parseSmallStatement());
    }

    if (this.check(Tokens.NEWLINE)) {
      children.push(this.consumeToken());
    } else if (!this.isAtStatementEnd(stopDelimiters)) {
      this.checkLexicalError();
      const tok = this.peek();
      this.fail(`Unexpected token '${tok ? tok.value : 'EOF'}'; expected newline or ';'.`);
    }

    return CST.ruleNode('SimpleStatement', children);
  }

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
          return this.parseWeightDeclaration();
        case 'unit':
          return this.parseUnitDeclaration();
        case 'print':
          return this.parsePrintStatement();
        case 'bind':
          return this.parseLinkStatement('bind', Tokens.BIDIRECTIONAL_LINK_OPERATOR, '<=>', 'BindStatement');
        case 'flow':
          return this.parseLinkStatement('flow', Tokens.FLOW_LINK_OPERATOR, '=>', 'FlowStatement');
        default:
          break;
      }
    }

    const expr = this.parseExpression();
    if (
      (expr.type === 'Identifier' || expr.type === 'MemberExpression') &&
      this.peek() &&
      ASSIGN_OPERATORS.has(this.peek().token)
    ) {
      const opTok = this.consumeToken();
      const rhs = this.parseExpression();

      if (
        expr.type === 'MemberExpression' &&
        expr.children[0]?.type === 'Identifier' &&
        expr.children[2]?.value === 'weight' &&
        opTok.token === Tokens.ASSIGNMENT_OPERATOR
      ) {
        return CST.ruleNode('WeightAssignment', [expr, opTok, rhs]);
      }

      return CST.ruleNode('AssignmentStatement', [expr, opTok, rhs]);
    }

    return CST.ruleNode('ExpressionStatement', [expr]);
  }

  parseDimDeclaration() {
    const children = [this.consumeToken()];

    while (true) {
      const declChildren = [
        this.consumeExpect(Tokens.IDENTIFIER, null, "Expected identifier in 'dim' declaration."),
      ];

      if (this.check(Tokens.DELIMITER, ':')) {
        declChildren.push(this.consumeToken());
        declChildren.push(this.parseUnitAnnotation());
        if (this.check(Tokens.ASSIGNMENT_OPERATOR)) {
          declChildren.push(this.consumeToken());
          declChildren.push(this.parseExpression());
        }
      } else {
        declChildren.push(
          this.consumeExpect(
            Tokens.ASSIGNMENT_OPERATOR,
            null,
            "Expected '=' or ':' after identifier in 'dim' declaration."
          )
        );
        declChildren.push(this.parseExpression());
      }

      children.push(CST.ruleNode('DimDeclarator', declChildren));
      if (!this.check(Tokens.DELIMITER, ',')) break;
      children.push(this.consumeToken());
    }

    return CST.ruleNode('DimDeclaration', children);
  }

  parsePureDeclaration() {
    const children = [this.consumeToken()];

    while (true) {
      const declChildren = [
        this.consumeExpect(Tokens.IDENTIFIER, null, "Expected identifier in 'pure' declaration."),
        this.consumeExpect(
          Tokens.ASSIGNMENT_OPERATOR,
          null,
          "Expected '=' after identifier in 'pure' declaration."
        ),
        this.parseExpression(),
      ];
      children.push(CST.ruleNode('PureDeclarator', declChildren));
      if (!this.check(Tokens.DELIMITER, ',')) break;
      children.push(this.consumeToken());
    }

    return CST.ruleNode('PureDeclaration', children);
  }

  parseWeightDeclaration() {
    const children = [
      this.consumeToken(),
      this.consumeExpect(Tokens.IDENTIFIER, null, "Expected identifier in 'weight' declaration."),
      this.consumeExpect(
        Tokens.ASSIGNMENT_OPERATOR,
        null,
        "Expected '=' after identifier in 'weight' declaration."
      ),
    ];

    if (this.check(Tokens.PLUS_OPERATOR) || this.check(Tokens.MINUS_OPERATOR)) {
      const op = this.consumeToken();
      const num = this.parseNumberLiteral();
      children.push(CST.ruleNode('UnaryExpression', [op, num]));
    } else {
      children.push(this.parseNumberLiteral());
    }

    return CST.ruleNode('WeightDeclaration', children);
  }

  parseUnitDeclaration() {
    return CST.ruleNode('UnitDeclaration', [
      this.consumeToken(),
      this.consumeExpect(Tokens.IDENTIFIER, null, "Expected unit name after 'unit'."),
      this.consumeExpect(Tokens.ASSIGNMENT_OPERATOR, null, "Expected '=' after unit name."),
      this.parseUnitExpression(),
    ]);
  }

  parseUnitAnnotation() {
    return CST.ruleNode('UnitAnnotation', [
      this.consumeExpect(Tokens.DELIMITER, '[', "Expected '[' to start unit annotation."),
      this.parseUnitExpression(),
      this.consumeExpect(Tokens.DELIMITER, ']', "Expected ']' to close unit annotation."),
    ]);
  }

  parseUnitExpression() {
    let left = this.parseUnitTerm();
    while (this.check(Tokens.MULTIPLICATION_OPERATOR) || this.check(Tokens.DIVISION_OPERATOR)) {
      const op = this.consumeToken();
      const right = this.parseUnitTerm();
      left = CST.ruleNode('UnitBinaryExpression', [left, op, right]);
    }
    return left;
  }

  parseUnitTerm() {
    this.checkLexicalError();
    let base;

    if (this.check(Tokens.DELIMITER, '(')) {
      base = CST.ruleNode('ParenthesizedUnitExpression', [
        this.consumeToken(),
        this.parseUnitExpression(),
        this.consumeExpect(Tokens.DELIMITER, ')', "Expected ')' in unit expression."),
      ]);
    } else if (this.check(Tokens.IDENTIFIER) || this.check(Tokens.KEYWORD, 'pure')) {
      base = CST.ruleNode('UnitIdentifier', [this.consumeToken()]);
    } else {
      this.fail('Expected unit identifier or parenthesized unit expression.');
    }

    if (this.check(Tokens.POWER_OPERATOR) || this.check(Tokens.EXPONENTIATION_OPERATOR)) {
      const op = this.consumeToken();
      const powerChildren = [base, op];
      if (this.check(Tokens.PLUS_OPERATOR) || this.check(Tokens.MINUS_OPERATOR)) {
        powerChildren.push(this.consumeToken());
      }
      powerChildren.push(
        this.consumeExpect(
          Tokens.INTEGER_LIT,
          null,
          `Expected integer exponent after '${op.value}' in unit expression.`
        )
      );
      return CST.ruleNode('UnitPowerExpression', powerChildren);
    }

    return base;
  }

  parseArgListNode() {
    const stopArgList =
      this.isAtEnd() ||
      this.check(Tokens.DELIMITER, ')') ||
      this.check(Tokens.NEWLINE) ||
      this.check(Tokens.DEDENT) ||
      this.check(Tokens.DELIMITER, ';') ||
      this.check(Tokens.DELIMITER, ']') ||
      this.check(Tokens.DELIMITER, '}');
    if (stopArgList) return null;
    const args = [this.parseExpression()];
    let count = 1;
    while (this.check(Tokens.DELIMITER, ',')) {
      args.push(this.consumeToken());
      args.push(this.parseExpression());
      count++;
    }
    const listNode = CST.ruleNode('ArgumentList', args);
    listNode._argCount = count;
    return listNode;
  }

  parsePrintStatement() {
    const kw = this.consumeToken();
    const open = this.consumeExpect(Tokens.DELIMITER, '(', "Expected '(' after 'print'.");
    const argList = this.parseArgListNode();
    if (argList) delete argList._argCount;
    const close = this.consumeExpect(Tokens.DELIMITER, ')', "Expected ')' after 'print' arguments.");
    return CST.ruleNode('PrintStatement', [kw, open, argList, close]);
  }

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

  parseFStringLiteral() {
    const startTok = this.advance();
    const tokens = [CST.tokenNode(startTok)];
    let strTok = startTok;

    if (startTok.token !== Tokens.STRING_LIT) {
      strTok = this.advance();
      tokens.push(CST.tokenNode(strTok));
    }

    const prefixOffset = startTok.token === Tokens.STRING_LIT ? 1 : 0;
    const raw = String(strTok.value).slice(prefixOffset);
    const rawCol = strTok.col + prefixOffset;

    const quoteLen = raw.startsWith('"""') && raw.length >= 6 ? 3 : 1;
    const body = raw.slice(quoteLen, raw.length - quoteLen);
    const colOf = (idx) => rawCol + quoteLen + idx;

    let i = 0;
    while (i < body.length) {
      const ch = body[i];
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
        i = close + 1;
        continue;
      }
      if (ch === '}') {
        this.recordError(strTok.line, colOf(i), "Unexpected '}' in f-string.");
        throw new ParseSyncError();
      }
      i++;
    }

    return CST.ruleNode('FStringLiteral', tokens);
  }

  parseLinkStatement(kind, opToken, opSymbol, nodeType) {
    return CST.ruleNode(nodeType, [
      this.consumeToken(),
      this.consumeExpect(Tokens.IDENTIFIER, null, `Expected target identifier after '${kind}'.`),
      this.consumeExpect(opToken, null, `Expected '${opSymbol}' in '${kind}' statement.`),
      this.parseExpression(),
    ]);
  }

  expectColonAndParseBlock(parentChildren, message, contextName) {
    this.checkLexicalError();
    if (this.check(Tokens.DELIMITER, ':')) {
      parentChildren.push(this.consumeToken());
      parentChildren.push(this.parseBlock(contextName));
      return;
    }

    const pos = this.currentPosition();
    this.recordError(pos.line, pos.col, message);

    if (this.check(Tokens.NEWLINE)) {
      let look = 1;
      while (this.peek(look)?.token === Tokens.NEWLINE) look++;
      if (this.peek(look)?.token === Tokens.INDENT) {
        parentChildren.push(CST.errorNode(message, [], pos));
        parentChildren.push(this.parseBlock(contextName));
        return;
      }
    }

    throw new ParseSyncError();
  }

  parseBlock(contextName) {
    this.checkLexicalError();
    const children = [];

    if (!this.check(Tokens.NEWLINE)) {
      children.push(this.parseSimpleStatement());
      return CST.ruleNode('Block', children);
    }

    this.consumeNewlines(children);
    children.push(
      this.consumeExpect(Tokens.INDENT, null, `Expected indented block in '${contextName}' statement.`)
    );
    this.consumeNewlines(children);

    let validStmtCount = 0;

    while (!this.isAtEnd() && !this.check(Tokens.DEDENT)) {
      if (this.check(Tokens.ERROR)) {
        const errTok = this.advance();
        const msg = describeLexicalError(errTok);
        this.recordError(errTok.line, errTok.col, msg);
        children.push(CST.errorNode(msg, [CST.tokenNode(errTok)]));
        this.consumeNewlines(children);
        continue;
      }

      const startPos = this.pos;
      const errIdx = this.errors.length;
      try {
        const stmt = this.parseStatement();
        if (stmt) {
          children.push(stmt);
          validStmtCount++;
        }
      } catch (err) {
        if (!(err instanceof ParseSyncError)) throw err;
        this.synchronize();
        const recovered = this.tokens.slice(startPos, this.pos).map(CST.tokenNode);
        const primaryErr = this.errors[errIdx] || {
          ...this.currentPosition(),
          message: 'Syntax error.',
        };
        children.push(CST.errorNode(primaryErr.message, recovered, primaryErr));
      }
      this.consumeNewlines(children);
    }

    if (validStmtCount === 0) {
      const pos = this.currentPosition();
      const emptyMsg = `Expected at least one statement in '${contextName}' block.`;
      this.recordError(pos.line, pos.col, emptyMsg);
      children.push(CST.errorNode(emptyMsg, [], pos));
    }

    children.push(
      this.consumeExpect(Tokens.DEDENT, null, `Expected dedent to close '${contextName}' block.`)
    );
    return CST.ruleNode('Block', children);
  }

  parseDelimitedBlock(openToken, closeDelim, nodeType, contextName, emptyMessage) {
    const children = [openToken];
    this.consumeNewlines(children);

    let hasIndent = false;
    if (this.check(Tokens.INDENT)) {
      children.push(this.consumeToken());
      hasIndent = true;
    }
    this.consumeNewlines(children);

    let validStmtCount = 0;

    while (!this.isAtEnd() && !this.check(Tokens.DELIMITER, closeDelim)) {
      if (this.check(Tokens.DEDENT)) {
        if (hasIndent) {
          children.push(this.consumeToken());
          this.consumeNewlines(children);
        }
        break;
      }

      if (this.check(Tokens.ERROR)) {
        const errTok = this.advance();
        const msg = describeLexicalError(errTok);
        this.recordError(errTok.line, errTok.col, msg);
        children.push(CST.errorNode(msg, [CST.tokenNode(errTok)]));
        this.consumeNewlines(children);
        continue;
      }

      const startPos = this.pos;
      const errIdx = this.errors.length;
      try {
        const stmt = this.parseStatement([closeDelim]);
        if (stmt) {
          children.push(stmt);
          validStmtCount++;
        }
      } catch (err) {
        if (!(err instanceof ParseSyncError)) throw err;
        this.synchronize(true);
        if (this.pos === startPos && !this.isAtEnd()) {
          this.advance();
        }
        const recovered = this.tokens.slice(startPos, this.pos).map(CST.tokenNode);
        const primaryErr = this.errors[errIdx] || {
          ...this.currentPosition(),
          message: 'Syntax error.',
        };
        children.push(CST.errorNode(primaryErr.message, recovered, primaryErr));
      }
      this.consumeNewlines(children);
    }

    if (validStmtCount === 0) {
      const pos = this.currentPosition();
      this.recordError(pos.line, pos.col, emptyMessage);
      children.push(CST.errorNode(emptyMessage, [], pos));
    }

    children.push(
      this.consumeExpect(Tokens.DELIMITER, closeDelim, `Expected '${closeDelim}' to close '${contextName}' block.`)
    );
    return CST.ruleNode(nodeType, children);
  }

  expectBlockTerminator(parentChildren, contextName) {
    if (this.check(Tokens.DELIMITER, ';')) {
      parentChildren.push(this.consumeToken());
      if (this.check(Tokens.NEWLINE)) {
        parentChildren.push(this.consumeToken());
      }
      return;
    }
    if (this.check(Tokens.NEWLINE)) {
      parentChildren.push(this.consumeToken());
      return;
    }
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

  parseOptionalElse() {
    if (!this.check(Tokens.KEYWORD, 'else')) return null;
    const children = [this.consumeToken()];
    this.expectColonAndParseBlock(children, "Expected ':' after 'else'.", 'else');
    return CST.ruleNode('ElseClause', children);
  }

  parseIfStatement() {
    const children = [this.consumeToken(), this.parseExpression()];
    this.expectColonAndParseBlock(children, "Expected ':' after condition in 'if' statement.", 'if');

    while (this.check(Tokens.KEYWORD, 'elif')) {
      const elifChildren = [this.consumeToken(), this.parseExpression()];
      this.expectColonAndParseBlock(elifChildren, "Expected ':' after condition in 'elif' clause.", 'elif');
      children.push(CST.ruleNode('ElifClause', elifChildren));
    }

    const elseClause = this.parseOptionalElse();
    if (elseClause) children.push(elseClause);

    return CST.ruleNode('IfStatement', children);
  }

  parseWhenStatement() {
    const children = [
      this.consumeToken(),
      this.consumeExpect(Tokens.DELIMITER, '(', "Expected '(' after 'when'."),
      this.parseExpression(),
      this.consumeExpect(Tokens.DELIMITER, ')', "Expected ')' after condition in 'when' statement."),
    ];

    if (this.check(Tokens.DELIMITER, '[')) {
      const openBracket = this.consumeToken();
      children.push(
        this.parseDelimitedBlock(
          openBracket,
          ']',
          'BracketBlock',
          'when',
          "Expected at least one statement inside 'when' '[...]' block."
        )
      );
      this.expectBlockTerminator(children, 'when');
    } else {
      this.expectColonAndParseBlock(children, "Expected ':' after condition in 'when' statement.", 'when');
    }

    return CST.ruleNode('WhenStatement', children);
  }

  parseRangeCall() {
    const rangeTok = this.consumeToken();
    const open = this.consumeExpect(Tokens.DELIMITER, '(', "Expected '(' after 'range'.");
    const argList = this.parseArgListNode();
    const argCount = argList ? argList._argCount : 0;
    if (argList) delete argList._argCount;
    const close = this.consumeExpect(Tokens.DELIMITER, ')', "Expected ')' after 'range' arguments.");

    if (argCount < 1 || argCount > 3) {
      this.fail("'range(...)' expects between 1 and 3 arguments.");
    }

    return CST.ruleNode('CallExpression', [rangeTok, open, argList, close]);
  }

  parseForStatement() {
    const children = [
      this.consumeToken(),
      this.consumeExpect(Tokens.IDENTIFIER, null, "Expected loop variable after 'for'."),
      this.consumeExpect(Tokens.KEYWORD, 'in', "Expected 'in' after loop variable in 'for' statement."),
    ];

    this.checkLexicalError();

    if (this.check(Tokens.KEYWORD, 'range')) {
      children.push(this.parseRangeCall());
    } else if (this.check(Tokens.STRING_LIT)) {
      children.push(CST.ruleNode('Literal', [this.consumeToken()]));
    } else if (this.check(Tokens.IDENTIFIER)) {
      children.push(CST.ruleNode('Identifier', [this.consumeToken()]));
    } else {
      this.fail("Expected 'range(...)', string literal, or identifier after 'in'.");
    }

    this.expectColonAndParseBlock(children, "Expected ':' after 'for' header.", 'for');
    const elseClause = this.parseOptionalElse();
    if (elseClause) children.push(elseClause);

    return CST.ruleNode('ForStatement', children);
  }

  parseWhileStatement() {
    const children = [this.consumeToken(), this.parseExpression()];
    this.expectColonAndParseBlock(children, "Expected ':' after condition in 'while' statement.", 'while');
    const elseClause = this.parseOptionalElse();
    if (elseClause) children.push(elseClause);
    return CST.ruleNode('WhileStatement', children);
  }

  parseHaltStatement() {
    const children = [this.consumeToken()];
    const openBrace = this.consumeExpect(Tokens.DELIMITER, '{', "Expected '{' after 'halt'.");
    children.push(
      this.parseDelimitedBlock(
        openBrace,
        '}',
        'BraceBlock',
        'halt',
        "Expected at least one statement inside 'halt' block."
      )
    );
    this.expectBlockTerminator(children, 'halt');
    return CST.ruleNode('HaltStatement', children);
  }

  parseLeftBinary(parseOperand, matchOp) {
    let left = parseOperand();
    while (matchOp()) {
      const op = this.consumeToken();
      const right = parseOperand();
      left = CST.ruleNode('BinaryExpression', [left, op, right]);
    }
    return left;
  }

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
      return CST.ruleNode('UnaryExpression', [this.consumeToken(), this.parseNot()]);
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

  parseUnary() {
    this.checkLexicalError();

    if (this.check(Tokens.PLUS_OPERATOR) || this.check(Tokens.MINUS_OPERATOR)) {
      return CST.ruleNode('UnaryExpression', [this.consumeToken(), this.parseUnary()]);
    }
    if (this.check(Tokens.INCREMENT_OPERATOR) || this.check(Tokens.DECREMENT_OPERATOR)) {
      return CST.ruleNode('UpdateExpression', [this.consumeToken(), this.parseName()]);
    }
    return this.parsePower();
  }

  parsePower() {
    const left = this.parsePostfix();
    if (this.check(Tokens.EXPONENTIATION_OPERATOR)) {
      return CST.ruleNode('BinaryExpression', [left, this.consumeToken(), this.parseUnary()]);
    }
    return left;
  }

  parsePostfix() {
    const node = this.parseAtom();
    if (
      (node.type === 'Identifier' || node.type === 'MemberExpression') &&
      (this.check(Tokens.INCREMENT_OPERATOR) || this.check(Tokens.DECREMENT_OPERATOR))
    ) {
      return CST.ruleNode('UpdateExpression', [node, this.consumeToken()]);
    }
    return node;
  }

  expectPropertyName() {
    this.checkLexicalError();
    const tok = this.peek();
    if (
      tok &&
      (tok.token === Tokens.IDENTIFIER || (tok.token === Tokens.KEYWORD && tok.value === 'weight'))
    ) {
      return this.consumeToken();
    }
    this.fail("Expected property identifier after '.'.");
  }

  parseName() {
    let node = CST.ruleNode('Identifier', [
      this.consumeExpect(Tokens.IDENTIFIER, null, 'Expected identifier.'),
    ]);
    while (this.check(Tokens.DELIMITER, '.')) {
      const dot = this.consumeToken();
      const prop = this.expectPropertyName();
      node = CST.ruleNode('MemberExpression', [node, dot, prop]);
    }
    return node;
  }

  parseNumberLiteral() {
    this.checkLexicalError();
    if (this.check(Tokens.INTEGER_LIT) || this.check(Tokens.FLOAT_LIT)) {
      return CST.ruleNode('Literal', [this.consumeToken()]);
    }
    this.fail('Expected numeric literal.');
  }

  parseInputExpression() {
    if (this.check(Tokens.KEYWORD, 'input')) {
      return CST.ruleNode('InputExpression', [
        this.consumeToken(),
        this.consumeExpect(Tokens.DELIMITER, '(', "Expected '(' after 'input'."),
        this.consumeExpect(Tokens.DELIMITER, ')', "Expected ')' after 'input('."),
      ]);
    }

    const castTok = this.consumeToken();
    return CST.ruleNode('InputExpression', [
      castTok,
      this.consumeExpect(Tokens.DELIMITER, '(', `Expected '(' after '${castTok.value}'.`),
      this.consumeExpect(Tokens.KEYWORD, 'input', `Expected 'input()' inside '${castTok.value}(...)'.`),
      this.consumeExpect(Tokens.DELIMITER, '(', "Expected '(' after 'input'."),
      this.consumeExpect(Tokens.DELIMITER, ')', "Expected ')' after 'input('."),
      this.consumeExpect(Tokens.DELIMITER, ')', `Expected ')' to close '${castTok.value}(input())'.`),
    ]);
  }

  maybeWrapQuantity(node) {
    if (!this.check(Tokens.DELIMITER, '[')) return node;
    return CST.ruleNode('QuantityExpression', [node, this.parseUnitAnnotation()]);
  }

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

    if (tok.token === Tokens.STRING_LIT || tok.token === Tokens.CHAR_LIT) {
      return CST.ruleNode('Literal', [this.consumeToken()]);
    }

    if (tok.token === Tokens.KEYWORD) {
      if (tok.value === 'True' || tok.value === 'False' || tok.value === 'None') {
        return CST.ruleNode('Literal', [this.consumeToken()]);
      }
      if (tok.value === 'range') {
        return this.parseRangeCall();
      }
      if (tok.value === 'snap' || tok.value === 'emit') {
        const kw = this.consumeToken();
        const open = this.consumeExpect(Tokens.DELIMITER, '(', `Expected '(' after '${kw.value}'.`);
        const argList = CST.ruleNode('ArgumentList', [this.parseExpression()]);
        const close = this.consumeExpect(Tokens.DELIMITER, ')', `Expected ')' after '${kw.value}' argument.`);
        return CST.ruleNode('CallExpression', [kw, open, argList, close]);
      }
    }

    if (tok.token === Tokens.IDENTIFIER) {
      const nameNode = this.parseName();
      if (this.check(Tokens.DELIMITER, '(')) {
        const open = this.consumeToken();
        const argList = this.parseArgListNode();
        if (argList) delete argList._argCount;
        const close = this.consumeExpect(Tokens.DELIMITER, ')', "Expected ')' after call arguments.");
        return CST.ruleNode('CallExpression', [nameNode, open, argList, close]);
      }
      return nameNode;
    }

    if (this.check(Tokens.DELIMITER, '(')) {
      return CST.ruleNode('ParenthesizedExpression', [
        this.consumeToken(),
        this.parseExpression(),
        this.consumeExpect(Tokens.DELIMITER, ')', "Expected ')' after expression."),
      ]);
    }

    this.fail(`Unexpected token '${tok.value}' in expression.`);
  }
}

export function parseCST(lexemes) {
  return new CSTParser(lexemes).parse();
}

export default parseCST;
