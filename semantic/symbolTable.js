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

// gawa ng standard expression result object para pare-pareho ung return shape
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

// hawak nito yung scope stack, custom unit registry, symbol table, at error list
export class SemanticContext {
  constructor() {
    this.scopes = [new Map()];
    this.unitRegistry = new Map();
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

  // labas sa current block scope pero iwan palagi ung global scope
  exitScope() {
    if (this.scopes.length > 1) {
      this.scopes.pop();
    }
  }

  // hanapin ung symbol mula inner scope palabas hanggang global
  lookup(name) {
    for (let i = this.scopes.length - 1; i >= 0; i--) {
      if (this.scopes[i].has(name)) {
        return this.scopes[i].get(name);
      }
    }
    return null;
  }

  // idagdag ung semantic error sa list na may line at col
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

  // siguraduhin na numeric at dimensionless yung binibigay na weight value
  checkWeightValue(valRes, line, col, message) {
    if (!valRes.hasError && (!isNumericType(valRes.type) || !isDimensionless(valRes.unit))) {
      this.recordError(line, col, message);
      return false;
    }
    return true;
  }
}
