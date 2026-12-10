import { useState, useCallback, useMemo, useRef } from 'react';
import { analyze } from '@lexer/analyzer.js';
import { Tokens } from '@lexer/tokens.js';
import { parse } from '@parser/parser.js';
import { parseCST } from '@cst/parser.js';
import { analyzeSemantics } from '@semantic/analyzer.js';

import '../styles/style.css';
import styles from '../styles/inlineStyles';
import '../styles/fonts.css';

import CodeEditor from './CodeEditor';
import TokenBreakdown from './tokenBreakdown';
import ResultsTable from './resultsTable';
import PlaintextOutput from './plaintextOutput';
import OutputBox  from './OutputBox';

import { MdDarkMode, MdOutlineLightMode } from 'react-icons/md';
import logo from '../assets/logo.svg';

function getTokenColor(token) {
  if (token && token.endsWith('_OPERATOR')) {
    return '#ffb072';
  }
  switch (token) {
    case Tokens.KEYWORD:
      return '#c39bff';
    case Tokens.IDENTIFIER:
      return '#6fd9a0';
    case Tokens.INTEGER_LIT:
    case Tokens.FLOAT_LIT:
    case Tokens.STRING_LIT:
    case Tokens.CHAR_LIT:
      return '#8ebcff';
    case Tokens.DELIMITER:
      return '#aab2c0';
    case Tokens.NEWLINE:
    case Tokens.INDENT:
    case Tokens.DEDENT:
      return '#38bdf8';
    case Tokens.ENDMARKER:
      return '#e879f9';
    case Tokens.ERROR:
      return '#ff8a7a';
    default:
      return '#ecebe6';
  }
}

function getTokenCategory(token) {
  if (token && token.endsWith('_OPERATOR')) {
    return 'operator';
  }
  switch (token) {
    case Tokens.KEYWORD:
      return 'keyword';
    case Tokens.IDENTIFIER:
      return 'identifier';
    case Tokens.INTEGER_LIT:
    case Tokens.FLOAT_LIT:
    case Tokens.STRING_LIT:
    case Tokens.CHAR_LIT:
      return 'literal';
    case Tokens.DELIMITER:
      return 'delimiter';
    case Tokens.NEWLINE:
      return 'newline';
    case Tokens.INDENT:
    case Tokens.DEDENT:
      return 'indentation';
    case Tokens.ENDMARKER:
      return 'endmarker';
    case Tokens.ERROR:
      return 'error';
    default:
      return 'unknown';
  }
}

