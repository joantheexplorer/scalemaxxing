import { useState } from 'react';
import SyntaxAnalysis from './syntax/SyntaxAnalysis';

export default function OutputBox({ syntaxResult, isAnalyzed }) {
    const [activeTab, setActiveTab] = useState('syntax');

    const tabClass = (tab) =>
			`px-4! py-2! text-md! bg-transparent! font-semibold! border-x-0! rounded-none! border-t-0! border-b-2! transition-colors! ${
				activeTab === tab
					? 'border-orange-500! text-orange-400!'
					: 'border-transparent! hover:text-orange-400/80!'
			}`;

    return (
			<div className="w-full rounded-lg bg-(--tb-bgclr-accent) overflow-hidden">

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
				<div className="p-4! min-h-60!">

					{activeTab === 'syntax' && (
						<SyntaxAnalysis
							syntaxResult={syntaxResult}
							isAnalyzed={isAnalyzed}
						/>
					)}

					{activeTab === 'semantic' && (
						<div className="flex flex-col items-center justify-center min-h-48 text-center!">
							<p className="font-semibold! text-gray-[--font-clr]!">
								Semantic Analysis
							</p>
							<p className="text-sm! text-gray-500! mt-2!">
								Semantic analyzer output will appear here.
							</p>
						</div>
					)}

				</div>
			</div>
    );
}