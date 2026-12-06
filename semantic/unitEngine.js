export function emptyUnit() {
  return {};
}

export function cloneUnit(unitMap) {
  return { ...unitMap };
}

export function isDimensionless(unitMap) {
  return !unitMap || Object.keys(unitMap).length === 0;
}

// pagsamahin yung dalawang unit map; sign = 1 pag multiply, -1 pag divide at tanggalin pag nag-0
function combineUnits(a, b, sign) {
  const result = { ...(a || {}) };
  for (const [base, exp] of Object.entries(b || {})) {
    const next = (result[base] || 0) + sign * exp;
    if (next === 0) {
      delete result[base];
    } else {
      result[base] = next;
    }
  }
  return result;
}

export function multiplyUnits(a, b) {
  return combineUnits(a, b, 1);
}

export function divideUnits(a, b) {
  return combineUnits(a, b, -1);
}

export function powerUnit(unitMap, exponent) {
  if (exponent === 0 || isDimensionless(unitMap)) {
    return emptyUnit();
  }
  const result = {};
  for (const [base, exp] of Object.entries(unitMap)) {
    result[base] = exp * exponent;
  }
  return result;
}

export function unitsEqual(a, b) {
  const keysA = Object.keys(a || {});
  const keysB = Object.keys(b || {});
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if (a[key] !== b[key]) return false;
  }
  return true;
}

// gawing readable string yung unit map (e.g. kg*m/s^2) o null pag dimensionless
export function formatUnit(unitMap) {
  if (isDimensionless(unitMap)) return null;

  // hiwalayin yung positive exponents sa numerator at negative sa denominator
  const num = [];
  const den = [];
  for (const key of Object.keys(unitMap).sort()) {
    const exp = unitMap[key];
    if (exp > 0) {
      num.push(exp === 1 ? key : `${key}^${exp}`);
    } else if (exp < 0) {
      const absExp = -exp;
      den.push(absExp === 1 ? key : `${key}^${absExp}`);
    }
  }

  const numStr = num.length > 0 ? num.join('*') : '1';
  if (den.length === 0) return numStr;
  const denStr = den.length > 1 ? `(${den.join('*')})` : den[0];
  return `${numStr}/${denStr}`;
}

export function formatUnitLabel(unitMap) {
  const formatted = formatUnit(unitMap);
  return formatted ? `[${formatted}]` : 'dimensionless';
}

// palitan ng base units kung custom unit tulad ng Velocity -> m/s
function resolveUnitAtom(name, unitRegistry) {
  if (name === 'pure') return emptyUnit();
  if (unitRegistry && unitRegistry.has(name)) {
    return cloneUnit(unitRegistry.get(name));
  }
  return { [name]: 1 };
}

// kunin lahat ng unit identifier names sa loob ng unit expression ast (pang-check ng self-ref)
export function collectUnitIdentifiers(node, out = new Set()) {
  if (!node || typeof node !== 'object') return out;
  if (node.type === 'Identifier') {
    out.add(node.name);
  } else if (node.type === 'BinaryExpression') {
    collectUnitIdentifiers(node.left, out);
    collectUnitIdentifiers(node.right, out);
  }
  return out;
}

// i-evaluate yung ast ng unit expression (m/s, kg*m/(s*s), s^2) papuntang canonical unit map
export function evaluateUnitAst(node, unitRegistry) {
  if (!node) return emptyUnit();
  if (node.type === 'Identifier') {
    return resolveUnitAtom(node.name, unitRegistry);
  }
  if (node.type === 'BinaryExpression') {
    const left = evaluateUnitAst(node.left, unitRegistry);
    if (node.operator === '*') return multiplyUnits(left, evaluateUnitAst(node.right, unitRegistry));
    if (node.operator === '/') return divideUnits(left, evaluateUnitAst(node.right, unitRegistry));
    if (node.operator === '^' || node.operator === '**') {
      const exp = node.right?.type === 'Literal' ? Number(node.right.value) : 1;
      return powerUnit(left, exp);
    }
  }
  return emptyUnit();
}

// string yung binibigay ng parser sa DimDeclaration.unit kaya kailangan i-parse pabalik sa unit map
export function parseUnitString(unitStr, unitRegistry) {
  if (!unitStr || typeof unitStr !== 'string') return emptyUnit();

  const tokens = [];
  for (const [tok] of unitStr.matchAll(/\*\*|[*/()^-]|\d+|[A-Za-z_]\w*/g)) {
    if (tok === '**' || tok === '^') tokens.push({ kind: 'POW', value: tok });
    else if (tok[0] >= '0' && tok[0] <= '9') tokens.push({ kind: 'INT', value: Number(tok) });
    else if (/[A-Za-z_]/.test(tok[0])) tokens.push({ kind: 'ID', value: tok });
    else tokens.push({ kind: tok, value: tok });
  }

  let pos = 0;
  const peek = () => tokens[pos] || null;
  const advance = () => tokens[pos++] || null;

  function parseExpr() {
    let left = parseTerm();
    while (peek() && (peek().kind === '*' || peek().kind === '/')) {
      const op = advance().kind;
      const right = parseTerm();
      left = op === '*' ? multiplyUnits(left, right) : divideUnits(left, right);
    }
    return left;
  }

  function parseTerm() {
    let base = emptyUnit();
    if (peek()?.kind === '(') {
      advance();
      base = parseExpr();
      if (peek()?.kind === ')') advance();
    } else if (peek()?.kind === 'ID') {
      base = resolveUnitAtom(advance().value, unitRegistry);
    } else if (peek()?.kind === 'INT') {
      advance();
    }

    if (peek()?.kind === 'POW') {
      advance();
      let sign = 1;
      if (peek()?.kind === '-') {
        sign = -1;
        advance();
      }
      if (peek()?.kind === 'INT') {
        return powerUnit(base, sign * advance().value);
      }
    }
    return base;
  }

  return parseExpr();
}
