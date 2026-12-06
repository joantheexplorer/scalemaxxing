import {
  emptyUnit,
  cloneUnit,
  isDimensionless,
  formatUnit,
} from './unitEngine.js';

// check kung int o float yung type
export function isNumericType(type) {
  return type === 'int' || type === 'float';
}

// gawa ng standard expression result object para pare-pareho yung return shape
export function makeExprResult(type = 'unknown', unit = emptyUnit(), extra = {}) {
  return {
    type,
    unit,
    constValue: null,
    hasError: false,
    ...extra,
  };
}

// shortcut para sa expression result na may error para di na mag-cascade
export function makeErrorResult(type = 'unknown') {
  return makeExprResult(type, emptyUnit(), { hasError: true });
}

// hawak nito yung scope stack, custom unit registry, link graph, symbol table, at error list
export class SemanticContext {
  constructor() {
    this.scopes = [new Map()];
    this.unitRegistry = new Map();
    this.linkDeps = new Map();
    this.symbolTable = [];
    this.errors = [];
  }

  // kunin yung pinakaloob na active scope
  currentScope() {
    return this.scopes[this.scopes.length - 1];
  }

  // pasok sa bagong block scope (if, for, while, when, halt)
  enterScope() {
    this.scopes.push(new Map());
  }

  // labas sa current block scope pero iwan palagi yung global scope
  exitScope() {
    if (this.scopes.length > 1) {
      this.scopes.pop();
    }
  }

  // hanapin yung symbol mula inner scope palabas hanggang global
  lookup(name) {
    for (let i = this.scopes.length - 1; i >= 0; i--) {
      if (this.scopes[i].has(name)) {
        return this.scopes[i].get(name);
      }
    }
    return null;
  }

  // idagdag yung semantic error sa list na may line at col
  recordError(line, col, message) {
    this.errors.push({
      line: line ?? 1,
      col: col ?? 1,
      message,
    });
  }

  // check kung declared na yung var sa current scope bago i-register sa scope at symbolTable
  declare(name, type, unitMap, kind, line, col, addToTable = true) {
    const scope = this.currentScope();
    if (scope.has(name)) {
      const existing = scope.get(name);
      this.recordError(
        line,
        col,
        `Duplicate declaration of '${name}' (already declared on line ${existing.line}).`
      );
      return false;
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
    return true;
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

  // siguraduhin na numeric, dimensionless, at nasa [0, 1] range yung weight value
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

  // dfs cycle detection bago magdagdag ng bind/flow dependency edge (huli direct at indirect cycles)
  detectLinkCycle(target, deps) {
    if (deps.has(target)) {
      return [target, target];
    }

    const visited = new Set();
    const dfs = (current, path) => {
      if (current === target) return path;
      if (visited.has(current)) return null;
      visited.add(current);

      const nextSet = this.linkDeps.get(current);
      if (!nextSet) return null;
      for (const next of nextSet) {
        const cycle = dfs(next, [...path, next]);
        if (cycle) return cycle;
      }
      return null;
    };

    for (const dep of deps) {
      const cycle = dfs(dep, [target, dep]);
      if (cycle) return cycle;
    }
    return null;
  }

  // i-save yung dependency edges ng target para sa subsequent cycle checks
  registerLinkDeps(target, deps) {
    const existing = this.linkDeps.get(target) || new Set();
    for (const dep of deps) {
      existing.add(dep);
    }
    this.linkDeps.set(target, existing);
  }
}
