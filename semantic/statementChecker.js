import {
  emptyUnit,
  cloneUnit,
  isDimensionless,
  unitsEqual,
  formatUnitLabel,
  evaluateUnitAst,
  parseUnitString,
  collectUnitIdentifiers,
} from './unitEngine.js';
import { makeExprResult } from './symbolTable.js';
import {
  evaluateExpression,
  evaluateBinaryOp,
  isDimensionlessNumericLiteral,
  collectReferencedIdentifiers,
  formatTypeName,
} from './expressionChecker.js';

const WEIGHTABLE_KINDS = new Set(['dim', 'bind', 'flow']);

export function visitBlock(ctx, stmts) {
  if (!Array.isArray(stmts)) return;
  ctx.enterScope();
  for (const stmt of stmts) {
    visitStatement(ctx, stmt);
  }
  ctx.exitScope();
}

export function visitStatement(ctx, node) {
  if (!node || typeof node !== 'object') return;

  switch (node.type) {
    case 'UnitDeclaration':
      visitUnitDeclaration(ctx, node);
      break;
    case 'DimDeclaration':
      visitDimDeclaration(ctx, node);
      break;
    case 'PureDeclaration':
      visitPureDeclaration(ctx, node);
      break;
    case 'WeightDeclaration':
      visitWeightDeclaration(ctx, node);
      break;
    case 'WeightAssignment':
      visitWeightAssignment(ctx, node);
      break;
    case 'AssignmentStatement':
      visitAssignmentStatement(ctx, node);
      break;
    case 'FlowStatement':
    case 'BindStatement':
      visitLinkStatement(ctx, node);
      break;
    case 'IfStatement':
      visitIfStatement(ctx, node);
      break;
    case 'WhenStatement':
      if (node.condition) evaluateExpression(ctx, node.condition);
      visitBlock(ctx, node.body);
      break;
    case 'ForStatement':
      visitForStatement(ctx, node);
      break;
    case 'WhileStatement':
      if (node.condition) evaluateExpression(ctx, node.condition);
      visitBlock(ctx, node.body);
      if (node.alternate) visitBlock(ctx, node.alternate);
      break;
    case 'HaltStatement':
      visitBlock(ctx, node.body);
      break;
    case 'PrintStatement':
      visitPrintStatement(ctx, node);
      break;
    case 'ExpressionStatement':
      if (node.expression) evaluateExpression(ctx, node.expression);
      break;
    default:
      break;
  }
}

// i-block ang self-referential custom unit bago i-evaluate at i-register
function visitUnitDeclaration(ctx, node) {
  const referenced = collectUnitIdentifiers(node.expression);
  if (referenced.has(node.name)) {
    ctx.recordError(
      node.line,
      node.col,
      `Circular unit definition: '${node.name}' cannot reference itself.`
    );
    return;
  }

  const unitMap = evaluateUnitAst(node.expression, ctx.unitRegistry);
  if (ctx.declare(node.name, 'unit', unitMap, 'unit', node.line, node.col)) {
    ctx.unitRegistry.set(node.name, unitMap);
  }
}

function visitDimDeclaration(ctx, node) {
  const declaredUnit =
    typeof node.unit === 'string' && node.unit.length > 0
      ? parseUnitString(node.unit, ctx.unitRegistry)
      : null;

  // walang initial value (e.g. dim t: [s]), register agad gamit yung declared unit
  if (!node.value) {
    ctx.declare(node.name, 'unknown', declaredUnit || emptyUnit(), 'dim', node.line, node.col);
    return;
  }

  // evaluate muna node.value para di mawala yung unit ng negative quantities tulad ng dim x = -10 [m]
  const valRes = evaluateExpression(ctx, node.value);
  if (valRes.hasError) {
    ctx.declare(node.name, 'unknown', declaredUnit || emptyUnit(), 'dim', node.line, node.col, false);
    return;
  }

  let resolvedUnit = valRes.unit;
  let unitMismatch = false;

  if (declaredUnit !== null) {
    if (!isDimensionless(valRes.unit)) {
      if (!unitsEqual(declaredUnit, valRes.unit)) {
        ctx.recordError(
          node.value.line ?? node.line,
          node.value.col ?? node.col,
          `Unit mismatch in declaration of '${node.name}': expected '${formatUnitLabel(declaredUnit)}', got '${formatUnitLabel(valRes.unit)}'.`
        );
        unitMismatch = true;
      } else {
        resolvedUnit = declaredUnit;
      }
    } else if (isDimensionlessNumericLiteral(node.value)) {
      resolvedUnit = declaredUnit;
    } else if (!isDimensionless(declaredUnit)) {
      ctx.recordError(
        node.value.line ?? node.line,
        node.value.col ?? node.col,
        `Unit mismatch in declaration of '${node.name}': expected '${formatUnitLabel(declaredUnit)}', got 'dimensionless'.`
      );
      unitMismatch = true;
    }
  }

  ctx.declare(node.name, valRes.type, resolvedUnit, 'dim', node.line, node.col, !unitMismatch);
}

