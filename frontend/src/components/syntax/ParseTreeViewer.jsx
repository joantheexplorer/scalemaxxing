import { useMemo, useState } from 'react';
import { formatCST } from '@cst/cst.js';
import ParseTreeNode from './ParseTreeNode';

// Trees up to this many nodes open fully by default; bigger ones open two levels
const AUTO_OPEN_LIMIT = 80;

function countNodes(node, totals = { rules: 0, tokens: 0, errors: 0 }) {
    if (!node) return totals;

    if (node.kind === 'token') totals.tokens++;
    else if (node.kind === 'error') totals.errors++;
    else totals.rules++;

    if (Array.isArray(node.children)) {
        node.children.forEach((child) => countNodes(child, totals));
    }
    return totals;
}

const actionButton =
    'text-xs! px-2.5! py-1! rounded-md! bg-white/5! border-white/10!';

export default function ParseTreeViewer({ cst, valid }) {
    const [mode, setMode] = useState('auto'); // 'auto' | 'all' | 'none'
    const [version, setVersion] = useState(0); // bump to re-apply expand / collapse
    const [showLayout, setShowLayout] = useState(true);
    const [copyMessage, setCopyMessage] = useState('');

    const totals = useMemo(() => countNodes(cst), [cst]);

    if (!cst) {
        return (
            <p className="text-sm! text-gray-500!">
                No parse tree available.
            </p>
        );
    }

    const totalNodes = totals.rules + totals.tokens + totals.errors;

    const isOpen = (depth) => {
        if (mode === 'all') return true;
        if (mode === 'none') return depth === 0;
        return totalNodes <= AUTO_OPEN_LIMIT || depth <= 1;
    };

    const applyMode = (next) => {
        setMode(next);
        setVersion((v) => v + 1);
    };

    const handleCopy = async () => {
        try {
            await navigator.clipboard.writeText(formatCST(cst));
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
                    The program has syntax errors, so the tree contains
                    ErrorNodes (in red) where the parser had to recover.
                </p>
            )}

            <div className="flex items-center flex-wrap gap-2">
                <button className={actionButton} onClick={() => applyMode('all')}>
                    Expand all
                </button>
                <button className={actionButton} onClick={() => applyMode('none')}>
                    Collapse all
                </button>
                <button className={actionButton} onClick={handleCopy}>
                    Copy as text
                </button>
                {copyMessage && (
                    <span className="text-xs text-green-400">{copyMessage}</span>
                )}

                <label className="flex items-center gap-1.5 text-xs text-gray-400 ml-auto! cursor-pointer">
                    <input
                        type="checkbox"
                        className="accent-orange-500"
                        checked={showLayout}
                        onChange={(e) => setShowLayout(e.target.checked)}
                    />
                    Show layout tokens
                </label>
            </div>

            <p className="text-xs! text-gray-500!">
                {totals.rules} rules · {totals.tokens} tokens · {totals.errors}{' '}
                {totals.errors === 1 ? 'error' : 'errors'}
            </p>

            <div className="w-full! max-h-[420px] overflow-auto rounded-md! border border-white/10! bg-black/10! p-3!">
                <ParseTreeNode
                    key={version}
                    node={cst}
                    isOpen={isOpen}
                    showLayout={showLayout}
                />
            </div>
        </div>
    );
}
