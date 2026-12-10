
import React, { useRef } from 'react';
import '../styles/style.css';
import styles from '../styles/inlineStyles';

function CodeEditor({
  gutterRef, lineCount, textareaRef, sourceCode, handleInputChange,
  handleScroll, handleKeyDown, handleAnalyze, handleFileUpload, handleClear,
  isAnalyzed, stats, errors = []
}) {
  const displayedErrors = errors.slice(0, 1);
  const errorLines = new Set(
    displayedErrors.map(error => Number(error.line)).filter(Number.isFinite)
  );

  const LINE_HEIGHT = 24;
  const EDITOR_PADDING_TOP = 12;

  const overlayRef = useRef(null);
  const gutterContentRef = useRef(null);

  const syncScroll = (event) => {
    const { scrollTop, scrollLeft } = event.target;

    // Synchronize the gutter with the textarea.
    if (gutterContentRef.current) {
      gutterContentRef.current.style.transform =
        `translate3d(0, -${scrollTop}px, 0)`;
    }

    // Synchronize the error indicators.
    if (overlayRef.current) {
      overlayRef.current.style.transform =
        `translate3d(${-scrollLeft}px, -${scrollTop}px, 0)`;
    }

    handleScroll?.(event);
  };

  return (
    <div>
      <div style={{ ...styles.editorContainer, position: 'relative' }}>

        {/* Error highlighting overlay */}
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            inset: 0,
            pointerEvents: 'none',
            zIndex: 3,
            overflow: 'hidden',
            marginLeft: '52px',
            fontFamily: 'ui-monospace, Menlo, Consolas, monospace',
            fontSize: '0.9rem',
            lineHeight: `${LINE_HEIGHT}px`,
          }}
        >
          {/* This inner element moves when the textarea scrolls */}
          <div
            ref={overlayRef}
            style={{
              position: 'absolute',
              inset: 0,
              willChange: 'transform',
            }}
          >
            {displayedErrors.map((error, index) => {
              const line = Number(error.line);
              const col = Math.max(1, Number(error.col) || 1);

              if (!Number.isFinite(line) || line < 1) return null;

              const sourceLine = sourceCode.split('\n')[line - 1] || '';
              const charIndex = Math.min(
                col - 1,
                Math.max(0, sourceLine.length - 1)
              );
              const errorCharacter = sourceLine[charIndex] || '\u00A0';

              return (
                <React.Fragment key={`${line}-${col}-${index}`}>
                  {/* Red line highlight */}
                  <div
                    style={{
                      position: 'absolute',
                      left: 0,
                      right: 0,
                      top: `${EDITOR_PADDING_TOP + (line - 1) * LINE_HEIGHT}px`,
                      height: `${LINE_HEIGHT}px`,
                      background: 'rgba(239, 68, 68, 0.13)',
                      borderTop: '1px solid rgba(239, 68, 68, 0.22)',
                      borderBottom: '1px solid rgba(239, 68, 68, 0.22)',
                    }}
                  />

                  {/* Red wavy underline */}
                  <span
                    style={{
                      position: 'absolute',
                      top: `${EDITOR_PADDING_TOP + (line - 1) * LINE_HEIGHT}px`,
                      left: `calc(14px + ${charIndex}ch)`,
                      display: 'inline-block',
                      width: '1ch',
                      height: `${LINE_HEIGHT}px`,
                      color: 'transparent',
                      fontFamily: 'ui-monospace, Menlo, Consolas, monospace',
                      fontSize: '0.9rem',
                      lineHeight: `${LINE_HEIGHT}px`,
                      textDecorationLine: 'underline',
                      textDecorationStyle: 'wavy',
                      textDecorationColor: '#f87171',
                      textDecorationThickness: '1.5px',
                      textUnderlineOffset: '2px',
                      whiteSpace: 'pre',
                      pointerEvents: 'none',
                    }}
                  >
                    {errorCharacter === '\t' ? ' ' : errorCharacter}
                  </span>
                </React.Fragment>
              );
            })}
          </div>
        </div>

        {/* Line number gutter */}
        <div
          ref={gutterRef}
          style={{
            ...styles.gutter,
            position: 'relative',
            zIndex: 2,
          }}
        >
          <div
            ref={gutterContentRef}
            style={{ willChange: 'transform' }}
          >
            {Array.from({ length: lineCount }, (_, i) => {
              const line = i + 1;
              const hasError = errorLines.has(line);

              return (
                <div
                  key={line}
                  style={{
                    ...styles.gutterLine,
                    color: hasError ? '#f87171' : undefined,
                    background: hasError
                      ? 'rgba(239, 68, 68, 0.16)'
                      : undefined,
                    fontWeight: hasError ? 700 : undefined,
                  }}
                >
                  {hasError && (
                    <span style={{
                      marginRight: 5,
                      color: '#ef4444'
                    }}>
                      ➜
                    </span>
                  )}
                  {line}
                </div>
              );
            })}
          </div>
        </div>

        {/* Editable textarea */}
        <textarea
          ref={textareaRef}
          value={sourceCode}
          onChange={handleInputChange}
          onScroll={syncScroll}
          onKeyDown={handleKeyDown}
          placeholder="Type or paste ScaleMAXXING code here, or upload a .txt test file..."
          spellCheck={false}
          wrap="off"
          style={{
            ...styles.textarea,
            position: 'relative',
            zIndex: 2,
            backgroundColor: 'transparent',
            lineHeight: `${LINE_HEIGHT}px`,
          }}
        />
      </div>

      {/* Toolbar */}
      <div style={styles.toolbar}>
        <button
          onClick={handleAnalyze}
          style={{ ...styles.button, ...styles.buttonPrimary }}
        >
          Analyze
        </button>

        <label style={styles.button}>
          Upload .txt
          <input
            type="file"
            accept=".scx"
            onChange={handleFileUpload}
            style={{ display: 'none' }}
          />
        </label>

        <button onClick={handleClear} style={styles.button}>
          Clear
        </button>

        <span style={styles.statusIndicator}>
          {!isAnalyzed && sourceCode.trim().length > 0 && (
            <span style={styles.pendingBadge}>
              Analysis pending — click Analyze
            </span>
          )}

          {isAnalyzed && (
            <span style={styles.analyzedBadge}>
              {stats.total} token{stats.total !== 1 ? 's' : ''} emitted
            </span>
          )}
        </span>
      </div>
    </div>
  );
}

export default CodeEditor;