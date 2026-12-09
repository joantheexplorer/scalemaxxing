
import ASTNode from './ASTNode';

export default function ASTViewer({ ast }) {
    if (!ast) {
        return (
            <p className="text-sm! text-gray-500!">
                No AST available.
            </p>
        );
    }

    return (
        <div className="w-full! max-h-[420px] overflow-auto rounded-md! border border-white/10! bg-black/10! p-3!">
            <ASTNode
                node={ast}
                label="Root"
                root
            />
        </div>
    );
}