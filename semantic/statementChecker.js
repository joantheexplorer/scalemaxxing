import {
  emptyUnit,
  isDimensionless,
  unitsEqual,
  formatUnitLabel,
  evaluateUnitAst,
  parseUnitString,
} from './unitEngine.js';
import { makeExprResult } from './symbolTable.js';
import { evaluateExpression, isDimensionlessNumericLiteral } from './expressionChecker.js';

// patakbuhin yung listahan ng statements sa loob ng sariling child scope
export function visitBlock(ctx, stmts) {
  if (!Array.isArray(stmts)) return;
  ctx.enterScope();
  for (const stmt of stmts) {
    visitStatement(ctx, stmt);
  }
  ctx.exitScope();
}

// i-dispatch yung bawat statement node papunta sa tamang semantic handler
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
      if (node.argument) evaluateExpression(ctx, node.argument);
      break;
    case 'ExpressionStatement':
      if (node.expression) evaluateExpression(ctx, node.expression);
      break;
    default:
      break;
  }
}

// i-register yung custom unit (e.g. unit Velocity = m / s) sa symbol table at unit registry
function visitUnitDeclaration(ctx, node) {
  const unitMap = evaluateUnitAst(node.expression, ctx.unitRegistry);
  if (ctx.declare(node.name, 'unit', unitMap, 'unit', node.line, node.col)) {
    ctx.unitRegistry.set(node.name, unitMap);
  }
}

