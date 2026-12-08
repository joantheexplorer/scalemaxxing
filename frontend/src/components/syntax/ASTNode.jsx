
function formatValue(value) {
    if (value === null) return 'null';
    if (typeof value === 'string') return `"${value}"`;
    return String(value);
}

function TreeValue({ value, label }) {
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
                        />
                    ))
                )}
            </div>
        );
    }

    // Handle nested objects
    if (value !== null && typeof value === 'object') {
        return (
            <ASTNode
                node={value}
                label={label}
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

export default function ASTNode({ node, label, root = false }) {

    if (!node || typeof node !== 'object') {
        return null;
    }

    const nodeType = node.type || label;

    const properties = Object.entries(node).filter(
        ([key]) => key !== 'type' && key !== 'line' && key !== 'col'
    );

    return (
        <details open={root} className="text-sm">

            <summary className="cursor-pointer list-none flex items-center gap- py-1! hover:bg-white/5 rounded px-1!">

                <span className="text-gray-500 text-lg">
                    {root ? '●' : '▸'}
                </span>

                <span className={`font-semibold mx-2! ${
                    root
                        ? 'text-orange-400'
                        : 'text-blue-300'
                }`}>
                    {nodeType}
                </span>

                {!root && node.line != null && (
                    <span className="text-gray-600 text-xs ml-auto">
                        L{node.line}: C{node.col}
                    </span>
                )}

            </summary>

            {properties.length > 0 && (
                <div className="ml-3! border-l border-white/10">

                    {properties.map(([key, value]) => (
                        <TreeValue
                            key={key}
                            label={key}
                            value={value}
                        />
                    ))}

                </div>
            )}

        </details>
    );
}