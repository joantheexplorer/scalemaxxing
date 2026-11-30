import {
  Tokens,
  KEYWORDS,
  NOISE_WORDS,
  createLexeme,
} from './tokens.js';

// character classes base sa Robert Sebesta Chapter 4
export const CharClasses = Object.freeze({
  LETTER:    'LETTER',
  DIGIT:     'DIGIT',
  OPERATOR:  'OPERATOR',
  DELIMITER: 'DELIMITER',
  QUOTE:     'QUOTE',
  UNKNOWN:   'UNKNOWN',
  EOF:       'EOF',
});

// LexicalAnalyzer class gamit ang Method 2 (Programmed State Transition Diagram)
export class LexicalAnalyzer {
  constructor(statement) {
    this.input = statement || '';
    if (this.input.charCodeAt(0) === 0xFEFF) {
      this.input = this.input.slice(1);
    }
    this.length = this.input.length;
    this.index = 0;

    // Sebesta Chapter 4 state variables
    this.nextChar = '';
    this.charClass = CharClasses.EOF;
    this.lexeme = '';

    // line at column tracking
    this.currentLine = 1;
    this.currentCol = 1;
    this.tokenStartLine = 1;
    this.tokenStartCol = 1;

    // Python-style indentation tracking
    this.indentStack = [0];
    this.atLineStart = true;
    this.pendingTokens = [];

    // unang tawag para ma-prime ang nextChar at charClass
    this.getChar();
  }

  // kumuha ng susunod na character at alamin ang character class nito
  getChar() {
    if (this.index < this.length) {
      this.nextChar = this.input.charAt(this.index);
      this.charLine = this.currentLine;
      this.charCol = this.currentCol;
      this.index++;

      // i-update ang line at col counter
      if (this.nextChar === '\n') {
        this.currentLine++;
        this.currentCol = 1;
      } else if (this.nextChar === '\r') {
        if (this.index >= this.length || this.input.charAt(this.index) !== '\n') {
          this.currentLine++;
          this.currentCol = 1;
        }
      } else if (this.nextChar === '\t') {
        this.currentCol += 4;
      } else {
        this.currentCol++;
      }

      this.charClass = this.classifyChar(this.nextChar);
    } else {
      this.nextChar = '';
      this.charClass = CharClasses.EOF;
      this.charLine = this.currentLine;
      this.charCol = this.currentCol;
    }
    return this.nextChar;
  }

  // tingnan ang susunod na char nang hindi ina-advance ang index
  peekChar(offset = 0) {
    const target = this.index + offset;
    return target < this.length ? this.input.charAt(target) : '';
  }

