import { useNavigate } from "react-router-dom";
import { Tool } from "@/components/ai-elements/tool";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Item, ItemContent, ItemTitle, ItemDescription, ItemActions } from "@/components/ui/item";
import { ScrollArea } from "@/components/ui/scroll-area";
import type { CanvasNode } from "@/services/api/canvas";
import { requestStudioConversation } from "@/store/image-conversations";
import type { CanvasAgentTraceEntry } from "./agent/canvas-agent-types";

const sources = { canvas: "当前画布", image: "图片创作台", video: "视频创作台" };
const statuses = { running: "运行中", queued: "排队中", success: "成功", error: "失败", cancelled: "已取消" };

type Task = {
  taskId: string;
  source: keyof typeof sources;
  status: keyof typeof statuses;
  title: string;
  nodeId?: string;
  conversationId?: string;
};

function validTask(item: unknown): item is Task {
  if (!item || typeof item !== "object") return false;
  const row = item as Record<string, unknown>;
  const target = row.source === "canvas" ? row.nodeId : row.conversationId;
  return typeof row.taskId === "string" && !!row.taskId && typeof row.title === "string"
    && typeof row.source === "string" && Object.hasOwn(sources, row.source)
    && typeof row.status === "string" && Object.hasOwn(statuses, row.status)
    && typeof target === "string" && !!target.trim();
}

export function CanvasAgentGenerationTasks({ entry, nodes, onFocusNode }: {
  entry: Extract<CanvasAgentTraceEntry, { type: "operation" }>;
  nodes: CanvasNode[];
  onFocusNode?: (nodeID: string) => void;
}) {
  const navigate = useNavigate();
  const output = entry.tool?.output;
  const result = output && typeof output === "object" ? output as Record<string, unknown> : {};
  const counts = result.counts && typeof result.counts === "object" ? result.counts as Record<string, unknown> : {};
  const items = Array.isArray(result.items) ? result.items.filter(validTask) : [];
  const failed = entry.status === "error";
  const running = entry.status === "running";
  const scope = Object.entries(sources).find(([key]) => key === result.scope)?.[1] || "全部来源";
  const time = typeof result.queriedAt === "string" ? Date.parse(result.queriedAt) : NaN;
  const page = typeof result.page === "number" ? result.page : 1;
  const summary = [scope, typeof result.total === "number" && `共 ${result.total} 个`, (page > 1 || result.hasMore === true) && `第 ${page} 页`,
    Number.isFinite(time) && new Date(time).toLocaleString("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })];
  return <Tool title="生成任务" data-agent-generation-tasks={entry.id} state={running ? "input-available" : failed ? "output-error" : "output-available"} expandOnSuccess>
    <div className="grid min-w-0 gap-2">
      <p className="text-xs text-muted-foreground">{summary.filter(Boolean).join(" · ")}</p>
      {items.length ? <>
        <div className="flex flex-wrap gap-1">
          {Object.entries(statuses).map(([key, label]) => {
            const count = counts[key];
            return typeof count === "number" && count > 0 ? <Badge key={key} variant="secondary">{label} {count}</Badge> : null;
          })}
        </div>
        <ScrollArea className="max-h-80 min-w-0" contentClassName="grid gap-1.5 pr-2">
          {items.map(item => {
            const canvas = item.source === "canvas";
            const available = !canvas || Boolean(onFocusNode && nodes.some(node => node.id === item.nodeId));
            return <Item key={item.taskId} variant="outline" size="sm" className="min-w-0">
              <ItemContent className="min-w-0">
                <ItemTitle className="line-clamp-1 break-all">{item.title}</ItemTitle>
                <ItemDescription>{sources[item.source]} · {statuses[item.status]}</ItemDescription>
              </ItemContent>
              <ItemActions>
                <Button type="button" size="sm" variant="outline" disabled={!available} onClick={() => {
                  if (canvas && item.nodeId) onFocusNode?.(item.nodeId);
                  if (!canvas && item.conversationId) {
                    requestStudioConversation(item.conversationId);
                    navigate("/studio");
                  }
                }}>{!available ? "已移除" : canvas ? "定位" : "打开对话"}</Button>
              </ItemActions>
            </Item>;
          })}
        </ScrollArea>
      </> : <EmptyState compact title={running ? "正在查询…" : failed ? "查询失败" : "没有匹配的任务"} description={failed ? entry.detail : undefined} />}
    </div>
  </Tool>;
}