function visitPureDeclaration(ctx, node) {
  const valRes = node.value ? evaluateExpression(ctx, node.value) : makeExprResult();
  let hasUnitError = false;

  if (!valRes.hasError && !isDimensionless(valRes.unit)) {
    ctx.recordError(
      node.value?.line ?? node.line,
      node.value?.col ?? node.col,
      `Pure variable '${node.name}' cannot have dimensional unit '${formatUnitLabel(valRes.unit)}'.`
    );
    hasUnitError = true;
  }

  ctx.declare(node.name, valRes.type, emptyUnit(), 'pure', node.line, node.col, !valRes.hasError && !hasUnitError);
}

// pwede lang mag-weight sa dim/bind/flow, bawal sa unit/pure/duplicate weight
function requireWeightableTarget(ctx, sym, name, node, isDeclaration = false) {
  if (!sym) return false;
  if (WEIGHTABLE_KINDS.has(sym.kind)) return true;

  if (sym.kind === 'unit') {
    ctx.recordError(node.line, node.col, `Cannot assign weight to unit definition '${name}'.`);
    return false;
  }
  if (isDeclaration && sym.kind === 'weight' && ctx.currentScope().get(name) === sym) {
    ctx.recordError(
      node.line,
      node.col,
      `Duplicate declaration of '${name}' (already declared on line ${sym.line}).`
    );
    return false;
  }
  ctx.recordError(
    node.line,
    node.col,
    `Cannot assign weight to ${sym.kind} variable '${name}'; target must be a dimensional or reactive variable.`
  );
  return false;
}

function visitWeightDeclaration(ctx, node) {
  const valRes = node.value ? evaluateExpression(ctx, node.value) : makeExprResult();
  const valueOk = ctx.checkWeightValue(
    valRes,
    node.value?.line ?? node.line,
    node.value?.col ?? node.col,
    node.name
  );

  const existing = ctx.lookup(node.name);
  if (existing) {
    requireWeightableTarget(ctx, existing, node.name, node, true);
    return;
  }

  ctx.declare(node.name, valRes.type, emptyUnit(), 'weight', node.line, node.col, !valRes.hasError && valueOk);
}

function visitWeightAssignment(ctx, node) {
  const target = ctx.lookup(node.target);
  if (!target) {
    ctx.recordError(node.line, node.col, `Undeclared identifier '${node.target}'.`);
  } else {
    requireWeightableTarget(ctx, target, node.target, node, false);
  }

  if (node.value) {
    const valRes = evaluateExpression(ctx, node.value);
    ctx.checkWeightValue(
      valRes,
      node.value.line ?? node.line,
      node.value.col ?? node.col,
      node.target
    );
  }
}

// bind (<=>) at flow (=>): scope-safe cycle check at unit consistency
function visitLinkStatement(ctx, node) {
  const kind = node.type === 'FlowStatement' ? 'flow' : 'bind';
  const exprRes = node.expression ? evaluateExpression(ctx, node.expression) : makeExprResult();
  const depSymbols = new Set();
  for (const depName of collectReferencedIdentifiers(node.expression)) {
    const depSym = ctx.lookup(depName);
    if (depSym) depSymbols.add(depSym);
  }
  const existing = ctx.lookup(node.target);

  if (existing) {
    if (existing.kind === 'unit') {
      ctx.recordError(node.line, node.col, `Cannot apply '${node.operator}' to unit definition '${node.target}'.`);
      return;
    }
    if (exprRes.hasError) return;

    const cycle = ctx.detectLinkCycle(existing, depSymbols);
    if (cycle) {
      ctx.recordError(
        node.line,
        node.col,
        `Cyclic dependency in '${node.operator}' link for '${node.target}': ${cycle.join(' -> ')}.`
      );
      return;
    }

    if (existing.kind === 'pure' && !isDimensionless(exprRes.unit)) {
      ctx.recordError(
        node.line,
        node.col,
        `Unit mismatch in '${node.operator}' link for pure variable '${node.target}': cannot bind '${formatUnitLabel(exprRes.unit)}'.`
      );
      return;
    }
    if (!unitsEqual(existing.unitMap, exprRes.unit)) {
      ctx.recordError(
        node.line,
        node.col,
        `Unit mismatch in '${node.operator}' link for '${node.target}': expected '${formatUnitLabel(existing.unitMap)}', got '${formatUnitLabel(exprRes.unit)}'.`
      );
      return;
    }

    if (kind === 'flow') existing.isFlowTarget = true;
    ctx.registerLinkDeps(existing, depSymbols);
    return;
  }

  // auto-declare pag di pa nakadeclare yung target ng bind/flow
  const entry = ctx.declare(node.target, exprRes.type, exprRes.unit, kind, node.line, node.col, !exprRes.hasError);
  if (entry && !exprRes.hasError) {
    ctx.registerLinkDeps(entry, depSymbols);
  }
}

