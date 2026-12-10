import { Tokens } from '@lexer/tokens.js';

// Tokens the lexer emits for line breaks and Python-style blocks
export const LAYOUT_TOKENS = new Set([
    Tokens.NEWLINE,
    Tokens.INDENT,
    Tokens.DEDENT,
    Tokens.ENDMARKER,
]);

// Same colors as the Lexemes & Tokens table
function getTokenColor(token) {
    if (token && token.endsWith('_OPERATOR')) {
        return '#ffb072';
    }
    switch (token) {
        case Tokens.KEYWORD:
            return '#c39bff';
        case Tokens.IDENTIFIER:
            return '#6fd9a0';
        case Tokens.INTEGER_LIT:
        case Tokens.FLOAT_LIT:
        case Tokens.STRING_LIT:
        case Tokens.CHAR_LIT:
            return '#8ebcff';
        case Tokens.DELIMITER:
            return '#aab2c0';
        case Tokens.NEWLINE:
        case Tokens.INDENT:
        case Tokens.DEDENT:
            return '#38bdf8';
        case Tokens.ENDMARKER:
            return '#e879f9';
        case Tokens.ERROR:
            return '#ff8a7a';
        default:
            return '#ecebe6';
    }
}

function formatSpan(node) {
    const { start, end } = node;
    if (!start) return '';
    if (!end || (end.line === start.line && end.col === start.col)) {
        return `L${start.line}:C${start.col}`;
    }
    return `L${start.line}:C${start.col} – L${end.line}:C${end.col}`;
}

// Terminal node: one lexeme from the lexer
function TokenLeaf({ node }) {
    const isLayout = LAYOUT_TOKENS.has(node.token);

    return (
        <div className="flex items-baseline gap-2 py-0.5! ml-5! text-sm">
            <span
                className={`font-semibold text-xs ${isLayout ? 'opacity-70' : ''}`}
                style={{ color: getTokenColor(node.token) }}
            >
                {node.token}
            </span>

            {!isLayout && (
                <span className="text-orange-300 break-all">
                    {String(node.value)}
                </span>
            )}

            <span className="text-gray-600 text-xs ml-auto! pl-3! whitespace-nowrap">
                L{node.line}:C{node.col}
            </span>
        </div>
    );
}

// One node of the parse tree (CST).
// kind 'token' = leaf, 'rule' = grammar rule, 'error' = ErrorNode from error recovery.
export default function ParseTreeNode({ node, depth = 0, isOpen, showLayout }) {
    if (!node) return null;

    if (node.kind === 'token') {
        if (!showLayout && LAYOUT_TOKENS.has(node.token)) return null;
        return <TokenLeaf node={node} />;
    }

    const isError = node.kind === 'error';
    const children = Array.isArray(node.children) ? node.children : [];
    const hasVisibleChildren = children.some(
        (child) =>
            showLayout ||
            !(child.kind === 'token' && LAYOUT_TOKENS.has(child.token))
    );

    const header = (
        <>
            <span
                className={`inline-block w-4 text-gray-500 transition-transform ${
                    hasVisibleChildren ? 'group-open:rotate-90' : 'opacity-0'
                }`}
            >
                ▸
            </span>

            {isError ? (
                <>
                    <span className="font-semibold text-red-400 mr-2!">
                        ErrorNode
                    </span>
                    <span className="text-red-300 text-xs break-words">
                        {node.message}
                    </span>
                </>
            ) : (
                <span
                    className={`font-semibold ${
                        depth === 0 ? 'text-orange-400' : 'text-blue-300'
                    }`}
                >
                    {node.type}
                </span>
            )}

            <span className="text-gray-600 text-xs ml-auto! pl-3! whitespace-nowrap">
                {formatSpan(node)}
            </span>
        </>
    );

    const wrapperClass = isError
        ? 'rounded border border-red-500/30 bg-red-500/10 my-1!'
        : '';

    if (!hasVisibleChildren) {
        return (
            <div className={`${wrapperClass} text-sm`}>
                <div className="flex items-center py-1! px-1!">{header}</div>
            </div>
        );
    }

    return (
        <details open={isOpen(depth)} className={`group ${wrapperClass} text-sm`}>
            <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden flex items-center py-1! px-1! hover:bg-white/5 rounded">
                {header}
            </summary>

            <div className="ml-3! border-l border-white/10">
                {children.map((child, index) => (
                    <ParseTreeNode
                        key={index}
                        node={child}
                        depth={depth + 1}
                        isOpen={isOpen}
                        showLayout={showLayout}
                    />
                ))}
            </div>
        </details>
    );
}
