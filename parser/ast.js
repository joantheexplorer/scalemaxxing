// root program node ng ast
export function program(body) {
  return { type: 'Program', body };
}

// mga declaration nodes (unit, dim, pure, weight)
export function unitDeclaration(name, expression, line, col) {
  return { type: 'UnitDeclaration', name, expression, line, col };
}

export function dimDeclaration(name, value, unit, line, col) {
  return { type: 'DimDeclaration', name, value, unit, line, col };
}

export function pureDeclaration(name, value, line, col) {
  return { type: 'PureDeclaration', name, value, line, col };
}

export function weightDeclaration(name, value, line, col) {
  return { type: 'WeightDeclaration', name, value, line, col };
}

// assignment at reactive link statements (weight, =, =>, <=>)
export function weightAssignment(target, value, line, col) {
  return { type: 'WeightAssignment', target, value, line, col };
}

export function assignmentStatement(target, operator, expression, line, col) {
  return { type: 'AssignmentStatement', target, operator, expression, line, col };
}

export function flowStatement(target, operator, expression, line, col) {
  return { type: 'FlowStatement', target, operator, expression, line, col };
}

export function bindStatement(target, operator, expression, line, col) {
  return { type: 'BindStatement', target, operator, expression, line, col };
}

// control flow, halt, print, at expression statements
export function ifStatement(condition, consequent, elifBranches, alternate, line, col) {
  return { type: 'IfStatement', condition, consequent, elifBranches, alternate, line, col };
}

export function whenStatement(condition, body, line, col) {
  return { type: 'WhenStatement', condition, body, line, col };
}

export function forStatement(variable, iterable, body, alternate, line, col) {
  return { type: 'ForStatement', variable, iterable, body, alternate, line, col };
}

export function whileStatement(condition, body, alternate, line, col) {
  return { type: 'WhileStatement', condition, body, alternate, line, col };
}

export function haltStatement(body, line, col) {
  return { type: 'HaltStatement', body, line, col };
}


// laging array yung arguments ng print para suportado yung print(a, b, ...)
export function printStatement(args, line, col) {
  return {
    type: 'PrintStatement',
    arguments: Array.isArray(args) ? args : args ? [args] : [],
    line,
    col,
  };
}

export function expressionStatement(expression, line, col) {
  return { type: 'ExpressionStatement', expression, line, col };
}

// expression at literal nodes
export function inputExpression(castType, line, col) {
  return { type: 'InputExpression', castType, line, col };
}

export function quantity(value, unit, line, col) {
  return { type: 'Quantity', value, unit, line, col };
}

export function binaryExpression(operator, left, right, line, col) {
  return { type: 'BinaryExpression', operator, left, right, line, col };
}

export function unaryExpression(operator, argument, prefix, line, col) {
  return { type: 'UnaryExpression', operator, argument, prefix, line, col };
}

export function updateExpression(operator, argument, prefix, line, col) {
  return { type: 'UpdateExpression', operator, argument, prefix, line, col };
}

export function callExpression(callee, args, line, col) {
  return { type: 'CallExpression', callee, arguments: args, line, col };
}

export function memberExpression(object, property, line, col) {
  return { type: 'MemberExpression', object, property, line, col };
}

export function identifier(name, line, col) {
  return { type: 'Identifier', name, line, col };
}

// f-string node na may list ng text literals at identifier parts
export function fstringLiteral(parts, line, col) {
  return { type: 'FStringLiteral', parts, line, col };
}

export function literal(literalType, value, line, col) {
  return { type: 'Literal', literalType, value, line, col };
}