  // ikategorya ang character sa Sebesta character class
  classifyChar(ch) {
    if ((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '_') {
      return CharClasses.LETTER;
    }
    if (ch >= '0' && ch <= '9') {
      return CharClasses.DIGIT;
    }
    if (ch === '"' || ch === "'") {
      return CharClasses.QUOTE;
    }
    switch (ch) {
      case '+':
      case '-':
      case '*':
      case '/':
      case '%':
      case '=':
      case '<':
      case '>':
      case '!':
      case '^':
        return CharClasses.OPERATOR;
      case '(':
      case ')':
      case '[':
      case ']':
      case '{':
      case '}':
      case ',':
      case ':':
      case ';':
      case '.':
      case '@':
        return CharClasses.DELIMITER;
      default:
        return CharClasses.UNKNOWN;
    }
  }

  // idugtong ang current char sa active lexeme buffer
  addChar() {
    this.lexeme += this.nextChar;
  }

  // helper pang-consume ng malformed numeric tail characters
  consumeInvalidNumericTail() {
    while (
      this.nextChar === '.' ||
      this.charClass === CharClasses.DIGIT ||
      this.charClass === CharClasses.LETTER
    ) {
      this.addChar();
      this.getChar();
    }
  }

  // sub-automaton para laktawan ang single-line at multi-line comments
  skipComment() {
    const startLine = this.charLine;
    const startCol = this.charCol;

    if (this.nextChar === '#') {
      if (this.peekChar() === '*') {
        // Multi-line comment: #* ... *#
        this.getChar(); // consume '#'
        this.getChar(); // consume '*'
        let isClosed = false;
        while (this.charClass !== CharClasses.EOF) {
          if (this.nextChar === '*' && this.peekChar() === '#') {
            this.getChar(); // consume '*'
            this.getChar(); // consume '#'
            isClosed = true;
            break;
          }
          this.getChar();
        }
        if (!isClosed) {
          this.pendingTokens.push(createLexeme(Tokens.ERROR, '#*', startLine, startCol));
        }
      } else {
        // Single-line comment: # hanggang newline
        while (this.charClass !== CharClasses.EOF && this.nextChar !== '\n') {
          this.getChar();
        }
      }
    } else if (this.nextChar === '[' && this.peekChar() === '#') {
      // Bracket multi-line comment: [# ... #]
      this.getChar(); // consume '['
      this.getChar(); // consume '#'
      let isClosed = false;
      while (this.charClass !== CharClasses.EOF) {
        if (this.nextChar === '#' && this.peekChar() === ']') {
          this.getChar(); // consume '#'
          this.getChar(); // consume ']'
          isClosed = true;
          break;
        }
        this.getChar();
      }
      if (!isClosed) {
        this.pendingTokens.push(createLexeme(Tokens.ERROR, '[#', startLine, startCol));
      }
    }
  }

  handleLineIndentation() {
    while (this.atLineStart && this.charClass !== CharClasses.EOF) {
      let indentCount = 0;
      let rawIndent = '';

      // bilangin ang leading spaces at tabs
      while (this.charClass !== CharClasses.EOF && (this.nextChar === ' ' || this.nextChar === '\t')) {
        rawIndent += this.nextChar;
        if (this.nextChar === ' ') indentCount++;
        else indentCount += 4;
        this.getChar();
      }

      // blank line: laktawan lang at manatiling atLineStart
      if (this.nextChar === '\n' || this.nextChar === '\r') {
        if (this.nextChar === '\r' && this.peekChar() === '\n') {
          this.getChar();
        }
        this.getChar();
        this.atLineStart = true;
        continue;
      }

      // comment-only line: i-skip ang comment at manatiling atLineStart
      if (this.nextChar === '#' || (this.nextChar === '[' && this.peekChar() === '#')) {
        this.skipComment();
        if (this.pendingTokens.length > 0) {
          this.atLineStart = false;
          break;
        }
        if (this.nextChar === '\n' || this.nextChar === '\r') {
          if (this.nextChar === '\r' && this.peekChar() === '\n') {
            this.getChar();
          }
          this.getChar();
        }
        this.atLineStart = true;
        continue;
      }

      if (this.charClass === CharClasses.EOF) {
        this.atLineStart = false;
        break;
      }

      // may code token sa linyang ito: i-compare ang indent sa stack
      const topIndent = this.indentStack[this.indentStack.length - 1];
      if (indentCount > topIndent) {
        this.indentStack.push(indentCount);
        this.pendingTokens.push(createLexeme(Tokens.INDENT, 'INDENT', this.charLine, 1));
      } else if (indentCount < topIndent) {
        if (!this.indentStack.includes(indentCount)) {
          this.pendingTokens.push(createLexeme(Tokens.ERROR, rawIndent, this.charLine, 1));
        } else {
          while (this.indentStack.length > 1 && this.indentStack[this.indentStack.length - 1] > indentCount) {
            this.indentStack.pop();
            this.pendingTokens.push(createLexeme(Tokens.DEDENT, 'DEDENT', this.charLine, 1));
          }
        }
      }

      this.atLineStart = false;
      break;
    }
  }

  // laktawan ang non-significant whitespaces at comments sa pagitan ng mga tokens
  getNonBlank() {
    while (this.charClass !== CharClasses.EOF) {
      if (this.nextChar === ' ' || this.nextChar === '\t') {
        this.getChar();
      } else if (this.nextChar === '\n' || this.nextChar === '\r') {
        if (this.nextChar === '\r' && this.peekChar() === '\n') {
          this.getChar();
        }
        this.atLineStart = true;
        this.getChar();
        this.handleLineIndentation();
        if (this.pendingTokens.length > 0) {
          break;
        }
      } else if (this.nextChar === '#' || (this.nextChar === '[' && this.peekChar() === '#')) {
        this.skipComment();
        if (this.pendingTokens.length > 0) {
          break;
        }
      } else {
        break;
      }
    }
  }

  // sub-automaton para sa identifiers, keywords, at noise words
  identifierAutomaton() {
    this.addChar();
    this.getChar();

    while (this.charClass === CharClasses.LETTER || this.charClass === CharClasses.DIGIT) {
      this.addChar();
      this.getChar();
    }

    const word = this.lexeme;
    let tokenType = Tokens.IDENTIFIER;
    let value = word;

    // O(1) keyword at noise word reduction lookup
    if (NOISE_WORDS[word]) {
      tokenType = Tokens.KEYWORD;
      value = NOISE_WORDS[word];
    } else if (KEYWORDS[word]) {
      tokenType = Tokens.KEYWORD;
    }

    return createLexeme(tokenType, value, this.tokenStartLine, this.tokenStartCol);
  }

  // unified sub-automaton para sa numeric literals (integers, floats, leading-dot floats, at scientific notation)
  numberAutomaton(startsWithDot = false) {
    let isFloat = startsWithDot;
    let hasLeadingZero = false;

    if (startsWithDot) {
      // Leading-dot float (e.g. .5, .25, .5e-3)
      this.addChar(); // consume '.'
      this.getChar();
      while (this.charClass === CharClasses.DIGIT) {
        this.addChar();
        this.getChar();
      }
      if (this.nextChar === '.') {
        this.consumeInvalidNumericTail();
        return createLexeme(Tokens.ERROR, this.lexeme, this.tokenStartLine, this.tokenStartCol);
      }
    } else {
      // Integer prefix
      this.addChar();
      this.getChar();
      while (this.charClass === CharClasses.DIGIT) {
        this.addChar();
        this.getChar();
      }

      hasLeadingZero = this.lexeme.length > 1 && this.lexeme.startsWith('0');

      // Fractional part check
      if (this.nextChar === '.') {
        const charAfterDot = this.peekChar();
        if (charAfterDot >= '0' && charAfterDot <= '9') {
          isFloat = true;
          this.addChar(); // consume '.'
          this.getChar();
          while (this.charClass === CharClasses.DIGIT) {
            this.addChar();
            this.getChar();
          }

          // Multiple decimal points (e.g. 10.5.2)
          if (this.nextChar === '.') {
            this.consumeInvalidNumericTail();
            return createLexeme(Tokens.ERROR, this.lexeme, this.tokenStartLine, this.tokenStartCol);
          }
        } else {
          // Trailing dot na walang digit (e.g. 10., 10.weight, 10..5)
          while (this.nextChar === '.') {
            this.addChar();
            this.getChar();
          }
          return createLexeme(Tokens.ERROR, this.lexeme, this.tokenStartLine, this.tokenStartCol);
        }
      }
    }

    // Scientific notation: e o E na may optional + o - (e.g. 1e-5, 2.5e3, .5e-3)
    if (this.nextChar === 'e' || this.nextChar === 'E') {
      this.addChar(); // consume 'e' o 'E'
      this.getChar();

      if (this.nextChar === '+' || this.nextChar === '-') {
        this.addChar(); // consume sign
        this.getChar();
      }

      let expDigits = 0;
      while (this.charClass === CharClasses.DIGIT) {
        this.addChar();
        this.getChar();
        expDigits++;
      }

      if (expDigits === 0) {
        return createLexeme(Tokens.ERROR, this.lexeme, this.tokenStartLine, this.tokenStartCol);
      }

      isFloat = true;

      // Disallow fractional exponents (e.g. 1e2.5, .5e2.5)
      if (this.nextChar === '.') {
        this.consumeInvalidNumericTail();
        return createLexeme(Tokens.ERROR, this.lexeme, this.tokenStartLine, this.tokenStartCol);
      }
    }

    // Disallow identifiers starting with digits / trailing letters attached (e.g. 123var, 10x, .5x)
    if (this.charClass === CharClasses.LETTER) {
      while (this.charClass === CharClasses.LETTER || this.charClass === CharClasses.DIGIT) {
        this.addChar();
        this.getChar();
      }
      return createLexeme(Tokens.ERROR, this.lexeme, this.tokenStartLine, this.tokenStartCol);
    }

    if (hasLeadingZero) {
      return createLexeme(Tokens.ERROR, this.lexeme, this.tokenStartLine, this.tokenStartCol);
    }

    return createLexeme(
      isFloat ? Tokens.FLOAT_LIT : Tokens.INTEGER_LIT,
      this.lexeme,
      this.tokenStartLine,
      this.tokenStartCol
    );
  }

  // sub-automaton para sa string ("...", """...""") at char ('a') literals
  stringAutomaton() {
    const quoteChar = this.nextChar;
    const isChar = quoteChar === "'";
    const isTriple = !isChar && this.peekChar(0) === '"' && this.peekChar(1) === '"';

    let isClosed = false;
    let charCount = 0;

    if (isTriple) {
      // Consume 3 opening double quotes
      this.addChar(); this.getChar();
      this.addChar(); this.getChar();
      this.addChar(); this.getChar();

      while (this.charClass !== CharClasses.EOF) {
        if (this.nextChar === '\\') {
          this.addChar();
          this.getChar();
          if (this.charClass !== CharClasses.EOF) {
            this.addChar();
            this.getChar();
          }
        } else if (
          this.nextChar === '"' &&
          this.peekChar(0) === '"' &&
          this.peekChar(1) === '"'
        ) {
          this.addChar(); this.getChar();
          this.addChar(); this.getChar();
          this.addChar(); this.getChar();
          isClosed = true;
          break;
        } else {
          this.addChar();
          this.getChar();
        }
      }
    } else {
      // Standard single-line string ("...") o char literal ('a')
      this.addChar();
      this.getChar();

      while (this.charClass !== CharClasses.EOF) {
        if (this.nextChar === '\\') {
          this.addChar();
          this.getChar();
          if (this.charClass !== CharClasses.EOF) {
            this.addChar();
            this.getChar();
            charCount++;
          }
        } else if (this.nextChar === quoteChar) {
          this.addChar();
          this.getChar();
          isClosed = true;
          break;
        } else if (this.nextChar === '\n' || this.nextChar === '\r') {
          break;
        } else {
          this.addChar();
          this.getChar();
          charCount++;
        }
      }
    }

    if (!isClosed || (isChar && charCount !== 1)) {
      return createLexeme(Tokens.ERROR, this.lexeme, this.tokenStartLine, this.tokenStartCol);
    }

    return createLexeme(
      isChar ? Tokens.CHAR_LIT : Tokens.STRING_LIT,
      this.lexeme,
      this.tokenStartLine,
      this.tokenStartCol
    );
  }

  // sub-automaton para sa operators at delimiters gamit ang deterministic lookahead
  lookup(ch) {
    switch (ch) {
      case '+': {
        this.addChar();
        this.getChar();
        if (this.nextChar === '+') {
          this.addChar();
          this.getChar();
          return createLexeme(Tokens.INCREMENT_OPERATOR, this.lexeme, this.tokenStartLine, this.tokenStartCol);
        }
        if (this.nextChar === '=') {
          this.addChar();
          this.getChar();
          return createLexeme(Tokens.ADD_ASSIGN_OPERATOR, this.lexeme, this.tokenStartLine, this.tokenStartCol);
        }
        return createLexeme(Tokens.PLUS_OPERATOR, this.lexeme, this.tokenStartLine, this.tokenStartCol);
      }

      case '-': {
        this.addChar();
        this.getChar();
        if (this.nextChar === '-') {
          this.addChar();
          this.getChar();
          return createLexeme(Tokens.DECREMENT_OPERATOR, this.lexeme, this.tokenStartLine, this.tokenStartCol);
        }
        if (this.nextChar === '=') {
          this.addChar();
          this.getChar();
          return createLexeme(Tokens.SUB_ASSIGN_OPERATOR, this.lexeme, this.tokenStartLine, this.tokenStartCol);
        }
        return createLexeme(Tokens.MINUS_OPERATOR, this.lexeme, this.tokenStartLine, this.tokenStartCol);
      }

      case '*': {
        this.addChar();
        this.getChar();
        if (this.nextChar === '*') {
          this.addChar();
          this.getChar();
          if (this.nextChar === '=') {
            this.addChar();
            this.getChar();
            return createLexeme(Tokens.EXP_ASSIGN_OPERATOR, this.lexeme, this.tokenStartLine, this.tokenStartCol);
          }
          return createLexeme(Tokens.EXPONENTIATION_OPERATOR, this.lexeme, this.tokenStartLine, this.tokenStartCol);
        }
        if (this.nextChar === '=') {
          this.addChar();
          this.getChar();
          return createLexeme(Tokens.MULT_ASSIGN_OPERATOR, this.lexeme, this.tokenStartLine, this.tokenStartCol);
        }
        return createLexeme(Tokens.MULTIPLICATION_OPERATOR, this.lexeme, this.tokenStartLine, this.tokenStartCol);
      }

      case '/': {
        this.addChar();
        this.getChar();
        if (this.nextChar === '/') {
          this.addChar();
          this.getChar();
          if (this.nextChar === '=') {
            this.addChar();
            this.getChar();
            return createLexeme(Tokens.FLOOR_DIV_ASSIGN_OPERATOR, this.lexeme, this.tokenStartLine, this.tokenStartCol);
          }
          return createLexeme(Tokens.FLOOR_DIV_OPERATOR, this.lexeme, this.tokenStartLine, this.tokenStartCol);
        }
        if (this.nextChar === '=') {
          this.addChar();
          this.getChar();
          return createLexeme(Tokens.DIV_ASSIGN_OPERATOR, this.lexeme, this.tokenStartLine, this.tokenStartCol);
        }
        return createLexeme(Tokens.DIVISION_OPERATOR, this.lexeme, this.tokenStartLine, this.tokenStartCol);
      }

      case '%': {
        this.addChar();
        this.getChar();
        if (this.nextChar === '=') {
          this.addChar();
          this.getChar();
          return createLexeme(Tokens.MOD_ASSIGN_OPERATOR, this.lexeme, this.tokenStartLine, this.tokenStartCol);
        }
        return createLexeme(Tokens.MODULO_OPERATOR, this.lexeme, this.tokenStartLine, this.tokenStartCol);
      }

      case '=': {
        this.addChar();
        this.getChar();
        if (this.nextChar === '=') {
          this.addChar();
          this.getChar();
          return createLexeme(Tokens.EQUAL_OPERATOR, this.lexeme, this.tokenStartLine, this.tokenStartCol);
        }
        if (this.nextChar === '>') {
          this.addChar();
          this.getChar();
          return createLexeme(Tokens.FLOW_LINK_OPERATOR, this.lexeme, this.tokenStartLine, this.tokenStartCol);
        }
        return createLexeme(Tokens.ASSIGNMENT_OPERATOR, this.lexeme, this.tokenStartLine, this.tokenStartCol);
      }

      case '<': {
        this.addChar();
        this.getChar();
        if (this.nextChar === '=') {
          this.addChar();
          this.getChar();
          if (this.nextChar === '>') {
            this.addChar();
            this.getChar();
            return createLexeme(Tokens.BIDIRECTIONAL_LINK_OPERATOR, this.lexeme, this.tokenStartLine, this.tokenStartCol);
          }
          return createLexeme(Tokens.LESS_THAN_OR_EQUAL_OPERATOR, this.lexeme, this.tokenStartLine, this.tokenStartCol);
        }
        return createLexeme(Tokens.LESS_THAN_OPERATOR, this.lexeme, this.tokenStartLine, this.tokenStartCol);
      }

      case '>': {
        this.addChar();
        this.getChar();
        if (this.nextChar === '=') {
          this.addChar();
          this.getChar();
          return createLexeme(Tokens.GREATER_THAN_OR_EQUAL_OPERATOR, this.lexeme, this.tokenStartLine, this.tokenStartCol);
        }
        return createLexeme(Tokens.GREATER_THAN_OPERATOR, this.lexeme, this.tokenStartLine, this.tokenStartCol);
      }

      case '^': {
        this.addChar();
        this.getChar();
        return createLexeme(Tokens.POWER_OPERATOR, this.lexeme, this.tokenStartLine, this.tokenStartCol);
      }

      case '!': {
        this.addChar();
        this.getChar();
        if (this.nextChar === '=') {
          this.addChar();
          this.getChar();
          return createLexeme(Tokens.NOT_EQUAL_OPERATOR, this.lexeme, this.tokenStartLine, this.tokenStartCol);
        }
        return createLexeme(Tokens.NOT_OPERATOR, this.lexeme, this.tokenStartLine, this.tokenStartCol);
      }

      // Dedicated block para sa period / leading-dot float
      case '.': {
        const charAfterDot = this.peekChar();
        if (charAfterDot >= '0' && charAfterDot <= '9') {
          return this.numberAutomaton(true);
        }
        this.addChar();
        this.getChar();
        return createLexeme(Tokens.DELIMITER, this.lexeme, this.tokenStartLine, this.tokenStartCol);
      }

      // Standard single-character delimiters (bracket comments [# ... #] ay nahawakan na sa getNonBlank/handleLineIndentation)
      case '[':
      case ']':
      case '(':
      case ')':
      case '{':
      case '}':
      case ',':
      case ':':
      case ';':
      case '@': {
        this.addChar();
        this.getChar();
        return createLexeme(Tokens.DELIMITER, this.lexeme, this.tokenStartLine, this.tokenStartCol);
      }

      default: {
        this.addChar();
        this.getChar();
        return createLexeme(Tokens.ERROR, this.lexeme, this.tokenStartLine, this.tokenStartCol);
      }
    }
  }

  // main lex() routine mula sa Robert Sebesta Chapter 4
  lex() {
    if (this.pendingTokens.length > 0) {
      return this.pendingTokens.shift();
    }

    if (this.atLineStart) {
      this.handleLineIndentation();
      if (this.pendingTokens.length > 0) {
        return this.pendingTokens.shift();
      }
    }

    this.getNonBlank();

    if (this.pendingTokens.length > 0) {
      return this.pendingTokens.shift();
    }

    // EOF handling: i-flush ang anumang unclosed indentation levels
    if (this.charClass === CharClasses.EOF) {
      if (this.indentStack.length > 1) {
        this.indentStack.pop();
        return createLexeme(Tokens.DEDENT, 'DEDENT', this.currentLine, 1);
      }
      return null;
    }

    this.lexeme = '';
    this.tokenStartLine = this.charLine;
    this.tokenStartCol = this.charCol;

    // Dispatch sa nararapat na sub-automaton base sa Sebesta character class
    switch (this.charClass) {
      case CharClasses.LETTER:
        return this.identifierAutomaton();

      case CharClasses.DIGIT:
        return this.numberAutomaton();

      case CharClasses.QUOTE:
        return this.stringAutomaton();

      default:
        return this.lookup(this.nextChar);
    }
  }
}

// main analyze() driver function
export function analyze(statement) {
  if (!statement || statement.length === 0) {
    return [];
  }

  const lexer = new LexicalAnalyzer(statement);
  const lexemes = [];
  let token = lexer.lex();

  while (token !== null) {
    lexemes.push(token);
    token = lexer.lex();
  }

  return lexemes;
}

export default analyze;
