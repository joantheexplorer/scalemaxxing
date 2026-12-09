import {
  emptyUnit,
  cloneUnit,
  isDimensionless,
  multiplyUnits,
  divideUnits,
  powerUnit,
  unitsEqual,
  formatUnitLabel,
  evaluateUnitAst,
} from './unitEngine.js';
import { isNumericType, makeExprResult, makeErrorResult } from './symbolTable.js';

const ORDERING_OPS = new Set(['<', '>', '<=', '>=']);
const EQUALITY_OPS = new Set(['==', '!=']);
const BUILTIN_FUNCTIONS = new Set(['snap', 'emit', 'range', 'print', 'input', 'int', 'float', 'string', 'bool']);

// check kung raw number o input() lang yung node para pwede mag-adopt ng explicit dim unit
export function isDimensionlessNumericLiteral(node) {
  if (!node) return false;
  if (node.type === 'Literal') {
    return node.literalType === 'int' || node.literalType === 'float';
  }
  if (node.type === 'UnaryExpression' && (node.operator === '+' || node.operator === '-')) {
    return isDimensionlessNumericLiteral(node.argument);
  }
  return node.type === 'InputExpression';
}

// i-promote sa float kapag float ang kahit isang numeric operand
function promoteNumericType(leftType, rightType) {
  if (leftType === 'float' || rightType === 'float') return 'float';
  if (leftType === 'int' || rightType === 'int') return 'int';
  return 'unknown';
}

// payagan ang int, float, o unknown (hindi None) para iwas cascading errors sa uninitialized dim
function isNumericOrUnknown(res) {
  return !res.isNone && (isNumericType(res.type) || res.type === 'unknown');
}

// gawing 'none' yung display name kapag None literal
export function formatTypeName(res) {
  return res.isNone ? 'none' : res.type;
}

// ordering kailangan parehong numeric o parehong text; equality payag din sa None at same-type
function areRelationallyCompatible(op, left, right) {
  if (left.isNone || right.isNone) return EQUALITY_OPS.has(op);
  if (left.type === 'unknown' || right.type === 'unknown') return true;
  if (isNumericType(left.type) && isNumericType(right.type)) return true;

  if (EQUALITY_OPS.has(op)) {
    return left.type === right.type;
  }
  return (
    (left.type === 'string' && right.type === 'string') ||
    (left.type === 'char' && right.type === 'char')
  );
}

// kunin lahat ng live variable references sa rhs ng bind/flow (skip snap() dahil static copy yun)
export function collectReferencedIdentifiers(node, out = new Set()) {
  if (!node || typeof node !== 'object') return out;
  switch (node.type) {
    case 'Identifier':
      out.add(node.name);
      break;
    case 'BinaryExpression':
      collectReferencedIdentifiers(node.left, out);
      collectReferencedIdentifiers(node.right, out);
      break;
    case 'UnaryExpression':
    case 'UpdateExpression':
      collectReferencedIdentifiers(node.argument, out);
      break;
    case 'Quantity':
      collectReferencedIdentifiers(node.value, out);
      break;
    case 'MemberExpression':
      collectReferencedIdentifiers(node.object, out);
      break;
    case 'FStringLiteral':
      if (Array.isArray(node.parts)) {
        for (const part of node.parts) {
          if (part && part.type !== 'Literal') {
            collectReferencedIdentifiers(part, out);
          }
        }
      }
      break;
    case 'CallExpression': {
      const calleeName = node.callee?.type === 'Identifier' ? node.callee.name : null;
      if (calleeName === 'snap') break;
      if (Array.isArray(node.arguments)) {
        for (const arg of node.arguments) {
          collectReferencedIdentifiers(arg, out);
        }
      }
      break;
    }
    default:
      break;
  }
  return out;
}