function visitPrintStatement(ctx, node) {
  const args = Array.isArray(node.arguments)
    ? node.arguments
    : node.argument
      ? [node.argument]
      : [];
  for (const arg of args) {
    evaluateExpression(ctx, arg);
  }
}

function visitAssignmentStatement(ctx, node) {
  // hindi string ang node.target pag member assignment (e.g. obj.x = 5 o d.weight += 0.1)
  if (typeof node.target !== 'string') {
    const targetRes = evaluateExpression(ctx, node.target);
    if (!targetRes.hasError) {
      ctx.recordError(
        node.line,
        node.col,
        `Cannot apply '${node.operator}' to member property '.${node.target?.property ?? ''}'.`
      );
    }
    if (node.expression) evaluateExpression(ctx, node.expression);
    return;
  }

  const target = ctx.requireMutableTarget(node.target, node.line, node.col, 'assign to');
  const exprRes = node.expression ? evaluateExpression(ctx, node.expression) : makeExprResult();
  if (!target || exprRes.hasError) return;

  const op = node.operator;
  let result = exprRes;

  // i-delegate yung compound ops (+=, -=, *=, /=, //=, %=, **=) sa shared binary op checker
  if (op !== '=' && op.endsWith('=')) {
    const leftRes = makeExprResult(target.type, cloneUnit(target.unitMap));
    result = evaluateBinaryOp(ctx, op.slice(0, -1), leftRes, exprRes, node);
    if (result.hasError) return;
  }

  if (target.kind === 'pure' && !isDimensionless(result.unit)) {
    ctx.recordError(
      node.line,
      node.col,
      `Pure variable '${node.target}' cannot be assigned dimensional unit '${formatUnitLabel(result.unit)}'.`
    );
  } else if (!unitsEqual(target.unitMap, result.unit)) {
    ctx.recordError(
      node.line,
      node.col,
      `Unit mismatch in '${op}' assignment to '${node.target}': expected '${formatUnitLabel(target.unitMap)}', got '${formatUnitLabel(result.unit)}'.`
    );
  }
}

function visitIfStatement(ctx, node) {
  if (node.condition) evaluateExpression(ctx, node.condition);
  visitBlock(ctx, node.consequent);

  if (Array.isArray(node.elifBranches)) {
    for (const branch of node.elifBranches) {
      if (branch?.condition) evaluateExpression(ctx, branch.condition);
      visitBlock(ctx, branch?.consequent);
    }
  }

  if (node.alternate) visitBlock(ctx, node.alternate);
}

// range(), string, o unknown lang ang iterable sa for loop
function visitForStatement(ctx, node) {
  let loopType = 'unknown';
  if (node.iterable) {
    const iterRes = evaluateExpression(ctx, node.iterable);
    const isRangeCall =
      node.iterable.type === 'CallExpression' &&
      node.iterable.callee?.type === 'Identifier' &&
      node.iterable.callee.name === 'range';

    if (isRangeCall) {
      loopType = 'int';
    } else if (!iterRes.hasError) {
      if (!isDimensionless(iterRes.unit)) {
        ctx.recordError(
          node.iterable.line ?? node.line,
          node.iterable.col ?? node.col,
          `Type mismatch: dimensional value '${formatUnitLabel(iterRes.unit)}' is not iterable in 'for' loop.`
        );
      } else if (iterRes.type === 'string') {
        loopType = 'char';
      } else if (iterRes.isNone || iterRes.type !== 'unknown') {
        ctx.recordError(
          node.iterable.line ?? node.line,
          node.iterable.col ?? node.col,
          `Type mismatch: '${formatTypeName(iterRes)}' is not iterable in 'for' loop.`
        );
      }
    }
  }

  // gawa ng sariling scope para sa loop var at body ng for loop
  ctx.enterScope();
  if (node.variable) {
    ctx.declare(node.variable, loopType, emptyUnit(), 'pure', node.line, node.col);
  }
  if (Array.isArray(node.body)) {
    for (const stmt of node.body) {
      visitStatement(ctx, stmt);
    }
  }
  ctx.exitScope();

  if (node.alternate) visitBlock(ctx, node.alternate);
}
