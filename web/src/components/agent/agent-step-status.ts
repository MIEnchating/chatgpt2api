import { CheckIcon as Check } from "@phosphor-icons/react/dist/csr/Check";
import { WarningCircleIcon as CircleAlert } from "@phosphor-icons/react/dist/csr/WarningCircle";
import { ClockIcon as Clock } from "@phosphor-icons/react/dist/csr/Clock";
import { CircleNotchIcon as LoaderCircle } from "@phosphor-icons/react/dist/csr/CircleNotch";
import { SquareIcon as Square } from "@phosphor-icons/react/dist/csr/Square";
import type { Icon } from "@phosphor-icons/react";

// Shared step states for every agent surface (canvas, video contract import, workflow draft).
export type AgentStepStatus = "running" | "success" | "error" | "waiting" | "changed" | "partial" | "interrupted";

export const AGENT_STEP_STATUS: Record<AgentStepStatus, { label: string; icon: Icon; spin?: boolean }> = {
  running: { label: "执行中", icon: LoaderCircle, spin: true },
  success: { label: "已完成", icon: Check },
  error: { label: "失败", icon: CircleAlert },
  waiting: { label: "待继续", icon: Clock },
  changed: { label: "已调整", icon: Check },
  partial: { label: "部分完成", icon: CircleAlert },
  interrupted: { label: "已中断", icon: Square },
};