// main expression evaluator na nagbabalik ng static type, unit map, at constValue
export function evaluateExpression(ctx, node) {
  if (!node || typeof node !== 'object') {
    return makeExprResult();
  }

  switch (node.type) {
    case 'Literal': {
      const type = node.literalType === 'none' ? 'unknown' : node.literalType;
      const constValue = typeof node.value === 'number' ? node.value : null;
      return makeExprResult(type, emptyUnit(), {
        constValue,
        isNone: node.literalType === 'none',
      });
    }

    // i-validate lahat ng {id} placeholders sa loob ng f-string at ibalik na string
    case 'FStringLiteral': {
      let hasError = false;
      if (Array.isArray(node.parts)) {
        for (const part of node.parts) {
          if (part && part.type !== 'Literal' && evaluateExpression(ctx, part).hasError) {
            hasError = true;
          }
        }
      }
      return makeExprResult('string', emptyUnit(), { hasError });
    }

    // bawal gamitin yung unit definition na parang value
    case 'Identifier': {
      const sym = ctx.requireTarget(
        node.name,
        node.line,
        node.col,
        `Unit definition '${node.name}' cannot be used as a value.`
      );
      if (!sym) return makeErrorResult();
      return makeExprResult(sym.type, cloneUnit(sym.unitMap));
    }

    // numeric o input() value na may nakakabit na physical unit annotation
    case 'Quantity': {
      const valRes = evaluateExpression(ctx, node.value);
      const unitMap = evaluateUnitAst(node.unit, ctx.unitRegistry);
      return makeExprResult(valRes.type === 'unknown' ? 'float' : valRes.type, unitMap, {
        constValue: valRes.constValue,
        hasError: valRes.hasError,
      });
    }

    case 'InputExpression':
      return makeExprResult(node.castType || 'string');

    // unwrap unary +/- para di mawala yung unit ng negative quantities tulad ng -10 [m]
    case 'UnaryExpression': {
      const argRes = evaluateExpression(ctx, node.argument);
      if (argRes.hasError) return makeErrorResult();
      if (node.operator === '+' || node.operator === '-') {
        if (!isNumericOrUnknown(argRes)) {
          ctx.recordError(
            node.line,
            node.col,
            `Type mismatch: cannot apply unary '${node.operator}' to '${formatTypeName(argRes)}'.`
          );
          return makeErrorResult();
        }
        const constValue =
          argRes.constValue !== null
            ? node.operator === '-'
              ? -argRes.constValue
              : argRes.constValue
            : null;
        return makeExprResult(argRes.type, cloneUnit(argRes.unit), { constValue });
      }
      return makeExprResult('bool');
    }

    // prefix/postfix ++ at --: mutable scalar identifier lang, bawal member/unit/flow/dim
    case 'UpdateExpression': {
      if (node.argument?.type !== 'Identifier') {
        const argRes = evaluateExpression(ctx, node.argument);
        if (!argRes.hasError) {
          const targetDesc =
            node.argument?.type === 'MemberExpression'
              ? `member property '.${node.argument.property}'`
              : 'non-variable expression';
          ctx.recordError(node.line, node.col, `Cannot apply '${node.operator}' to ${targetDesc}.`);
        }
        return makeErrorResult();
      }

      const sym = ctx.requireMutableTarget(
        node.argument.name,
        node.line,
        node.col,
        `apply '${node.operator}' to`
      );
      if (!sym) return makeErrorResult();

      const argRes = makeExprResult(sym.type, cloneUnit(sym.unitMap));
      if (!isNumericOrUnknown(argRes)) {
        ctx.recordError(
          node.line,
          node.col,
          `Type mismatch: cannot apply '${node.operator}' to '${formatTypeName(argRes)}'.`
        );
        return makeErrorResult();
      }
      if (!isDimensionless(argRes.unit)) {
        ctx.recordError(
          node.line,
          node.col,
          `Unit mismatch: cannot apply '${node.operator}' to dimensional value '${formatUnitLabel(argRes.unit)}'.`
        );
        return makeErrorResult();
      }
      return argRes;
    }

    case 'BinaryExpression':
      return evaluateBinary(ctx, node);

    case 'CallExpression':
      return evaluateCall(ctx, node);

    case 'MemberExpression':
      return evaluateMember(ctx, node);

    default:
      return makeExprResult();
  }
}

// .weight lang ang valid property at dapat weightable yung object via shared checkWeightTarget
function evaluateMember(ctx, node) {
  if (node.property === 'weight') {
    if (node.object?.type === 'Identifier') {
      const sym = ctx.lookup(node.object.name);
      const ok = ctx.checkWeightTarget(
        sym,
        node.object.name,
        sym ? node.line : (node.object.line ?? node.line),
        sym ? node.col : (node.object.col ?? node.col),
        'read'
      );
      return ok ? makeExprResult('float', emptyUnit()) : makeErrorResult('float');
    }

    const objRes = evaluateExpression(ctx, node.object);
    if (objRes.hasError) return makeErrorResult('float');
    if (isDimensionless(objRes.unit)) {
      ctx.recordError(node.line, node.col, "Cannot read '.weight' of non-dimensional expression.");
      return makeErrorResult('float');
    }
    return makeExprResult('float', emptyUnit());
  }

  // i-evaluate muna yung object para mahuli kung undeclared bago mag-report ng unknown property
  const objRes = evaluateExpression(ctx, node.object);
  if (!objRes.hasError) {
    ctx.recordError(node.line, node.col, `Unknown property '.${node.property}'.`);
  }
  return makeErrorResult('unknown');
}

