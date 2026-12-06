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

class ParseSyncError extends Error {
  constructor() {
    super('ParseSyncError');
  }
}

function describeLexicalError(tok) {
  const val = String(tok.value ?? '');
  if (/^[ \t]+$/.test(val)) {
    return 'Invalid indentation level.';
  }
  if (val === '#*' || val === '[#') {
    return `Unterminated block comment starting with '${val}'.`;
  }
  if (val.startsWith('"') || val.startsWith("'")) {
    return `Unterminated or invalid literal ${val}.`;
  }
  if (/^[0-9.]/.test(val)) {
    return `Invalid numeric literal '${val}'.`;
  }
  return `Unexpected lexical token '${val}'.`;
}

function stripQuotes(raw) {
  if (raw.startsWith('"""') && raw.endsWith('"""') && raw.length >= 6) {
    return raw.slice(3, -3);
  }
  if (raw.length >= 2) {
    return raw.slice(1, -1);
  }
  return raw;
}

function formatUnitExpression(node, parentOp = null, isRight = false) {
  if (!node) return '';
  if (node.type === 'Identifier') return node.name;
  if (node.type === 'Literal') return String(node.value);
  if (node.type === 'BinaryExpression') {
    const op = node.operator;
    const prec = (o) => (o === '^' || o === '**' ? 2 : 1);
    const leftStr = formatUnitExpression(node.left, op, false);
    const rightStr = formatUnitExpression(node.right, op, true);
    const expr = `${leftStr}${op}${rightStr}`;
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
  return '';
}

export class SyntaxAnalyzer {
  constructor(lexemes) {
    this.tokens = Array.isArray(lexemes) ? lexemes : [];
    this.pos = 0;
    this.errors = [];
  }

  isAtEnd() {
    return this.pos >= this.tokens.length;
  }

  peek(offset = 0) {
    const idx = this.pos + offset;
    if (idx < 0 || idx >= this.tokens.length) {
      return null;
    }
    return this.tokens[idx];
  }

  advance() {
    if (!this.isAtEnd()) {
      return this.tokens[this.pos++];
    }
    return null;
  }

  check(tokenType, value = null) {
    const tok = this.peek();
    if (!tok || tok.token !== tokenType) return false;
    return value === null || tok.value === value;
  }

  match(tokenType, value = null) {
    if (this.check(tokenType, value)) {
      return this.advance();
    }
    return null;
  }

  eofPosition() {
    const last = this.tokens[this.tokens.length - 1];
    if (!last) return { line: 1, col: 1 };
    return { line: last.line, col: last.col + String(last.value ?? '').length };
  }

  recordError(line, col, message) {
    this.errors.push({ line, col, message });
  }

  checkLexicalError() {
    const tok = this.peek();
    if (tok && tok.token === Tokens.ERROR) {
      this.recordError(tok.line, tok.col, describeLexicalError(tok));
      this.advance();
      throw new ParseSyncError();
    }
  }

  expect(tokenType, value, message) {
    this.checkLexicalError();
    const tok = this.peek();
    if (tok && tok.token === tokenType && (value === null || tok.value === value)) {
      return this.advance();
    }
    const pos = tok ? { line: tok.line, col: tok.col } : this.eofPosition();
    this.recordError(pos.line, pos.col, message);
    throw new ParseSyncError();
  }

  skipNewlines() {
    while (this.check(Tokens.NEWLINE)) {
      this.advance();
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
      if (tok.token === Tokens.NEWLINE) {
        this.advance();
        return;
      }
      if (tok.token === Tokens.DELIMITER && tok.value === ';') {
        this.advance();
        return;
      }
      if (tok.token === Tokens.DEDENT) {
        return;
      }
      if (
        stopOnBracket &&
        tok.token === Tokens.DELIMITER &&
        (tok.value === ']' || tok.value === '}')
      ) {
        return;
      }
      this.advance();
    }
  }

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

      try {
        const stmts = this.parseStatement();
        body.push(...stmts);
      } catch (err) {
        if (!(err instanceof ParseSyncError)) throw err;
        this.synchronize();
      }
      this.skipNewlines();
    }

    if (this.errors.length > 0) {
      return { valid: false, ast: null, errors: this.errors };
    }
    return { valid: true, ast: AST.program(body), errors: [] };
  }

  // <stmt> ::= <simp_stmt> | <cmp_stmt>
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

  // <smp_stmt> ::= <sml_stmt> {";" <sml_stmt>} (";" [NEWLINE] | [NEWLINE])
  parseSimpleStatement(stopDelimiters = null) {
    const stmts = [];
    stmts.push(...this.parseSmallStatement());

    while (this.check(Tokens.DELIMITER, ';')) {
      this.advance();
      if (
        this.isAtEnd() ||
        this.check(Tokens.NEWLINE) ||
        this.check(Tokens.DEDENT) ||
        (stopDelimiters && stopDelimiters.some((d) => this.check(Tokens.DELIMITER, d)))
      ) {
        break;
      }
      stmts.push(...this.parseSmallStatement());
    }

    if (this.check(Tokens.NEWLINE)) {
      this.advance();
    } else if (
      !this.isAtEnd() &&
      !this.check(Tokens.DEDENT) &&
      !(stopDelimiters && stopDelimiters.some((d) => this.check(Tokens.DELIMITER, d)))
    ) {
      this.checkLexicalError();
      const tok = this.peek();
      const pos = tok ? { line: tok.line, col: tok.col } : this.eofPosition();
      this.recordError(
        pos.line,
        pos.col,
        `Unexpected token '${tok ? tok.value : 'EOF'}'; expected newline or ';'.`
      );
      throw new ParseSyncError();
    }

    return stmts;
  }

  // <sml_stmt> ::= <dec_stmt> | <ass_stmt> | <exp> | <out_stmt>
  parseSmallStatement() {
    this.checkLexicalError();
    const tok = this.peek();
    if (!tok) {
      const pos = this.eofPosition();
      this.recordError(pos.line, pos.col, 'Unexpected end of input.');
      throw new ParseSyncError();
    }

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
          return [this.parseBindStatement()];
        case 'flow':
          return [this.parseFlowStatement()];
        default:
          break;
      }
    }

    // Lookahead for <ass_stmt>: <ID> "." "weight" "=" <num> | <ID> <ass_op> <exp>
    if (tok.token === Tokens.IDENTIFIER) {
      const next = this.peek(1);
      if (next && ASSIGN_OPERATORS.has(next.token)) {
        return [this.parseAssignmentStatement()];
      }
      if (
        next &&
        next.token === Tokens.DELIMITER &&
        next.value === '.' &&
        this.peek(2)?.token === Tokens.KEYWORD &&
        this.peek(2)?.value === 'weight' &&
        this.peek(3)?.token === Tokens.ASSIGNMENT_OPERATOR
      ) {
        return [this.parseWeightAssignment()];
      }
    }

    const expr = this.parseExpression();
    return [AST.expressionStatement(expr, expr.line, expr.col)];
  }

  // <dim_dec> ::= ("dim" | "dimension") <dim_item> {"," <dim_item>}
  // <dim_item> ::= <ID> ":" <unit_ann> ["=" <exp>] | <ID> "=" <exp>
  parseDimDeclaration() {
    const kw = this.advance();
    const items = [];

    do {
      const idTok = this.expect(Tokens.IDENTIFIER, null, "Expected identifier in 'dim' declaration.");
      let unitStr = null;
      let valueNode = null;

      if (this.match(Tokens.DELIMITER, ':')) {
        const unitExpr = this.parseUnitAnnotation();
        unitStr = formatUnitExpression(unitExpr);
        if (this.match(Tokens.ASSIGNMENT_OPERATOR)) {
          valueNode = this.parseExpression();
        }
      } else {
        this.expect(Tokens.ASSIGNMENT_OPERATOR, null, "Expected '=' or ':' after identifier in 'dim' declaration.");
        const expr = this.parseExpression();
        if (expr.type === 'Quantity') {
          valueNode = expr.value;
          unitStr = formatUnitExpression(expr.unit);
        } else {
          valueNode = expr;
        }
      }

      items.push(AST.dimDeclaration(idTok.value, valueNode, unitStr, kw.line, kw.col));
    } while (this.match(Tokens.DELIMITER, ','));

    return items;
  }

  // <scale_dec> ::= "pure" <ID> "=" <exp> {"," <ID> "=" <exp>}
  parsePureDeclaration() {
    const kw = this.advance();
    const items = [];

    do {
      const idTok = this.expect(Tokens.IDENTIFIER, null, "Expected identifier in 'pure' declaration.");
      this.expect(Tokens.ASSIGNMENT_OPERATOR, null, "Expected '=' after identifier in 'pure' declaration.");
      const expr = this.parseExpression();
      items.push(AST.pureDeclaration(idTok.value, expr, kw.line, kw.col));
    } while (this.match(Tokens.DELIMITER, ','));

    return items;
  }

  // <scale_dec> ::= ... | "weight" <ID> "=" <num>
  parseWeightDeclaration() {
    const kw = this.advance();
    const idTok = this.expect(Tokens.IDENTIFIER, null, "Expected identifier in 'weight' declaration.");
    this.expect(Tokens.ASSIGNMENT_OPERATOR, null, "Expected '=' after identifier in 'weight' declaration.");
    const numNode = this.parseNumberLiteral();
    return AST.weightDeclaration(idTok.value, numNode, kw.line, kw.col);
  }

  // <unit_dec> ::= "unit" <ID> "=" <unit_exp>
  parseUnitDeclaration() {
    const kw = this.advance();
    const idTok = this.expect(Tokens.IDENTIFIER, null, "Expected unit name after 'unit'.");
    this.expect(Tokens.ASSIGNMENT_OPERATOR, null, "Expected '=' after unit name.");
    const expr = this.parseUnitExpression();
    return AST.unitDeclaration(idTok.value, expr, kw.line, kw.col);
  }

  // <unit_ann> ::= "[" <unit_exp> "]"
  parseUnitAnnotation() {
    this.expect(Tokens.DELIMITER, '[', "Expected '[' to start unit annotation.");
    const expr = this.parseUnitExpression();
    this.expect(Tokens.DELIMITER, ']', "Expected ']' to close unit annotation.");
    return expr;
  }

  // <unit_exp> ::= <unit_term> { ("*" | "/") <unit_term> }
  parseUnitExpression() {
    let left = this.parseUnitTerm();
    while (
      this.check(Tokens.MULTIPLICATION_OPERATOR) ||
      this.check(Tokens.DIVISION_OPERATOR)
    ) {
      const op = this.advance();
      const right = this.parseUnitTerm();
      left = AST.binaryExpression(op.value, left, right, op.line, op.col);
    }
    return left;
  }

  // <unit_term> ::= (<ID> | "pure") [ ("^" | "**") <INT_LIT> ] | "(" <unit_exp> ")" [ ("^" | "**") <INT_LIT> ]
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
      const tok = this.peek();
      const pos = tok ? { line: tok.line, col: tok.col } : this.eofPosition();
      this.recordError(pos.line, pos.col, 'Expected unit identifier or parenthesized unit expression.');
      throw new ParseSyncError();
    }

    if (this.check(Tokens.POWER_OPERATOR) || this.check(Tokens.EXPONENTIATION_OPERATOR)) {
      const op = this.advance();
      const expTok = this.expect(
        Tokens.INTEGER_LIT,
        null,
        `Expected integer exponent after '${op.value}' in unit expression.`
      );
      const expNode = AST.literal('int', Number(expTok.value), expTok.line, expTok.col);
      return AST.binaryExpression(op.value, base, expNode, op.line, op.col);
    }

    return base;
  }

  // <out_stmt> ::= "print" "(" [<exp> | <FSTR_LIT>] ")"
  parsePrintStatement() {
    const kw = this.advance();
    this.expect(Tokens.DELIMITER, '(', "Expected '(' after 'print'.");
    const args = []; //remove ung let arg, tas ginawa lang array para sa multiple variable prints statemen
    if (!this.check(Tokens.DELIMITER, ')')) {
      
      /*
      basically kapag may nakikita comma sa print statement 
      like print(1, 2,..., 3) ay contniue niyang ipaparse 
      dahil may variable pang hindi nababasa  
      */
      do {
        if (this.isFStringStart()) {
          args.push(this.parseFStringLiteral());
        } else {
          args.push(this.parseExpression());
        }
      } while (this.match(Tokens.DELIMITER, ','));
    }
    this.expect(Tokens.DELIMITER, ')', "Expected ')' after 'print' arguments.");
    return AST.printStatement(args, kw.line, kw.col);
  }