export default function LexerInterface({ onAbout, setLightMode, setDarkMode }) {
  const [sourceCode, setSourceCode] = useState('');
  const [lexemes, setLexemes] = useState([]);
  const [isAnalyzed, setIsAnalyzed] = useState(false);
  const [selectedFilter, setSelectedFilter] = useState('all');
  const [copyMessage, setCopyMessage] = useState('');
  const [syntaxResult, setSyntaxResult] = useState(null);
  const [semanticResult, setSemanticResult] = useState(null);
  const [cstResult, setCstResult] = useState(null);

  const textareaRef = useRef(null);
  const gutterRef = useRef(null);

  const handleAnalyze = useCallback(() => {
    // Lexical Analysis
    const result = analyze(sourceCode);
    setLexemes(result);

    // Syntax Analysis
    const parsedResult = parse(result);
    setSyntaxResult(parsedResult);

    // Parse Tree (CST)
    setCstResult(parseCST(result));

    // Semantic Analysis
    if (parsedResult.valid && parsedResult.ast) {
      const semanticOutput = analyzeSemantics(parsedResult.ast);
      setSemanticResult(semanticOutput);
    } else {
      setSemanticResult(null);
    }

    setIsAnalyzed(true);
  }, [sourceCode]);

  const handleClear = useCallback(() => {
    setSourceCode('');
    setLexemes([]);
    setSyntaxResult(null);
    setIsAnalyzed(false);
    setSemanticResult(null);
    setCstResult(null);
}, []);

  const handleInputChange = useCallback((e) => {
    setSourceCode(e.target.value);
    setIsAnalyzed(false);
    setSyntaxResult(null);
    setSemanticResult(null);
    setCstResult(null);
}, []);

  const handleFileUpload = useCallback((e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (evt) => {
      const text = evt.target.result;
      setSourceCode(text);
      setIsAnalyzed(false);
      setSyntaxResult(null);
      setCstResult(null);
    };
    reader.readAsText(file);
    e.target.value = '';
  }, []);

  const handleJumpToError = useCallback((error) => {
    const textarea = textareaRef.current;
    if (!textarea || !error) return;

    const targetLine = Math.max(1, Number(error.line) || 1);
    const targetColumn = Math.max(1, Number(error.col) || 1);

    const lines = textarea.value.split('\n');

    const lineIndex = Math.min(targetLine - 1, lines.length - 1);
    const currentLine = lines[lineIndex];

    // Calculate the character offset at the beginning of the target line.
    const lineStart = lines
      .slice(0, lineIndex)
      .reduce((total, line) => total + line.length + 1, 0);

    // Prevent the cursor from exceeding the line's length.
    const columnOffset = Math.min(targetColumn - 1, currentLine.length);

    const position = lineStart + columnOffset;

    textarea.focus();
    textarea.setSelectionRange(position, position);

    // Scroll to the target line.
    textarea.scrollTop = lineIndex * 24;

  }, []);

  const handleScroll = useCallback(() => {}, []);

  const handleKeyDown = useCallback(
    (e) => {
      if (e.key === 'Tab') {
        e.preventDefault();
        const textarea = e.currentTarget;
        textarea.setRangeText(
          '\t',
          textarea.selectionStart,
          textarea.selectionEnd,
          'end'
        );
        setSourceCode(textarea.value);
        setIsAnalyzed(false);
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        handleAnalyze();
      }
    },
    [handleAnalyze]
  );

  const stats = useMemo(() => {
    let keywords = 0;
    let identifiers = 0;
    let literals = 0;
    let operators = 0;
    let delimiters = 0;
    let newlines = 0;
    let endmarkers = 0;
    let errors = 0;

    for (const lex of lexemes) {
      const cat = getTokenCategory(lex.token);
      if (cat === 'keyword') keywords++;
      else if (cat === 'identifier') identifiers++;
      else if (cat === 'literal') literals++;
      else if (cat === 'operator') operators++;
      else if (cat === 'delimiter' || cat === 'indentation') delimiters++;
      else if (cat === 'newline') newlines++;
      else if (cat === 'endmarker') endmarkers++;
      else if (cat === 'error') errors++;
    }

    return {
      total: lexemes.length,
      keywords,
      identifiers,
      literals,
      operators,
      delimiters,
      newlines,
      endmarkers,
      errors,
    };
  }, [lexemes]);

  const filteredLexemes = useMemo(() => {
    if (selectedFilter === 'all') return lexemes;
    if (selectedFilter === 'error') return lexemes.filter((l) => l.token === Tokens.ERROR);
    return lexemes.filter((l) => {
      const cat = getTokenCategory(l.token);
      return cat === selectedFilter;
    });
  }, [lexemes, selectedFilter]);

  const handleCopy = useCallback(async () => {
    const listToCopy = filteredLexemes.length > 0 ? filteredLexemes : lexemes;
    const plainText = listToCopy
      .map(
        (lex) =>
          `${String(lex.value).padEnd(20)} : ${lex.token.padEnd(15)} [Line ${lex.line}, Col ${lex.col}]`
      )
      .join('\n');
    try {
      await navigator.clipboard.writeText(plainText);
      setCopyMessage('Copied!');
    } catch {
      setCopyMessage('Copy failed — select text manually.');
    }
    setTimeout(() => setCopyMessage(''), 2000);
  }, [filteredLexemes, lexemes]);

  const lineCount = useMemo(() => {
    if (!sourceCode) return 1;
    return sourceCode.split('\n').length;
  }, [sourceCode]);

  const labelStyle = {
    fontWeight: "bold",
    fontSize: "1.1rem",
    marginBlockEnd: "0.5rem"
  };

  return (
    <div style={styles.page} className="lexer-page">
      <div className="container-flex header-group">
        <header style={styles.header} className="header-flex">
          <div><img className="logo" src={logo} alt="Logo" /></div>
          <div>
            <h1 style={styles.title} className="title">ScaleMAXXING</h1>
            <p style={styles.subtitle}>A unit-aware language by PPL - Group 4</p>
          </div>
        </header>

        <div className="right-settings">
          <button onClick={onAbout}>About Us</button>
          <div className="header-group container-button">
            <button className="light" onClick={setLightMode}><MdOutlineLightMode /></button>
            <button className="dark" onClick={setDarkMode}><MdDarkMode /></button>
          </div>
        </div>
      </div>

      <div className="main-container">
        <CodeEditor
          gutterRef={gutterRef}
          lineCount={lineCount}
          textareaRef={textareaRef}
          sourceCode={sourceCode}
          handleInputChange={handleInputChange}
          handleScroll={handleScroll}
          handleKeyDown={handleKeyDown}
          handleAnalyze={handleAnalyze}
          handleFileUpload={handleFileUpload}
          handleClear={handleClear}
          isAnalyzed={isAnalyzed}
          stats={stats}
          errors={isAnalyzed ? (syntaxResult?.errors || []) : []}
        />
        <div className='flex flex-col gap-8 md:flex-row'>

          {/* LEFT SECTION */}
          <section className='flex-1'>
            <h3 style={labelStyle}>Lexemes & Tokens</h3>
            <TokenBreakdown
              isAnalyzed={isAnalyzed}
              lexemes={lexemes}
              stats={stats}
              setSelectedFilter={setSelectedFilter}
              selectedFilter={selectedFilter}
            />

            <ResultsTable
              isAnalyzed={isAnalyzed}
              sourceCode={sourceCode}
              handleAnalyze={handleAnalyze}
              lexemes={lexemes}
              filteredLexemes={filteredLexemes}
              selectedFilter={selectedFilter}
              getTokenColor={getTokenColor}
              getTokenCategory={getTokenCategory}
            />

            <PlaintextOutput
              isAnalyzed={isAnalyzed}
              lexemes={lexemes}
              filteredLexemes={filteredLexemes}
              selectedFilter={selectedFilter}
              handleCopy={handleCopy}
              copyMessage={copyMessage}
            />
          </section>

          {/* RIGHT SECTION */}
          <section className='flex-1'>
              <h3 style={labelStyle}>Syntax & Semantics</h3>
              <OutputBox
                syntaxResult={syntaxResult}
                cstResult={cstResult}
                semanticResult={semanticResult}
                isAnalyzed={isAnalyzed}
                onJumpToError={handleJumpToError}
              />
          </section>
        </div>

      </div>
    </div>
  );
}