// i-evaluate muna parehong operand bago ipasa sa shared binary op checker
function evaluateBinary(ctx, node) {
  const left = evaluateExpression(ctx, node.left);
  const right = evaluateExpression(ctx, node.right);
  if (left.hasError || right.hasError) return makeErrorResult();
  return evaluateBinaryOp(ctx, node.operator, left, right, node);
}

// shared operator checker para sa binary expressions at compound assignments (+=, -=, *=, /=, etc.)
export function evaluateBinaryOp(ctx, op, left, right, node) {
  const bothConst = left.constValue !== null && right.constValue !== null;

  if (op === 'and' || op === 'or') {
    return makeExprResult('bool');
  }

  // relational comparisons: check muna primitive compatibility tapos unit equality
  if (ORDERING_OPS.has(op) || EQUALITY_OPS.has(op)) {
    if (!areRelationallyCompatible(op, left, right)) {
      ctx.recordError(
        node.line,
        node.col,
        `Type mismatch: cannot compare '${formatTypeName(left)}' and '${formatTypeName(right)}' with '${op}'.`
      );
      return makeErrorResult('bool');
    }

    const comparingNone = EQUALITY_OPS.has(op) && (left.isNone || right.isNone);
    if (!comparingNone && !unitsEqual(left.unit, right.unit)) {
      ctx.recordError(
        node.line,
        node.col,
        `Unit mismatch: cannot compare '${formatUnitLabel(left.unit)}' and '${formatUnitLabel(right.unit)}' with '${op}'.`
      );
      return makeErrorResult('bool');
    }
    return makeExprResult('bool');
  }

  // string concatenation lang ang pinapayagan sa non-numeric '+'
  if (
    op === '+' &&
    left.type === 'string' &&
    right.type === 'string' &&
    isDimensionless(left.unit) &&
    isDimensionless(right.unit)
  ) {
    return makeExprResult('string');
  }

  // lahat ng arithmetic ops ay kailangan numeric operands (reject string, bool, range, none)
  if (!isNumericOrUnknown(left) || !isNumericOrUnknown(right)) {
    ctx.recordError(
      node.line,
      node.col,
      `Type mismatch: cannot apply '${op}' to '${formatTypeName(left)}' and '${formatTypeName(right)}'.`
    );
    return makeErrorResult();
  }

  // addition, subtraction, at modulo: kailangan eksaktong pareho yung unit ng dalawang side
  if (op === '+' || op === '-' || op === '%') {
    if (!unitsEqual(left.unit, right.unit)) {
      const bothHaveUnits = !isDimensionless(left.unit) && !isDimensionless(right.unit);
      const msg =
        op !== '%' && bothHaveUnits
          ? `Unit mismatch: cannot apply '${op}' to incompatible units '${formatUnitLabel(left.unit)}' and '${formatUnitLabel(right.unit)}'.`
          : `Unit mismatch: cannot apply '${op}' to '${formatUnitLabel(left.unit)}' and '${formatUnitLabel(right.unit)}'.`;
      ctx.recordError(node.line, node.col, msg);
      return makeErrorResult();
    }

    const constValue =
      bothConst && op !== '%'
        ? op === '+'
          ? left.constValue + right.constValue
          : left.constValue - right.constValue
        : null;
    return makeExprResult(promoteNumericType(left.type, right.type), cloneUnit(left.unit), {
      constValue,
    });
  }

  // multiplication: pagsamahin yung base units (nagka-cancel pag opposite sign tulad ng s * s^-1)
  if (op === '*') {
    return makeExprResult(
      promoteNumericType(left.type, right.type),
      multiplyUnits(left.unit, right.unit),
      { constValue: bothConst ? left.constValue * right.constValue : null }
    );
  }

  // division at floor division: i-divide yung units (nagka-cancel pag pareho)
  if (op === '/' || op === '//') {
    const constValue =
      bothConst && right.constValue !== 0
        ? op === '//'
          ? Math.floor(left.constValue / right.constValue)
          : left.constValue / right.constValue
        : null;
    return makeExprResult(
      op === '/' ? 'float' : promoteNumericType(left.type, right.type),
      divideUnits(left.unit, right.unit),
      { constValue }
    );
  }

  // exponentiation: dapat dimensionless yung exponent at constant int pag dimensional yung base
  if (op === '**' || op === '^') {
    if (!isDimensionless(right.unit)) {
      ctx.recordError(
        node.line,
        node.col,
        `Exponent for '${op}' must be dimensionless, got '${formatUnitLabel(right.unit)}'.`
      );
      return makeErrorResult();
    }

    if (isDimensionless(left.unit)) {
      return makeExprResult(promoteNumericType(left.type, right.type), emptyUnit(), {
        constValue: bothConst ? left.constValue ** right.constValue : null,
      });
    }

    if (right.constValue === null || !Number.isInteger(right.constValue)) {
      ctx.recordError(
        node.line,
        node.col,
        `Cannot raise dimensional value '${formatUnitLabel(left.unit)}' to a non-integer or non-constant exponent.`
      );
      return makeErrorResult();
    }

    return makeExprResult(
      promoteNumericType(left.type, right.type),
      powerUnit(left.unit, right.constValue),
      { constValue: left.constValue !== null ? left.constValue ** right.constValue : null }
    );
  }

  return makeExprResult();
}

