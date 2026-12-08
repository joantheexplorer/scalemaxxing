import { SemanticContext } from './symbolTable.js';
import { visitStatement } from './statementChecker.js';

// main semantic analyzer driver na naglalakad sa program ast
export class SemanticAnalyzer {
  constructor() {
    this.ctx = new SemanticContext();
  }

  // i-check bawat statement sa program body at ibalik yung contract output shape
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

// public helper export para sa compiler pipeline at contract parity
export function analyzeSemantics(ast) {
  return new SemanticAnalyzer().analyze(ast);
}

export default analyzeSemantics;
