// AI Elements pattern: https://ui.shadcn.com/docs/ai-elements/radix/checkpoint
import { GitBranchIcon as GitBranch } from "@phosphor-icons/react/dist/csr/GitBranch";
import { Button } from "@/components/ui/button";
export function Checkpoint({
  disabled = false,
  editing = false,
  onEdit,
}: {
  disabled?: boolean;
  editing?: boolean;
  onEdit: () => void;
}) {
  return (
    <Button
      data-ai-element="checkpoint"
      type="button"
      variant="ghost"
      size="xs"
      disabled={disabled}
      data-tooltip="从这个对话检查点重新编辑"
      onClick={onEdit}
    >
      <GitBranch />
      {editing ? "正在编辑" : "编辑并继续"}
    </Button>
  );
}
