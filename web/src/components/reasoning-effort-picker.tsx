import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { automaticEffortLabel, reasoningEffortLabels, selectedReasoningEffort, type ReasoningEffort } from "@/lib/reasoning-effort";

export function ReasoningEffortPicker({ levels, value, preference, onChange, disabled }: {
  levels: ReasoningEffort[];
  value: ReasoningEffort;
  preference: ReasoningEffort;
  onChange: (value: ReasoningEffort) => void;
  disabled?: boolean;
}) {
  if (!levels.length) return null;
  return (
    <Select value={value} disabled={disabled} onValueChange={next => onChange(selectedReasoningEffort(levels, next))}>
      <SelectTrigger className="w-auto shrink-0" aria-label="思考等级">
        <span>思考</span><SelectValue />
      </SelectTrigger>
      <SelectContent side="top" align="end">
        <SelectGroup>
          <SelectLabel>思考等级</SelectLabel>
          <SelectItem value="auto">{automaticEffortLabel(levels, preference)}</SelectItem>
          {levels.map(level => <SelectItem key={level} value={level}>{reasoningEffortLabels[level]}</SelectItem>)}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}
