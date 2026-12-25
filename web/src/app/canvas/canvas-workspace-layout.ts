export type CanvasTool = "select" | "pan";

export const CANVAS_AGENT_WIDTH = 500;

export function canvasWorkspaceControlsLayout(width: number, agentOpen: boolean) {
  // Collapse the management label before wrapping the view controls.
  const available = width + (agentOpen ? 56 : 0);
  return { stacked: available < 1152, showManagementLabel: available >= 1296 };
}