// handle ng dim declarations, explicit unit annotations, at inferred units mula sa value
function visitDimDeclaration(ctx, node) {
  const declaredUnit =
    typeof node.unit === 'string' && node.unit.length > 0
      ? parseUnitString(node.unit, ctx.unitRegistry)
      : null;

  // kapag walang initial value (e.g. dim t: [s]), register agad gamit yung declared unit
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

  // kung may explicit unit annotation, check kung tugma yung unit ng assigned expression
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

// check na walang dimensional unit ung pure variable declaration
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

// validate ng weight declaration at siguraduhin na dimensionless number ung value
function visitWeightDeclaration(ctx, node) {
  const valRes = node.value ? evaluateExpression(ctx, node.value) : makeExprResult();
  const valueOk = ctx.checkWeightValue(
    valRes,
    node.value?.line ?? node.line,
    node.value?.col ?? node.col,
    `Weight for '${node.name}' must be a dimensionless number.`
  );

  // pede mag-set ng weight sa existing variable (e.g. weight width = 0.8) pero bawal duplicate weight/unit
  const existing = ctx.currentScope().get(node.name);
  if (existing) {
    if (existing.kind === 'weight' || existing.kind === 'unit') {
      ctx.recordError(
        node.line,
        node.col,
        `Duplicate declaration of '${node.name}' (already declared on line ${existing.line}).`
      );
    }
    return;
  }

  ctx.declare(node.name, valRes.type, emptyUnit(), 'weight', node.line, node.col, !valRes.hasError && valueOk);
}

// check ng <id>.weight = <num>: dapat declared ung target at dimensionless number ung value
function visitWeightAssignment(ctx, node) {
  ctx.requireTarget(
    node.target,
    node.line,
    node.col,
    `Cannot assign weight to unit definition '${node.target}'.`
  );

  if (node.value) {
    const valRes = evaluateExpression(ctx, node.value);
    ctx.checkWeightValue(
      valRes,
      node.value.line ?? node.line,
      node.value.col ?? node.col,
      `Weight value for '${node.target}' must be a dimensionless number.`
    );
  }
}

// validate ng bind (<=>) at flow (=>) links plus unit consistency ng target at expression
function visitLinkStatement(ctx, node) {
  const kind = node.type === 'FlowStatement' ? 'flow' : 'bind';
  const exprRes = node.expression ? evaluateExpression(ctx, node.expression) : makeExprResult();
  const existing = ctx.lookup(node.target);

  // pag declared na ung target, i-check kung compatible ung unit niya sa right-hand expression
  if (existing) {
    if (existing.kind === 'unit') {
      ctx.recordError(node.line, node.col, `Cannot apply '${node.operator}' to unit definition '${node.target}'.`);
      return;
    }
    if (!exprRes.hasError) {
      if (existing.kind === 'pure' && !isDimensionless(exprRes.unit)) {
        ctx.recordError(
          node.line,
          node.col,
          `Unit mismatch in '${node.operator}' link for pure variable '${node.target}': cannot bind '${formatUnitLabel(exprRes.unit)}'.`
        );
      } else if (!unitsEqual(existing.unitMap, exprRes.unit)) {
        ctx.recordError(
          node.line,
          node.col,
          `Unit mismatch in '${node.operator}' link for '${node.target}': expected '${formatUnitLabel(existing.unitMap)}', got '${formatUnitLabel(exprRes.unit)}'.`
        );
      }
    }
    return;
  }

  // pag di pa declared yung target ng bind/flow, i-register na lang siya sa current scope
  ctx.declare(node.target, exprRes.type, exprRes.unit, kind, node.line, node.col, !exprRes.hasError);
}

// check ng assignment at compound assignment (=, +=, -=, *=, /=, **=) para sa unit compatibility
function visitAssignmentStatement(ctx, node) {
  const target = ctx.requireTarget(
    node.target,
    node.line,
    node.col,
    `Cannot assign to unit definition '${node.target}'.`
  );
  const exprRes = node.expression ? evaluateExpression(ctx, node.expression) : makeExprResult();
  if (!target || exprRes.hasError) return;

  const op = node.operator;
  // direct at additive assignments: kailangan tugma ung unit ng target at rhs
  if (op === '=' || op === '+=' || op === '-=' || op === '%=') {
    if (target.kind === 'pure' && !isDimensionless(exprRes.unit)) {
      ctx.recordError(
        node.line,
        node.col,
        `Pure variable '${node.target}' cannot be assigned dimensional unit '${formatUnitLabel(exprRes.unit)}'.`
      );
    } else if (!unitsEqual(target.unitMap, exprRes.unit)) {
      ctx.recordError(
        node.line,
        node.col,
        `Unit mismatch in '${op}' assignment to '${node.target}': expected '${formatUnitLabel(target.unitMap)}', got '${formatUnitLabel(exprRes.unit)}'.`
      );
    }
    // in-place scaling (*=, /=, //=): dapat dimensionless ung rhs para di magbago ung unit ng var
  } else if (op === '*=' || op === '/=' || op === '//=') {
    if (!isDimensionless(exprRes.unit)) {
      ctx.recordError(
        node.line,
        node.col,
        `Unit mismatch in '${op}' assignment to '${node.target}': right-hand side must be dimensionless, got '${formatUnitLabel(exprRes.unit)}'.`
      );
    }
    // in-place power (**=): bawal baguhin ung physical unit ng dimensional variable
  } else if (op === '**=') {
    if (!isDimensionless(exprRes.unit)) {
      ctx.recordError(node.line, node.col, `Exponent in '**=' assignment to '${node.target}' must be dimensionless.`);
    } else if (!isDimensionless(target.unitMap) && exprRes.constValue !== 1) {
      ctx.recordError(
        node.line,
        node.col,
        `Cannot apply '**=' to dimensional variable '${node.target}' ('${formatUnitLabel(target.unitMap)}') because it changes its unit.`
      );
    }
  }
}

// evaluate ng if, mga elif branches, at optional else block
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

// i-evaluate ung iterable at i-declare ung loop variable sa loob ng for-loop scope
function visitForStatement(ctx, node) {
  let loopType = 'unknown';
  if (node.iterable) {
    const iterRes = evaluateExpression(ctx, node.iterable);
    if (
      node.iterable.type === 'CallExpression' &&
      node.iterable.callee?.type === 'Identifier' &&
      node.iterable.callee.name === 'range'
    ) {
      loopType = 'int';
    } else if (iterRes.type === 'string') {
      loopType = 'char';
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
