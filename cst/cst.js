const LAYOUT_TOKENS = new Set(['NEWLINE', 'INDENT', 'DEDENT', 'ENDMARKER']);

// terminal cst node para sa isang lexeme galing lexer
export function tokenNode(lexeme) {
  const valueLen = LAYOUT_TOKENS.has(lexeme.token) ? 0 : String(lexeme.value ?? '').length;
  return {
    kind: 'token',
    token: lexeme.token,
    value: lexeme.value,
    line: lexeme.line,
    col: lexeme.col,
    start: { line: lexeme.line, col: lexeme.col },
    end: { line: lexeme.line, col: lexeme.col + valueLen },
  };
}

// kunin yung start at end span mula sa mga child nodes
function computeSpan(children) {
  let firstStart = null;
  let lastEnd = null;
  for (const child of children) {
    if (!firstStart && child.start) {
      firstStart = { ...child.start };
    }
    if (child.end) {
      lastEnd = { ...child.end };
    }
  }
  return { start: firstStart, end: lastEnd };
}

// non-terminal grammar rule node ng cst
export function ruleNode(type, children = []) {
  const filtered = children.filter(Boolean);
  const { start, end } = computeSpan(filtered);
  return {
    kind: 'rule',
    type,
    children: filtered,
    start,
    end,
  };
}

// error cst node na nagtatago ng recovered tokens o fallback position
export function errorNode(message, children = [], fallbackPos = null) {
  const filtered = children.filter(Boolean);
  const span = computeSpan(filtered);
  const pos = fallbackPos ? { line: fallbackPos.line, col: fallbackPos.col } : null;
  return {
    kind: 'error',
    type: 'ErrorNode',
    message,
    children: filtered,
    start: span.start ?? pos,
    end: span.end ?? pos,
  };
}

// kolektahin lahat ng terminal tokens in pre-order para sa lossless check
export function collectTokens(node, out = []) {
  if (!node) return out;
  if (node.kind === 'token') {
    out.push({
      token: node.token,
      value: node.value,
      line: node.line,
      col: node.col,
    });
    return out;
  }
  if (Array.isArray(node.children)) {
    for (const child of node.children) {
      collectTokens(child, out);
    }
  }
  return out;
}

function formatSpan(node) {
  if (!node.start || !node.end) return '';
  return ` [${node.start.line}:${node.start.col}-${node.end.line}:${node.end.col}]`;
}

function formatNodeLabel(node) {
  if (node.kind === 'token') {
    if (LAYOUT_TOKENS.has(node.token)) {
      return `${node.token} (${node.line}:${node.col})`;
    }
    return `${node.token} ${JSON.stringify(node.value)} (${node.line}:${node.col})`;
  }
  if (node.kind === 'error') {
    return `ErrorNode: ${node.message}${formatSpan(node)}`;
  }
  return `${node.type}${formatSpan(node)}`;
}

// i-render yung cst bilang readable box-drawing tree string
export function formatCST(node) {
  if (!node) return '';
  const lines = [formatNodeLabel(node)];

  function walk(children, prefix) {
    if (!Array.isArray(children)) return;
    for (let i = 0; i < children.length; i++) {
      const child = children[i];
      const isLast = i === children.length - 1;
      const connector = isLast ? '└── ' : '├── ';
      lines.push(`${prefix}${connector}${formatNodeLabel(child)}`);
      if (child.kind !== 'token' && Array.isArray(child.children) && child.children.length > 0) {
        walk(child.children, prefix + (isLast ? '    ' : '│   '));
      }
    }
  }

  if (node.kind !== 'token') {
    walk(node.children, '');
  }
  return lines.join('\n');
}
