function isErrorNode(node) {
    if (!node || typeof node !== 'object') return false;
    return (
        node.kind === 'error' ||
        node.type === 'ErrorNode' ||
        node.error === true ||
        Boolean(node.message && (node.kind === 'error' || node.type === 'Error'))
    );
}

function formatValue(value) {
    if (value === null) return 'null';
    if (typeof value === 'string') return `"${value}"`;
    return String(value);
}

function formatSpan(node) {
    if (node?.start && node?.end) {
        if (
            node.start.line === node.end.line &&
            node.start.col === node.end.col
        ) {
            return `L${node.start.line}:C${node.start.col}`;
        }
        return `L${node.start.line}:C${node.start.col} – L${node.end.line}:C${node.end.col}`;
    }
    if (node?.line != null) {
        return node.col != null ? `L${node.line}:C${node.col}` : `L${node.line}`;
    }
    return '';
}

function TreeValue({ value, label, depth, isOpen }) {
    // Handle arrays of AST nodes or values
    if (Array.isArray(value)) {
        return (
            <div className="border-l! border-white/10! pl-3! flex flex-col gap-2!">
                {value.length === 0 ? (
                    <span className="text-gray-500! text-md!">Empty</span>
                ) : (
                    value.map((item, index) => (
                        <TreeValue
                            key={index}
                            value={item}
                            label={`${label}[${index}]`}
                            depth={depth}
                            isOpen={isOpen}
                        />
                    ))
                )}
            </div>
        );
    }

    // Handle nested AST / object nodes
    if (value !== null && typeof value === 'object') {
        return (
            <ASTNode
                node={value}
                label={label}
                depth={depth + 1}
                isOpen={isOpen}
            />
        );
    }

    // Handle primitive values
    return (
        <div className="flex items-start gap-2 text-sm py-0.5">
            <span className="text-gray-500 min-w-24 ml-4!">
                {label}:
            </span>

            <span className="text-orange-300 break-all">
                {formatValue(value)}
            </span>
        </div>
    );
}

export default function ASTNode({
    node,
    label,
    depth = 0,
    root = false,
    isOpen,
}) {
    if (!node || typeof node !== 'object') {
        return null;
    }

    const isError = isErrorNode(node);
    const nodeType = node.type || label;
    const spanText = formatSpan(node);

    const properties = Object.entries(node).filter(
        ([key]) =>
            key !== 'type' &&
            key !== 'line' &&
            key !== 'col' &&
            key !== 'start' &&
            key !== 'end'
    );

    const openState = typeof isOpen === 'function' ? isOpen(depth) : Boolean(root);

    const header = (
        <>
            <span
                className={`inline-block w-4 text-gray-500 transition-transform ${
                    properties.length > 0 ? 'group-open:rotate-90' : 'opacity-0'
                }`}
            >
                ▸
            </span>

            {isError ? (
                <>
                    <span className="font-semibold text-red-400 mr-2!">
                        {node.type || 'ErrorNode'}
                    </span>
                    {node.message && (
                        <span className="text-red-300 text-xs break-words">
                            {node.message}
                        </span>
                    )}
                </>
            ) : (
                <span
                    className={`font-semibold mx-1! ${
                        root ? 'text-orange-400' : 'text-blue-300'
                    }`}
                >
                    {nodeType}
                </span>
            )}

            {!root && spanText && (
                <span className="text-gray-600 text-xs ml-auto! pl-3! whitespace-nowrap">
                    {spanText}
                </span>
            )}
        </>
    );

    const wrapperClass = isError
        ? 'rounded border border-red-500/30 bg-red-500/10 my-1!'
        : '';

    if (properties.length === 0) {
        return (
            <div className={`${wrapperClass} text-sm`}>
                <div className="flex items-center py-1! px-1!">{header}</div>
            </div>
        );
    }

    return (
        <details open={openState} className={`group ${wrapperClass} text-sm`}>
            <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden flex items-center py-1! px-1! hover:bg-white/5 rounded">
                {header}
            </summary>

            <div className="ml-3! border-l border-white/10">
                {properties.map(([key, value]) => (
                    <TreeValue
                        key={key}
                        label={key}
                        value={value}
                        depth={depth}
                        isOpen={isOpen}
                    />
                ))}
            </div>
        </details>
    );
}