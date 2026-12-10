import { useState } from 'react';
import SyntaxAnalysis from './syntax/SyntaxAnalysis';
import SemanticAnalysis from './syntax/SemanticAnalysis';

<<<<<<< HEAD
export default function OutputBox({ syntaxResult, cstResult, isAnalyzed, semanticResult }) {
=======
export default function OutputBox({ syntaxResult, cstResult, isAnalyzed, semanticResult, onJumpToError }) {
>>>>>>> 2c7035179d7e9ec858be44d3680147de1648f8a6
    const [activeTab, setActiveTab] = useState('syntax');

    const tabClass = (tab) =>
			`px-4! py-2! text-md! bg-transparent! font-semibold! border-x-0! rounded-none! border-t-0! border-b-2! transition-colors! ${
				activeTab === tab
					? 'border-orange-500! text-orange-400!'
					: 'border-transparent! hover:text-orange-400/80!'
			}`;

    return (
			<div className="w-full rounded-lg bg-(--tb-bgclr-accent) overflow-auto scrollbar-none">

				{/* Main Analyzer Tabs */}
				<div className="flex! border-b! border-b-white/10!  px-3!">
					<button
						className={tabClass('syntax')}
						onClick={() => setActiveTab('syntax')}
					>
						Syntax Analysis
					</button>

					<button
						className={tabClass('semantic')}
						onClick={() => setActiveTab('semantic')}
					>
						Semantic Analysis
					</button>
				</div>

				{/* Analyzer Content */}
				<div className="p-4! max-h-115! overflow-auto scrollbar-none">

					{activeTab === 'syntax' && (
						<SyntaxAnalysis
							syntaxResult={syntaxResult}
							cstResult={cstResult}
							isAnalyzed={isAnalyzed}
                            onJumpToError={onJumpToError}
						/>
					)}

					{activeTab === 'semantic' && (
						<SemanticAnalysis
							semantics={semanticResult}
							syntaxResult={syntaxResult}
							isAnalyzed={isAnalyzed}
                            onJumpToError={onJumpToError}
						/>
					)}

				</div>
			</div>
    );
}