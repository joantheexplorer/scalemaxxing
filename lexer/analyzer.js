import {
  Tokens,
  KEYWORDS,
  NOISE_WORDS,
  createLexeme,
} from './tokens.js';

export const CharClasses = Object.freeze({
  LETTER: 'LETTER',
  DIGIT: 'DIGIT',
  OPERATOR: 'OPERATOR',
  DELIMITER: 'DELIMITER',
  QUOTE: 'QUOTE',
  UNKNOWN: 'UNKNOWN',
  EOF: 'EOF',
});

export class LexicalAnalyzer {
  constructor(statement) {
    this.input = statement || '';
    if (this.input.charCodeAt(0) === 0xFEFF) {
      this.input = this.input.slice(1);
    }
    this.length = this.input.length;
    this.index = 0;

    this.nextChar = '';
    this.charClass = CharClasses.EOF;
    this.lexeme = '';

    this.currentLine = 1;
    this.currentCol = 1;
    this.tokenStartLine = 1;
    this.tokenStartCol = 1;

    this.indentStack = [0];
    this.atLineStart = true;
    this.hasTokensOnLine = false;
    this.pendingTokens = [];

    this.getChar();
  }

  getChar() {
    if (this.index < this.length) {
      this.nextChar = this.input.charAt(this.index);
      this.charLine = this.currentLine;
      this.charCol = this.currentCol;
      this.index++;

      if (this.nextChar === '\n') {
        this.currentLine++;
        this.currentCol = 1;
      } else if (this.nextChar === '\r') {
        // Let the following \n increment the line on CRLF files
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

  peekChar(offset = 0) {
    const target = this.index + offset;
    return target < this.length ? this.input.charAt(target) : '';
  }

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

  addChar() {
    this.lexeme += this.nextChar;
  }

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

  skipComment() {
    const startLine = this.charLine;
    const startCol = this.charCol;

    if (this.nextChar === '#') {
      if (this.peekChar() === '*') {
        this.getChar();
        this.getChar();
        let isClosed = false;
        while (this.charClass !== CharClasses.EOF) {
          if (this.nextChar === '*' && this.peekChar() === '#') {
            this.getChar();
            this.getChar();
            isClosed = true;
            break;
          }
          this.getChar();
        }
        if (!isClosed) {
          this.pendingTokens.push(createLexeme(Tokens.ERROR, '#*', startLine, startCol));
        }
      } else {
        while (this.charClass !== CharClasses.EOF && this.nextChar !== '\n') {
          this.getChar();
        }
      }
    } else if (this.nextChar === '[' && this.peekChar() === '#') {
      this.getChar();
      this.getChar();
      let isClosed = false;
      while (this.charClass !== CharClasses.EOF) {
        if (this.nextChar === '#' && this.peekChar() === ']') {
          this.getChar();
          this.getChar();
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

      while (this.charClass !== CharClasses.EOF && (this.nextChar === ' ' || this.nextChar === '\t')) {
        rawIndent += this.nextChar;
        if (this.nextChar === ' ') indentCount++;
        else indentCount += 4;
        this.getChar();
      }

      // Skip blank and comment-only lines so they don't trigger INDENT/DEDENT
      if (this.nextChar === '\n' || this.nextChar === '\r') {
        if (this.nextChar === '\r' && this.peekChar() === '\n') {
          this.getChar();
        }
        this.getChar();
        this.atLineStart = true;
        continue;
      }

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

  getNonBlank() {
    while (this.charClass !== CharClasses.EOF) {
      if (this.nextChar === ' ' || this.nextChar === '\t') {
        this.getChar();
      } else if (this.nextChar === '\n' || this.nextChar === '\r') {
        if (this.hasTokensOnLine) {
          this.pendingTokens.push(
            createLexeme(Tokens.NEWLINE, 'NEWLINE', this.charLine, this.charCol)
          );
          this.hasTokensOnLine = false;
        }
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

    if (NOISE_WORDS[word]) {
      tokenType = Tokens.KEYWORD;
      value = NOISE_WORDS[word];
    } else if (KEYWORDS[word]) {
      tokenType = Tokens.KEYWORD;
    }

    return createLexeme(tokenType, value, this.tokenStartLine, this.tokenStartCol);
  }

  numberAutomaton(startsWithDot = false) {
    let isFloat = startsWithDot;
    let hasLeadingZero = false;

    if (startsWithDot) {
      this.addChar();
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
      this.addChar();
      this.getChar();
      while (this.charClass === CharClasses.DIGIT) {
        this.addChar();
        this.getChar();
      }

      hasLeadingZero = this.lexeme.length > 1 && this.lexeme.startsWith('0');

      if (this.nextChar === '.') {
        const charAfterDot = this.peekChar();
        if (charAfterDot >= '0' && charAfterDot <= '9') {
          isFloat = true;
          this.addChar();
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
          // Reject trailing dot with no fractional digits (e.g. 10., 10.weight, 10..5)
          while (this.nextChar === '.') {
            this.addChar();
            this.getChar();
          }
          return createLexeme(Tokens.ERROR, this.lexeme, this.tokenStartLine, this.tokenStartCol);
        }
      }
    }

    if (this.nextChar === 'e' || this.nextChar === 'E') {
      this.addChar();
      this.getChar();

      if (this.nextChar === '+' || this.nextChar === '-') {
        this.addChar();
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

      // Exponents must be integers (reject e.g. 1e2.5)
      if (this.nextChar === '.') {
        this.consumeInvalidNumericTail();
        return createLexeme(Tokens.ERROR, this.lexeme, this.tokenStartLine, this.tokenStartCol);
      }
    }

    // Rule d: identifiers cannot start with a digit (e.g. 123var, 10x)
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

  stringAutomaton() {
    const quoteChar = this.nextChar;
    const isChar = quoteChar === "'";
    const isTriple = !isChar && this.peekChar(0) === '"' && this.peekChar(1) === '"';

    let isClosed = false;
    let charCount = 0;

    if (isTriple) {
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

      // Isolated from other delimiters so only '.' followed by a digit starts a float
      case '.': {
        const charAfterDot = this.peekChar();
        if (charAfterDot >= '0' && charAfterDot <= '9') {
          return this.numberAutomaton(true);
        }
        this.addChar();
        this.getChar();
        return createLexeme(Tokens.DELIMITER, this.lexeme, this.tokenStartLine, this.tokenStartCol);
      }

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

    // Flush any remaining open indentation levels at EOF
    if (this.charClass === CharClasses.EOF) {
      if (this.hasTokensOnLine) {
        this.hasTokensOnLine = false;
        return createLexeme(Tokens.NEWLINE, 'NEWLINE', this.charLine, this.charCol);
      }
      if (this.indentStack.length > 1) {
        this.indentStack.pop();
        return createLexeme(Tokens.DEDENT, 'DEDENT', this.currentLine, 1);
      }
      return null;
    }

    this.lexeme = '';
    this.tokenStartLine = this.charLine;
    this.tokenStartCol = this.charCol;
    this.hasTokensOnLine = true;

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
