
export default function SemanticAnalysis({
    semantics,
    syntaxResult,
    isAnalyzed
}) {
    if (!isAnalyzed) {
        return (
            <div className="flex items-center justify-center min-h-48 text-center">
                <div>
                    <p className="font-semibold text-(--font-clr)">
                        No semantic analysis available.
                    </p>
                    <p className="text-sm text-gray-500 mt-2">
                        Enter code and click Analyze to generate the semantic output.
                    </p>
                </div>
            </div>
        );
    }

    if (!syntaxResult?.valid) {
        return (
            <div className="flex items-center justify-center min-h-48 text-center">
                <div>
                    <p className="font-semibold text-yellow-400">
                        Semantic analysis unavailable.
                    </p>
                    <p className="text-sm text-gray-500 mt-2">
                        Resolve the syntax errors before performing semantic analysis.
                    </p>
                </div>
            </div>
        );
    }

    if (!semantics) return null;

    const { valid, symbolTable = [], errors = [] } = semantics;

    // Show one error at a time: the first one. Once it is fixed and the code
    // is analyzed again, the next remaining error (if any) takes its place.
    const displayedErrors = errors.slice(0, 1);
    const totalErrors = errors.length;
    const hiddenErrors = totalErrors - displayedErrors.length;

    return (
        <div className="flex flex-col gap-5">

            {/* Semantic Status */}
            <div className="flex items-center justify-between flex-wrap gap-2">
                <div>
                    <p className={`font-semibold ${
                        valid ? 'text-green-400' : 'text-red-400'
                    }`}>
                        {valid
                            ? 'Semantic analysis passed'
                            : 'Semantic errors detected'}
                    </p>

                    <p className="text-xs text-gray-500 mt-1!">
                        {valid
                            ? 'No semantic errors were found.'
                            : totalErrors === 1
                                ? '1 error encountered during semantic analysis.'
                                : `${totalErrors} errors encountered during semantic analysis. Showing the first one only.`}
                    </p>
                </div>

                <span className={`text-xs font-semibold px-3! py-1! rounded ${
                    valid
                        ? 'bg-green-500/10 text-green-400'
                        : 'bg-red-500/10 text-red-400'
                }`}>
                    {valid ? 'VALID' : 'INVALID'}
                </span>
            </div>

            {/* Symbol Table */}
            <div className="flex flex-col gap-3">
                <div>
                    <p className="font-semibold text-(--font-clr)">
                        Symbol Table
                    </p>
                    <p className="text-xs text-gray-500 mt-1!">
                        Declared identifiers and their associated properties.
                    </p>
                </div>

                {symbolTable.length > 0 ? (
                    <div className="overflow-x-auto rounded-lg border border-(--font-clr)/10">
                        <table className="w-full text-sm text-left">
                            <thead className="bg-(--font-clr)/5 text-gray-500">
                                <tr>
                                    <th className="px-4! py-3!">Name</th>
                                    <th className="px-4! py-3!">Type</th>
                                    <th className="px-4! py-3!">Unit</th>
                                    <th className="px-4! py-3!">Kind</th>
                                    <th className="px-4! py-3!">Line</th>
                                </tr>
                            </thead>

                            <tbody>
                                {symbolTable.map((symbol, index) => (
                                    <tr
                                        key={`${symbol.name}-${index}`}
                                        className="border-t border-white/10 text-(--font-clr)"
                                    >
                                        <td className="px-4! py-3! font-medium">
                                            {symbol.name}
                                        </td>
                                        <td className="px-4! py-3!">
                                            {symbol.type || '—'}
                                        </td>
                                        <td className="px-4! py-3!">
                                            {symbol.unit || '—'}
                                        </td>
                                        <td className="px-4! py-3!">
                                            {symbol.kind || '—'}
                                        </td>
                                        <td className="px-4! py-3!">
                                            {symbol.line ?? '—'}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                ) : (
                    <p className="text-sm text-gray-500 text-center py-4!">
                        No symbols were recorded.
                    </p>
                )}
            </div>

            {/* Semantic Errors */}
            <div className="flex flex-col gap-3">
                <div>
                    <p className="font-semibold text-(--font-clr)">
                        Semantic Errors
                    </p>
                    <p className="text-xs text-gray-500 mt-1!">
                        Issues found during semantic validation.
                    </p>
                </div>

                {displayedErrors.length > 0 ? (
                    <>
                        {displayedErrors.map((error, index) => (
                            <div
                                key={index}
                                className="border border-red-500/30 bg-red-500/10 rounded-md p-3!"
                            >
                                <div className="flex justify-between gap-3 flex-wrap">
                                    <span className="text-red-400 text-sm font-semibold">
                                        Error {index + 1} of {totalErrors}
                                    </span>

                                    <span className="text-xs text-gray-500">
                                        Line {error.line}, Column {error.col}
                                    </span>
                                </div>

                                <p className="text-sm text-(--font-clr)/80 mt-2!">
                                    {error.message}
                                </p>
                            </div>
                        ))}

                        {hiddenErrors > 0 && (
                            <p className="text-xs text-gray-500">
                                {hiddenErrors} more {hiddenErrors === 1 ? 'error is' : 'errors are'} hidden.
                                Fix this one and click Analyze to see the next.
                            </p>
                        )}
                    </>
                ) : (
                    <p className="text-sm text-green-400">
                        No semantic errors found.
                    </p>
                )}
            </div>

        </div>
    );
}