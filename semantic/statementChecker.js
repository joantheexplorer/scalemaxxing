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

// patakbuhin yung block statements sa loob ng bagong child scope
export function visitBlock(ctx, stmts) {
  if (!Array.isArray(stmts)) return;
  ctx.enterScope();
  for (const stmt of stmts) {
    visitStatement(ctx, stmt);
  }
  ctx.exitScope();
}

// i-dispatch bawat statement node papunta sa tamang semantic handler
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

// handle ng dim declarations: uninitialized annotation, explicit unit match, o inferred unit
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

  // evaluate muna node.value para ma-preserve yung type at unit ng negative quantities
  const valRes = evaluateExpression(ctx, node.value);
  if (valRes.hasError) {
    ctx.declare(node.name, 'unknown', declaredUnit || emptyUnit(), 'dim', node.line, node.col, false);
    return;
  }

  let resolvedUnit = valRes.unit;
  let unitMismatch = false;

  // kapag may explicit [unit], i-check kung tugma o dimensionless numeric literal na mag-aadopt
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

// pure declaration: bawal magkaroon ng physical unit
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

// weight declaration: pwede mag-declare ng bagong weight o mag-attach sa existing dim/bind/flow
function visitWeightDeclaration(ctx, node) {
  const valRes = node.value ? evaluateExpression(ctx, node.value) : makeExprResult();
  const valueOk = ctx.checkWeightValue(
    valRes,
    node.value?.line ?? node.line,
    node.value?.col ?? node.col,
    node.name
  );

  const existing = ctx.lookup(node.name);
  // kapag declared na yung target, i-check kung pwede lagyan ng weight
  if (existing) {
    ctx.checkWeightTarget(existing, node.name, node.line, node.col, 'declare');
    return;
  }

  ctx.declare(node.name, valRes.type, emptyUnit(), 'weight', node.line, node.col, !valRes.hasError && valueOk);
}

// <id>.weight = <expr>: check weightable target at dimensionless [0, 1] rhs expression
function visitWeightAssignment(ctx, node) {
  const target = ctx.lookup(node.target);
  ctx.checkWeightTarget(target, node.target, node.line, node.col, 'assign');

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

// bind (<=>) at flow (=>): scope-safe cycle check, target kind, at unit consistency
function visitLinkStatement(ctx, node) {
  const kind = node.type === 'FlowStatement' ? 'flow' : 'bind';
  const exprRes = node.expression ? evaluateExpression(ctx, node.expression) : makeExprResult();
  const depSymbols = new Set();
  for (const depName of collectReferencedIdentifiers(node.expression)) {
    const depSym = ctx.lookup(depName);
    if (depSym) depSymbols.add(depSym);
  }
  const existing = ctx.lookup(node.target);

  // kapag declared na yung target, i-check kung unit, cyclic dependency, o may unit mismatch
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

// evaluate lahat ng arguments ng print(...) (suportado rin ang legacy single node.argument)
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

// assignment at compound assignment: mutability guard, shared binary op check, at unit invariance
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

  // siguraduhin na di nabago yung physical unit ng target pagkatapos ng assignment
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

// if / elif / else: sariling block scope bawat branch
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

// range, string, o unknown lang ang iterable sa for loop (kasama yung variable na may type 'range')
function visitForStatement(ctx, node) {
  let loopType = 'unknown';
  if (node.iterable) {
    const iterRes = evaluateExpression(ctx, node.iterable);
    if (iterRes.type === 'range') {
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

  // sariling scope para sa loop var at body ng for loop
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
