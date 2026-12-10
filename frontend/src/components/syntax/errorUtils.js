function cloneWithChildren(node, children) {
    return Object.assign(Object.create(Object.getPrototypeOf(node)), node, {
        children,
    });
}

export function keepFirstError(cst) {
    let errorCount = 0;
    let firstKept = false;

    function walk(node) {
        if (!node) return [node];

        const isError = node.kind === 'error';
        if (isError) errorCount++;

        const keepAsError = isError && !firstKept;
        if (keepAsError) firstKept = true;

        if (!Array.isArray(node.children)) {
            return isError && !keepAsError ? [] : [node];
        }

        const children = node.children.flatMap(walk);

        if (isError && !keepAsError) return children;
        return [cloneWithChildren(node, children)];
    }

    if (!cst) return { tree: cst, errorCount: 0 };

    const [tree] = walk(cst);
    return { tree, errorCount };
}
