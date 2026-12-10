import { useState } from 'react';
import ASTViewer from './ASTViewer';
import ParseTreeViewer from './ParseTreeViewer';

export default function SyntaxAnalysis({ syntaxResult, cstResult, isAnalyzed, onJumpToError }) {
    const [view, setView] = useState('ast');

	// PAG EMPTY PALANG INPUT
    if (!isAnalyzed || !syntaxResult) {
        return (
            <div className="flex items-center justify-center min-h-48 text-center">
                <div>
                    <p className="font-semibold! text-[--font-clr]!">
                        No syntax analysis available.
                    </p>
                    <p className="text-sm! text-gray-500! mt-2!">
                        Enter code and click Analyze to generate the syntax output.
                    </p>
                </div>
            </div>
        );
    }

    const { valid, ast, errors } = syntaxResult;

    // Show one error at a time: the first one. Once it is fixed and the code
    // is analyzed again, the next remaining error (if any) takes its place.
    const displayedErrors = errors.slice(0, 1);
    const totalErrors = errors.length;
    const hiddenErrors = totalErrors - displayedErrors.length;

	// RESULT/OUTPUT  
    return (
        <div className="flex flex-col gap-4">

            {/* Parsing Status */}
            <div className="flex items-center justify-between flex-wrap gap-2!">
                <div>
                    <p className={`font-semibold! ${
                        valid ? 'text-green-400!' : 'text-red-400!'
                    }`}>
                        {valid ? 'Syntax is valid' : 'Syntax errors detected'}
                    </p>

                    <p className="text-xs! text-gray-500! mt-1!">
                        {valid
                            ? 'Parsing completed successfully.'
                            : totalErrors === 1
                                ? '1 error encountered during parsing.'
                                : `${totalErrors} errors encountered during parsing. Showing the first one only.`
                        }
                    </p>
                </div>

                <span className={`text-xs! font-semibold! px-3! py-1! rounded! ${
                    valid
                        ? 'bg-green-500/10! text-green-400!'
                        : 'bg-red-500/10! text-red-400!'
                }`}>
                    {valid ? 'VALID' : 'INVALID'}
                </span>
            </div>

            {/* AST | Parse Tree Tabs */}
            <div className="flex gap-4 border-b! border-white/10!">
                <button
                    onClick={() => setView('ast')}
                    className={`pb-2 text-sm font-semibold bg-transparent! border-x-0! rounded-none! border-t-0! border-b-0! transition-colors ${
                        view === 'ast'
                            ? 'border-b-2! border-orange-500! text-orange-400!'
                            : 'text-(--font-clr)! hover:text-orange-400/80!'
                    }`}
                >
                    Abstract Syntax Tree
                </button>
				
				<button
                    onClick={() => setView('parseTree')}
                    className={`pb-2! text-sm! font-semibold bg-transparent! border-x-0! rounded-none! border-t-0! border-b-0! transition-colors ${
                        view === 'parseTree'
                            ? 'border-b-2! border-orange-500! text-orange-400!'
                            : 'text-(--font-clr)! hover:text-orange-400/80!'
                    }`}
                >
                    Parse Tree
                </button>
            </div>

            {/* Output */}
            {view === 'parseTree' ? (
                <ParseTreeViewer
                    cst={cstResult?.cst}
                    valid={valid}
                    totalErrors={totalErrors}
                />
            ) : valid ? (
                <ASTViewer ast={ast} />
            ) : (
                <div className="flex flex-col gap-3">
                    <p className="text-sm font-semibold text-(--font-clr)/60">
                        Error Details
                    </p>

                    {displayedErrors.map((error, index) => (
                        <button
                            type="button"
                            key={index}
                            onClick={() => onJumpToError?.(error)}
                            title="Jump to this error in the editor"
                            className="w-full!  text-left! border border-red-500/30! bg-red-500/10! hover:bg-red-500/15! rounded-md p-3! cursor-pointer!"
                        >
                            <div className="flex justify-between items-center gap-3! flex-wrap mr-2!">
                                <span className="text-red-400! text-sm font-semibold">
                                    Error {index + 1} of {totalErrors}
                                </span>

                                <span className="text-xs text-gray-500!">
                                    Line {error.line}, Column {error.col}
                                </span>
                            </div>

                            <p className="text-sm items-center text-(--font-clr)/60!">
                                {error.message}
                            </p>
                        </button>
                    ))}

                    {hiddenErrors > 0 && (
                        <p className="text-xs! text-gray-500!">
                            {hiddenErrors} more {hiddenErrors === 1 ? 'error is' : 'errors are'} hidden.
                            Fix this one and click Analyze to see the next.
                        </p>
                    )}
                </div>
            )}
        </div>
    );
}