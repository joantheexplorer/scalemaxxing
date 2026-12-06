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

const RELATIONAL_OPS = new Set(['<', '>', '<=', '>=', '==', '!=']);
const BUILTIN_FUNCTIONS = new Set(['snap', 'emit', 'range', 'print', 'input', 'int', 'float', 'string', 'bool']);

// check kung raw number o input() lng yung node para pede mag-adopt ng explicit dim unit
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

// i-promote sa float kapag may float sa kahit isang operand
function promoteNumericType(leftType, rightType) {
  if (leftType === 'float' || rightType === 'float') return 'float';
  if (leftType === 'int' || rightType === 'int') return 'int';
  return 'unknown';
}

// payagan ang int, float, o unknown (hindi None) para iwas cascading errors sa uninitialized dim
function isNumericOrUnknown(res) {
  return !res.isNone && (isNumericType(res.type) || res.type === 'unknown');
}

function formatTypeName(res) {
  return res.isNone ? 'none' : res.type;
}

// evaluate ng kahit anong expression node pra makuha yung type, unit, at const value nito
export function evaluateExpression(ctx, node) {
  if (!node || typeof node !== 'object') {
    return makeExprResult();
  }

  switch (node.type) {
    // literal values (int, float, string, char, bool, None)
    case 'Literal': {
      const type = node.literalType === 'none' ? 'unknown' : node.literalType;
      const constValue = typeof node.value === 'number' ? node.value : null;
      return makeExprResult(type, emptyUnit(), {
        constValue,
        isNone: node.literalType === 'none',
      });
    }

    // variable lookup.. bawal gamitin yung unit definition na parang variable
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

    // numeric value na may physical unit annotation (e.g. 100.0 [m])
    case 'Quantity': {
      const valRes = evaluateExpression(ctx, node.value);
      const unitMap = evaluateUnitAst(node.unit, ctx.unitRegistry);
      return makeExprResult(valRes.type === 'unknown' ? 'float' : valRes.type, unitMap, {
        constValue: valRes.constValue,
        hasError: valRes.hasError,
      });
    }

    // input() o cast tulad ng float(input())
    case 'InputExpression':
      return makeExprResult(node.castType || 'string');

    // unwrap ng unary +/- para di mawala yung unit ng negative quantities tulad ng -10 [m]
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

    // prefix/postfix ++ at --; retain ung type at unit ng variable
    case 'UpdateExpression': {
      const argRes = evaluateExpression(ctx, node.argument);
      if (argRes.hasError) return makeErrorResult();
      if (!isNumericOrUnknown(argRes)) {
        ctx.recordError(
          node.line,
          node.col,
          `Type mismatch: cannot apply '${node.operator}' to '${formatTypeName(argRes)}'.`
        );
        return makeErrorResult();
      }
      return makeExprResult(argRes.type, cloneUnit(argRes.unit));
    }

    case 'BinaryExpression':
      return evaluateBinary(ctx, node);

    case 'CallExpression':
      return evaluateCall(ctx, node);

    // member access (e.g. obj.prop); check muna kung declared ung object
    case 'MemberExpression': {
      const objRes = evaluateExpression(ctx, node.object);
      return makeExprResult('unknown', emptyUnit(), { hasError: objRes.hasError });
    }

    default:
      return makeExprResult();
  }
}

// check ng binary operators: logical, relational, arithmetic, at derived units
function evaluateBinary(ctx, node) {
  const left = evaluateExpression(ctx, node.left);
  const right = evaluateExpression(ctx, node.right);
  if (left.hasError || right.hasError) return makeErrorResult();

  const op = node.operator;
  const bothConst = left.constValue !== null && right.constValue !== null;

  // logical operators laging bool yung result
  if (op === 'and' || op === 'or') {
    return makeExprResult('bool');
  }

  // relational checks: dapat tugma ung unit ng left at right (maliban pag compare sa None)
  if (RELATIONAL_OPS.has(op)) {
    const comparingNone = (op === '==' || op === '!=') && (left.isNone || right.isNone);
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

  // lahat ng arithmetic ops ay kailangan numeric operands
  if (!isNumericOrUnknown(left) || !isNumericOrUnknown(right)) {
    ctx.recordError(
      node.line,
      node.col,
      `Type mismatch: cannot apply '${op}' to '${formatTypeName(left)}' and '${formatTypeName(right)}'.`
    );
    return makeErrorResult();
  }

  // addition, subtraction, at modulo: bawal pagsamahin yung magkaibang unit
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

  // multiplication: i-combine yung units ng dalawang side
  if (op === '*') {
    return makeExprResult(
      promoteNumericType(left.type, right.type),
      multiplyUnits(left.unit, right.unit),
      { constValue: bothConst ? left.constValue * right.constValue : null }
    );
  }

  // division at floor division: i-divide ung units (nagka-cancel pag pareho)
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

  // exponentiation: dapat dimensionless ung exponent at constant int pag may unit ung base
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

    // kailangan constant int yung exponent pag may unit para ma-compute ung bagong power (e.g. m^3)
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

// evaluate ng built-in calls (snap, emit, range) at iba pang function calls
function evaluateCall(ctx, node) {
  const args = Array.isArray(node.arguments) ? node.arguments : [];
  const calleeName = node.callee?.type === 'Identifier' ? node.callee.name : null;

  // binabalik ng snap() ay static dimensionless copy para pwede i-save sa pure var
  if (calleeName === 'snap') {
    const argRes = args[0] ? evaluateExpression(ctx, args[0]) : makeExprResult();
    return makeExprResult(argRes.type === 'unknown' ? 'float' : argRes.type, emptyUnit(), {
      hasError: argRes.hasError,
    });
  }

  // validate lang kung declared yung argument na pinapasa sa emit()
  if (calleeName === 'emit') {
    const argRes = args[0] ? evaluateExpression(ctx, args[0]) : makeExprResult();
    return makeExprResult('unknown', emptyUnit(), { hasError: argRes.hasError });
  }

  // dapat dimensionless ung limit argument ng range()
  if (calleeName === 'range') {
    const argRes = args[0] ? evaluateExpression(ctx, args[0]) : makeExprResult();
    if (!argRes.hasError && !isDimensionless(argRes.unit)) {
      ctx.recordError(
        args[0]?.line ?? node.line,
        args[0]?.col ?? node.col,
        `Argument to 'range()' must be dimensionless, got '${formatUnitLabel(argRes.unit)}'.`
      );
      return makeErrorResult('int');
    }
    return makeExprResult('int', emptyUnit(), { hasError: argRes.hasError });
  }

  // check kung declared ung non-builtin callee at i-evaluate lahat ng arguments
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