//hinawalay ko kung checking para sa formatted string para hindi magkagulo sa normal string
  isFStringStart() {
    const tok = this.peek();
    if (!tok) return false;
    if (tok.token === Tokens.STRING_LIT && /^[fF](\"\"\"|\"|')/.test(String(tok.value))) return true;
    if (tok.token === Tokens.IDENTIFIER && (tok.value === 'f' || tok.value === 'F')) {
      const next = this.peek(1);
      return Boolean(
        next && next.token === Tokens.STRING_LIT && next.line === tok.line && next.col === tok.col + 1
      );
    }
    return false;
  }

  // <FSTR_LIT> ::= "f" '"' { <STR_CHAR> | "{" <ID> "}" } '"'
  /* 
   ito na ung parsing para sa formatted string, again hiniwalay 
   ko siya sa nomrmal na string para hindi magkagulo 
  */  
   parseFStringLiteral() {
    const startTok = this.advance();
    const strTok = this.advance();

    const raw = String(strTok.value);
    const rawCol = strTok.col;
    
    // chine-check kung multi line string or regular string lang siya
    // the kuunin niya ung actual laman ng string at i-didiscrard ung quotes
    const quoteLen = raw.startsWith('"""') && raw.length >= 6 ? 3 : 1;
    const body = raw.slice(quoteLen, raw.length - quoteLen);
    const colOf = (i) => rawCol + quoteLen + i;

    // para sa AST 
    const parts = [];
    let text = '';
    let textStart = 0;

    // ito ung part na magdidistinguished sa normal text vs sa identifier
    // ex. "string{id}" pag nakita na ung braces tatawigin tong lamda function 
    // para malaman na hindi siya part ng normal string
    const flush = () => {
      if (text) parts.push(AST.literal('string', text, strTok.line, colOf(textStart)));
      text = '';
    };

    let i = 0;

    // i-reread na nito bawat character ng token
    while (i < body.length) {
      const ch = body[i];

      // tagacheck kung may open braces na
      if (ch === '{') {
        
        // magbibilang mula sa open brace hanngang sa close brace
        const close = body.indexOf('}', i + 1);
        
        // kung walang nakita its an error dahil unterminated
        // kung meron kukunin ung part na nasa loob
        const name = close === -1 ? '' : body.slice(i + 1, close);
        if (close === -1) {
          this.recordError(strTok.line, colOf(i), "Unterminated '{' in f-string.");
          throw new ParseSyncError();
        }

        // i-che-check kung hindi identifier ung nasa laman ng brace
        if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
          this.recordError(
            strTok.line,
            colOf(i),
            `Invalid f-string placeholder '{${name}}'; expected a single identifier such as {velocity}.`
          );
          throw new ParseSyncError();
        }
        
        // na call ung flush para i saved ung previous part ng token bago ung braces
        flush();

        // then saasved na ung identifier sa parts
        parts.push(AST.identifier(name, strTok.line, colOf(i + 1)));
        i = close + 1;
        continue;
      }

      // nakakita ng closing brace bago ung opening
      if (ch === '}') {
        this.recordError(strTok.line, colOf(i), "Unexpected '}' in f-string.");
        throw new ParseSyncError();
      }

      if (!text) textStart = i;
      text += ch;
      i++;
    }
    
    // i-sasaved na ung remaining parts na hindi pa nasasave
    flush();
    // then i-sasaved na ung lahat ng combined part at ise-send sa AST
    return AST.fstringLiteral(parts, startTok.line, startTok.col);
  }

  // ("bind" | "binding") <ID> "<=>" <exp>
  parseBindStatement() {
    const kw = this.advance();
    const idTok = this.expect(Tokens.IDENTIFIER, null, "Expected target identifier after 'bind'.");
    const opTok = this.expect(
      Tokens.BIDIRECTIONAL_LINK_OPERATOR,
      null,
      "Expected '<=>' in 'bind' statement."
    );
    const expr = this.parseExpression();
    return AST.bindStatement(idTok.value, opTok.value, expr, kw.line, kw.col);
  }

  // "flow" <ID> "=>" <exp>
  parseFlowStatement() {
    const kw = this.advance();
    const idTok = this.expect(Tokens.IDENTIFIER, null, "Expected target identifier after 'flow'.");
    const opTok = this.expect(
      Tokens.FLOW_LINK_OPERATOR,
      null,
      "Expected '=>' in 'flow' statement."
    );
    const expr = this.parseExpression();
    return AST.flowStatement(idTok.value, opTok.value, expr, kw.line, kw.col);
  }

  // <ID> "." "weight" "=" <num>
  parseWeightAssignment() {
    const idTok = this.advance();
    this.advance(); // '.'
    this.advance(); // 'weight'
    this.advance(); // '='
    const numNode = this.parseNumberLiteral();
    return AST.weightAssignment(idTok.value, numNode, idTok.line, idTok.col);
  }

  // <ID> <ass_op> <exp>
  parseAssignmentStatement() {
    const idTok = this.advance();
    const opTok = this.advance();
    const expr = this.parseExpression();
    return AST.assignmentStatement(idTok.value, opTok.value, expr, idTok.line, idTok.col);
  }

  // <blk> ::= NEWLINE INDENT <stmt> {<stmt>} DEDENT | <smp_stmt>
  parseBlock(contextName) {
    this.checkLexicalError();
    if (this.match(Tokens.NEWLINE)) {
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
        const pos = this.peek() ?? this.eofPosition();
        this.recordError(pos.line, pos.col, `Expected at least one statement in '${contextName}' block.`);
      }

      this.expect(Tokens.DEDENT, null, `Expected dedent to close '${contextName}' block.`);
      return stmts;
    }

    return this.parseSimpleStatement();
  }

  // more defined kung papaano dapat nageend ang isang block
  // this part ung nagfix (hopefully) ng nagaccept na halt and when statement
  // e.g. halt {a = 1} x = 1 -> dapat rejected pero na accept
  // kulang siya ng semi-colon, a newline, or a dedent
  expectBlockTerminator(contextName) {
    if (this.check(Tokens.DELIMITER, ';')) {
      this.advance();
      if (this.check(Tokens.NEWLINE)) {
        this.advance();
      }
      return;
    }
    if (this.check(Tokens.NEWLINE)) {
      this.advance();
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
    this.recordError(
      tok.line,
      tok.col,
      `Unexpected token '${tok.value}' after '${contextName}' block; expected newline or ';'.`
    );
    throw new ParseSyncError();
  }

  // <if_stmt> ::= "if" <exp> ":" <blk> {"elif" <exp> ":" <blk>} ["else" ":" <blk>]
  parseIfStatement() {
    const kw = this.advance();
    const condition = this.parseExpression();
    this.expect(Tokens.DELIMITER, ':', "Expected ':' after condition in 'if' statement.");
    const consequent = this.parseBlock('if');

    const elifBranches = [];
    while (this.check(Tokens.KEYWORD, 'elif')) {
      const elifTok = this.advance();
      const elifCond = this.parseExpression();
      this.expect(Tokens.DELIMITER, ':', "Expected ':' after condition in 'elif' clause.");
      const elifBody = this.parseBlock('elif');
      elifBranches.push({
        condition: elifCond,
        consequent: elifBody,
        line: elifTok.line,
        col: elifTok.col,
      });
    }

    let alternate = null;
    if (this.match(Tokens.KEYWORD, 'else')) {
      this.expect(Tokens.DELIMITER, ':', "Expected ':' after 'else'.");
      alternate = this.parseBlock('else');
    }

    return AST.ifStatement(condition, consequent, elifBranches, alternate, kw.line, kw.col);
  }

  // Supports both:
  //   ("when" | "whenever") "(" <exp> ")" ":" <blk>
  //   ("when" | "whenever") "(" <exp> ")" "[" <stmt> {<stmt>} "]"
  parseWhenStatement() {
    const kw = this.advance();
    this.expect(Tokens.DELIMITER, '(', "Expected '(' after 'when'.");
    const condition = this.parseExpression();
    this.expect(Tokens.DELIMITER, ')', "Expected ')' after condition in 'when' statement.");

    if (this.match(Tokens.DELIMITER, ':')) {
      const body = this.parseBlock('when');
      return AST.whenStatement(condition, body, kw.line, kw.col);
    }

    if (this.match(Tokens.DELIMITER, '[')) {
      const body = [];
      this.skipNewlines();
      const hasIndent = Boolean(this.match(Tokens.INDENT));
      this.skipNewlines();

      while (!this.isAtEnd() && !this.check(Tokens.DELIMITER, ']')) {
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
          body.push(...this.parseStatement([']']));
        } catch (err) {
          if (!(err instanceof ParseSyncError)) throw err;
          this.synchronize(true);
        }
        if (this.pos === posBefore) {
          this.advance();
        }
        this.skipNewlines();
      }
      if (body.length === 0) {
        const pos = this.peek() ?? this.eofPosition();
        this.recordError(pos.line, pos.col, "Expected at least one statement inside 'when' '[...]' block.");
      }

      
      this.expect(Tokens.DELIMITER, ']', "Expected ']' to close 'when' block.");
      this.expectBlockTerminator('when'); // na wala na ung orginal na if statement, napunta na sa function na kino-call nito
      return AST.whenStatement(condition, body, kw.line, kw.col);
    }

    const tok = this.peek();
    const pos = tok ? { line: tok.line, col: tok.col } : this.eofPosition();
    this.recordError(pos.line, pos.col, "Expected ':' after condition in 'when' statement.");
    throw new ParseSyncError();
  }

  // <for_stmt> ::= "for" <ID> "in" ( "range" "(" <exp> ")" | <STR_LIT> | <ID> ) ":" <blk> ["else" ":" <blk>]
  parseForStatement() {
    const kw = this.advance();
    const varTok = this.expect(Tokens.IDENTIFIER, null, "Expected loop variable after 'for'.");
    this.expect(Tokens.KEYWORD, 'in', "Expected 'in' after loop variable in 'for' statement.");

    let iterable;
    this.checkLexicalError();

    //added this part para sa (range(1, 2, ..., 3))
    if (this.check(Tokens.KEYWORD, 'range')) {
      const rangeTok = this.advance();
      this.expect(Tokens.DELIMITER, '(', "Expected '(' after 'range'.");
      const args = []; // array para sa list of of variables para sa range just like sa print kanina
      
      // hannga't hindi nag-ko-close ung range contniue siya magbabasa ng token 
      if (!this.check(Tokens.DELIMITER, ')')) {
        
        // loop para i-store ung mga nabasang variable, id, at etc. sa array na args
        do {
          args.push(this.parseExpression());
        } while (this.match(Tokens.DELIMITER, ','));
      }

      // kailangan may isang argument sa loob ng range()
      if (args.length === 0) {
        const pos = this.peek() ?? this.eofPosition();
        this.recordError(pos.line, pos.col, "Expected at least one argument in 'range(...)'.");
        throw new ParseSyncError();
      }

      // kailangan may close parenthesis
      this.expect(Tokens.DELIMITER, ')', "Expected ')' after 'range' arguments.");
      iterable = AST.callExpression(
        AST.identifier('range', rangeTok.line, rangeTok.col),
        args,
        rangeTok.line,
        rangeTok.col
      );
    } else if (this.check(Tokens.STRING_LIT)) {
      const strTok = this.advance();
      iterable = AST.literal('string', stripQuotes(strTok.value), strTok.line, strTok.col);
    } else if (this.check(Tokens.IDENTIFIER)) {
      const idTok = this.advance();
      iterable = AST.identifier(idTok.value, idTok.line, idTok.col);
    } else {
      const tok = this.peek();
      const pos = tok ? { line: tok.line, col: tok.col } : this.eofPosition();
      this.recordError(pos.line, pos.col, "Expected 'range(...)', string literal, or identifier after 'in'.");
      throw new ParseSyncError();
    }

    this.expect(Tokens.DELIMITER, ':', "Expected ':' after 'for' header.");
    const body = this.parseBlock('for');

    let alternate = null;
    if (this.match(Tokens.KEYWORD, 'else')) {
      this.expect(Tokens.DELIMITER, ':', "Expected ':' after 'else'.");
      alternate = this.parseBlock('else');
    }

    return AST.forStatement(varTok.value, iterable, body, alternate, kw.line, kw.col);
  }

  // <while_stmt> ::= "while" <exp> ":" <blk> ["else" ":" <blk>]
  parseWhileStatement() {
    const kw = this.advance();
    const condition = this.parseExpression();
    this.expect(Tokens.DELIMITER, ':', "Expected ':' after condition in 'while' statement.");
    const body = this.parseBlock('while');

    let alternate = null;
    if (this.match(Tokens.KEYWORD, 'else')) {
      this.expect(Tokens.DELIMITER, ':', "Expected ':' after 'else'.");
      alternate = this.parseBlock('else');
    }

    return AST.whileStatement(condition, body, alternate, kw.line, kw.col);
  }

  // <halt_stmt> ::= "halt" "{" <stmt> {<stmt>} "}"
  parseHaltStatement() {
    const kw = this.advance();
    this.expect(Tokens.DELIMITER, '{', "Expected '{' after 'halt'.");
    const body = [];

    this.skipNewlines();
    const hasIndent = Boolean(this.match(Tokens.INDENT));
    this.skipNewlines();

    while (!this.isAtEnd() && !this.check(Tokens.DELIMITER, '}')) {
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
        body.push(...this.parseStatement(['}']));
      } catch (err) {
        if (!(err instanceof ParseSyncError)) throw err;
        this.synchronize(true);
      }
      if (this.pos === posBefore) {
        this.advance();
      }
      this.skipNewlines();
    }

    if (body.length === 0) {
      const pos = this.peek() ?? this.eofPosition();
      this.recordError(pos.line, pos.col, "Expected at least one statement inside 'halt' block.");
    }

    this.expect(Tokens.DELIMITER, '}', "Expected '}' to close 'halt' block.");
    this.expectBlockTerminator('halt'); // Same changes sa when statement 
    return AST.haltStatement(body, kw.line, kw.col);
  }

  // --- Expressions (precedence climbing) ---

  parseExpression() {
    return this.parseOr();
  }

  parseOr() {
    let left = this.parseAnd();
    while (this.check(Tokens.KEYWORD, 'or')) {
      const op = this.advance();
      const right = this.parseAnd();
      left = AST.binaryExpression(op.value, left, right, op.line, op.col);
    }
    return left;
  }

  parseAnd() {
    let left = this.parseNot();
    while (this.check(Tokens.KEYWORD, 'and')) {
      const op = this.advance();
      const right = this.parseNot();
      left = AST.binaryExpression(op.value, left, right, op.line, op.col);
    }
    return left;
  }

  parseNot() {
    this.checkLexicalError();
    if (this.check(Tokens.KEYWORD, 'not') || this.check(Tokens.NOT_OPERATOR)) {
      const op = this.advance();
      const arg = this.parseNot();
      return AST.unaryExpression(op.value, arg, true, op.line, op.col);
    }
    return this.parseComparison();
  }

  parseComparison() {
    let left = this.parseAdditive();
    while (this.peek() && COMPARISON_OPERATORS.has(this.peek().token)) {
      const op = this.advance();
      const right = this.parseAdditive();
      left = AST.binaryExpression(op.value, left, right, op.line, op.col);
    }
    return left;
  }

  parseAdditive() {
    let left = this.parseMultiplicative();
    while (this.check(Tokens.PLUS_OPERATOR) || this.check(Tokens.MINUS_OPERATOR)) {
      const op = this.advance();
      const right = this.parseMultiplicative();
      left = AST.binaryExpression(op.value, left, right, op.line, op.col);
    }
    return left;
  }

  parseMultiplicative() {
    let left = this.parseUnary();
    while (
      this.check(Tokens.MULTIPLICATION_OPERATOR) ||
      this.check(Tokens.DIVISION_OPERATOR) ||
      this.check(Tokens.FLOOR_DIV_OPERATOR) ||
      this.check(Tokens.MODULO_OPERATOR)
    ) {
      const op = this.advance();
      const right = this.parseUnary();
      left = AST.binaryExpression(op.value, left, right, op.line, op.col);
    }
    return left;
  }

  parseUnary() {
    this.checkLexicalError();
  
    if (this.check(Tokens.PLUS_OPERATOR) || this.check(Tokens.MINUS_OPERATOR)) {
      const op = this.advance();
      const arg = this.parseUnary();
      return AST.unaryExpression(op.value, arg, true, op.line, op.col);
    }
    if (this.check(Tokens.INCREMENT_OPERATOR) || this.check(Tokens.DECREMENT_OPERATOR)) {
      const op = this.advance();
      const target = this.parseName();
      return AST.updateExpression(op.value, target, true, op.line, op.col);
    }
    return this.parsePower();
  }

  parsePower() {
    const left = this.parsePostfix();
    if (this.check(Tokens.EXPONENTIATION_OPERATOR)) {
      const op = this.advance();
      const right = this.parseUnary();
      return AST.binaryExpression(op.value, left, right, op.line, op.col);
    }
    return left;
  }

  parsePostfix() {
    let node = this.parseAtom();

    if (
      (node.type === 'Identifier' || node.type === 'MemberExpression') &&
      (this.check(Tokens.INCREMENT_OPERATOR) || this.check(Tokens.DECREMENT_OPERATOR))
    ) {
      const op = this.advance();
      node = AST.updateExpression(op.value, node, false, op.line, op.col);
    }

    return node;
  }

  parseName() {
    const idTok = this.expect(Tokens.IDENTIFIER, null, 'Expected identifier.');
    let node = AST.identifier(idTok.value, idTok.line, idTok.col);
    while (this.match(Tokens.DELIMITER, '.')) {
      const prop = this.expect(
        Tokens.IDENTIFIER,
        null,
        "Expected property identifier after '.'."
      );
      node = AST.memberExpression(node, prop.value, prop.line, prop.col);
    }
    return node;
  }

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
    const tok = this.peek();
    const pos = tok ? { line: tok.line, col: tok.col } : this.eofPosition();
    this.recordError(pos.line, pos.col, 'Expected numeric literal.');
    throw new ParseSyncError();
  }

  parseInputExpression() {
    if (this.check(Tokens.KEYWORD, 'input')) {
      const kw = this.advance();
      this.expect(Tokens.DELIMITER, '(', "Expected '(' after 'input'.");
      this.expect(Tokens.DELIMITER, ')', "Expected ')' after 'input('.");
      return AST.inputExpression(null, kw.line, kw.col);
    }

    const castTok = this.advance(); // 'int' or 'float'
    this.expect(Tokens.DELIMITER, '(', `Expected '(' after '${castTok.value}'.`);
    this.expect(Tokens.KEYWORD, 'input', `Expected 'input()' inside '${castTok.value}(...)'.`);
    this.expect(Tokens.DELIMITER, '(', "Expected '(' after 'input'.");
    this.expect(Tokens.DELIMITER, ')', "Expected ')' after 'input('.");
    this.expect(Tokens.DELIMITER, ')', `Expected ')' to close '${castTok.value}(input())'.`);
    return AST.inputExpression(castTok.value, castTok.line, castTok.col);
  }

  parseAtom() {
    this.checkLexicalError();
    const tok = this.peek();
    if (!tok) {
      const pos = this.eofPosition();
      this.recordError(pos.line, pos.col, 'Expected expression.');
      throw new ParseSyncError();
    }

    if (this.isFStringStart()) {
      this.recordError(tok.line, tok.col, 'An f-string can only be used as the argument of print(...).');
      throw new ParseSyncError();
    }

    // <num> [ <unit_ann> ]
    if (tok.token === Tokens.INTEGER_LIT || tok.token === Tokens.FLOAT_LIT) {
      const numNode = this.parseNumberLiteral();
      if (this.check(Tokens.DELIMITER, '[')) {
        const unitExpr = this.parseUnitAnnotation();
        return AST.quantity(numNode, unitExpr, numNode.line, numNode.col);
      }
      return numNode;
    }

    // <in_exp> [ <unit_ann> ]
    if (
      (tok.token === Tokens.KEYWORD && tok.value === 'input') ||
      (tok.token === Tokens.IDENTIFIER &&
        (tok.value === 'int' || tok.value === 'float') &&
        this.peek(1)?.token === Tokens.DELIMITER &&
        this.peek(1)?.value === '(' &&
        this.peek(2)?.token === Tokens.KEYWORD &&
        this.peek(2)?.value === 'input')
    ) {
      const inputNode = this.parseInputExpression();
      if (this.check(Tokens.DELIMITER, '[')) {
        const unitExpr = this.parseUnitAnnotation();
        return AST.quantity(inputNode, unitExpr, inputNode.line, inputNode.col);
      }
      return inputNode;
    }

    if (tok.token === Tokens.STRING_LIT) {
      this.advance();
      return AST.literal('string', stripQuotes(tok.value), tok.line, tok.col);
    }

    if (tok.token === Tokens.CHAR_LIT) {
      this.advance();
      return AST.literal('char', stripQuotes(tok.value), tok.line, tok.col);
    }

    if (tok.token === Tokens.KEYWORD) {
      if (tok.value === 'True' || tok.value === 'False') {
        this.advance();
        return AST.literal('bool', tok.value === 'True', tok.line, tok.col);
      }
      if (tok.value === 'None') {
        this.advance();
        return AST.literal('none', null, tok.line, tok.col);
      }
      if (tok.value === 'snap' || tok.value === 'emit') {
        const kw = this.advance();
        this.expect(Tokens.DELIMITER, '(', `Expected '(' after '${kw.value}'.`);
        const arg = this.parseExpression();
        this.expect(Tokens.DELIMITER, ')', `Expected ')' after '${kw.value}' argument.`);
        return AST.callExpression(
          AST.identifier(kw.value === 'snapshot' ? 'snap' : kw.value, kw.line, kw.col),
          [arg],
          kw.line,
          kw.col
        );
      }
    }

    if (tok.token === Tokens.IDENTIFIER) {
      const nameNode = this.parseName();
      if (this.match(Tokens.DELIMITER, '(')) {
        const args = [];
        if (!this.check(Tokens.DELIMITER, ')')) {
          do {
            args.push(this.parseExpression());
          } while (this.match(Tokens.DELIMITER, ','));
        }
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

    this.recordError(tok.line, tok.col, `Unexpected token '${tok.value}' in expression.`);
    throw new ParseSyncError();
  }
}

export function parse(lexemes) {
  const parser = new SyntaxAnalyzer(lexemes);
  return parser.parse();
}

export default parse;