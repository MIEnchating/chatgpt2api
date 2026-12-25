import { ReasoningEffortPicker } from "@/components/reasoning-effort-picker";
import type { useCanvasCodexAgent } from "./agent/canvas-codex-agent";

export function CanvasCodexModelPicker({ agent, disabled }: {
  agent: ReturnType<typeof useCanvasCodexAgent>;
  disabled: boolean;
}) {
  const selected = agent.models.find(item => item.model === agent.model);
  const models = agent.connected ? agent.models.map(item => ({ value: item.model, label: item.displayName })) : [];
  return <ReasoningEffortPicker label="Codex 模型" model={agent.model} className="w-full" disabled={disabled} placeholder="请先连接 Codex"
    selection={{ models, onModelChange: agent.setModel }}
    choice={{ options: selected?.supportedReasoningEfforts.map(item => item.reasoningEffort) || [], value: agent.effort, onChange: agent.setEffort }} />;
}
