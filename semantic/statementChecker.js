import {
  emptyUnit,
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
  isDimensionlessNumericLiteral,
  collectReferencedIdentifiers,
  formatTypeName,
} from './expressionChecker.js';

const WEIGHTABLE_KINDS = new Set(['dim', 'bind', 'flow']);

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

// i-register yung custom unit (e.g. unit Velocity = m / s) at i-block yung self-referential definitions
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

// siguraduhin na walang dimensional unit yung pure variable declaration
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

// validate ng weight declaration at siguraduhin na dimensionless number nasa [0, 1] yung value
function visitWeightDeclaration(ctx, node) {
  const valRes = node.value ? evaluateExpression(ctx, node.value) : makeExprResult();
  const valueOk = ctx.checkWeightValue(
    valRes,
    node.value?.line ?? node.line,
    node.value?.col ?? node.col,
    node.name
  );

  // pwede mag-set ng weight sa existing dim/bind/flow variable, pero bawal sa pure/unit o duplicate weight
  const existing = ctx.currentScope().get(node.name);
  if (existing) {
    if (!WEIGHTABLE_KINDS.has(existing.kind)) {
      ctx.recordError(
        node.line,
        node.col,
        existing.kind === 'pure'
          ? `Cannot assign weight to pure variable '${node.name}'; target must be a dimensional or reactive variable.`
          : `Duplicate declaration of '${node.name}' (already declared on line ${existing.line}).`
      );
    }
    return;
  }

  ctx.declare(node.name, valRes.type, emptyUnit(), 'weight', node.line, node.col, !valRes.hasError && valueOk);
}

// check ng <id>.weight = <num>: dapat dim/bind/flow target at dimensionless number nasa [0, 1]
function visitWeightAssignment(ctx, node) {
  const target = ctx.requireTarget(
    node.target,
    node.line,
    node.col,
    `Cannot assign weight to unit definition '${node.target}'.`
  );

  if (target && !WEIGHTABLE_KINDS.has(target.kind)) {
    ctx.recordError(
      node.line,
      node.col,
      `Cannot assign weight to ${target.kind} variable '${node.target}'; target must be a dimensional or reactive variable.`
    );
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

// validate ng bind (<=>) at flow (=>) links: cycle check, target kind, at unit consistency
function visitLinkStatement(ctx, node) {
  const kind = node.type === 'FlowStatement' ? 'flow' : 'bind';
  const exprRes = node.expression ? evaluateExpression(ctx, node.expression) : makeExprResult();
  const deps = collectReferencedIdentifiers(node.expression);
  const existing = ctx.lookup(node.target);

  if (existing && existing.kind === 'unit') {
    ctx.recordError(node.line, node.col, `Cannot apply '${node.operator}' to unit definition '${node.target}'.`);
    return;
  }

  // check muna kung magkakaroon ng direct o indirect cycle sa static dependency graph
  if (!exprRes.hasError) {
    const cycle = ctx.detectLinkCycle(node.target, deps);
    if (cycle) {
      ctx.recordError(
        node.line,
        node.col,
        `Cyclic dependency in '${node.operator}' link for '${node.target}': ${cycle.join(' -> ')}.`
      );
      return;
    }
  }

  // pag declared na yung target, i-check kung compatible yung unit niya sa right-hand expression
  if (existing) {
    let linkOk = !exprRes.hasError;
    if (!exprRes.hasError) {
      if (existing.kind === 'pure' && !isDimensionless(exprRes.unit)) {
        ctx.recordError(
          node.line,
          node.col,
          `Unit mismatch in '${node.operator}' link for pure variable '${node.target}': cannot bind '${formatUnitLabel(exprRes.unit)}'.`
        );
        linkOk = false;
      } else if (!unitsEqual(existing.unitMap, exprRes.unit)) {
        ctx.recordError(
          node.line,
          node.col,
          `Unit mismatch in '${node.operator}' link for '${node.target}': expected '${formatUnitLabel(existing.unitMap)}', got '${formatUnitLabel(exprRes.unit)}'.`
        );
        linkOk = false;
      }
    }
    if (linkOk) {
      if (kind === 'flow') existing.isFlowTarget = true;
      ctx.registerLinkDeps(node.target, deps);
    }
    return;
  }

  // pag di pa declared yung target ng bind/flow, i-register na lang siya sa current scope
  const declared = ctx.declare(node.target, exprRes.type, exprRes.unit, kind, node.line, node.col, !exprRes.hasError);
  if (declared && !exprRes.hasError) {
    ctx.registerLinkDeps(node.target, deps);
  }
}

// check ng assignment at compound assignment (=, +=, -=, *=, /=, **=) para sa mutability at unit compatibility
function visitAssignmentStatement(ctx, node) {
  const target = ctx.requireMutableTarget(node.target, node.line, node.col, 'assign to');
  const exprRes = node.expression ? evaluateExpression(ctx, node.expression) : makeExprResult();
  if (!target || exprRes.hasError) return;

  const op = node.operator;
  // direct at additive assignments: kailangan tugma yung unit ng target at rhs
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
  // in-place scaling (*=, /=, //=): dapat dimensionless yung rhs para di magbago yung unit ng var
  } else if (op === '*=' || op === '/=' || op === '//=') {
    if (!isDimensionless(exprRes.unit)) {
      ctx.recordError(
        node.line,
        node.col,
        `Unit mismatch in '${op}' assignment to '${node.target}': right-hand side must be dimensionless, got '${formatUnitLabel(exprRes.unit)}'.`
      );
    }
  // in-place power (**=): bawal baguhin yung physical unit ng dimensional variable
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

// validate na iterable yung expression sa for loop (range(), string, o unknown lang; bawal int/float/bool/char/none/dim)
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