// evaluate ng built-in calls (snap, emit, range) at user function calls
function evaluateCall(ctx, node) {
  const args = Array.isArray(node.arguments) ? node.arguments : [];
  const calleeName = node.callee?.type === 'Identifier' ? node.callee.name : null;

  // static dimensionless copy ang balik ng snap() para pwede i-save sa pure var
  if (calleeName === 'snap') {
    const argRes = args[0] ? evaluateExpression(ctx, args[0]) : makeExprResult();
    return makeExprResult(argRes.type === 'unknown' ? 'float' : argRes.type, emptyUnit(), {
      hasError: argRes.hasError,
    });
  }

  if (calleeName === 'emit') {
    const argRes = args[0] ? evaluateExpression(ctx, args[0]) : makeExprResult();
    return makeExprResult('unknown', emptyUnit(), { hasError: argRes.hasError });
  }

  // i-check kung 1 hanggang 3 dimensionless int lahat ng args sa range()
  if (calleeName === 'range') {
    if (args.length < 1 || args.length > 3) {
      ctx.recordError(
        node.line,
        node.col,
        `'range()' expects between 1 and 3 arguments, got ${args.length}.`
      );
      return makeErrorResult('range');
    }
    let hasError = false;
    for (const arg of args) {
      const argRes = evaluateExpression(ctx, arg);
      if (argRes.hasError) {
        hasError = true;
        continue;
      }
      if (!isDimensionless(argRes.unit)) {
        ctx.recordError(
          arg.line ?? node.line,
          arg.col ?? node.col,
          `Argument to 'range()' must be dimensionless, got '${formatUnitLabel(argRes.unit)}'.`
        );
        hasError = true;
      } else if (argRes.isNone || (argRes.type !== 'int' && argRes.type !== 'unknown')) {
        ctx.recordError(
          arg.line ?? node.line,
          arg.col ?? node.col,
          `Type mismatch: 'range()' arguments must be 'int', got '${formatTypeName(argRes)}'.`
        );
        hasError = true;
      }
    }
    return makeExprResult('range', emptyUnit(), { hasError });
  }

  // generic call: check kung declared yung callee tapos i-evaluate lahat ng arguments
  let hasError = false;
  if (calleeName && !BUILTIN_FUNCTIONS.has(calleeName)) {
    if (!ctx.lookup(calleeName)) {
      ctx.recordError(node.callee.line, node.callee.col, `Undeclared identifier '${calleeName}'.`);
      hasError = true;
    }
  } else if (!calleeName && node.callee) {
    hasError = evaluateExpression(ctx, node.callee).hasError;
  }

  for (const arg of args) {
    if (evaluateExpression(ctx, arg).hasError) hasError = true;
  }

  return makeExprResult('unknown', emptyUnit(), { hasError });
}
