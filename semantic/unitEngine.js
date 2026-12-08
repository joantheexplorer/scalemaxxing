// bakanteng unit map para sa mga dimensionless / pure values
export function emptyUnit() {
  return {};
}

// shallow copy ng unit map para di mabago yung original symbol entry
export function cloneUnit(unitMap) {
  return { ...unitMap };
}

// check kung walang physical dimensions yung unit map
export function isDimensionless(unitMap) {
  return !unitMap || Object.keys(unitMap).length === 0;
}

// pagsamahin dalawang unit map (sign = 1 pag multiply, -1 pag divide; delete pag nag-0)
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

// unit multiplication at division helpers
export function multiplyUnits(a, b) {
  return combineUnits(a, b, 1);
}

export function divideUnits(a, b) {
  return combineUnits(a, b, -1);
}

// i-scale lahat ng base unit exponents kapag ni-raise sa integer power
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

// check kung parehong-pareho yung base units at exponents ng dalawang unit map
export function unitsEqual(a, b) {
  const keysA = Object.keys(a || {});
  const keysB = Object.keys(b || {});
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if (a[key] !== b[key]) return false;
  }
  return true;
}

// gawing readable unit string (e.g. kg*m/s^2, 1/s) o null pag dimensionless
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

// format ng unit na may brackets para sa error messages
export function formatUnitLabel(unitMap) {
  const formatted = formatUnit(unitMap);
  return formatted ? `[${formatted}]` : 'dimensionless';
}

// palitan ng canonical base units kapag custom unit tulad ng Velocity -> m/s
function resolveUnitAtom(name, unitRegistry) {
  if (name === 'pure') return emptyUnit();
  if (unitRegistry && unitRegistry.has(name)) {
    return cloneUnit(unitRegistry.get(name));
  }
  return { [name]: 1 };
}

// kunin lahat ng unit identifiers sa ast para mahuli yung circular custom units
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

// i-evaluate yung unit expression ast (kasama negative/positive exponents tulad ng s^-1) sa unit map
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
      let exp = 1;
      if (node.right?.type === 'Literal') {
        exp = Number(node.right.value);
      } else if (node.right?.type === 'UnaryExpression' && node.right.argument?.type === 'Literal') {
        exp = (node.right.operator === '-' ? -1 : 1) * Number(node.right.argument.value);
      }
      return powerUnit(left, exp);
    }
  }
  return emptyUnit();
}

// i-parse yung unit string galing DimDeclaration.unit kasama ang signed exponents tulad ng s^-1 o s^+2
export function parseUnitString(unitStr, unitRegistry) {
  if (!unitStr || typeof unitStr !== 'string') return emptyUnit();

  const tokens = [];
  for (const [tok] of unitStr.matchAll(/\*\*|[*/()^+-]|\d+|[A-Za-z_]\w*/g)) {
    if (tok === '**' || tok === '^') tokens.push({ kind: 'POW', value: tok });
    else if (tok[0] >= '0' && tok[0] <= '9') tokens.push({ kind: 'INT', value: Number(tok) });
    else if (/[A-Za-z_]/.test(tok[0])) tokens.push({ kind: 'ID', value: tok });
    else tokens.push({ kind: tok, value: tok });
  }

  let pos = 0;
  const peek = () => tokens[pos] || null;
  const advance = () => tokens[pos++] || null;

  // i-combine yung * at / terms left-to-right
  function parseExpr() {
    let left = parseTerm();
    while (peek() && (peek().kind === '*' || peek().kind === '/')) {
      const op = advance().kind;
      const right = parseTerm();
      left = op === '*' ? multiplyUnits(left, right) : divideUnits(left, right);
    }
    return left;
  }

  // i-parse yung unit atom o parenthesized group at optional signed exponent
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
      if (peek()?.kind === '-' || peek()?.kind === '+') {
        if (advance().kind === '-') sign = -1;
      }
      if (peek()?.kind === 'INT') {
        return powerUnit(base, sign * advance().value);
      }
    }
    return base;
  }

  return parseExpr();
}
