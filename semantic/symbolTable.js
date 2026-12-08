import {
  emptyUnit,
  cloneUnit,
  isDimensionless,
  formatUnit,
} from './unitEngine.js';

const WEIGHTABLE_KINDS = new Set(['dim', 'bind', 'flow']);
const READABLE_WEIGHT_KINDS = new Set(['dim', 'bind', 'flow', 'weight']);

// check kung numeric primitive (int o float)
export function isNumericType(type) {
  return type === 'int' || type === 'float';
}

// standard return shape ng expression evaluation
export function makeExprResult(type = 'unknown', unit = emptyUnit(), extra = {}) {
  return {
    type,
    unit,
    constValue: null,
    hasError: false,
    ...extra,
  };
}

// error sentinel para di na mag-cascade sa parent expressions
export function makeErrorResult(type = 'unknown') {
  return makeExprResult(type, emptyUnit(), { hasError: true });
}

// shared semantic state: scopes, custom units, link dependency graph, symbol table, at errors
export class SemanticContext {
  constructor() {
    this.scopes = [new Map()];
    this.unitRegistry = new Map();
    this.linkDeps = new Map();
    this.symbolTable = [];
    this.errors = [];
  }

  // scope stack management
  currentScope() {
    return this.scopes[this.scopes.length - 1];
  }

  enterScope() {
    this.scopes.push(new Map());
  }

  exitScope() {
    if (this.scopes.length > 1) {
      this.scopes.pop();
    }
  }

  // hanapin yung symbol mula pinakaloob na scope palabas hanggang global
  lookup(name) {
    for (let i = this.scopes.length - 1; i >= 0; i--) {
      if (this.scopes[i].has(name)) {
        return this.scopes[i].get(name);
      }
    }
    return null;
  }

  // idagdag yung semantic error sa list na may 1-based line at col
  recordError(line, col, message) {
    this.errors.push({
      line: line ?? 1,
      col: col ?? 1,
      message,
    });
  }

  // mag-register ng bagong symbol sa current scope at optional output sa symbolTable
  declare(name, type, unitMap, kind, line, col, addToTable = true) {
    const scope = this.currentScope();
    if (scope.has(name)) {
      const existing = scope.get(name);
      this.recordError(
        line,
        col,
        `Duplicate declaration of '${name}' (already declared on line ${existing.line}).`
      );
      return null;
    }

    const entry = {
      name,
      type,
      unit: formatUnit(unitMap),
      kind,
      line: line ?? 1,
      unitMap: cloneUnit(unitMap),
    };

    scope.set(name, entry);
    if (addToTable) {
      this.symbolTable.push({
        name: entry.name,
        type: entry.type,
        unit: entry.unit,
        kind: entry.kind,
        line: entry.line,
      });
    }
    return entry;
  }

  // shared check para sa undeclared var o maling paggamit ng unit name bilang value/target
  requireTarget(name, line, col, unitActionMsg) {
    const sym = this.lookup(name);
    if (!sym) {
      this.recordError(line, col, `Undeclared identifier '${name}'.`);
      return null;
    }
    if (sym.kind === 'unit') {
      this.recordError(line, col, unitActionMsg);
      return null;
    }
    return sym;
  }

  // shared mutability guard para sa assignments at ++/-- (bawal unit at one-way flow target)
  requireMutableTarget(name, line, col, action) {
    const sym = this.requireTarget(name, line, col, `Cannot ${action} unit definition '${name}'.`);
    if (!sym) return null;
    if (sym.kind === 'flow' || sym.isFlowTarget) {
      this.recordError(line, col, `Cannot ${action} one-way flow variable '${name}'.`);
      return null;
    }
    return sym;
  }

  // i-check kung weightable yung target (dim, bind, flow; kasama weight kapag read mode)
  checkWeightTarget(sym, name, line, col, mode = 'assign') {
    if (!sym) {
      this.recordError(line, col, `Undeclared identifier '${name}'.`);
      return false;
    }

    const allowed = mode === 'read' ? READABLE_WEIGHT_KINDS : WEIGHTABLE_KINDS;
    if (allowed.has(sym.kind)) return true;

    const verb = mode === 'read' ? "read '.weight' of" : 'assign weight to';
    if (sym.kind === 'unit') {
      this.recordError(line, col, `Cannot ${verb} unit definition '${name}'.`);
      return false;
    }
    if (mode === 'declare' && sym.kind === 'weight' && this.currentScope().get(name) === sym) {
      this.recordError(
        line,
        col,
        `Duplicate declaration of '${name}' (already declared on line ${sym.line}).`
      );
      return false;
    }
    this.recordError(
      line,
      col,
      `Cannot ${verb} ${sym.kind} variable '${name}'; target must be a dimensional or reactive variable.`
    );
    return false;
  }

  // i-validate na dimensionless number yung weight at nasa [0, 1] pag statically known yung value
  checkWeightValue(valRes, line, col, label) {
    if (valRes.hasError) return false;
    if (!isNumericType(valRes.type) || !isDimensionless(valRes.unit)) {
      this.recordError(line, col, `Weight for '${label}' must be a dimensionless number.`);
      return false;
    }
    if (valRes.constValue !== null && (valRes.constValue < 0 || valRes.constValue > 1)) {
      this.recordError(
        line,
        col,
        `Weight for '${label}' must be between 0 and 1, got ${valRes.constValue}.`
      );
      return false;
    }
    return true;
  }

  // dfs cycle detection gamit symbol identity para di mag-collide ang shadowed inner vars
  detectLinkCycle(targetSym, depSymbols) {
    if (!targetSym) return null;
    if (depSymbols.has(targetSym)) {
      return [targetSym.name, targetSym.name];
    }

    const visited = new Set();
    const dfs = (current, path) => {
      if (current === targetSym) return path;
      if (visited.has(current)) return null;
      visited.add(current);

      const nextSet = this.linkDeps.get(current);
      if (!nextSet) return null;
      for (const next of nextSet) {
        const cycle = dfs(next, [...path, next.name]);
        if (cycle) return cycle;
      }
      return null;
    };

    for (const dep of depSymbols) {
      const cycle = dfs(dep, [targetSym.name, dep.name]);
      if (cycle) return cycle;
    }
    return null;
  }

  // i-record yung directed dependency edges ng target symbol sa link graph
  registerLinkDeps(targetSym, depSymbols) {
    if (!targetSym) return;
    const existing = this.linkDeps.get(targetSym) || new Set();
    for (const dep of depSymbols) {
      existing.add(dep);
    }
    this.linkDeps.set(targetSym, existing);
  }
}
