import { SemanticContext } from './symbolTable.js';
import { visitStatement } from './statementChecker.js';

// main driver class ng semantic analyzer na tumatanggap ng program ast
export class SemanticAnalyzer {
  constructor() {
    this.ctx = new SemanticContext();
  }

  // i-walk yung bawat statement sa program body at ibalik yung contract output
  analyze(ast) {
    if (!ast || typeof ast !== 'object' || ast.type !== 'Program') {
      return { valid: false, symbolTable: [], errors: [] };
    }

    const body = Array.isArray(ast.body) ? ast.body : [];
    for (const stmt of body) {
      visitStatement(this.ctx, stmt);
    }

    return {
      valid: this.ctx.errors.length === 0,
      symbolTable: this.ctx.symbolTable,
      errors: this.ctx.errors,
    };
  }
}

// public helper export na hinihingi ng docs/COMPILER_CONTRACT.md
export function analyzeSemantics(ast) {
  return new SemanticAnalyzer().analyze(ast);
}

export default analyzeSemantics;
