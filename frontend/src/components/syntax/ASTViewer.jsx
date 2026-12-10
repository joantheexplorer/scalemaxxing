import { useMemo, useState } from 'react';
import ASTNode from './ASTNode';

// Trees up to this many nodes open fully by default; bigger ones open two levels
const AUTO_OPEN_LIMIT = 80;

function isPlainASTNode(value) {
    return (
        value !== null &&
        typeof value === 'object' &&
        !Array.isArray(value) &&
        ('type' in value || 'kind' in value)
    );
}

function isErrorASTNode(node) {
    return (
        node?.kind === 'error' ||
        node?.type === 'ErrorNode' ||
        node?.error === true
    );
}

function countASTStats(node, totals = { nodes: 0, fields: 0, errors: 0 }) {
    if (!node || typeof node !== 'object') return totals;

    if (Array.isArray(node)) {
        node.forEach((item) => countASTStats(item, totals));
        return totals;
    }

    if (isPlainASTNode(node)) {
        totals.nodes++;
        if (isErrorASTNode(node)) {
            totals.errors++;
        }
    }

    for (const [key, val] of Object.entries(node)) {
        if (key === 'type' || key === 'kind' || key === 'line' || key === 'col') {
            continue;
        }
        if (val !== null && typeof val === 'object') {
            countASTStats(val, totals);
        } else {
            totals.fields++;
        }
    }

    return totals;
}

function formatASTAsText(node, indent = 0, label = null) {
    const pad = '  '.repeat(indent);

    if (node === null || node === undefined) {
        return `${pad}${label ? `${label}: ` : ''}${String(node)}`;
    }

    if (typeof node !== 'object') {
        const formatted = typeof node === 'string' ? `"${node}"` : String(node);
        return `${pad}${label ? `${label}: ` : ''}${formatted}`;
    }

    if (Array.isArray(node)) {
        const prefix = `${pad}${label ? `${label}: ` : ''}[`;
        if (node.length === 0) return `${prefix}]`;
        const items = node.map((item, idx) =>
            formatASTAsText(item, indent + 1, `[${idx}]`)
        );
        return `${prefix}\n${items.join('\n')}\n${pad}]`;
    }

    const headerLabel = node.type || label || 'Node';
    const loc =
        node.line != null
            ? ` (L${node.line}${node.col != null ? `:C${node.col}` : ''})`
            : '';
    const prefix =
        label && node.type
            ? `${pad}${label} (${node.type})${loc}`
            : `${pad}${headerLabel}${loc}`;

    const entries = Object.entries(node).filter(
        ([key]) => key !== 'type' && key !== 'line' && key !== 'col'
    );

    if (entries.length === 0) {
        return prefix;
    }

    const childrenText = entries.map(([key, val]) =>
        formatASTAsText(val, indent + 1, key)
    );

    return `${prefix}\n${childrenText.join('\n')}`;
}

const actionButton =
    'text-xs! px-2.5! py-1! rounded-md! bg-white/5! border border-white/10! hover:bg-white/10! cursor-pointer';

export default function ASTViewer({ ast, valid = true }) {
    const [mode, setMode] = useState('auto'); // 'auto' | 'all' | 'none'
    const [version, setVersion] = useState(0); // bump to re-apply expand / collapse
    const [copyMessage, setCopyMessage] = useState('');

    const totals = useMemo(() => countASTStats(ast), [ast]);

    if (!ast) {
        return (
            <p className="text-sm! text-gray-500!">
                No AST available.
            </p>
        );
    }

    const totalCount = totals.nodes + totals.fields;

    const isOpen = (depth) => {
        if (mode === 'all') return true;
        if (mode === 'none') return depth === 0;
        return totalCount <= AUTO_OPEN_LIMIT || depth <= 1;
    };

    const applyMode = (next) => {
        setMode(next);
        setVersion((v) => v + 1);
    };

    const handleCopy = async () => {
        try {
            await navigator.clipboard.writeText(formatASTAsText(ast));
            setCopyMessage('Copied!');
        } catch {
            setCopyMessage('Copy failed — select text manually.');
        }
        setTimeout(() => setCopyMessage(''), 2000);
    };

    return (
        <div className="flex flex-col gap-3">
            {!valid && (
                <p className="text-xs! text-red-400!">
                    The program has syntax errors, so the AST may be partial or
                    contain error nodes.
                </p>
            )}

            <div className="flex items-center flex-wrap gap-2">
                <button
                    type="button"
                    className={actionButton}
                    onClick={() => applyMode('all')}
                >
                    Expand all
                </button>
                <button
                    type="button"
                    className={actionButton}
                    onClick={() => applyMode('none')}
                >
                    Collapse all
                </button>
                <button
                    type="button"
                    className={actionButton}
                    onClick={handleCopy}
                >
                    Copy as text
                </button>
                {copyMessage && (
                    <span className="text-xs text-green-400">{copyMessage}</span>
                )}
            </div>

            <p className="text-xs! text-gray-500!">
                {totals.nodes} {totals.nodes === 1 ? 'node' : 'nodes'} ·{' '}
                {totals.fields} {totals.fields === 1 ? 'field' : 'fields'} ·{' '}
                {totals.errors} {totals.errors === 1 ? 'error' : 'errors'}
            </p>

            <div className="w-full! max-h-[420px] overflow-auto rounded-md! border border-white/10! bg-black/10! p-3!">
                <ASTNode
                    key={version}
                    node={ast}
                    label="Root"
                    depth={0}
                    root
                    isOpen={isOpen}
                />
            </div>
        </div>
    );
}