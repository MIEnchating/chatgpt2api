import { useModelChangeDraft } from "@/components/model-change-context";
import { validModelChanges, type ModelChange } from "@/lib/model-changes";
import { ModelChangeHistory, ModelChangeTimeline } from "@/components/model-change-notice";
import { invalidateAssetCache } from "@/lib/my-assets";
import type { QuestionResponse } from "@/lib/agent-questions";
import { useCanvasAgentTitle } from "./use-canvas-agent-title";
import { modelEffortLevels, selectedReasoningEffort, type ModelReasoningEfforts, type ReasoningEffort } from "@/lib/reasoning-effort";
import { CanvasAgentReasoningPicker } from "./canvas-agent-reasoning-picker";
import { canvasAgentTextCall } from "./agent/canvas-agent-model-settings";
import { ArrowClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowClockwise";
import { ListPlusIcon } from "@phosphor-icons/react/dist/csr/ListPlus";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { canvasDocumentValuesEqual } from "./canvas-document-equality";
import { CanvasAgentUsage } from "./canvas-agent-usage";
import { useCanvasAgentPanelResize } from "./use-canvas-agent-panel-resize";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { canvasAgentRegenerationDraft, canvasAgentResultNeedsVerification, canvasAgentResultReference, type CanvasAgentRegenerate, type CanvasAgentReviewItem, type CanvasAgentQueryResult } from "./agent/canvas-agent-generation-review";
import { CanvasAgentGenerationReview } from "./canvas-agent-generation-review";
import { canvasAgentManualMediaNodeIDs } from "./agent/canvas-agent-execution";
import { Suggestion, Suggestions } from "@/components/ai-elements/suggestion";
import { RunStatus } from "@/components/ai-elements/run-status";
import { LoadingState } from "@/components/ui/loading-state";
import { ErrorAlert } from "@/components/error-alert";
import { AlertTitle, AlertDescription } from "@/components/ui/alert";
import { CanvasAgentSessionConflictError } from "./canvas-document-merge";
import { CanvasAgentConversation } from "./canvas-agent-conversation";
import { CanvasAgentTaskBoard } from "./canvas-agent-task-board";
import { CanvasAgentGoalControl } from "./canvas-agent-goal";
import { CanvasAgentOutline } from "./canvas-agent-outline";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Item } from "@/components/ui/item";
import { Card } from "@/components/ui/card";
import { Toggle } from "@/components/ui/toggle";
import { Input } from "@/components/ui/input";
import { SearchInput } from "@/components/ui/search-input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { searchCanvasAgentHistory, type CanvasAgentHistoryMatch } from "@/services/api/canvas";
import { TooltipHint } from "@/components/ui/tooltip";
import { isCanvasAgentConversation } from "./agent/canvas-agent-conversation";
import { CanvasAgentQueuedMessages } from "./canvas-agent-message-queue";
import { Context } from "@/components/ai-elements/context";
import { useCanvasAgentTokenEstimate } from "./use-canvas-agent-token-estimate";
import { CONTEXT_COMPACTION_RATIO, contextTokenBudget, DEFAULT_CANVAS_AGENT_CONTEXT_WINDOW_TOKENS, estimateCanvasAgentTokens } from "./agent/canvas-agent-memory";
import { canvasAgentCanResume, canvasAgentComposerAction, canvasAgentNextQueuedMessage, canvasAgentConsumeQueuedMessage, MAX_AGENT_QUEUED_MESSAGES, mergeCanvasAgentMessageQueues } from "./agent/canvas-agent-message-queue";
import { canvasAgentTaskGroups } from "./agent/canvas-agent-task-groups";
import { Separator } from "@/components/ui/separator";
import { Spinner } from "@/components/ui/spinner";
import { AGENT_RUN_STATE } from "@/lib/agent-run-state";
import { canvasAgentConversationRun, canvasAgentMessageRunStatus, canvasAgentResultStatusUnknown } from "./agent/canvas-agent-run-state";
import { setCanvasAgentProcessing } from "./agent/canvas-agent-timing";
import { canvasAgentAutoTitle, isCanvasAgentSession, parseCanvasAgentSessions } from "./agent/canvas-agent-sessions";
import { canvasAgentHistoryStatsLabel, canvasAgentHistorySummaries } from "./agent/canvas-agent-history";
import { canvasAgentSessionMarkdown } from "./agent/canvas-agent-markdown";
import { appendCanvasAgentHistoryReference, appendCanvasAgentQuote, hasCanvasAgentHistoryReference, isCanvasAgentHistoryReferenceOnly } from "./agent/canvas-agent-quote";
import { copyWithToast } from "@/lib/clipboard-text";
import { answerBackendWorkflowReview, CanvasAgentStopError, CanvasAgentObservationError, compactCanvasAgentContext, fetchCanvasAgentRun, runBackendCanvasAgent, runBackendCanvasTool, stopCanvasAgentRun, updateBackendCanvasAgentQueue, type CanvasAgentQueueUpdate } from "./agent/canvas-agent-backend";
import { useStableCallback } from "@/lib/use-stable-callback";
import { useContentStableNodes } from "@/app/canvas/use-content-stable-nodes";
import { Conversation } from "@/components/ai-elements/conversation";
import { Confirmation } from "@/components/ai-elements/confirmation";
import { PromptInput, PromptInputFooter, PromptInputSubmit } from "@/components/ai-elements/prompt-input";
import { CanvasAgentAssetMenu, CanvasAgentModePicker } from "./canvas-agent-composer";
import { canvasAgentModelSettings } from "./agent/canvas-agent-model-settings";
import { CanvasAgentContextBudget } from "./canvas-agent-context-budget";
import { CanvasAgentQuestionCard } from "./canvas-agent-interaction";
import { canvasAgentMediaGenerationQuestion, canvasAgentQuestionMediaChoice, canvasAgentUserMediaChoice, resolveCanvasAgentQuestion } from "./agent/canvas-agent-interaction";
import { updateCanvasAgentQuestionTrace, upsertCanvasAgentOperationTrace, upsertCanvasAgentTrace } from "./agent/canvas-agent-trace";
import { canvasAgentEditBranch, canvasAgentReplyTarget, canvasAgentProtocolUserMessageIndex } from "./agent/canvas-agent-message-links";
import { CanvasAgentUpstream } from "./canvas-agent-attachments";
import { canvasAgentUpstreamReferences, pendingCanvasAgentReferences } from "./agent/canvas-agent-reference";
import { useCanvasAgentPanelDrag } from "./use-canvas-agent-panel-drag";
import { useCanvasAgentAttachments } from "./use-canvas-agent-attachments";
import { canvasAgentSessionAttachments, canvasAgentImageURL, hydrateCanvasAgentAttachment } from "./agent/canvas-agent-attachments";
import { lazy, memo, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { nanoid } from "nanoid";
import { ArrowUpIcon as ArrowUp } from "@phosphor-icons/react/dist/csr/ArrowUp";
import { CopyIcon as Copy } from "@phosphor-icons/react/dist/csr/Copy";
import { PencilSimpleIcon as Pencil } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { ClockCounterClockwiseIcon as History } from "@phosphor-icons/react/dist/csr/ClockCounterClockwise";
import { MinusIcon as Minus } from "@phosphor-icons/react/dist/csr/Minus";
import { ChatCircleDotsIcon } from "@phosphor-icons/react/dist/csr/ChatCircleDots";
import { NotePencilIcon } from "@phosphor-icons/react/dist/csr/NotePencil";
import { SidebarSimpleIcon as PanelRight } from "@phosphor-icons/react/dist/csr/SidebarSimple";
import { PlugsConnectedIcon as Plug } from "@phosphor-icons/react/dist/csr/PlugsConnected";
import { QuotesIcon as Quote } from "@phosphor-icons/react/dist/csr/Quotes";
import { ArrowUpLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowUpLeft";
import { FilmStripIcon } from "@phosphor-icons/react/dist/csr/FilmStrip";
import { ImagesSquareIcon } from "@phosphor-icons/react/dist/csr/ImagesSquare";
import { TreeStructureIcon } from "@phosphor-icons/react/dist/csr/TreeStructure";
import { AgentIcon } from "@/components/agent/agent-icon";
import { PauseCircleIcon as Pause } from "@phosphor-icons/react/dist/csr/PauseCircle";
import { PlayCircleIcon as Play } from "@phosphor-icons/react/dist/csr/PlayCircle";
import { TrashSimpleIcon as Trash2 } from "@phosphor-icons/react/dist/csr/TrashSimple";
import { toast } from "sonner";

import { buildAllCanvasResourceReferences, type CanvasResourceReference } from "@/app/canvas/canvas-resources";
import { CanvasAgentRunSettings } from "@/app/canvas/canvas-agent-run-settings";
import type { AgentSkill } from "@/services/api/agent-skills";
import { CanvasAgentSkillPicker } from "@/app/canvas/canvas-agent-skill-picker";
import { fetchAgentSkills } from "@/services/api/agent-skills";
import { CanvasAgentPromptChipInput } from "@/app/canvas/canvas-agent-prompt-chip-input";
import { useCanvasCodexApproval } from "@/app/canvas/agent/use-canvas-codex-approval";
import { CanvasCodexConnect } from "@/app/canvas/canvas-codex-connect";
import { useCanvasCodexAgent } from "@/app/canvas/agent/canvas-codex-agent";
import { createCanvasAgentState, canvasAgentWaitingReason, type RunCanvasAgentInput } from "@/app/canvas/agent/canvas-agent-runtime";
import {
  abortCanvasAgentRun,
  beginCanvasAgentRunEpoch,
  claimCanvasAgentRun,
  createCanvasAgentRunLifecycle,
  invalidateCanvasAgentRunLifecycle,
  isCurrentCanvasAgentRun,
  mountCanvasAgentRunLifecycle,
  releaseCanvasAgentRun,
} from "@/app/canvas/agent/canvas-agent-run-gate";
import type { CanvasAgentContext } from "@/app/canvas/agent/canvas-agent-context";
import type { CanvasAgentAction, CanvasAgentToolResult } from "@/app/canvas/agent/canvas-agent-tools";
import type { CanvasAgentConfig, CanvasAgentFeedbackInput, CanvasAgentGoal, CanvasAgentMessageQueue, CanvasAssistantMessage, CanvasAssistantReference, CanvasAssistantSession } from "@/app/canvas/agent/canvas-agent-types";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { EmptyState } from "@/components/ui/empty-state";
import { ScrollArea, ScrollAreaRoot, ScrollAreaViewport, ScrollBar } from "@/components/ui/scroll-area";
import { CANVAS_AGENT_WIDTH } from "./canvas-workspace-layout";
import { CanvasAgentMediaModelPicker, type CanvasAgentMediaModels } from "./canvas-agent-media-model-picker";
import { CanvasCodexModelPicker } from "./canvas-codex-model-picker";
import { CanvasAgentEnginePicker } from "./canvas-agent-engine-picker";
import { useRelayTokenPreferences } from "@/lib/use-relay-token-preferences";
import { cn } from "@/lib/utils";
import { AUTH_SESSION_CHANGE_EVENT } from "@/lib/auth-session";
import { getCachedAuthSession } from "@/lib/session";
import type { CanvasConnection, CanvasNode, CanvasDocument, CanvasAgentSessionSummary } from "@/services/api/canvas";

export type { CanvasAgentAction, CanvasAgentToolResult } from "@/app/canvas/agent/canvas-agent-tools";

const conversationStarters = [
  { icon: TreeStructureIcon, title: "梳理画布", hint: "检查素材和连线，找出下一步", prompt: "帮我梳理当前画布的素材和连线，指出缺少的内容，建议下一步怎么做。" },
  { icon: ImagesSquareIcon, title: "设计系列海报", hint: "从一张主视觉延展出多版构图", prompt: "帮我规划一组风格统一的品牌海报，先确定主视觉，再给出三种构图方案。" },
  { icon: FilmStripIcon, title: "拆解视频分镜", hint: "规划景别、镜头运动和时长", prompt: "把我的创意拆成一段 15 秒短片的分镜，逐镜说明画面、景别、运镜和时长。" },
];

function createSession(): CanvasAssistantSession {
  const now = new Date().toISOString();
  return { id: nanoid(), title: "新对话", messages: [], agentState: createCanvasAgentState(), protocolMessages: [], createdAt: now, updatedAt: now };
}

type PendingDeleteConfirmation = { title: string; resolve: (confirmed: boolean) => void };
type CanvasAgentSubmitResult = "started" | "empty" | "busy" | "missing-model" | "missing-key";
type CanvasAgentSubmitOptions = {
  responses?: QuestionResponse[];
  goalContinuation?: number;
  retryAssistantID?: string;
  queuedMessageID?: string;
  preserveDraft?: boolean;
  editUserMessageID?: string;
  mediaGenerationChoice?: "generate" | "defer";
  notifyMissingConfiguration?: boolean;
  onUserMessageCommitted?: () => void;
};
type CanvasAgentFailedSubmission = {
  accountKey: string | undefined;
  canvasID: string;
  sessionID: string;
  userID: string;
  assistantID: string;
  draft: { text: string; references: readonly CanvasAssistantReference[]; nodes: readonly CanvasNode[]; questionID?: string; mediaChoice?: string; engine: "native" | "codex" };
};
function matchingFailedSubmission(failed: CanvasAgentFailedSubmission | null, request: Omit<CanvasAgentFailedSubmission, "userID" | "assistantID">, messages: readonly CanvasAssistantMessage[]) {
  if (!failed || failed.accountKey !== request.accountKey || failed.canvasID !== request.canvasID || failed.sessionID !== request.sessionID) return undefined;
  if (messages.at(-1)?.id !== failed.assistantID || !messages.some(message => message.id === failed.userID && message.role === "user" && message.text === request.draft.text)) return undefined;
  return canvasDocumentValuesEqual(failed.draft, request.draft) ? failed : undefined;
}

type CanvasAgentInitialRequest = { modelChanges?: ModelChange[]; prompt: string; references: CanvasAssistantReference[] };
type InitialRequestBlockerNotice = {
  request: CanvasAgentInitialRequest;
  reason: "missing-model" | "missing-key";
};

const CanvasAgentAssetPicker = lazy(() => import("./canvas-asset-picker").then((module) => ({ default: module.CanvasAssetPicker })));

type CanvasAgentPanelProps = {
  onSaveResult?: (node: CanvasNode) => Promise<void>;
  onRegenerateResult?: CanvasAgentRegenerate;
  onQueryResult?: CanvasAgentQueryResult;
  backendRun?: CanvasDocument["agent_run"];
  documentRevision: number;
  syncError?: string;
  historyConflict?: boolean;
  resolvingHistoryConflict?: boolean;
  onResolveHistoryConflict: () => void;
  onSyncError: (message: string) => void;
  onLocalObservationChange: (observing: boolean) => void;
  onBackendDocument: (document: CanvasDocument) => void;
  open: boolean;
  nodes: CanvasNode[];
  connections: CanvasConnection[];
  audioModels: string[];
  onGenerationNodeChange: (nodeID: string, patch: Partial<CanvasNode>) => void;
  selectedNodeIDs: string[];
  referenceNodeClick: { nodeID: string | null; version: number };
  model: string;
  models: string[];
  canvasEfforts: ModelReasoningEfforts;
  preference?: ReasoningEffort;
  onModelChange: (model: string) => void;
  mediaModels: CanvasAgentMediaModels;
  configuredSystemPrompt?: string;
  initialSessions: CanvasAssistantSession[];
  sessionSummaries: CanvasAgentSessionSummary[];
  onLoadSession: (sessionID: string, signal?: AbortSignal) => Promise<CanvasAssistantSession>;
  onBranchHistory?: (sessionID: string, messageID: string, signal: AbortSignal) => Promise<CanvasAssistantSession> | undefined;
  initialActiveSessionID?: string;
  initialRequest?: CanvasAgentInitialRequest | null;
  agentConfig: CanvasAgentConfig;
  width?: number;
  onWidthChange?: (width: number) => void;
  displayMode: "floating" | "docked";
  onDisplayModeChange: (mode: "floating" | "docked") => void;
  getAgentContext: (state: CanvasAssistantSession["agentState"]) => CanvasAgentContext;
  onSessionsChange: (sessions: CanvasAssistantSession[], activeSessionID: string, deletedSessionIDs?: string[]) => void;
  onFeedback: (sessionID: string, messageID: string, ifVersion: string, feedback: CanvasAgentFeedbackInput | null) => Promise<void>;
  onPersist: () => Promise<void>;
  onAgentConfigChange: (patch: Partial<CanvasAgentConfig>) => void;
  onExecuteAction: (action: CanvasAgentAction, messageReferenceNodeIDs: string[], execution?: { onProgress?: (result: CanvasAgentToolResult) => void; waitForMedia?: boolean; generateMedia?: boolean; attachments?: CanvasAssistantReference[]; signal?: AbortSignal }) => Promise<CanvasAgentToolResult>;
  onInitialRequestConsumed?: () => void;
  onFocusNode?: (nodeID: string) => void;
  onClose: () => void;
};

// Keep viewport updates outside the conversation tree without freezing event handlers.
export function CanvasAgentPanel(props: CanvasAgentPanelProps) {
  const onQueryResult = useStableCallback((item: CanvasAgentReviewItem, signal: AbortSignal) => { if (!props.onQueryResult) throw new Error("无法查询原任务"); return props.onQueryResult(item, signal); });
  const onSaveResult = useStableCallback((node: CanvasNode) => props.onSaveResult?.(node) ?? Promise.resolve());
  const onRegenerateResult = useStableCallback((node: CanvasNode, onSubmitted: Parameters<CanvasAgentRegenerate>[1]) => { if (!props.onRegenerateResult) throw new Error("无法重新生成"); return props.onRegenerateResult(node, onSubmitted); });
  const onBackendDocument = useStableCallback(props.onBackendDocument);
  const onModelChange = useStableCallback(props.onModelChange);
  const onWidthChange = useStableCallback((width: number) => props.onWidthChange?.(width));
  const onDisplayModeChange = useStableCallback(props.onDisplayModeChange);
  const getAgentContext = useStableCallback(props.getAgentContext);
  const onSessionsChange = useStableCallback(props.onSessionsChange);
  const onFeedback = useStableCallback(props.onFeedback);
  const onLoadSession = useStableCallback(props.onLoadSession);
  const onBranchHistory = useStableCallback((sessionID: string, messageID: string, signal: AbortSignal) => props.onBranchHistory?.(sessionID, messageID, signal));
  const onPersist = useStableCallback(props.onPersist);
  const onGenerationNodeChange = useStableCallback(props.onGenerationNodeChange);
  const onResolveHistoryConflict = useStableCallback(props.onResolveHistoryConflict);
  const onAgentConfigChange = useStableCallback(props.onAgentConfigChange);
  const onExecuteAction = useStableCallback(props.onExecuteAction);
  const onInitialRequestConsumed = useStableCallback((...args: Parameters<NonNullable<CanvasAgentPanelProps["onInitialRequestConsumed"]>>) => props.onInitialRequestConsumed?.(...args));
  const onFocusNode = useStableCallback((...args: Parameters<NonNullable<CanvasAgentPanelProps["onFocusNode"]>>) => props.onFocusNode?.(...args));
  const onClose = useStableCallback(props.onClose);
  const onImageModelChange = useStableCallback(props.mediaModels.image.onChange);
  const onVideoModelChange = useStableCallback(props.mediaModels.video.onChange);
  const { value: image, options: imageOptions } = props.mediaModels.image;
  const { value: video, options: videoOptions } = props.mediaModels.video;
  const mediaModels = useMemo(() => ({
    image: { value: image, options: imageOptions, onChange: onImageModelChange },
    video: { value: video, options: videoOptions, onChange: onVideoModelChange },
  }), [image, imageOptions, video, videoOptions, onImageModelChange, onVideoModelChange]);
  return <MemoizedCanvasAgentPanel {...props} onQueryResult={props.onQueryResult ? onQueryResult : undefined} onWidthChange={onWidthChange} onSaveResult={props.onSaveResult ? onSaveResult : undefined} onRegenerateResult={props.onRegenerateResult ? onRegenerateResult : undefined} onGenerationNodeChange={onGenerationNodeChange} mediaModels={mediaModels} onBranchHistory={props.onBranchHistory ? onBranchHistory : undefined} onLoadSession={onLoadSession} onResolveHistoryConflict={onResolveHistoryConflict}
    onBackendDocument={onBackendDocument} onModelChange={onModelChange} onDisplayModeChange={onDisplayModeChange} getAgentContext={getAgentContext} onSessionsChange={onSessionsChange} onFeedback={onFeedback} onPersist={onPersist} onAgentConfigChange={onAgentConfigChange} onExecuteAction={onExecuteAction} onInitialRequestConsumed={props.onInitialRequestConsumed ? onInitialRequestConsumed : undefined} onFocusNode={props.onFocusNode ? onFocusNode : undefined} onClose={onClose} />;
}

function areCanvasAgentPanelPropsEqual(previous: CanvasAgentPanelProps, next: CanvasAgentPanelProps) {
  if (previous.width !== next.width) return false;
  if (previous.syncError !== next.syncError) return false;
  if (previous.historyConflict !== next.historyConflict || previous.resolvingHistoryConflict !== next.resolvingHistoryConflict) return false;
  const previousRunning = previous.backendRun?.status === "running";
  const nextRunning = next.backendRun?.status === "running";
  if (previous.open !== next.open || previous.displayMode !== next.displayMode || previous.model !== next.model || previous.models !== next.models || previous.audioModels !== next.audioModels || previous.initialSessions !== next.initialSessions || previous.sessionSummaries !== next.sessionSummaries || previous.initialActiveSessionID !== next.initialActiveSessionID || previous.initialRequest !== next.initialRequest || previous.agentConfig !== next.agentConfig || previous.configuredSystemPrompt !== next.configuredSystemPrompt || previous.mediaModels.image.value !== next.mediaModels.image.value || previous.mediaModels.image.options !== next.mediaModels.image.options || previous.mediaModels.video.value !== next.mediaModels.video.value || previous.mediaModels.video.options !== next.mediaModels.video.options || previousRunning !== nextRunning) return false;
  if (previousRunning || nextRunning) {
    if (previous.backendRun?.updatedAt !== next.backendRun?.updatedAt || previous.backendRun?.sessionId !== next.backendRun?.sessionId) return false;
  }
  // Geometry and selection change every drag frame; a hidden idle panel keeps its draft locally.
  if (!next.open && !previousRunning && !nextRunning) return true;
  return previous.nodes === next.nodes && previous.connections === next.connections && previous.selectedNodeIDs === next.selectedNodeIDs && previous.referenceNodeClick === next.referenceNodeClick && previous.backendRun === next.backendRun && previous.documentRevision === next.documentRevision;
}

const MemoizedCanvasAgentPanel = memo(CanvasAgentPanelContent, areCanvasAgentPanelPropsEqual);

function CanvasAgentPanelContent({ width = CANVAS_AGENT_WIDTH, onWidthChange, onSaveResult, onRegenerateResult, onQueryResult, backendRun, documentRevision, syncError, historyConflict, resolvingHistoryConflict, onResolveHistoryConflict, onSyncError, onLocalObservationChange, onBackendDocument, open, nodes: liveNodes, connections, audioModels, onGenerationNodeChange, selectedNodeIDs, referenceNodeClick, model, models, canvasEfforts, preference, onModelChange, mediaModels, configuredSystemPrompt, initialSessions, sessionSummaries, onLoadSession, onBranchHistory, initialActiveSessionID, initialRequest, agentConfig, displayMode, onDisplayModeChange, getAgentContext, onSessionsChange, onFeedback, onPersist, onAgentConfigChange, onExecuteAction, onInitialRequestConsumed, onFocusNode, onClose }: CanvasAgentPanelProps) {
  const { isReady: relayPreferencesReady, tokenNameForModel } = useRelayTokenPreferences();
  const relayTokenName = model ? tokenNameForModel("text", model) : "";
  const [initialSession] = useState(createSession);
  const sessions = useMemo(() => initialSessions.length ? initialSessions : [initialSession], [initialSession, initialSessions]);
  const activeSessionID = initialActiveSessionID && sessions.some((item) => item.id === initialActiveSessionID) ? initialActiveSessionID : sessions[0].id;
  const modelDraft = useModelChangeDraft(activeSessionID);
  const [sendingChanges, setSendingChanges] = useState<ModelChange[]>();
  const [input, setInput] = useState("");
  const [expandedQuestion, setExpandedQuestion] = useState<string>();
  const readOnly = agentConfig.readOnly === true;
  const [editingUserMessageID, setEditingUserMessageID] = useState("");
  const [historyTarget, setHistoryTarget] = useState<{ sessionID: string; messageID: string }>();
  const draftAttachments = useCanvasAgentAttachments(activeSessionID);
  const attachmentInputRef = useRef<HTMLInputElement>(null);
  const [attachmentPickerOpen, setAttachmentPickerOpen] = useState(false);
  const authSession = getCachedAuthSession();
  const [retryDraft, setRetryDraft] = useState<{ node: CanvasNode; sessionID: string; source: { reviewId: string; nodeId: string } }>();
  const [regenerating, setRegenerating] = useState(false);
  const retryPending = useRef(false);
  const queryController = useRef<AbortController | null>(null);
  const [queryInProgress, setQueryInProgress] = useState(false);
  const [localBusy, setBusy] = useState(false);
  const [compacting, setCompacting] = useState(false);
  useEffect(() => { onLocalObservationChange(localBusy); return () => onLocalObservationChange(false); }, [localBusy, onLocalObservationChange]);
  const [submissionPhase, setSubmissionPhase] = useState<"preparing" | "saving" | "starting" | null>(null);
  const submissionRef = useRef<{ controller: AbortController; dispatched: boolean } | null>(null);
  const [failedSubmission, setFailedSubmission] = useState<CanvasAgentFailedSubmission | null>(null);
  const canCancelSend = submissionPhase === "preparing" || submissionPhase === "saving";
  const [pausing, setPausing] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const historyAbortRef = useRef<AbortController | null>(null);
  const busy = localBusy || backendRun?.status === "running" || pausing || historyLoading || regenerating || queryInProgress;
  const [codexSettingsOpen, setCodexSettingsOpen] = useState(false);
  const [view, setView] = useState<"chat" | "history">("chat");
  const [checkedSessionIDs, setCheckedSessionIDs] = useState<string[]>([]);
  const [deleteSessionIDs, setDeleteSessionIDs] = useState<string[]>([]);
  const [pendingDelete, setPendingDelete] = useState<PendingDeleteConfirmation | null>(null);
  const [composerReferenceNodeIDs, setComposerReferenceNodeIDs] = useState<string[]>([]);
  const [removedReferenceNodeIDs, setRemovedReferenceNodeIDs] = useState<Set<string>>(new Set());
  const panelRef = useRef<HTMLDivElement | null>(null);
  const panelDrag = useCanvasAgentPanelDrag(panelRef, open && displayMode === "floating");
  const panelResize = useCanvasAgentPanelResize(panelRef, width, next => onWidthChange?.(next), open);
  const abortRef = useRef<AbortController | null>(null);
  const nativeRunIdRef = useRef<string | undefined>(undefined);
  const queueAppendPendingRef = useRef(false);
  const runLifecycleRef = useRef(createCanvasAgentRunLifecycle());
  const pendingDeleteRef = useRef<PendingDeleteConfirmation | null>(null);
  const consumedReferenceNodeClickVersionRef = useRef(0);
  const consumedInitialRequestRef = useRef<typeof initialRequest>(null);
  const initialRequestRef = useRef(initialRequest);
  const initialRequestBlockerNoticeRef = useRef<InitialRequestBlockerNotice | null>(null);
  const onInitialRequestConsumedRef = useRef(onInitialRequestConsumed);
  const submitInitialRequestRef = useRef<(prompt: string, references: CanvasAssistantReference[], onUserMessageCommitted: () => void) => CanvasAgentSubmitResult>(() => "empty");
  const sessionsRef = useRef(sessions);
  const lastAssetSave = useRef("");
  function acceptBackendSnapshot(document: CanvasDocument) {
    const incoming = parseCanvasAgentSessions(document.agent_sessions);
    const run = document.agent_run;
    if (run) {
      const reply = incoming.find(session => session.id === run.sessionId)?.messages.findLast(message => message.id === run.assistantId);
      const saved = reply?.trace?.findLast(entry => entry.type === "operation" && entry.status === "success" && entry.tool?.name === "save_node_asset");
      if (saved && lastAssetSave.current !== run.id + "/" + saved.id) {
        lastAssetSave.current = run.id + "/" + saved.id;
        invalidateAssetCache();
      }
    }
    const merged = parseCanvasAgentSessions(mergeCanvasAgentMessageQueues([], sessionsRef.current, incoming));
    onBackendDocument(document);
    sessionsRef.current = merged;
  }
  const activeSessionIDRef = useRef(activeSessionID);
  // Node geometry changes every drag frame; derived data below only needs node content.
  const nodes = useContentStableNodes(liveNodes);
  const nodesRef = useRef(liveNodes);
  const selectedNodeIDsRef = useRef(selectedNodeIDs);
  nodesRef.current = liveNodes;
  selectedNodeIDsRef.current = selectedNodeIDs;
  initialRequestRef.current = initialRequest;
  onInitialRequestConsumedRef.current = onInitialRequestConsumed;
	const activeSession = sessions.find((item) => item.id === activeSessionID) || sessions[0];
	const [canvasId] = useState(() => getAgentContext(activeSession.agentState).project.id);
  const [copyingSession, setCopyingSession] = useState(false);
  const copyInProgress = useRef(false);
  const panelTitle = view === "history" ? "历史对话" : activeSession.title || "Agent";
  const agentMode = activeSession.engine || "native";
  const latestAssistantMessage = activeSession.messages.findLast((message) => message.role === "assistant");
  const activeRun = backendRun?.sessionId === activeSession.id ? backendRun : undefined;
  const canQueueDuringCompaction = compacting && activeRun?.status === "success" && agentMode === "native";
  const currentTaskProtocol = useMemo(() => {
    const request = canvasAgentTaskGroups(activeSession.messages).at(-1)?.request;
    if (!request) return [];
    const start = canvasAgentProtocolUserMessageIndex(activeSession.protocolMessages, request, activeSession.messages);
    return start >= 0 ? activeSession.protocolMessages.slice(start) : [];
  }, [activeSession.messages, activeSession.protocolMessages]);
  const mediaWaitingReason = canvasAgentWaitingReason({ ...activeSession.agentState, mediaGenerationDeferred: false }, currentTaskProtocol, nodes.map((node) => ({ id: node.id, status: node.generation_status })), latestAssistantMessage?.status);
  const hasOwnMessages = activeSession.messages.length > (activeSession.inheritedMessageCount || 0);
  const conversationReply = activeSession.messages.findLast((message) => message.role === "assistant")?.interactionMode === "conversation";
  const needsMediaChoice = hasOwnMessages && !conversationReply && !busy && !activeSession.agentState.pendingQuestion && !activeSession.agentState.mediaGenerationDeferred && mediaWaitingReason.startsWith("待手动生成");
  const statusNeedsReview = canvasAgentResultStatusUnknown(latestAssistantMessage);
  const taskStatus = latestAssistantMessage && canvasAgentMessageRunStatus(latestAssistantMessage, activeRun, Boolean(activeSession.agentState.pendingQuestion));
  const pendingQuestion = activeSession.agentState.pendingQuestion;
  let statusLabel = agentMode === "codex" ? "本地 Codex" : "内置 Agent";
  if (pausing) statusLabel = "正在停止";
  else if (submissionPhase) statusLabel = "发送中";
  else if (statusNeedsReview) statusLabel = "待核实";
  else if (needsMediaChoice) statusLabel = "待生成";
  else if (pendingQuestion) statusLabel = pendingQuestion.kind === "clarification" ? "待回答" : "待确认";
  else if (taskStatus && taskStatus !== "success") statusLabel = AGENT_RUN_STATE[taskStatus].label;
  const resumable = hasOwnMessages && !statusNeedsReview && !needsMediaChoice && canvasAgentCanResume(activeSession, backendRun);
  const [skills, setSkills] = useState<AgentSkill[]>([]);
  const changeSkills = (activeSkillIds: string[]) => commit(sessionsRef.current.map((item) => item.id === activeSessionID ? { ...item, activeSkillIds, updatedAt: new Date().toISOString() } : item));
  const selectedSkillIDs = activeSession.activeSkillIds ?? agentConfig.activeSkillIds ?? [];
  const hasDraft = Boolean(input.trim() || draftAttachments.attachments.length || !busy && selectedSkillIDs.length && !activeSession.agentState.pendingQuestion);
  const composerAction = canvasAgentComposerAction({ busy: busy || canQueueDuringCompaction, hasDraft, resumable, queued: Boolean(activeSession.messageQueue?.messages.length), waitingForAnswer: Boolean(activeSession.agentState.pendingQuestion) || needsMediaChoice });
  const composerText = input.trim() || (draftAttachments.attachments.length ? "请查看这些附件" : selectedSkillIDs.length && !activeSession.agentState.pendingQuestion ? "请加载本轮所选 Skill，简短确认即可，等待我提供具体需求。" : "");
  let composerGenerateMedia = activeSession.agentState.mediaGenerationDeferred === undefined ? undefined : !activeSession.agentState.mediaGenerationDeferred;
  if (!activeSession.agentState.pendingQuestion?.purpose && canvasAgentUserMediaChoice(composerText) === "generate") composerGenerateMedia = true;
  const composerMediaChoice = activeSession.agentState.pendingQuestion && latestAssistantMessage?.goalMediaRestricted ? undefined : composerGenerateMedia === undefined ? undefined : composerGenerateMedia ? "generate" : "defer";
  const selectedNodeKey = useMemo(() => [...selectedNodeIDs].sort().join(","), [selectedNodeIDs]);
  const resourceReferences = useMemo(() => buildAllCanvasResourceReferences(nodes), [nodes]);
  const resourceReferenceByID = useMemo(() => new Map(resourceReferences.map((reference) => [reference.nodeID, reference])), [resourceReferences]);
  const pendingReferences = useMemo(() => {
    const clickedNodeID = referenceNodeClick.version > consumedReferenceNodeClickVersionRef.current ? referenceNodeClick.nodeID : null;
    return pendingCanvasAgentReferences(resourceReferences, selectedNodeIDs, clickedNodeID, composerReferenceNodeIDs, removedReferenceNodeIDs);
  }, [composerReferenceNodeIDs, referenceNodeClick, removedReferenceNodeIDs, resourceReferences, selectedNodeIDs]);

  // A generation node can already have connected inputs before it has an output.
  const inputOnlyRoot = selectedNodeIDs.length === 1 && !resourceReferenceByID.has(selectedNodeIDs[0]) && !removedReferenceNodeIDs.has(selectedNodeIDs[0])
    ? selectedNodeIDs[0] : undefined;
  const [selectedRoots, setSelectedRoots] = useState<string[]>([]);
  const [excludedUpstream, setExcludedUpstream] = useState<Set<string>>(new Set());
  const upstream = useMemo(() => {
    const roots = [...selectedRoots.filter(id => composerReferenceNodeIDs.includes(id)), ...pendingReferences.map(item => item.nodeID)];
    if (inputOnlyRoot) roots.push(inputOnlyRoot);
    return canvasAgentUpstreamReferences(nodes, connections, roots, composerReferenceNodeIDs, excludedUpstream, resourceReferenceByID);
  }, [nodes, connections, selectedRoots, composerReferenceNodeIDs, pendingReferences, inputOnlyRoot, excludedUpstream, resourceReferenceByID]);
  const draftNodeIDs = [...new Set([...composerReferenceNodeIDs, ...pendingReferences.map(item => item.nodeID), ...upstream.map(item => item.nodeID)])];
  useEffect(() => {
    if (!composerReferenceNodeIDs.length && !pendingReferences.length && !inputOnlyRoot && excludedUpstream.size) setExcludedUpstream(new Set());
  }, [composerReferenceNodeIDs, pendingReferences, inputOnlyRoot, excludedUpstream]);
  const retryableSend = composerAction === "send" && !editingUserMessageID && failedSubmission !== null && Boolean(matchingFailedSubmission(failedSubmission, {
    accountKey: authSession?.key, canvasID: canvasId, sessionID: activeSession.id,
    draft: { text: composerText, references: draftAttachments.attachments, nodes: draftNodeIDs.flatMap(id => { const node = nodesRef.current.find(item => item.id === id); return node ? [node] : []; }), questionID: activeSession.agentState.pendingQuestion?.id, mediaChoice: composerMediaChoice, engine: agentMode },
  }, activeSession.messages));
  const { icon: ComposerActionIcon, label: composerActionLabel } = canCancelSend
    ? { icon: XIcon, label: "取消发送" }
    : {
        send: retryableSend ? { icon: ArrowClockwiseIcon, label: "重试发送" } : { icon: ArrowUp, label: "发送" },
        enqueue: { icon: ListPlusIcon, label: "加入消息队列" },
        pause: { icon: Pause, label: "暂停执行" },
        resume: { icon: Play, label: resumable ? "继续未完成任务" : "继续消息队列" },
      }[composerAction];
  const queueDispatchRef = useRef<() => void>(() => {});
  const codexApproval = useCanvasCodexApproval();
  const codex = useCanvasCodexAgent({ canvasId, savedModel: agentConfig.codexModel, savedEffort: agentConfig.codexEffort, preference, onSettingsChange: onAgentConfigChange, onDisconnect: (reason) => { abortCanvasAgentRun(abortRef, reason); settleDeleteConfirmation(false); }, executeAction: executeExternalAction, ask: codexApproval.ask });
  const contextEstimate = useMemo(() => {
    const context = getAgentContext(activeSession.agentState);
    return {
      input: { messages: activeSession.protocolMessages, summary: activeSession.contextCheckpoint, context },
      nodeCount: context.project.nodeCount ?? nodes.length,
    };
    // The stable callback reads current canvas selection, content and generation settings.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSession.agentState, activeSession.protocolMessages, activeSession.contextCheckpoint, getAgentContext, nodes, selectedNodeIDs, model, mediaModels.image.value, mediaModels.video.value, agentConfig]);
  const sessionModelConfig = {
    modelSettings: {
      [model]: {
        ...agentConfig.modelSettings?.[model],
        reasoningEffort: selectedReasoningEffort(modelEffortLevels(canvasEfforts, model), activeSession.reasoningEfforts?.[model], preference),
      },
    },
  };
  const modelSettings = canvasAgentModelSettings(sessionModelConfig, model, canvasEfforts);
  function changeSessionEffort(patch: Partial<CanvasAgentConfig>) {
    const effort = patch.modelSettings?.[model]?.reasoningEffort;
    if (!effort) return;
    commit(sessionsRef.current.map(item => item.id === activeSessionID
      ? { ...item, reasoningEfforts: { ...item.reasoningEfforts, [model]: effort } } : item));
  }
  const contextUsage = agentMode === "native" && activeSession.contextUsage?.model === model ? activeSession.contextUsage : undefined;
  const codexUsage = agentMode === "codex" && activeSession.codexContextUsage?.model === codex.model && activeSession.codexContextUsage.threadId === activeSession.codexThreadId && activeSession.codexContextUsage.serviceId === activeSession.codexServiceId ? activeSession.codexContextUsage : undefined;
  const tokenEstimate = useCanvasAgentTokenEstimate(open && agentMode === "native" && !contextUsage ? contextEstimate.input : undefined);
  const contextInfo = useMemo(() => {
    const usage = contextUsage;
    const estimate = tokenEstimate.tokens === undefined ? undefined : tokenEstimate.tokens + (input ? estimateCanvasAgentTokens(input) : 0);
    const limit = agentMode === "codex" ? codexUsage?.contextWindow : modelSettings.contextWindowTokens;
    return { tokens: codexUsage?.tokens ?? usage?.inputTokens ?? usage?.usedTokens ?? estimate, error: usage ? undefined : tokenEstimate.error, measured: Boolean(codexUsage) || usage?.inputTokens !== undefined, limit, compacting: Boolean(usage?.compacting && busy), reported: Boolean(usage || codexUsage), rows: [
      { label: "统计来源", value: agentMode === "codex" ? codexUsage ? "Codex 上报" : "等待 Codex 上报" : usage?.inputTokens !== undefined ? "上游实际用量" : usage ? "上游输入估算" : tokenEstimate.error ? "估算失败" : estimate === undefined ? "正在估算" : "本地输入估算" },
      { label: "上限来源", value: agentMode === "codex" ? codexUsage?.contextWindow ? "Codex 上报" : "尚未上报" : "配置值" },
      ...(agentMode === "native" ? [{ label: "自动压缩阈值", value: modelSettings.autoCompact ? `${CONTEXT_COMPACTION_RATIO * 100}% · ${contextTokenBudget(limit ?? DEFAULT_CANVAS_AGENT_CONTEXT_WINDOW_TOKENS).toLocaleString()} tokens` : "已关闭" }, { label: "压缩状态", value: usage?.compacting && busy ? "正在压缩" : activeSession.contextCheckpoint ? "已有摘要" : "尚未压缩" }] : []),
      { label: "模型", value: (agentMode === "codex" ? codex.model : model) || "未选择" }, { label: "对话记录", value: `${activeSession.messages.length} 条` },
      { label: "画布节点", value: `${contextEstimate.nodeCount} 个` }, { label: "引用资产", value: `${draftNodeIDs.length + draftAttachments.attachments.length} 个` },
      { label: "上下文摘要", value: activeSession.contextCheckpoint ? "已保留" : "暂无" },
    ] };
  }, [contextEstimate, contextUsage, codexUsage, tokenEstimate.tokens, tokenEstimate.error, activeSession.contextCheckpoint, activeSession.messages.length, modelSettings.contextWindowTokens, modelSettings.autoCompact, busy, input, model, agentMode, codex.model, draftNodeIDs.length, draftAttachments.attachments.length]);
  const contextNeedsAttention = agentMode === "native" && !modelSettings.autoCompact && contextInfo.tokens !== undefined && contextInfo.tokens >= contextTokenBudget(modelSettings.contextWindowTokens);
  const historySessions = useMemo(() => canvasAgentHistorySummaries({ agent_session_summaries: sessionSummaries, agent_sessions: sessions }).filter(item => item.message_count > 0), [sessionSummaries, sessions]);
  useEffect(() => {
    setFailedSubmission(null);
    setInput("");
    setComposerReferenceNodeIDs([]);
    setSelectedRoots([]);
    setExcludedUpstream(new Set());
  }, [canvasId, activeSessionID, authSession?.key]);

  useEffect(() => {
    sessionsRef.current = sessions;
    activeSessionIDRef.current = activeSessionID;
  }, [activeSessionID, sessions]);

  useEffect(() => {
    if (!editingUserMessageID) return;
    const timer = window.setTimeout(() => {
      const panel = panelRef.current;
      const target = [...(panel?.querySelectorAll<HTMLElement>("[data-agent-message]") || [])]
        .find((element) => element.dataset.agentMessage === editingUserMessageID);
      if (!target) return;
      target.scrollIntoView({ block: "center", behavior: "smooth" });
      target.querySelector<HTMLElement>("[data-agent-message-editor] textarea")?.focus({ preventScroll: true });
    }, 50);
    return () => window.clearTimeout(timer);
  }, [editingUserMessageID]);

  useEffect(() => {
    setRemovedReferenceNodeIDs(new Set());
  }, [selectedNodeKey]);

  useEffect(() => {
    setComposerReferenceNodeIDs((current) => current.filter((nodeID) => resourceReferenceByID.has(nodeID)));
  }, [resourceReferenceByID]);

  useEffect(() => {
    const lifecycle = runLifecycleRef.current;
    mountCanvasAgentRunLifecycle(lifecycle);
    const stopForSessionChange = () => { invalidateCanvasAgentRunLifecycle(lifecycle); abortCanvasAgentRun(abortRef); settleDeleteConfirmation(false); setBusy(false); };
    window.addEventListener(AUTH_SESSION_CHANGE_EVENT, stopForSessionChange);
    return () => {
      window.removeEventListener(AUTH_SESSION_CHANGE_EVENT, stopForSessionChange);
      invalidateCanvasAgentRunLifecycle(lifecycle);
      abortCanvasAgentRun(abortRef, "canvas-detached");
      historyAbortRef.current?.abort("canvas-detached");
      historyAbortRef.current = null;
      pendingDeleteRef.current?.resolve(false);
      pendingDeleteRef.current = null;
    };
  }, []);

  async function executeExternalAction(action: CanvasAgentAction, signal: AbortSignal) {
    if (abortRef.current || busy || activeSession.agentState.pendingQuestion) return { ok: false, code: "agent_busy", message: "请先完成当前对话或待回答问题，再执行 MCP 操作" };
    if (!["get_node", "list_generation_tasks", "list_references", "get_reference", "save_node_asset", "create_asset_node", "search_assets", "list_workflows", "get_workflow", "save_workflow", "run_saved_workflow", "create_canvas_workflow", "run_canvas_workflow", "create_primary_script_node", "create_script_node", "update_script_node", "confirm_script_node"].includes(action.name)) return onExecuteAction(action, [], { waitForMedia: false });
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(true);
    const runSignal = AbortSignal.any([signal, controller.signal]);
    const sessionID = activeSession.id;
    const assistantID = nanoid();
    const requestText = `外部工具：${action.name}`;
    commit(sessionsRef.current.map((session) => session.id !== sessionID ? session : {
      ...session, messages: [...session.messages, { id: assistantID, role: "assistant", text: requestText, status: "running" }], updatedAt: new Date().toISOString(),
    }));
    const stopTiming = () => commit(sessionsRef.current.map((session) => session.id !== sessionID ? session : {
      ...session, messages: session.messages.map((message) => message.id === assistantID ? setCanvasAgentProcessing(message, false) : message), updatedAt: new Date().toISOString(),
    }));
    const acceptDocument = (document: CanvasDocument) => {
      if (controller.signal.reason === "canvas-detached") return;
      acceptBackendSnapshot(document);
    };
    try {
      await onPersist();
      runSignal.throwIfAborted();
      const context = getAgentContext(activeSession.agentState);
      const { result, document } = await runBackendCanvasTool(canvasId, {
        id: action.id, sessionId: sessionID, assistantId: assistantID, userMessageId: "", userText: requestText,
        model: "", relayTokenName: "", apiMode: "responses", stream: false,
        generation: context.generation,
        relayTokens: { image: tokenNameForModel("image", context.generation.imageModel), audio: tokenNameForModel("audio", context.generation.audioModel) },
        videoRelayTokens: Object.fromEntries(mediaModels.video.options.map((model) => [model, tokenNameForModel("video", model)])),
        references: canvasAgentSessionAttachments(activeSession.messages, []), selectedNodeIds: context.selectedNodeIds, skillIds: [], resume: false, editPreviousRequest: false,
      }, action, acceptDocument, runSignal, error => {
        if (controller.signal.reason !== "canvas-detached") onSyncError(error.message);
      });
      runSignal.throwIfAborted();
      const prompts = document.agent_run?.toolResult?.reviewPrompts as Record<string, string> | undefined;
      if (result.requiresUserReview && prompts && Object.keys(prompts).length) {
        stopTiming();
        await onPersist();
        const response = await codexApproval.ask({
          generationNodeIDs: Object.keys(prompts),
          title: "审核系列提示词", details: "", description: document.nodes.filter((node) => node.id in prompts).map((node) => `${node.title}\n${node.prompt}`).join("\n\n"),
          questions: [{ id: action.id, question: "是否确认这些提示词并允许生成？", options: [{ label: "确认审核并生成（推荐）" }, { label: "暂不生成，继续修改" }] }],
        }, runSignal);
        runSignal.throwIfAborted();
        const reviewed = await answerBackendWorkflowReview(canvasId, sessionID, response.reviewedNodes || [], response.accepted ? response.answers?.[action.id] || "" : "");
        acceptDocument(reviewed.document);
        return { ...result, userAnswer: response.accepted ? response.answers?.[action.id] || "" : "用户取消审核" };
      }
      return result;
    } finally {
      if (controller.signal.reason !== "canvas-detached") {
        stopTiming();
        await onPersist().catch((error) => toast.error(error instanceof Error ? error.message : "执行记录保存失败"));
      }
      if (releaseCanvasAgentRun(abortRef, controller)) setBusy(false);
    }
  }

  function settleDeleteConfirmation(confirmed: boolean) {
    const pending = pendingDeleteRef.current;
    if (!pending) return;
    pendingDeleteRef.current = null;
    setPendingDelete(null);
    pending.resolve(confirmed);
  }

  function commit(next: CanvasAssistantSession[], nextActiveID = activeSessionIDRef.current, deletedSessionIDs?: string[]) {
    sessionsRef.current = next;
    activeSessionIDRef.current = nextActiveID;
    onSessionsChange(next, nextActiveID, deletedSessionIDs);
  }

  const generateSessionTitle = useCanvasAgentTitle({ accountKey: authSession?.key, canvasID: canvasId,
    getSession: id => sessionsRef.current.find(session => session.id === id),
    onTitle: (id, title) => {
      commit(sessionsRef.current.map(session => session.id === id ? { ...session, title } : session));
      void onPersist().catch(() => undefined);
    },
  });

  useEffect(() => {
    const cancel = () => queryController.current?.abort();
    window.addEventListener(AUTH_SESSION_CHANGE_EVENT, cancel);
    return () => { cancel(); window.removeEventListener(AUTH_SESSION_CHANGE_EVENT, cancel); };
  }, [activeSessionID, open]);

  async function queryResult(reviewID: string, item: CanvasAgentReviewItem) {
    if (!onQueryResult || queryController.current || busy) throw new Error("请等待当前操作结束后查询");
    const controller = new AbortController();
    queryController.current = controller;
    setQueryInProgress(true);
    const sessionID = activeSessionID;
    try {
      const updated = await onQueryResult(item, controller.signal);
      controller.signal.throwIfAborted();
      if (sessionID !== activeSessionIDRef.current) throw new Error("对话已切换，请重新查询");
      commit(sessionsRef.current.map(session => session.id !== sessionID ? session : {
        ...session, updatedAt: new Date().toISOString(), messages: session.messages.map(message => ({
          ...message, generationReviews: message.generationReviews?.map(review => review.id !== reviewID ? review : {
            ...review, items: review.items.map(current => current.node.id === item.node.id && current.result?.task_id === item.result?.task_id ? updated : current),
          }),
        })),
      }));
      await onPersist();
    } finally {
      if (queryController.current === controller) queryController.current = null;
      setQueryInProgress(false);
    }
  }

  async function regenerateResult(generate: boolean, reviewedNodes: CanvasNode[]) {
    if (!generate) { setRetryDraft(undefined); return true; }
    if (!retryDraft || !onRegenerateResult || busy || retryPending.current || retryDraft.sessionID !== activeSessionIDRef.current) return false;
    retryPending.current = true;
    setRegenerating(true);
    const sessionID = retryDraft.sessionID;
    const source = retryDraft.source;
    const messageID = nanoid();
    const reviewID = `regenerate:${messageID}`;
    let submitted = false;
    const saveResult = (item: CanvasAgentReviewItem, finished: boolean) => {
      const now = new Date().toISOString();
      commit(sessionsRef.current.map(session => {
        if (session.id !== sessionID) return session;
        const message: CanvasAssistantMessage = { id: messageID, role: "assistant", text: finished ? "重新生成已结束，结果如下。" : "正在重新生成，原有结果已保留。", status: finished ? "success" : "running", generationReviews: [{ id: reviewID, choice: "generate", source, items: [item] }] };
        const exists = session.messages.some(entry => entry.id === messageID);
        return { ...session, updatedAt: now, messages: exists ? session.messages.map(entry => entry.id === messageID ? message : entry) : [...session.messages, message] };
      }));
    };
    try {
      const item = await onRegenerateResult(reviewedNodes[0], initial => {
        submitted = true;
        saveResult(initial, false);
        setRetryDraft(undefined);
      });
      saveResult(item, true);
      await onPersist();
      return true;
    } catch (error) {
      if (!submitted) throw error;
      toast.error(error instanceof Error ? error.message : "重新生成失败，请查看原任务");
      return true;
    } finally {
      retryPending.current = false;
      setRegenerating(false);
    }
  }

  function changeAgentMode(engine: "native" | "codex") {
    if (busy || abortRef.current || activeSession.agentState.pendingQuestion || engine === agentMode) return;
    commit(sessionsRef.current.map((session) => session.id === activeSessionIDRef.current ? { ...session, engine, updatedAt: new Date().toISOString() } : session));
  }

  function updateSessionForRun(sessionID: string, runEpoch: number, updater: (value: CanvasAssistantSession) => CanvasAssistantSession) {
    if (!isCurrentCanvasAgentRun(runLifecycleRef.current, runEpoch)) return false;
    let found = false;
    const next = sessionsRef.current.map((item) => {
      if (item.id !== sessionID) return item;
      found = true;
      return updater(item);
    });
    if (!found) return false;
    commit(next);
    return true;
  }

  function newSession() {
    if (busy || abortRef.current) return;
    draftAttachments.clear();
    setInput("");
    setEditingUserMessageID("");
    setComposerReferenceNodeIDs([]);
    setRemovedReferenceNodeIDs(new Set());
    if (activeSession && !activeSession.messages.length) {
      setView("chat");
      return commit(sessionsRef.current, activeSession.id);
    }
    const next = { ...createSession(), engine: agentMode, activeSkillIds: [] };
    commit([next, ...sessionsRef.current], next.id);
    setView("chat");
  }

  function removeSessions(sessionIDs: string[]) {
    if (busy) return;
    const next = sessionsRef.current.filter((item) => !sessionIDs.includes(item.id));
    if (!next.length) {
      const replacement = createSession();
      commit([replacement], replacement.id, sessionIDs);
    } else {
      commit(next, sessionIDs.includes(activeSessionIDRef.current) ? next[0].id : activeSessionIDRef.current, sessionIDs);
    }
    if (sessionIDs.includes(activeSessionID)) { setInput(""); setEditingUserMessageID(""); draftAttachments.clear(); setComposerReferenceNodeIDs([]); setRemovedReferenceNodeIDs(new Set()); }
    setCheckedSessionIDs((current) => current.filter((sessionID) => !sessionIDs.includes(sessionID)));
  }

  async function openHistorySession(id: string, title?: string, targetMessageID?: string) {
    if (busy || abortRef.current) return;
    historyAbortRef.current?.abort("history-replaced");
    const controller = new AbortController();
    historyAbortRef.current = controller;
    setHistoryLoading(true);
    try {
      const loaded = await onLoadSession(id, controller.signal);
      if (title !== undefined) {
        const renamed = { ...loaded, title, updatedAt: new Date().toISOString() };
        commit([...sessionsRef.current.filter(item => item.id !== id), renamed]);
        return;
      }
      setInput(""); setEditingUserMessageID(""); draftAttachments.clear(); setComposerReferenceNodeIDs([]); setRemovedReferenceNodeIDs(new Set());
      setHistoryTarget(targetMessageID ? { sessionID: id, messageID: targetMessageID } : undefined);
      commit([loaded], id);
      setView("chat");
    } catch (error) {
      if (!controller.signal.aborted && !(error instanceof DOMException && error.name === "AbortError")) toast.error(error instanceof Error ? error.message : "历史对话加载失败");
    } finally {
      if (historyAbortRef.current === controller) {
        historyAbortRef.current = null;
        setHistoryLoading(false);
      }
    }
  }

  async function saveGoal(goal?: CanvasAgentGoal) {
    if (busy || abortRef.current || activeSession.id !== activeSessionIDRef.current) throw new Error("请在当前任务结束后修改目标");
    commit(sessionsRef.current.map(session => session.id === activeSession.id ? { ...session, goal, updatedAt: new Date().toISOString() } : session));
    await onPersist();
  }

  function continueGoal(goal: CanvasAgentGoal, rounds = 0) {
    const remaining = goal.criteria.filter(item => !item.done).map(item => `- ${item.text}`);
    const request = [`请继续处理「${goal.objective}」。`, remaining.length ? "待验收条件：" : "请核对已有结果并汇报进展。", ...remaining, "付费媒体生成等需要确认的操作，请沿用当前确认流程。"].join("\n");
    if (rounds > 0) return submit(request, [], [], { goalContinuation: rounds, preserveDraft: true }) === "started";
    setInput(current => current.trim() ? `${current.trimEnd()}\n\n${request}` : request);
    requestAnimationFrame(() => panelRef.current?.querySelector<HTMLElement>('[contenteditable="true"][role="textbox"]')?.focus());
    return true;
  }

  function quoteHistory(text: string, source: string) {
    setInput(current => appendCanvasAgentQuote(current, text, source));
    setView("chat");
    requestAnimationFrame(() => panelRef.current?.querySelector<HTMLElement>('[contenteditable="true"][role="textbox"]')?.focus());
  }

  function referenceHistory(session: CanvasAgentSessionSummary) {
    setInput(current => appendCanvasAgentHistoryReference(current, session));
    setView("chat");
    requestAnimationFrame(() => panelRef.current?.querySelector<HTMLElement>('[contenteditable="true"][role="textbox"]')?.focus());
  }

  function copyHistory(sessionID: string) {
    if (copyInProgress.current) return;
    const saved = sessionsRef.current.find(session => session.id === sessionID);
    copyInProgress.current = true;
    setCopyingSession(true);
    void copyWithToast(saved ? canvasAgentSessionMarkdown(saved) : async () => {
      const session = await onLoadSession(sessionID);
      return canvasAgentSessionMarkdown(session);
    }, "完整对话已复制为 Markdown").finally(() => {
      copyInProgress.current = false;
      setCopyingSession(false);
    });
  }

  async function forkHistory(message: CanvasAssistantMessage) {
    if (!onBranchHistory || busy || abortRef.current || historyAbortRef.current) return;
    const controller = new AbortController();
    historyAbortRef.current = controller;
    setHistoryLoading(true);
    try {
      const branch = await onBranchHistory(activeSession.id, message.id, controller.signal);
      if (!branch || controller.signal.aborted) return;
      setInput("");
      setEditingUserMessageID("");
      setHistoryTarget(undefined);
      draftAttachments.clear();
      setComposerReferenceNodeIDs([]);
      setRemovedReferenceNodeIDs(new Set());
      commit([branch], branch.id);
      setView("chat");
    } catch (error) {
      if (!controller.signal.aborted) toast.error(error instanceof Error ? error.message : "创建对话分支失败");
    } finally {
      if (historyAbortRef.current === controller) {
        historyAbortRef.current = null;
        setHistoryLoading(false);
      }
    }
  }

  function submit(nextText = input, savedReferences?: CanvasAssistantReference[], referenceNodeIDs = composerReferenceNodeIDs, options: CanvasAgentSubmitOptions = {}): CanvasAgentSubmitResult {
    if (draftAttachments.uploading || busy || compacting || abortRef.current) return "busy";
    if (agentMode === "native" && backendRun?.sessionId === activeSession.id && backendRun.modelRetryAt && Date.parse(backendRun.modelRetryAt) > Date.now()) {
      toast.info(`上游请求暂缓，请在 ${new Date(backendRun.modelRetryAt).toLocaleTimeString("zh-CN")} 后继续`);
      return "busy";
    }
    const attached = savedReferences ? [] : draftAttachments.attachments;
    const text = nextText.trim() || (attached.length ? "请查看这些附件" : selectedSkillIDs.length && !activeSession.agentState.pendingQuestion && !options.retryAssistantID && !options.editUserMessageID ? "请加载本轮所选 Skill，简短确认即可，等待我提供具体需求。" : "");
    if (!text || !activeSession) return "empty";
    if (isCanvasAgentHistoryReferenceOnly(text)) {
      toast.info("请说明如何使用引用的历史对话");
      return "empty";
    }
    if (hasCanvasAgentHistoryReference(text) && (agentMode === "codex" || activeSession.agentState.pendingQuestion)) {
      toast.info(agentMode === "codex" ? "历史对话快照可在内置 Agent 中使用" : "请先回答或取消当前问题，再引用历史对话");
      return "empty";
    }
    const editedUserMessage = options.editUserMessageID
      ? activeSession.messages.find((message) => message.id === options.editUserMessageID && message.role === "user" && !message.questionAnswerFor)
      : undefined;
    if (options.editUserMessageID && !editedUserMessage) return "empty";
    const editBranch = editedUserMessage ? canvasAgentEditBranch(activeSession, editedUserMessage) : undefined;
    if (options.editUserMessageID && !editBranch) {
      toast.error("无法定位这条消息对应的历史请求，请重新打开对话后再试");
      return "empty";
    }
    const retryAssistantMessage = options.retryAssistantID
      ? activeSession.messages.find((message) => message.id === options.retryAssistantID && message.role === "assistant")
      : undefined;
    if (options.retryAssistantID && !retryAssistantMessage) return "empty";
    if (agentMode === "codex" && (!codex.connected || !codex.model)) {
      if (options.notifyMissingConfiguration !== false) toast.error("请先连接本地 Codex 并选择模型");
      return "missing-model";
    }
    if (agentMode === "native" && !model) {
      if (options.notifyMissingConfiguration !== false) toast.error("请先配置文本模型");
      return "missing-model";
    }
    if (agentMode === "native" && !relayTokenName) {
      if (options.notifyMissingConfiguration !== false) toast.error("请先在个人中心选择文本生成密钥");
      return "missing-key";
    }
    const controller = claimCanvasAgentRun(abortRef);
    if (!controller) return "busy";
    const mediaState = editBranch?.agentState || activeSession.agentState;
    const goalMediaRestricted = Boolean(options.goalContinuation || retryAssistantMessage?.goalMediaRestricted || mediaState.pendingQuestion && latestAssistantMessage?.goalMediaRestricted);
    let generateMedia = options.mediaGenerationChoice ? options.mediaGenerationChoice === "generate" : mediaState.mediaGenerationDeferred === undefined ? undefined : !mediaState.mediaGenerationDeferred;
    if (!options.mediaGenerationChoice && !mediaState.pendingQuestion?.purpose && !mediaState.pendingQuestion?.questions?.length && canvasAgentUserMediaChoice(text) === "generate") generateMedia = true;
    const mediaGenerationChoice = goalMediaRestricted ? options.mediaGenerationChoice : generateMedia === undefined ? options.mediaGenerationChoice : generateMedia ? "generate" : "defer";
    const runEpoch = beginCanvasAgentRunEpoch(runLifecycleRef.current);
    const sessionID = activeSession.id;
    const nativeRunId = agentMode === "native" ? nanoid() : undefined;
    nativeRunIdRef.current = nativeRunId;
    const editedProtocolMessages = editBranch?.protocolMessages || activeSession.protocolMessages;
    const accountKey = getCachedAuthSession()?.key;
    const draft = { text, references: savedReferences || attached, nodes: referenceNodeIDs.flatMap(id => { const node = nodesRef.current.find(item => item.id === id); return node ? [node] : []; }), questionID: activeSession.agentState.pendingQuestion?.id, mediaChoice: mediaGenerationChoice, engine: agentMode };
    const reusable = !options.retryAssistantID && !options.editUserMessageID && !options.queuedMessageID && !options.goalContinuation
      ? matchingFailedSubmission(failedSubmission, { accountKey, canvasID: canvasId, sessionID, draft }, activeSession.messages) : undefined;
    setFailedSubmission(null);
    submissionRef.current = { controller, dispatched: false };
    setSubmissionPhase("preparing");
    setBusy(true);
    const assistantID = options.retryAssistantID || reusable?.assistantID || nanoid();
    const submittedUserID = editedUserMessage?.id || reusable?.userID || nanoid();
    const replyTarget = retryAssistantMessage ? canvasAgentReplyTarget(activeSession.messages, retryAssistantMessage) : undefined;
    const answeredQuestion = activeSession.agentState.pendingQuestion;
    const userMessage: CanvasAssistantMessage = reusable ? activeSession.messages.find(message => message.id === submittedUserID)! : { id: submittedUserID, role: "user", text, ...(answeredQuestion ? { questionAnswerFor: answeredQuestion.id } : {}), ...(!answeredQuestion ? { agentStateBefore: editBranch?.agentState || structuredClone(activeSession.agentState), contextCheckpointBefore: editBranch ? editBranch.contextCheckpoint : activeSession.contextCheckpoint } : {}), status: "success" };
    const conversationOnly = isCanvasAgentConversation(text) && !activeSession.agentState.pendingQuestion && !referenceNodeIDs.length && !attached.length && !savedReferences?.length && !(activeSession.activeSkillIds ?? agentConfig.activeSkillIds ?? []).length && !options.mediaGenerationChoice;
    const preparingMessage: CanvasAssistantMessage = { id: assistantID, role: "assistant", replyToMessageID: replyTarget?.id || submittedUserID, text: "", ...(conversationOnly ? { interactionMode: "conversation" as const } : {}), trace: retryAssistantMessage?.trace || [],
      codexTurns: retryAssistantMessage?.codexTurns, modelAttempts: retryAssistantMessage?.modelAttempts,
      mediaSubmissions: retryAssistantMessage?.mediaSubmissions, generationReviews: retryAssistantMessage?.generationReviews,
      canvasChanges: retryAssistantMessage?.canvasChanges, elapsedMs: retryAssistantMessage?.elapsedMs || 0, processingStartedAt: Date.now(), status: "thinking", activity: options.retryAssistantID ? "正在恢复原对话" : attached.length || referenceNodeIDs.length || savedReferences?.length ? "正在读取引用资产" : undefined };
    updateSessionForRun(sessionID, runEpoch, (current) => ({ ...current, engine: agentMode, resumeAssistantMessageId: undefined, messages: options.retryAssistantID ? current.messages.map((message) => message.id === assistantID ? preparingMessage : message) : [...current.messages.filter(message => message.id !== assistantID && message.id !== submittedUserID).map((message) => answeredQuestion ? { ...message, trace: updateCanvasAgentQuestionTrace(message.trace, answeredQuestion.id, { answer: text, responses: options.responses, cancelled: false }) } : message), ...(options.editUserMessageID ? [] : [userMessage]), preparingMessage] }));
    void (async () => {
      try {
        const selectedSkillIDs = activeSession.activeSkillIds ?? agentConfig.activeSkillIds ?? [];
        const availableSkills = selectedSkillIDs.length ? (await fetchAgentSkills(false, controller.signal)).items : [];
        const activeSkills = selectedSkillIDs.map((id) => {
          const skill = availableSkills.find((item) => item.id === id && item.enabled && !item.memory);
          if (!skill) throw new Error("所选 Skill 已删除或停用，请重新选择");
          return skill;
        });
        const referenceSignal = agentMode === "codex" ? controller.signal : undefined;
        const currentReferences = savedReferences
          ? await hydrateSavedReferences(nodesRef.current, savedReferences, resourceReferenceByID, referenceSignal)
          : [...await referencesForNodeIDs(nodesRef.current, referenceNodeIDs, resourceReferenceByID, referenceSignal), ...await Promise.all(attached.map((item) => referenceSignal ? hydrateCanvasAgentAttachment(item, referenceSignal) : item))];
        const references = [...new Map(currentReferences.map((reference) => [reference.id, reference])).values()];
        const sessionAttachments = canvasAgentSessionAttachments(activeSession.messages, references);
        if (controller.signal.aborted || getCachedAuthSession()?.key !== accountKey || !isCurrentCanvasAgentRun(runLifecycleRef.current, runEpoch)) throw new DOMException("请求已取消", "AbortError");
        const messageReferenceNodeIDs = references.filter((reference) => reference.source !== "attachment").map((reference) => reference.id);
        const now = new Date().toISOString();
        const groups = canvasAgentTaskGroups(activeSession.messages);
        const editIndex = groups.findIndex(group => group.id === submittedUserID);
        const afterId = (editIndex >= 0 ? groups[editIndex - 1] : groups.at(-1))?.id ?? "";
        const requestModels: Record<string, string | undefined> = {
          [agentMode === "codex" ? "codex" : "text"]: agentMode === "codex" ? codex.model : model,
          image: mediaModels.image.value, video: mediaModels.video.value,
        };
        if (mediaGenerationChoice === "generate") {
          for (const id of generationReview?.nodeIDs ?? []) {
            const node = nodesRef.current.find(item => item.id === id);
            if (node) requestModels[`node:${id}`] = node.type === "video" ? node.generation_video_model : node.type === "audio" ? node.generation_audio_model : node.generation_model;
          }
        }
        const starterChanges = options.onUserMessageCommitted ? validModelChanges(initialRequest?.modelChanges) : [];
        const changes = [...starterChanges, ...modelDraft.changes(requestModels, afterId)];
        const committedUserMessage = { ...userMessage, references: references.map((item) => ({ ...item, dataUrl: undefined })) };
        if (!updateSessionForRun(sessionID, runEpoch, (current) => {
          const editIndex = options.editUserMessageID ? current.messages.findIndex((message) => message.id === options.editUserMessageID) : -1;
          const messages = options.retryAssistantID ? current.messages
            : editIndex >= 0 ? [...current.messages.slice(0, editIndex), committedUserMessage, preparingMessage]
              : [...current.messages.filter((message) => message.id !== assistantID && message.id !== submittedUserID).map((message) => answeredQuestion ? { ...message, trace: updateCanvasAgentQuestionTrace(message.trace, answeredQuestion.id, { answer: text, responses: options.responses, cancelled: false }) } : message), committedUserMessage, preparingMessage];
          const pendingModelChanges = nativeRunId && changes.length ? { runId: nativeRunId, changes } : undefined;
          return { ...current, pendingModelChanges, ...(options.queuedMessageID ? { messageQueue: canvasAgentConsumeQueuedMessage(current.messageQueue, options.queuedMessageID) } : current.messageQueue ? { messageQueue: { ...current.messageQueue, paused: false } } : {}), ...(options.editUserMessageID || agentMode === "native" ? { codexThreadId: undefined, codexServiceId: undefined } : {}), title: current.messages.some((message) => message.role === "user" && message.id !== submittedUserID) || current.title !== "新对话" && current.title !== canvasAgentAutoTitle(text) ? current.title : canvasAgentAutoTitle(text), messages, protocolMessages: options.editUserMessageID ? editedProtocolMessages : current.protocolMessages, agentState: options.editUserMessageID ? editBranch!.agentState : current.agentState, contextCheckpoint: options.editUserMessageID ? editBranch!.contextCheckpoint : current.contextCheckpoint, updatedAt: now };
        })) throw new DOMException("请求已取消", "AbortError");
        setSubmissionPhase("saving");
        await onPersist();
        controller.signal.throwIfAborted();
        if (!options.editUserMessageID && !options.preserveDraft) {
          setInput(current => current === nextText ? "" : current);
          draftAttachments.remove(attached.map((item) => item.id));
          setComposerReferenceNodeIDs(current => current.filter(id => !referenceNodeIDs.includes(id)));
          setRemovedReferenceNodeIDs(current => new Set([...current, ...referenceNodeIDs, ...(inputOnlyRoot ? [inputOnlyRoot] : [])]));
        }
        setEditingUserMessageID("");
        options.onUserMessageCommitted?.();
        if (!isCurrentCanvasAgentRun(runLifecycleRef.current, runEpoch)) throw new DOMException("请求已取消", "AbortError");
        generateSessionTitle(sessionID, submittedUserID, text, model, relayTokenName);
        submissionRef.current!.dispatched = true;
        setSubmissionPhase("starting");
        if (agentMode === "native") {
          const context = getAgentContext(activeSession.agentState);
          modelDraft.dispatch(requestModels, afterId);
          if (changes.length) setSendingChanges(changes);
          await runBackendCanvasAgent(context.project.id, {
            id: nativeRunId!, sessionId: sessionID, assistantId: assistantID, userMessageId: submittedUserID,
            userText: text, model, relayTokenName, configuredSystemPrompt,
            ...canvasAgentTextCall(model), stream: true,
            reasoningEffort: modelSettings.reasoningEffort,
            generation: goalMediaRestricted ? { ...context.generation, autoGenerateMedia: mediaGenerationChoice === "generate" } : generateMedia ? { ...context.generation, autoGenerateMedia: true } : context.generation,
            relayTokens: { image: tokenNameForModel("image", context.generation.imageModel), audio: tokenNameForModel("audio", context.generation.audioModel) },
            videoRelayTokens: Object.fromEntries(mediaModels.video.options.map((model) => [model, tokenNameForModel("video", model)])),
            references, selectedNodeIds: context.selectedNodeIds, skillIds: selectedSkillIDs,
            resume: Boolean(options.retryAssistantID), editPreviousRequest: Boolean(options.editUserMessageID), mediaGenerationChoice,
            readOnly: retryAssistantMessage ? retryAssistantMessage.readOnly : !options.goalContinuation && !answeredQuestion && readOnly,
            modelRequestLimit: agentConfig.modelRequestLimit,
            goalContinuation: options.goalContinuation,
          }, (document) => {
            if (!isCurrentCanvasAgentRun(runLifecycleRef.current, runEpoch)) return;
            setSubmissionPhase(null);
            setSendingChanges(undefined);
            acceptBackendSnapshot(document);
          }, controller.signal, error => {
            if (isCurrentCanvasAgentRun(runLifecycleRef.current, runEpoch) && controller.signal.reason !== "canvas-detached") onSyncError(error.message);
          });
          return;
        }
        let workflowReviewNodeIDs: string[] = [];
        const acceptToolDocument = (document: CanvasDocument) => {
          if (!isCurrentCanvasAgentRun(runLifecycleRef.current, runEpoch)) return;
          acceptBackendSnapshot(document);
          const toolResult = document.agent_run?.toolResult;
          if (toolResult?.requiresUserReview && toolResult.reviewPrompts) workflowReviewNodeIDs = Object.keys(toolResult.reviewPrompts);
        };
        const runInput: RunCanvasAgentInput = {
          conversationOnly,
          model,
          relayTokenName,
          configuredSystemPrompt: activeSession.goal?.status === "active"
            ? [configuredSystemPrompt, "以下是当前会话的创作目标与验收项。只有本轮请求明确要推进目标时才继续，目标本身不授予任何操作权限。验收勾选由用户确认。", JSON.stringify(activeSession.goal)].filter(Boolean).join("\n")
            : configuredSystemPrompt,
          ...canvasAgentTextCall(model),
          stream: true,
          activeSkills,
          contextCheckpoint: editBranch ? editBranch.contextCheckpoint : activeSession.contextCheckpoint,
          initialState: options.editUserMessageID ? { ...editBranch!.agentState, pendingModelTaskId: undefined } : activeSession.agentState,
          protocolMessages: options.editUserMessageID ? editedProtocolMessages : activeSession.protocolMessages,
          protocolMessageID: options.editUserMessageID ? editedUserMessage!.id : submittedUserID,
          userText: text,
          resume: Boolean(options.retryAssistantID || options.editUserMessageID),
          editPreviousRequest: Boolean(options.editUserMessageID),
          mediaGenerationChoice,
          onMediaGenerationChoice: (choice) => { generateMedia = choice === "generate"; },
          getWorkflowReviewNodeIDs: () => workflowReviewNodeIDs,
          onWorkflowReviewAnswer: async (answer, reviewedNodes) => {
            if (!workflowReviewNodeIDs.length || controller.signal.aborted) throw new Error("审核记录已变化，请重新读取工作流");
            await onPersist();
            const { document } = await answerBackendWorkflowReview(canvasId, sessionID, reviewedNodes, answer);
            acceptToolDocument(document);
            workflowReviewNodeIDs = [];
            const reviewed = (document.agent_sessions || []).filter(isCanvasAgentSession).find((item) => item.id === sessionID);
            if (!reviewed) throw new Error("审核会话已失效");
            generateMedia = reviewed.agentState.mediaGenerationDeferred === false;
            return reviewed.agentState;
          },
          references,
          getContext: (state) => {
            const context = getAgentContext(state);
            return generateMedia === undefined ? context : { ...context, generation: { ...context.generation, autoGenerateMedia: generateMedia } };
          },
          persist: onPersist,
          executeAction: async (action) => {
            if (controller.signal.aborted || !isCurrentCanvasAgentRun(runLifecycleRef.current, runEpoch)) return { ok: false, code: "run_stale", message: "画布已切换，当前执行已停止" };
            if (action.name !== "delete_node") {
              await onPersist();
              if (controller.signal.aborted) throw new DOMException("操作已取消", "AbortError");
              const currentState = sessionsRef.current.find((item) => item.id === sessionID)?.agentState || mediaState;
              const context = getAgentContext(currentState);
              const { result, document } = await runBackendCanvasTool(canvasId, {
                id: action.id, sessionId: sessionID, assistantId: assistantID, userMessageId: submittedUserID,
                userText: text, model: codex.model, relayTokenName,
                ...canvasAgentTextCall(model), stream: false,
                generation: context.generation,
                relayTokens: { image: tokenNameForModel("image", context.generation.imageModel), audio: tokenNameForModel("audio", context.generation.audioModel) },
                videoRelayTokens: Object.fromEntries(mediaModels.video.options.map((model) => [model, tokenNameForModel("video", model)])),
                references: sessionAttachments, selectedNodeIds: context.selectedNodeIds, skillIds: [],
                resume: Boolean(options.retryAssistantID), editPreviousRequest: false,
                ...(generateMedia === undefined ? {} : { mediaGenerationChoice: generateMedia ? "generate" : "defer" }),
              }, action, acceptToolDocument, controller.signal, error => {
                if (isCurrentCanvasAgentRun(runLifecycleRef.current, runEpoch) && controller.signal.reason !== "canvas-detached") onSyncError(error.message);
              });
              const updatedSession = (document.agent_sessions || []).filter(isCanvasAgentSession).find((item) => item.id === sessionID);
              return { ...result, ...(updatedSession ? { agentState: updatedSession.agentState } : {}) };
            }
            const nodeIDs = Array.isArray(action.arguments.nodeIds) ? action.arguments.nodeIds as string[] : [typeof action.arguments.nodeId === "string" ? action.arguments.nodeId : ""];
            const deletionSnapshot = JSON.stringify(nodesRef.current);
            const deletionTitle = nodeIDs.map(id => nodesRef.current.find(node => node.id === id)?.title || "未命名节点").join("、");
            updateSessionForRun(sessionID, runEpoch, (current) => ({ ...current, messages: current.messages.map((message) => message.id === assistantID ? setCanvasAgentProcessing(message, false) : message) }));
            const confirmed = await new Promise<boolean>((resolve) => {
              const pending = { title: deletionTitle, resolve };
              pendingDeleteRef.current = pending;
              setPendingDelete(pending);
            });
            if (controller.signal.aborted || !isCurrentCanvasAgentRun(runLifecycleRef.current, runEpoch)) return { ok: false, code: "run_stale", message: "画布已切换，当前执行已停止" };
            updateSessionForRun(sessionID, runEpoch, (current) => ({ ...current, messages: current.messages.map((message) => message.id === assistantID ? setCanvasAgentProcessing(message, true) : message) }));
            if (confirmed && JSON.stringify(nodesRef.current) !== deletionSnapshot) return { ok: false, code: "canvas_changed", message: "画布已变化，请重新核对整批删除范围" };
            return confirmed ? onExecuteAction(action, messageReferenceNodeIDs) : { ok: false, code: "delete_cancelled", message: "用户取消删除，原节点已保留" };
          },
          signal: controller.signal,
          onEvent: (event) => {
            if (!isCurrentCanvasAgentRun(runLifecycleRef.current, runEpoch)) return;
            setSubmissionPhase(null);
            updateSessionForRun(sessionID, runEpoch, (current) => ({ ...current, messages: current.messages.map((message) => message.id === assistantID ? { ...setCanvasAgentProcessing(message, event.status === "thinking" || event.status === "running"), status: event.status, activity: event.label } : message), updatedAt: new Date().toISOString() }));
          },
          onTrace: (entry) => updateSessionForRun(sessionID, runEpoch, (current) => ({ ...current, messages: current.messages.map((message) => message.id === assistantID ? { ...message, trace: entry.type === "operation" ? upsertCanvasAgentOperationTrace(message.trace, entry) : upsertCanvasAgentTrace(message.trace, entry) } : message), updatedAt: new Date().toISOString() })),
          onContextUsage: (codexContextUsage) => updateSessionForRun(sessionID, runEpoch, (current) => ({ ...current, codexContextUsage, updatedAt: new Date().toISOString() })),
          onCheckpoint: (checkpoint) => updateSessionForRun(sessionID, runEpoch, (current) => ({ ...current, agentState: checkpoint.state, protocolMessages: checkpoint.protocolMessages, contextCheckpoint: checkpoint.contextCheckpoint, activeSkillIds: selectedSkillIDs, updatedAt: new Date().toISOString() })),
        };
        const result = await codex.run({
          ...runInput,
          onTurnStarted: (model, reasoningEffort) => {
            setSubmissionPhase(null);
            const dispatched = modelDraft.dispatch({ ...requestModels, codex: model }, afterId);
            updateSessionForRun(sessionID, runEpoch, current => ({
              ...current,
              modelChanges: dispatched.length ? [...current.modelChanges ?? [], ...dispatched] : current.modelChanges,
              messages: current.messages.map(message => message.id === assistantID ? {
                ...message, codexTurns: [...message.codexTurns || [], { model, reasoningEffort }],
              } : message),
            }));
          },
          codexThreadId: options.editUserMessageID ? undefined : activeSession.codexThreadId, codexServiceId: options.editUserMessageID ? undefined : activeSession.codexServiceId, onThread: (codexThreadId, codexServiceId) => updateSessionForRun(sessionID, runEpoch, (current) => ({ ...current, codexThreadId, codexServiceId })) });
        updateSessionForRun(sessionID, runEpoch, (current) => ({ ...current, agentState: result.state, protocolMessages: result.protocolMessages, contextCheckpoint: result.contextCheckpoint, activeSkillIds: selectedSkillIDs, messages: current.messages.map((message) => message.id === assistantID ? { ...setCanvasAgentProcessing(message, false), text: result.reply, status: result.state.pendingQuestion || canvasAgentWaitingReason(result.state, result.protocolMessages, nodesRef.current.map((node) => ({ id: node.id, status: node.generation_status }))) || ("waiting" in result && result.waiting) ? "waiting" : "success", activity: undefined } : message), updatedAt: new Date().toISOString() }));
      } catch (error) {
        if (error instanceof CanvasAgentSessionConflictError) {
          updateSessionForRun(sessionID, runEpoch, current => ({ ...current,
            messages: current.messages.map(message => message.id === assistantID ? {
              ...setCanvasAgentProcessing(message, false), status: "waiting", activity: undefined,
              text: "对话在两处发生修改，执行已暂停。请先保留两份对话，再继续。",
            } : message),
          }));
          return;
        }
        if (error instanceof CanvasAgentObservationError) {
          if (isCurrentCanvasAgentRun(runLifecycleRef.current, runEpoch) && controller.signal.reason !== "canvas-detached") {
            onSyncError(error.message);
            toast.error(error.message);
          }
          return;
        }
        if (error instanceof CanvasAgentStopError) {
          setPausing(false);
          toast.error(error.message);
          return;
        }
        const stopped = controller.signal.aborted || (error instanceof Error && error.name === "AbortError");
        const beforeDispatch = submissionRef.current?.controller === controller && !submissionRef.current.dispatched;
        const failureText = beforeDispatch
          ? stopped ? "发送已取消，输入草稿已保留，尚未请求模型。" : `消息尚未发送，草稿已保留：${error instanceof Error ? error.message : "保存失败"}`
          : stopped ? "已停止继续执行。已经创建的节点和已经提交的媒体任务会保留。" : error instanceof Error ? error.message : "Agent 执行失败";
        const currentRun = isCurrentCanvasAgentRun(runLifecycleRef.current, runEpoch);
        if (beforeDispatch && !stopped && currentRun && !options.retryAssistantID && !options.editUserMessageID && !options.queuedMessageID && !options.goalContinuation) {
          setFailedSubmission({ accountKey, canvasID: canvasId, sessionID, userID: submittedUserID, assistantID, draft: structuredClone(draft) });
        }
        if (assistantID && currentRun && controller.signal.reason !== "canvas-detached") updateSessionForRun(sessionID, runEpoch, (current) => ({ ...current, agentState: stopped ? { ...current.agentState, pendingModelTaskId: undefined } : current.agentState, messages: current.messages.map((message) => message.id === assistantID ? { ...setCanvasAgentProcessing(message, false), text: failureText, status: stopped ? "waiting" : "error", activity: undefined } : answeredQuestion && current.agentState.pendingQuestion?.id === answeredQuestion.id ? { ...message, trace: updateCanvasAgentQuestionTrace(message.trace, answeredQuestion.id, { answer: undefined, responses: undefined }) } : message), updatedAt: new Date().toISOString() }));
        if (!stopped && currentRun) toast.error(error instanceof Error ? error.message : "Agent 执行失败");
      } finally {
        if (submissionRef.current?.controller === controller) { submissionRef.current = null; setSubmissionPhase(null); setSendingChanges(undefined); }
        if (nativeRunIdRef.current === nativeRunId) nativeRunIdRef.current = undefined;
        if (agentMode === "codex" && isCurrentCanvasAgentRun(runLifecycleRef.current, runEpoch) && controller.signal.reason !== "canvas-detached") {
          const saving = onPersist();
          if (releaseCanvasAgentRun(abortRef, controller)) setBusy(false);
          await saving.catch((error) => toast.error(error instanceof Error ? error.message : "执行记录保存失败"));
        } else {
          if (releaseCanvasAgentRun(abortRef, controller)) setBusy(false);
        }
      }
    })();
    return "started";
  }

  function updateMessageQueue(update: (queue: CanvasAgentMessageQueue) => CanvasAgentMessageQueue) {
    commit(sessionsRef.current.map(session => session.id === activeSessionIDRef.current ? { ...session, messageQueue: update(session.messageQueue || { paused: false, messages: [] }) } : session));
  }

  async function mutateNativeQueue(update: Omit<CanvasAgentQueueUpdate, "sessionId" | "settings" | "afterRunId">) {
    const accountKey = getCachedAuthSession()?.key;
    try {
      const context = getAgentContext(activeSession.agentState);
      const settings: CanvasAgentQueueUpdate["settings"] = model && relayTokenName ? {
        model, relayTokenName, configuredSystemPrompt, ...canvasAgentTextCall(model),
        stream: true,
        reasoningEffort: modelSettings.reasoningEffort,
        generation: context.generation,
        relayTokens: { image: tokenNameForModel("image", context.generation.imageModel), audio: tokenNameForModel("audio", context.generation.audioModel) },
        videoRelayTokens: Object.fromEntries(mediaModels.video.options.map((id) => [id, tokenNameForModel("video", id)])),
        selectedNodeIds: context.selectedNodeIds, skillIds: activeSession.activeSkillIds ?? agentConfig.activeSkillIds ?? [],
      } : undefined;
      const { document } = await updateBackendCanvasAgentQueue(context.project.id, {
        ...update, sessionId: activeSession.id, afterRunId: nativeRunIdRef.current || activeRun?.id, settings,
      });
      if (getCachedAuthSession()?.key !== accountKey) return false;
      onBackendDocument(document);
      return true;
    } catch (error) {
      if (getCachedAuthSession()?.key === accountKey) toast.error(error instanceof Error ? error.message : "队列保存失败");
      return false;
    }
  }

  function pauseExecution(steering = false) {
    if (pausing) return;
    if (submissionRef.current && !submissionRef.current.dispatched) {
      setPausing(true);
      submissionRef.current.controller.abort();
      return;
    }
    if (agentMode === "native") {
      setPausing(true);
      settleDeleteConfirmation(false);
      void (async () => {
        if (!await mutateNativeQueue({ action: "pause" })) { setPausing(false); return; }
        if (!abortCanvasAgentRun(abortRef) && backendRun?.status === "running") {
          try { onBackendDocument((await stopCanvasAgentRun(canvasId, backendRun.id)).document); }
          catch (error) { toast.error(error instanceof Error ? error.message : "停止失败"); setPausing(false); }
        }
      })();
      return;
    }
    if (!steering) updateMessageQueue(queue => ({ ...queue, paused: true, steeringId: undefined }));
    setPausing(true);
    settleDeleteConfirmation(false);
    const aborted = abortCanvasAgentRun(abortRef);
    if (!aborted && backendRun?.status === "running") void stopCanvasAgentRun(canvasId, backendRun.id).then(({ document }) => onBackendDocument(document)).catch(error => { setPausing(false); toast.error(error.message); });
    void onPersist().catch(error => toast.error(error instanceof Error ? error.message : "队列保存失败"));
  }

  function sendDraft(prompt = input, committedIDs = composerReferenceNodeIDs) {
    const referenceIDs = [...new Set([...committedIDs, ...draftNodeIDs])];
    if (submissionRef.current && !submissionRef.current.dispatched) return "busy";
    if (compacting && !canQueueDuringCompaction) return "busy";
    if (!busy && !compacting) return submit(prompt, undefined, referenceIDs, {});
    if (pausing || draftAttachments.uploading || queueAppendPendingRef.current) return "busy";
    const text = prompt.trim() || (draftAttachments.attachments.length ? "请查看这些附件" : "");
    if (!text) return "empty";
    if (isCanvasAgentHistoryReferenceOnly(text)) {
      toast.info("请说明如何使用引用的历史对话");
      return "empty";
    }
    if (agentMode === "codex" && hasCanvasAgentHistoryReference(text)) {
      toast.info("历史对话快照可在内置 Agent 中使用");
      return "empty";
    }
    const current = sessionsRef.current.find(session => session.id === activeSessionIDRef.current);
    if ((current?.messageQueue?.messages.length || 0) >= MAX_AGENT_QUEUED_MESSAGES) { toast.info(`最多排队 ${MAX_AGENT_QUEUED_MESSAGES} 条消息`); return "busy"; }
    const referenceMap = new Map(referenceIDs.flatMap(id => { const node = nodesRef.current.find(item => item.id === id); return node ? [[id, { id, type: node.type, title: node.title || node.type, url: node.url, thumbnailUrl: node.thumbnail_url, storageKey: node.storage_key, mimeType: node.mime_type, text: node.type === "document" ? node.document_source : node.prompt } as CanvasAssistantReference] as const] : []; }));
    const queued = { id: nanoid(), text, createdAt: new Date().toISOString(), references: [...referenceMap.values(), ...draftAttachments.attachments.map(item => ({ ...item, dataUrl: undefined }))],
      ...(agentMode === "native" ? { readOnly, modelRequestLimit: agentConfig.modelRequestLimit } : {}) };
    if (agentMode === "native") {
      const attachmentIDs = draftAttachments.attachments.map((item) => item.id);
      queueAppendPendingRef.current = true;
      void mutateNativeQueue({ action: "append", message: queued }).then((saved) => {
        if (!saved) return;
        setInput(current => current === prompt ? "" : current);
        draftAttachments.remove(attachmentIDs);
        setComposerReferenceNodeIDs(current => current.filter(id => !referenceIDs.includes(id)));
        setRemovedReferenceNodeIDs(current => new Set([...current, ...referenceIDs, ...(inputOnlyRoot ? [inputOnlyRoot] : [])]));
      }).finally(() => { queueAppendPendingRef.current = false; });
      return "queued";
    }
    updateMessageQueue(queue => ({ ...queue, messages: [...queue.messages, queued] }));
        setInput(""); draftAttachments.clear(); setComposerReferenceNodeIDs([]); setRemovedReferenceNodeIDs(new Set(selectedNodeIDsRef.current));
    void onPersist().catch(error => toast.error(error instanceof Error ? error.message : "队列保存失败，消息仍保留在当前页面"));
    return "queued";
  }

  async function compactContext() {
    if (busy || compacting || !model || !relayTokenName || activeSession.agentState.pendingQuestion) return;
    const accountKey = getCachedAuthSession()?.key;
    setCompacting(true);
    try {
      await onPersist();
      if (getCachedAuthSession()?.key !== accountKey) return;
      const result = await compactCanvasAgentContext(canvasId, {
        sessionId: activeSession.id, model, relayTokenName, ...canvasAgentTextCall(model), reasoningEffort: modelSettings.reasoningEffort, modelRequestLimit: agentConfig.modelRequestLimit,
      });
      if (getCachedAuthSession()?.key !== accountKey) return;
      if (result.kind === "unchanged") toast.info("当前上下文无需整理");
      else toast.success(`${result.kind === "summarized" ? "已生成历史摘要" : "已裁剪历史工具结果"}，预计节省 ${result.savedTokens.toLocaleString("zh-CN")} Token`);
    } catch (error) {
      if (getCachedAuthSession()?.key === accountKey) toast.error(error instanceof Error ? error.message : "上下文整理失败");
    } finally {
      setCompacting(false);
      if (getCachedAuthSession()?.key === accountKey) {
        void fetchCanvasAgentRun(canvasId).then(({ document }) => {
          if (getCachedAuthSession()?.key === accountKey) onBackendDocument(document);
        }).catch((error) => {
          if (getCachedAuthSession()?.key === accountKey) onSyncError(error instanceof Error ? error.message : "画布执行状态同步失败");
        });
      }
    }
  }

  function steerQueuedMessage(id: string) {
    if (activeSession.agentState.pendingQuestion) { toast.info("请先回答或取消当前问题，再引导对话"); return; }
    if (agentMode === "native") {
      void mutateNativeQueue({ action: "steer", messageId: id });
      return;
    }
    updateMessageQueue(queue => {
      const message = queue.messages.find(item => item.id === id);
      return message ? { paused: false, steeringId: id, messages: [message, ...queue.messages.filter(item => item.id !== id)] } : queue;
    });
    if (busy) pauseExecution(true);
  }

  function handleComposerAction() {
    if (canCancelSend) return pauseExecution();
    if (compacting && composerAction !== "enqueue") return;
    if (composerAction === "pause") return pauseExecution();
    if (composerAction === "send" || composerAction === "enqueue") return void sendDraft();
    if (activeSession.agentState.pendingQuestion) return;
    if (agentMode === "native") {
      if (resumable) {
        const latest = activeSession.messages.findLast(message => message.role === "assistant");
        if (latest) void mutateNativeQueue({ action: "unpause" }).then(saved => { if (saved) retryMessage(latest); });
      } else {
        void mutateNativeQueue({ action: "resume" });
      }
      return;
    }
    updateMessageQueue(queue => ({ ...queue, paused: false }));
    if (resumable) {
      const latest = activeSession.messages.findLast(message => message.role === "assistant");
      if (latest) retryMessage(latest);
    } else {
      const next = activeSession.messageQueue?.messages[0];
      if (next) submit(next.text, next.references, [], { queuedMessageID: next.id, preserveDraft: true });
    }
  }

  queueDispatchRef.current = () => {
    if (agentMode === "native" || busy || abortRef.current || draftAttachments.uploading || !codex.connected) return;
    const next = canvasAgentNextQueuedMessage(activeSession, activeRun);
    if (!next) return;
    const result = submit(next.text, next.references, [], { queuedMessageID: next.id, preserveDraft: true, notifyMissingConfiguration: false });
    if (result === "missing-model" || result === "missing-key") {
      updateMessageQueue(queue => ({ ...queue, paused: true, steeringId: undefined }));
      toast.error(result === "missing-key" ? "请先选择文本生成密钥，再继续消息队列" : "请先配置模型，再继续消息队列");
    }
  };
  useEffect(() => { if (pausing && !localBusy && backendRun?.status !== "running") setPausing(false); }, [pausing, localBusy, backendRun?.status]);
  useEffect(() => {
    let disposed = false;
    queueMicrotask(() => { if (!disposed) queueDispatchRef.current(); });
    return () => { disposed = true; };
  }, [activeSession.id, activeSession.messageQueue, activeSession.messages, activeSession.agentState.pendingQuestion, activeRun?.status, activeRun?.assistantId, busy, agentMode, relayPreferencesReady, model, relayTokenName, codex.connected, codex.model, draftAttachments.uploading]);

  function cancelQuestion() {
    if (backendRun?.status === "waiting" && backendRun.sessionId === activeSession.id) {
      void stopCanvasAgentRun(canvasId, backendRun.id).then(({ document }) => onBackendDocument(document)).catch((error) => toast.error(error.message));
      return;
    }
    if (busy || abortRef.current || !activeSession.agentState.pendingQuestion) return;
    const resolved = resolveCanvasAgentQuestion(activeSession.agentState, activeSession.protocolMessages, "", true);
    commit(sessionsRef.current.map((session) => session.id === activeSessionID ? {
      ...session, agentState: resolved.state, protocolMessages: resolved.protocolMessages,
      messages: [...session.messages.map((message) => ({ ...message, trace: updateCanvasAgentQuestionTrace(message.trace, activeSession.agentState.pendingQuestion!.id, { cancelled: true }) })), { id: nanoid(), role: "assistant", text: "已取消本次请求，已完成的内容保留。", status: "success" }], updatedAt: new Date().toISOString(),
    } : session));
  }

  function retryMessage(message: CanvasAssistantMessage, mediaGenerationChoice?: "generate" | "defer", preserveDraft = false) {
    if (activeSession.agentState.pendingQuestion) { toast.info("请先回答当前问题，或取消本次请求"); return false; }
    const index = activeSession.messages.findIndex((item) => item.id === message.id);
    const userMessage = canvasAgentReplyTarget(activeSession.messages, message) || activeSession.messages.slice(0, index).findLast((item) => item.role === "user");
    return userMessage ? submit(userMessage.text, userMessage.references, [], { retryAssistantID: message.id, mediaGenerationChoice, preserveDraft }) === "started" : false;
  }

  function editUserMessage(message: CanvasAssistantMessage) {
    if (message.role !== "user" || message.questionAnswerFor) return;
    if (busy) { toast.info("当前任务仍在运行，请等待停止后再编辑"); return; }
    if (activeSession.agentState.pendingQuestion) { toast.info("请先回答或取消当前问题，再编辑并继续"); return; }
    setEditingUserMessageID(message.id);
  }

  function cancelMessageEdit() {
    if (!busy) setEditingUserMessageID("");
  }

  function chooseMediaGeneration(answer: string) {
    const message = activeSession.messages.findLast((item) => item.role === "assistant");
    if (!message) return false;
    if (answer === "立即生成" || answer === "暂不生成，继续规划") return retryMessage(message, answer === "立即生成" ? "generate" : "defer");
    else {
      const references = activeSession.messages.findLast((item) => item.role === "user")?.references;
      const mediaGenerationChoice = canvasAgentQuestionMediaChoice({ id: "media-generation", purpose: "media_generation", kind: "confirmation", question: "要生成这些节点吗？", reason: "", request: "", options: [] }, answer);
      return submit(answer, references, [], { mediaGenerationChoice }) === "started";
    }
  }

  const manualMediaNodeIDs = needsMediaChoice && !editingUserMessageID ? canvasAgentManualMediaNodeIDs(currentTaskProtocol, nodes) : [];
  const questionGenerationIDs = pendingQuestion && ["workflow_review", "media_generation"].includes(pendingQuestion.purpose || "")
    ? pendingQuestion.nodeIds?.length ? pendingQuestion.nodeIds : pendingQuestion.nodeId ? [pendingQuestion.nodeId] : [] : [];
  const generationReview = codexApproval.generationReview
    ? { id: `codex:${codexApproval.generationReview.questions?.[0]?.id}`, nodeIDs: codexApproval.generationReview.generationNodeIDs! }
    : questionGenerationIDs.length && !(busy && activeSession.messages.some(message => message.questionAnswerFor === pendingQuestion?.id))
      ? { id: pendingQuestion!.id, nodeIDs: questionGenerationIDs }
      : manualMediaNodeIDs.length ? { id: "media-generation", nodeIDs: manualMediaNodeIDs } : undefined;
  const questionKey = pendingQuestion?.kind === "clarification" && !busy && !generationReview && !codexApproval.questionCard
    ? `${activeSession.id}:${pendingQuestion.id}` : undefined;
  const canFoldComposer = questionKey && !hasDraft && !draftNodeIDs.length && !draftAttachments.uploading;
  const composerFolded = canFoldComposer && expandedQuestion !== questionKey;

  submitInitialRequestRef.current = (prompt, references, onUserMessageCommitted) => {
    return submit(prompt, references, [], { notifyMissingConfiguration: false, onUserMessageCommitted });
  };

  useEffect(() => {
    if ((agentMode === "native" && !relayPreferencesReady) || !initialRequest || consumedInitialRequestRef.current === initialRequest) return;
    const result = submitInitialRequestRef.current(initialRequest.prompt, initialRequest.references, () => {
      if (initialRequestRef.current !== initialRequest) return;
      consumedInitialRequestRef.current = initialRequest;
      initialRequestBlockerNoticeRef.current = null;
      onInitialRequestConsumedRef.current?.();
    });
    if (result !== "missing-model" && result !== "missing-key") {
      if (result === "started") initialRequestBlockerNoticeRef.current = null;
      return;
    }
    const previous = initialRequestBlockerNoticeRef.current;
    if (previous?.request === initialRequest && previous.reason === result) return;
    initialRequestBlockerNoticeRef.current = { request: initialRequest, reason: result };
    toast.error(result === "missing-model" ? (agentMode === "codex" ? "请先连接本地 Codex 并选择模型" : "请先配置文本模型") : "请先在个人中心选择文本生成密钥");
  }, [agentMode, busy, codex.connected, codex.model, initialRequest, model, relayPreferencesReady, relayTokenName]);

  const retryReferenceNodes = retryDraft?.node.generation_audio_mimo_voice_clone_node_id ? nodes.filter(node => node.id === retryDraft.node.generation_audio_mimo_voice_clone_node_id) : [];
  return <>
    <Dialog open={Boolean(retryDraft && retryDraft.sessionID === activeSessionID)} onOpenChange={value => { if (!value && !retryPending.current) setRetryDraft(undefined); }}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader><DialogTitle>重新生成</DialogTitle><DialogDescription>{retryDraft && ["image", "panorama"].includes(retryDraft.node.type) ? `本次默认补生成 ${retryDraft.node.generation_count || 1} 张，可在参数中调整数量。原有结果会保留。` : "核对提示词与参数后生成，原有结果会保留。"}</DialogDescription></DialogHeader>
        {retryDraft && <CanvasAgentGenerationReview active={open && view === "chat"} nodeIDs={[retryDraft.node.id]} nodes={[retryDraft.node, ...retryReferenceNodes]} connections={retryReferenceNodes.map(node => ({ id: `retry-reference:${node.id}`, from_node_id: node.id, to_node_id: retryDraft.node.id }))} audioModels={audioModels} mediaModels={mediaModels} generation={getAgentContext(activeSession.agentState).generation} busy={regenerating || busy} onChange={(_, patch) => setRetryDraft(current => current ? { ...current, node: { ...current.node, ...patch } } : current)} onPersist={async () => {}} onAnswer={regenerateResult} />}
      </DialogContent>
    </Dialog>
    {open && displayMode === "floating" ? <button
      type="button"
      data-canvas-agent-backdrop
      style={{ bottom: "var(--canvas-dock-clearance)" }}
      className="pointer-events-auto absolute inset-0 z-30 bg-slate-950/20 md:hidden"
      aria-label="关闭 Agent"
      onClick={onClose}
    /> : null}
    <ModelChangeTimeline draft={modelDraft} changes={sendingChanges?.length ? [...activeSession.modelChanges ?? [], ...sendingChanges] : activeSession.modelChanges} onRecord={change => {
      commit(sessionsRef.current.map(session => {
        if (session.id !== activeSessionID) return session;
        const afterId = canvasAgentTaskGroups(session.messages).at(-1)?.id ?? "";
        return { ...session, modelChanges: [...(session.modelChanges ?? []), { ...change, afterId }] };
      }));
    }}>
    <Card role="complementary"
    ref={panelRef}
    aria-label="Agent 对话面板"
    aria-hidden={!open}
    inert={!open}
    data-canvas-agent-panel
    data-canvas-no-pan
    data-display-mode={displayMode}
    data-state={open ? "open" : "closed"}
    className={cn("absolute z-40 flex min-h-0 flex-col overflow-hidden [container-name:agent] [container-type:size] motion-reduce:!transition-none p-0 gap-0", displayMode === "docked"
    ? "top-0 bottom-[var(--canvas-agent-docked-bottom)] right-0" : "bottom-[var(--canvas-agent-bottom)] right-3 max-w-[calc(100%-1.5rem)] h-[min(880px,calc(100%-var(--canvas-agent-bottom)-1rem))] sm:right-4 sm:max-w-[calc(100%-2rem)] [@media(max-height:540px)]:fixed [@media(max-height:540px)]:h-[min(880px,calc(100dvh-var(--canvas-dock-clearance)-2rem))] [@media(max-height:540px)]:bottom-[calc(var(--canvas-dock-clearance)+1rem)] [@media(max-height:540px)]:z-[45]")}
    style={{
      width: displayMode === "docked" ? "var(--canvas-agent-width)" : `min(${width}px, calc(100% - 12px))`,
      transform: open ? "translateX(0)" : "translateX(calc(100% + 16px))",
      translate: panelDrag.translate,
      opacity: open ? 1 : 0,
      pointerEvents: open ? "auto" : "none",
      transition: panelDrag.dragging || panelResize.resizing ? "none" : "transform 240ms cubic-bezier(0.22, 1, 0.36, 1), opacity 160ms ease",
    }}
  >
    <div role="separator" tabIndex={0} aria-label="调整 Agent 面板宽度" aria-orientation="vertical" aria-valuemin={320} aria-valuemax={760} aria-valuenow={width} className="absolute inset-y-0 left-0 z-50 hidden w-2 cursor-col-resize touch-none md:block" onPointerDown={panelResize.start} onKeyDown={panelResize.keyDown} />
    <header
      data-canvas-agent-drag-handle
      data-tooltip={displayMode === "floating" ? "拖动移动面板，方向键微调" : undefined}
      aria-label={displayMode === "floating" ? "移动 Agent 面板" : undefined}
      tabIndex={displayMode === "floating" ? 0 : undefined}
      onPointerDown={panelDrag.startDrag}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return;
        const direction = ({ ArrowLeft: [-16, 0], ArrowRight: [16, 0], ArrowUp: [0, -16], ArrowDown: [0, 16] } as Record<string, number[]>)[event.key];
        if (!direction || displayMode !== "floating") return;
        event.preventDefault();
        event.stopPropagation();
        panelDrag.moveBy(direction[0], direction[1]);
      }}
      className={cn("flex shrink-0 items-center gap-2 border-b px-3 py-2 @max-[24rem]/agent:gap-1 @max-[24rem]/agent:px-1.5 [@container_agent_(height<20rem)]:py-1", displayMode === "floating" && "touch-none select-none cursor-grab", panelDrag.dragging && "cursor-grabbing")}>
      <div className="flex min-w-0 flex-1 items-center gap-1">
        <CanvasAgentEnginePicker
          mode={agentMode}
          disabled={busy || Boolean(pendingQuestion)}
          connected={codex.connected}
          connecting={codex.connecting}
          error={Boolean(codex.error)}
          onModeChange={changeAgentMode}
          onConfigure={() => setCodexSettingsOpen(true)}
        />
        {view === "history" ? <span className="truncate text-sm font-medium">{panelTitle}</span> : <div className="flex min-w-0 flex-col items-start">
          <CanvasAgentOutline key={activeSession.id} messages={activeSession.messages} title={panelTitle}
            onNavigate={messageID => setHistoryTarget({ sessionID: activeSession.id, messageID })}
            copyDisabled={busy || copyingSession || !activeSession.messages.length} onCopy={() => copyHistory(activeSession.id)} />
          <span role="status" className={cn("flex max-w-full items-center gap-1 px-0.5 text-xs [@container_agent_(height<20rem)]:hidden",
            taskStatus === "error" && !statusNeedsReview ? "text-destructive" : "text-muted-foreground")}>
            {(taskStatus === "running" || pausing || submissionPhase) && <Spinner className="size-3" aria-hidden="true" />}
            <span className="truncate">{statusLabel}</span>
          </span>
        </div>}
      </div>
      <div data-canvas-agent-toolbar className="flex shrink-0 items-center gap-2 @max-[24rem]/agent:gap-1 @max-[24rem]/agent:[&_button]:size-6">
        <div role="group" aria-label="对话操作" className="flex items-center gap-0.5">
          <TooltipHint content="新对话"><Button size="icon-sm" variant="ghost" aria-label="新对话" disabled={busy} onClick={newSession}><NotePencilIcon /></Button></TooltipHint>
          <TooltipHint content={view === "history" ? "返回对话" : "历史记录"}><Button size="icon-sm" variant={view === "history" ? "secondary" : "ghost"} aria-label={view === "history" ? "返回对话" : "历史记录"} aria-pressed={view === "history"} onClick={() => setView((current) => current === "history" ? "chat" : "history")}>{view === "history" ? <ChatCircleDotsIcon /> : <History />}</Button></TooltipHint>
        </div>
        {view === "chat" && <>
          <Separator orientation="vertical" className="data-vertical:h-4 data-vertical:self-center" />
          <div role="group" aria-label="Agent 设置" className="flex items-center gap-0.5">
            <CanvasAgentGoalControl key={`goal-${activeSession.id}`} goal={activeSession.goal} busy={busy} canAutoContinue={agentMode === "native" && !readOnly && !compacting && !activeSession.agentState.pendingQuestion} onSave={saveGoal} onContinue={continueGoal} />
            <CanvasAgentMediaModelPicker models={mediaModels} disabled={busy || Boolean(activeSession.agentState.pendingQuestion)} />
            <CanvasAgentSkillPicker key={activeSessionID} context={{ messages: activeSession.messages, nodes, connections, model, relayTokenName }} compact onItemsChange={setSkills} selectedIds={selectedSkillIDs} onChange={changeSkills} disabled={busy} />
            {agentMode === "codex" ? <CanvasAgentRunSettings config={agentConfig} busy={busy} onChange={(patch) => {
              if (typeof patch.autoGenerateMedia === "boolean") commit(sessionsRef.current.map((session) => session.id === activeSession.id ? { ...session, agentState: { ...session.agentState, mediaGenerationDeferred: undefined } } : session));
              onAgentConfigChange(patch);
            }} /> : null}
          </div>
        </>}
        <Separator orientation="vertical" className="data-vertical:h-4 data-vertical:self-center" />
        <div className="flex items-center gap-0.5">
          <TooltipHint content={displayMode === "docked" ? "切换为悬浮" : "切换为停靠"}><span className="inline-flex shrink-0"><Toggle size="sm" aria-label={displayMode === "docked" ? "切换为悬浮" : "切换为停靠"} pressed={displayMode === "docked"} onMouseDown={(event) => event.preventDefault()} onClick={() => onDisplayModeChange(displayMode === "docked" ? "floating" : "docked")}><PanelRight /></Toggle></span></TooltipHint>
          <TooltipHint content="收起对话"><Button size="icon-sm" variant="ghost" aria-label="收起 Agent" onClick={onClose}><Minus /></Button></TooltipHint>
        </div>
      </div>
    </header>
    {historyConflict ? <ErrorAlert className="shrink-0" data-agent-history-conflict><AlertTitle>同一对话在两处发生修改</AlertTitle><AlertDescription>本页修改尚未保存，另一处记录已保留。将本页版本另存为新对话后，可以分别查看和继续。</AlertDescription><Button type="button" size="sm" variant="outline" className="mt-2" disabled={busy || resolvingHistoryConflict} onClick={onResolveHistoryConflict}>{resolvingHistoryConflict ? "正在保存两份对话" : "保留两份对话"}</Button></ErrorAlert> : syncError ? <ErrorAlert className="shrink-0" data-agent-sync-error><AlertTitle>Agent 进度暂未同步</AlertTitle><AlertDescription className="grid gap-1"><span>{syncError}</span><span>已保留最近记录，正在重新读取原任务进度。</span></AlertDescription></ErrorAlert> : null}
    {agentMode === "codex" ? <CanvasCodexConnect agent={codex} busy={busy} open={open && codexSettingsOpen} onOpenChange={setCodexSettingsOpen} /> : null}
    {view === "history" ? <div className="flex shrink-0 items-center gap-2 border-b bg-muted/30 px-3 py-2">
      <span className="min-w-0 flex-1 text-xs tabular-nums text-muted-foreground">{checkedSessionIDs.length ? `已选 ${checkedSessionIDs.length} 条` : `共 ${historySessions.length} 条对话`}</span>
      <Button size="sm"  variant="ghost" aria-label="删除所选对话" disabled={busy || !checkedSessionIDs.length} onClick={() => setDeleteSessionIDs(checkedSessionIDs)}><Trash2  />删除所选</Button>
      <Button size="sm"  variant="ghost" aria-label="删除全部对话" disabled={busy || !historySessions.length} onClick={() => setDeleteSessionIDs(historySessions.map((item) => item.id))}>清空</Button>
    </div> : null}
    <Conversation key={activeSession.id} showScrollButton={view === "chat"} className="min-w-0 [&:has([data-agent-history-window])_[data-slot=message-scroller-button]]:hidden" contentClassName="gap-4 px-3 py-3" onWheel={(event) => event.stopPropagation()}>
      {view === "history" ? <AssistantHistory projectID={canvasId} onOpenMatch={(match) => void openHistorySession(match.session_id, undefined, match.message_id)} onQuoteMatch={(match) => quoteHistory(match.snippet, match.title)} sessions={historySessions} activeSession={activeSession} checkedIDs={checkedSessionIDs} deleteDisabled={busy} copyDisabled={busy || copyingSession} onReference={agentMode === "native" && !activeSession.agentState.pendingQuestion ? referenceHistory : undefined} onCopy={copyHistory} onToggleChecked={(id, checked) => setCheckedSessionIDs((current) => checked ? [...new Set([...current, id])] : current.filter((item) => item !== id))} onOpen={(id) => void openHistorySession(id)} onDelete={(id) => setDeleteSessionIDs([id])} onRename={(id, nextTitle) => void openHistorySession(id, nextTitle)} /> : activeSession.messages.length ? <CanvasAgentConversation
        sendingMessageID={submissionPhase ? latestAssistantMessage?.id : undefined}
        active={open && view === "chat"}
        onQueryResult={onQueryResult ? queryResult : undefined}
        onSaveResult={onSaveResult}
        retryDisabled={busy || regenerating || Boolean(activeSession.agentState.pendingQuestion)}
        onRetryResult={onRegenerateResult ? (reviewId, item) => {
          if (busy || regenerating || editingUserMessageID || activeSession.agentState.pendingQuestion) return;
          if (canvasAgentResultNeedsVerification(item, nodes)) { toast.info("原任务结果待核实，请先查询原任务"); return; }
          setRetryDraft({ node: canvasAgentRegenerationDraft(item, `image-retry-${nanoid()}`), sessionID: activeSessionID, source: { reviewId, nodeId: item.node.id } });
        } : undefined}
        onAddResultReference={node => {
          if (editingUserMessageID) return;
          draftAttachments.addReference(canvasAgentResultReference(node));
        }}
        onReuseResultPrompt={prompt => {
          if (editingUserMessageID) return;
          setInput(current => current.trim() ? `${current}\n\n${prompt}` : prompt);
        }}
        run={canvasAgentConversationRun(activeRun)}
        resumable={resumable}
        onResume={() => { if (latestAssistantMessage) retryMessage(latestAssistantMessage, undefined, true); }}
        onChooseMedia={() => chooseMediaGeneration("立即生成")}
        onFollowUp={(prompt) => { void submit(prompt, [], [], { notifyMissingConfiguration: true }); }}
        protocolMessages={activeSession.protocolMessages}
        messages={activeSession.messages}
        nodes={nodes}
        onFocusNode={onFocusNode}
        onRetry={(message) => { retryMessage(message, undefined, true); }}
        onEdit={editUserMessage}
        onFeedback={(messageID, version, feedback) => {
          if (busy || abortRef.current || activeSessionID !== activeSessionIDRef.current) throw new Error("请在当前任务结束后保存反馈");
          return onFeedback(activeSessionID, messageID, version, feedback);
        }}
        onQuote={(text) => quoteHistory(text, activeSession.title)}
        onBranch={onBranchHistory ? (message) => void forkHistory(message) : undefined}
        inheritedMessageCount={activeSession.inheritedMessageCount}
        targetMessageID={historyTarget?.sessionID === activeSession.id ? historyTarget.messageID : undefined}
        editingMessageID={editingUserMessageID}
        onCancelEdit={cancelMessageEdit}
        onSaveEdit={(message, text) => { void submit(text, message.references || [], [], { editUserMessageID: message.id }); }}
        editDisabled={busy || Boolean(activeSession.agentState.pendingQuestion)}
        busy={busy}
        pendingQuestion={activeSession.agentState.pendingQuestion?.question}
      /> : <EmptyState media={<AgentIcon className="size-9" />} className="px-2"
        title="想在画布上做什么？"
        description={selectedNodeIDs.length ? `已选中 ${selectedNodeIDs.length} 个节点，可以直接说怎么改。` : "输入你的想法，或选一个任务开始。"}
        action={!input.trim() ? <Suggestions className="grid w-full gap-2 text-left">
          {conversationStarters.map(({ icon: Icon, title, hint, prompt }) =>
            <Suggestion key={title} suggestion={prompt} className="h-auto min-w-0 justify-start gap-3 px-3 py-3 text-left whitespace-normal" onClick={value => {
              setInput(value);
              requestAnimationFrame(() => panelRef.current?.querySelector<HTMLElement>('[contenteditable="true"][role="textbox"]')?.focus());
            }}>
              <Icon className="size-5" />
              <span className="grid min-w-0 flex-1 gap-1">
                <span className="text-sm">{title}</span>
                <span className="text-xs font-normal text-muted-foreground">{hint}</span>
              </span>
              <ArrowUpLeftIcon />
            </Suggestion>)}
        </Suggestions> : undefined} />}
      {view === "chat" && !activeSession.messages.length ? <ModelChangeHistory /> : null}
    </Conversation>
    {view === "chat" ? <div data-agent-input-area className="flex min-h-0 max-h-[70%] shrink-0 flex-col has-[data-agent-answer-input]:max-h-[85%] px-3 pt-2 pb-3 [@container_agent_(height<20rem)]:py-1 @max-[22rem]/agent:px-1.5">
      <ScrollArea data-agent-controls-scroll className="min-h-0 max-h-[min(8rem,18cqh)] shrink" contentClassName="space-y-2">
      {open ? <CanvasAgentTaskBoard key={activeSession.id} projectID={canvasId} sessionID={activeSession.id} documentRevision={documentRevision} tasks={activeSession.textEditTasks} nodes={nodes} onFocusNode={onFocusNode} /> : null}
      {submissionPhase ? <RunStatus status="running" stopping={pausing && canCancelSend} title={submissionPhase === "preparing" ? "正在准备消息" : submissionPhase === "saving" ? "正在保存消息" : "正在提交请求"} description={canCancelSend ? "尚未请求模型，取消后保留输入草稿。" : "消息已保存，等待执行回执。"} /> : null}
      {contextNeedsAttention ? <p role="status" className="px-3 text-xs text-muted-foreground">上下文已接近预算，自动整理已关闭，请在上下文面板中手动整理。</p> : null}
      <CanvasAgentQueuedMessages queue={activeSession.messageQueue} disabled={pausing} onSteer={steerQueuedMessage} onRemove={id => { if (agentMode === "native") { void mutateNativeQueue({ action: "remove", messageId: id }); return; } updateMessageQueue(queue => ({ ...queue, steeringId: queue.steeringId === id ? undefined : queue.steeringId, messages: queue.messages.filter(item => item.id !== id) })); void onPersist().catch(error => toast.error(error.message)); }} />
      </ScrollArea>
      {pendingDelete ? <Confirmation title={`删除“${pendingDelete.title}”？`} description="相关连线和任务记录将按现有逻辑清理" confirmation actions={<><Button variant="outline" size="sm" type="button" onClick={() => settleDeleteConfirmation(false)}>取消</Button><Button variant="destructive" size="sm" type="button" onClick={() => settleDeleteConfirmation(true)}>确认删除</Button></>} /> : null}
      {codexApproval.questionCard ?? (generationReview ? <CanvasAgentGenerationReview
        active={open && view === "chat"}
        key={`${activeSession.id}:${generationReview.id}`}
        nodeIDs={generationReview.nodeIDs}
        nodes={nodes}
        connections={connections}
        audioModels={audioModels}
        mediaModels={mediaModels}
        generation={getAgentContext(activeSession.agentState).generation}
        busy={codexApproval.generationReview ? pausing : busy}
        onChange={onGenerationNodeChange}
        onPersist={onPersist}
        onFocusNode={onFocusNode}
        onAnswer={(generate, reviewedNodes) => {
          const external = codexApproval.generationReview;
          if (external) return codexApproval.answerGeneration(external, { accepted: true, reviewedNodes, answers: { [external.questions![0].id]: generate ? "确认审核并生成（推荐）" : "暂不生成，继续修改" } });
          const question = activeSession.agentState.pendingQuestion;
          if (question) {
            const answer = question.purpose === "workflow_review" ? generate ? "确认审核并生成（推荐）" : "暂不生成，保留提示词" : generate ? "立即生成" : "暂不生成，继续规划";
            return submit(answer, undefined, draftNodeIDs, { mediaGenerationChoice: canvasAgentQuestionMediaChoice(question, answer) }) === "started";
          }
          return chooseMediaGeneration(generate ? "立即生成" : "暂不生成，继续规划");
        }}
      /> : activeSession.agentState.pendingQuestion && !(busy && activeSession.messages.some((message) => message.questionAnswerFor === activeSession.agentState.pendingQuestion?.id)) ? <CanvasAgentQuestionCard key={`${activeSession.id}:${activeSession.agentState.pendingQuestion.id}`} question={activeSession.agentState.pendingQuestion} busy={busy} active={open && view === "chat"} onAnswer={(answer, responses) => submit(answer, undefined, draftNodeIDs, { responses, mediaGenerationChoice: canvasAgentQuestionMediaChoice(activeSession.agentState.pendingQuestion!, answer) }) === "started"} onCancel={cancelQuestion} /> : needsMediaChoice && !editingUserMessageID ? <CanvasAgentQuestionCard key={`${activeSession.id}:media-generation`} question={canvasAgentMediaGenerationQuestion(`${activeSession.id}:media-generation`, Number(mediaWaitingReason.match(/(\d+) 个节点/)?.[1] || 1))} busy={busy} active={open && view === "chat" && !editingUserMessageID} onAnswer={chooseMediaGeneration} /> : null)}
      {canFoldComposer && <Button type="button" variant="ghost" size="sm" className="mt-1 self-center" aria-expanded={!composerFolded} onClick={() => {
        setExpandedQuestion(composerFolded ? questionKey : undefined);
        if (composerFolded) requestAnimationFrame(() => panelRef.current?.querySelector<HTMLElement>('[contenteditable="true"][role="textbox"]')?.focus());
      }}><ChatCircleDotsIcon />{composerFolded ? "补充素材或直接回复" : "收起输入框"}</Button>}
      <PromptInput className={composerFolded ? "hidden" : "shrink-0"} onDragOver={(event) => { if (event.dataTransfer.types.includes("Files")) { event.preventDefault(); event.stopPropagation(); } }} onDrop={(event) => { if (!event.dataTransfer.files.length) return; event.preventDefault(); event.stopPropagation(); void draftAttachments.upload(Array.from(event.dataTransfer.files)); }}>
        <ScrollAreaRoot data-agent-composer-scroll data-slot="scroll-area" className="group/scroll-area relative flex min-h-0 min-w-0 w-full flex-col overflow-hidden max-h-[min(220px,24cqh)]" onWheel={(event) => { event.stopPropagation(); }}><ScrollAreaViewport data-slot="scroll-area-viewport" className="scroll-area-viewport relative min-h-0 min-w-0 w-full flex-1 overflow-auto overscroll-contain"><div className="min-w-0">
        {upstream.length > 0 && <CanvasAgentUpstream references={upstream} onRemove={id => setExcludedUpstream(current => new Set([...current, id]))} />}
        <CanvasAgentPromptChipInput
          skills={skills} selectedSkillIDs={selectedSkillIDs} onSkillsChange={busy ? undefined : changeSkills}
          active={open && view === "chat" && !composerFolded}
          value={input}
          references={resourceReferences}
          pendingReferences={pendingReferences}
          attachments={draftAttachments.attachments}
          key={activeSessionID}
          onRemoveAttachments={ids => {
            const removed = draftAttachments.attachments.filter(item => ids.includes(item.id));
            draftAttachments.remove(ids);
            return () => removed.forEach(draftAttachments.addReference);
          }}
          onChange={setInput}
          onReferenceIDsChange={(ids) => {
            consumedReferenceNodeClickVersionRef.current = referenceNodeClick.version;
            const removedSelectedIDs = composerReferenceNodeIDs.filter((id) => selectedNodeIDsRef.current.includes(id) && !ids.includes(id));
            if (removedSelectedIDs.length) setRemovedReferenceNodeIDs((current) => new Set([...current, ...removedSelectedIDs]));
            if (pendingReferences.length || selectedRoots.some(id => !ids.includes(id))) {
              setSelectedRoots(current => [...new Set([...current, ...pendingReferences.map(item => item.nodeID)])].filter(id => ids.includes(id)));
            }
            setComposerReferenceNodeIDs(ids);
          }}
          onPasteImages={(files) => { void draftAttachments.upload(files); }}
          onSubmit={(prompt, referenceIDs) => void sendDraft(prompt, referenceIDs)}
          className={cn("w-full px-2.5 py-2 text-base md:text-sm [@container_agent_(height<20rem)]:min-h-9", activeSession.agentState.pendingQuestion ? "min-h-9" : "min-h-[min(4rem,16cqh)]")}
          placeholder={activeSession.agentState.pendingQuestion ? "补充其他要求…" : statusNeedsReview ? "先核对画布和任务状态，再继续" : canQueueDuringCompaction ? "正在整理上下文，发送后将加入队列" : busy ? "继续补充，发送后加入队列" : "描述你的想法，@ 引用素材，/ 选择 Skill"}
        />
        </div></ScrollAreaViewport><ScrollBar /><ScrollBar orientation="horizontal" /></ScrollAreaRoot>
        {draftAttachments.uploading ? <LoadingState compact className="mt-1 shrink-0" label="附件上传中…" /> : null}
        <PromptInputFooter data-canvas-agent-composer-toolbar className="flex-nowrap gap-1.5 @max-[24rem]/agent:gap-0 @max-[24rem]/agent:px-1">
          <div className="mr-auto flex shrink-0 items-center gap-1.5 @max-[24rem]/agent:gap-0">
            <CanvasAgentAssetMenu disabled={pausing} uploading={draftAttachments.uploading} onUpload={() => attachmentInputRef.current?.click()} onOpenAssets={() => setAttachmentPickerOpen(true)} />
            {agentMode === "native" ? <CanvasAgentModePicker readOnly={readOnly} autoGenerateMedia={typeof activeSession.agentState.mediaGenerationDeferred === "boolean" ? !activeSession.agentState.mediaGenerationDeferred : agentConfig.autoGenerateMedia === true} disabled={busy || compacting || Boolean(activeSession.agentState.pendingQuestion)} onChange={patch => {
              if (busy || compacting || activeSession.agentState.pendingQuestion) return;
              commit(sessionsRef.current.map(session => session.id === activeSession.id ? { ...session, agentState: { ...session.agentState, mediaGenerationDeferred: undefined } } : session));
              onAgentConfigChange(patch);
            }} /> : null}
          </div>
          {agentMode === "codex" && !codex.connected ? <Button type="button" size="sm" variant="outline" onClick={() => setCodexSettingsOpen(true)}><Plug />{codex.connecting ? "查看连接进度" : "连接 Codex"}</Button> : null}
          <div className="flex shrink-0 items-center">
          <Context pendingLabel={agentMode === "codex" ? "等待 Codex 上报" : undefined} tokens={contextInfo.tokens} error={contextInfo.error} limit={contextInfo.limit} compacting={compacting || contextInfo.compacting} rows={contextInfo.rows}
            actions={agentMode === "native" ? <div className="grid gap-3"><CanvasAgentUsage replies={activeSession.messages} scope="session" inherited={Boolean(activeSession.inheritedMessageCount)} /><CanvasAgentContextBudget key={model} value={contextInfo.limit!} disabled={busy || compacting || !model || Boolean(activeSession.agentState.pendingQuestion)} autoCompact={modelSettings.autoCompact} onAutoCompactChange={autoCompact => onAgentConfigChange({ modelSettings: { ...agentConfig.modelSettings, [model]: { ...agentConfig.modelSettings?.[model], autoCompact } } })} onChange={contextWindowTokens => onAgentConfigChange({ modelSettings: { ...agentConfig.modelSettings, [model]: { ...agentConfig.modelSettings?.[model], contextWindowTokens } } })} /><Button type="button" size="sm" variant="outline" disabled={busy || compacting || !model || !relayTokenName || !activeSession.messages.length || Boolean(activeSession.agentState.pendingQuestion)} onClick={() => void compactContext()}>{compacting ? "正在整理…" : "整理上下文"}</Button></div> : undefined} />
          </div>
          <div data-agent-model-controls className="w-44 min-w-0">
            {agentMode === "native" ? <CanvasAgentReasoningPicker canvasEfforts={canvasEfforts} config={sessionModelConfig} model={model} models={models.map(value => ({ value, label: value }))} disabled={busy || compacting || Boolean(activeSession.agentState.pendingQuestion)} onChange={changeSessionEffort} onModelChange={onModelChange} /> : <CanvasCodexModelPicker agent={codex} disabled={busy || Boolean(activeSession.agentState.pendingQuestion)} />}
          </div>
          <div data-agent-composer-actions className="flex shrink-0 items-center gap-1">
          {busy && !canCancelSend && !queryInProgress && !regenerating && hasDraft ? <TooltipHint content="暂停执行"><Button type="button" size="icon" variant="ghost" aria-label="暂停执行" disabled={pausing} onClick={() => pauseExecution()}><Pause /></Button></TooltipHint> : null}
          <TooltipHint content={composerActionLabel}><PromptInputSubmit key={`${activeSession.id}:${activeRun?.id || runLifecycleRef.current.epoch}:${submissionPhase || composerAction}`} disabled={queryInProgress || regenerating || compacting && composerAction !== "enqueue" || pausing || (composerAction !== "pause" && draftAttachments.uploading) || (composerAction === "send" && !hasDraft)} aria-busy={pausing} aria-label={composerActionLabel} onClick={handleComposerAction}><ComposerActionIcon /></PromptInputSubmit></TooltipHint>
          </div>
        </PromptInputFooter>
      </PromptInput>
    </div> : null}
    <ConfirmDialog open={deleteSessionIDs.length > 0} onOpenChange={(open) => !open && setDeleteSessionIDs([])} title="删除对话记录？" description={`将删除 ${deleteSessionIDs.length} 条对话记录，此操作不可撤销。画布上的节点和成品会保留。`} confirmLabel="删除" destructive busy={busy} onConfirm={() => { if (busy) return; removeSessions(deleteSessionIDs); setDeleteSessionIDs([]); }} />
    <input ref={attachmentInputRef} type="file" multiple accept="image/*,video/mp4,video/quicktime,audio/mpeg,audio/wav,audio/x-wav" aria-label="上传 Agent 附件" className="hidden" onChange={(event) => { const files = Array.from(event.target.files || []); event.target.value = ""; void draftAttachments.upload(files); }} />
    {attachmentPickerOpen && authSession ? <Suspense fallback={<span role="status" className="sr-only">正在加载资产库</span>}><CanvasAgentAssetPicker open session={authSession} onInsert={(payload) => { draftAttachments.add(payload); setAttachmentPickerOpen(false); }} onClose={() => setAttachmentPickerOpen(false)} /></Suspense> : null}
    {codexApproval.dialog}
    </Card>
    </ModelChangeTimeline>
  </>;
}

function AssistantHistory({ projectID, onOpenMatch, onQuoteMatch, sessions, activeSession, checkedIDs, deleteDisabled, copyDisabled, onReference, onCopy, onToggleChecked, onOpen, onDelete, onRename }: { projectID: string; onOpenMatch: (match: CanvasAgentHistoryMatch) => void; onQuoteMatch: (match: CanvasAgentHistoryMatch) => void; sessions: CanvasAgentSessionSummary[]; activeSession: CanvasAssistantSession; checkedIDs: string[]; deleteDisabled: boolean; copyDisabled: boolean; onReference?: (session: CanvasAgentSessionSummary) => void; onCopy: (id: string) => void; onToggleChecked: (id: string, checked: boolean) => void; onOpen: (id: string) => void; onDelete: (id: string) => void; onRename: (id: string, title: string) => void }) {
  const [editingID, setEditingID] = useState("");
  const [search, setSearch] = useState("");
  const [role, setRole] = useState<"all" | CanvasAgentHistoryMatch["role"]>("all");
  const [scope, setScope] = useState<"all" | "current">("all");
  const text = search.trim();
  const sessionID = scope === "current" ? activeSession.id : undefined;
  if (!sessions.length && !text) return <EmptyState icon={History} title="暂无历史对话" compact />;
  return <div className="min-w-0 w-full space-y-3">
    <SearchInput value={search} onValueChange={setSearch} placeholder="搜索历史消息" maxLength={160} />
    {text ? <div className="flex flex-wrap gap-2"><Select value={role} onValueChange={value => { if (value === "all" || value === "user" || value === "assistant") setRole(value); }}>
      <SelectTrigger size="sm" aria-label="历史消息角色"><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem value="all">全部消息</SelectItem>
        <SelectItem value="user">用户消息</SelectItem>
        <SelectItem value="assistant">助手回复</SelectItem>
      </SelectContent>
    </Select>
    <Select value={scope} onValueChange={value => { if (value === "all" || value === "current") setScope(value); }}>
      <SelectTrigger size="sm" aria-label="历史消息搜索范围"><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem value="all">全部对话</SelectItem>
        <SelectItem value="current">当前对话</SelectItem>
      </SelectContent>
    </Select></div> : null}
    {text ? <CanvasHistoryMatches key={JSON.stringify([projectID, text, role, sessionID])} projectID={projectID} query={text} role={role === "all" ? undefined : role} sessionID={sessionID} disabled={deleteDisabled} onOpen={onOpenMatch} onQuote={onQuoteMatch} /> : <div className="grid min-w-0 gap-2">{sessions.map(item => <Item data-agent-history-row={item.id} data-item-surface data-current={item.id === activeSession.id} data-selected={checkedIDs.includes(item.id)} variant="outline" key={item.id} className="min-w-0 flex-nowrap items-start gap-2 p-2.5">
      <Checkbox className="mt-1.5 shrink-0" aria-label={`选择对话 ${item.title}`} checked={checkedIDs.includes(item.id)} onCheckedChange={checked => onToggleChecked(item.id, checked === true)} />
      <div className="grid min-w-0 flex-1 gap-2">
        {editingID === item.id ? <Input aria-label="对话名称" className="w-full" defaultValue={item.title} onKeyDown={event => {
          if (event.nativeEvent.isComposing || event.keyCode === 229) return;
          if (event.key === "Enter") event.currentTarget.blur();
          if (event.key === "Escape") { event.currentTarget.value = item.title; setEditingID(""); }
        }} onBlur={event => { const nextTitle = event.target.value.trim(); if (nextTitle) onRename(item.id, nextTitle); setEditingID(""); }} /> : <Button data-item-action aria-current={item.id === activeSession.id ? "true" : undefined} variant="ghost" type="button" className="grid h-auto min-w-0 w-full justify-items-start gap-1 px-1 py-1 text-left whitespace-normal" disabled={deleteDisabled} onClick={() => onOpen(item.id)}>
          <span className="block w-full min-w-0 truncate font-medium" data-tooltip={item.title}>{item.title}</span>
          <span className="block w-full min-w-0 truncate text-xs font-normal text-muted-foreground">{item.prompt_preview || `${item.message_count} 条消息`}</span>
          {item.response_preview ? <span className="block w-full min-w-0 truncate text-xs font-normal text-muted-foreground">回复：{item.response_preview}</span> : null}
        </Button>}
        <div className="grid min-w-0 gap-1 px-1"><CanvasHistoryStats summary={item} /></div>
        <div className="flex min-w-0 items-center justify-end gap-1 border-t pt-1">
          {onReference && item.id !== activeSession.id ? <TooltipHint content="引用此对话"><Button type="button" size="icon-sm" variant="ghost" aria-label={`引用对话 ${item.title}`} onClick={() => onReference(item)}><Quote /></Button></TooltipHint> : null}
          <TooltipHint content="复制为 Markdown"><Button type="button" size="icon-sm" variant="ghost" aria-label={`复制对话 ${item.title} 为 Markdown`} disabled={copyDisabled || !item.message_count} onClick={() => onCopy(item.id)}><Copy /></Button></TooltipHint>
          <TooltipHint content="重命名"><Button type="button" size="icon-sm" variant="ghost" aria-label={`重命名对话 ${item.title}`} disabled={deleteDisabled} onClick={() => setEditingID(item.id)}><Pencil /></Button></TooltipHint>
          <TooltipHint content="删除"><Button type="button" size="icon-sm" variant="ghost" aria-label={`删除对话 ${item.title}`} disabled={deleteDisabled} onClick={() => onDelete(item.id)}><Trash2 /></Button></TooltipHint>
        </div>
      </div>
    </Item>)}</div>}

  </div>;
}

function CanvasHistoryStats({ summary }: { summary: CanvasAgentSessionSummary }) {
  const label = canvasAgentHistoryStatsLabel(summary);
  const updatedAt = summary.updated_at ? new Date(summary.updated_at) : undefined;
  const updatedLabel = updatedAt && Number.isFinite(updatedAt.getTime()) ? updatedAt.toLocaleString("zh-CN", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }) : undefined;
  return <>
    {updatedLabel ? <time className="block text-xs text-muted-foreground" dateTime={summary.updated_at} data-tooltip={`最后更新：${updatedLabel}`}>更新于 {updatedLabel}</time> : null}
    {label ? <span className="block w-full min-w-0 truncate text-xs text-muted-foreground" data-tooltip={label}>{label}</span> : null}
  </>;
}

function CanvasHistoryMatches({ projectID, query, role, sessionID, disabled, onOpen, onQuote }: { projectID: string; query: string; role?: CanvasAgentHistoryMatch["role"]; sessionID?: string; disabled: boolean; onOpen: (match: CanvasAgentHistoryMatch) => void; onQuote: (match: CanvasAgentHistoryMatch) => void }) {
  const [matches, setMatches] = useState<CanvasAgentHistoryMatch[]>([]);
  const [cursor, setCursor] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const searchRequest = useRef<AbortController | null>(null);
  const load = useStableCallback(async (next?: string) => {
    searchRequest.current?.abort();
    const request = new AbortController();
    searchRequest.current = request;
    setLoading(true);
    setError("");
    try {
      const page = await searchCanvasAgentHistory(projectID, query, { role, sessionID, cursor: next, signal: request.signal });
      if (request.signal.aborted) return;
      setMatches(current => next ? [...current, ...page.matches] : page.matches);
      setCursor(page.next_cursor);
    } catch (error) {
      if (request.signal.aborted) return;
      setError((error as { status?: number }).status === 409 ? "对话已更新，请重新搜索" : error instanceof Error ? error.message : "历史搜索失败");
    } finally {
      if (!request.signal.aborted) setLoading(false);
    }
  });
  useEffect(() => {
    const timer = setTimeout(() => void load(), 250);
    return () => { clearTimeout(timer); searchRequest.current?.abort(); };
  }, [load, projectID, query, role, sessionID]);
  return <div className="space-y-2">
    {matches.map(match => <Item data-item-surface variant="outline" key={`${match.session_id}:${match.message_id}`} className="min-w-0 flex-nowrap items-start gap-1 p-1"><Button data-item-action variant="ghost" type="button" className="h-auto min-w-0 flex-1 flex-col items-start whitespace-normal text-left" disabled={disabled} onClick={() => onOpen(match)}>
      <span className="text-xs text-muted-foreground">{match.title} · {match.role === "user" ? "用户" : "助手"}</span>
      <span className="break-words">{match.snippet}</span>
    </Button><TooltipHint content="引用到输入框"><Button type="button" variant="ghost" size="icon-sm" aria-label={`引用「${match.title}」的搜索片段`} onClick={() => onQuote(match)}><Quote /></Button></TooltipHint></Item>)}
    {loading ? <LoadingState label="正在搜索历史消息" compact /> : error ? <EmptyState role="alert" title={error} compact action={<Button type="button" size="sm" variant="outline" onClick={() => void load()}>重新搜索</Button>} /> : !matches.length ? <EmptyState title="未找到匹配的消息" compact /> : cursor ? <Button type="button" size="sm" variant="outline" onClick={() => void load(cursor)}>更多结果</Button> : null}
  </div>;
}

async function referencesForNodeIDs(nodes: CanvasNode[], nodeIDs: readonly string[], referenceByID: ReadonlyMap<string, CanvasResourceReference>, signal?: AbortSignal): Promise<CanvasAssistantReference[]> {
  const nodeByID = new Map(nodes.map((node) => [node.id, node]));
  return Promise.all(nodeIDs.flatMap((nodeID) => {
    const node = nodeByID.get(nodeID);
    const reference = referenceByID.get(nodeID);
    return node && reference ? [canvasAgentReferenceFromNode(node, reference.label, signal)] : [];
  }));
}

async function hydrateSavedReferences(nodes: CanvasNode[], references: readonly CanvasAssistantReference[], referenceByID: ReadonlyMap<string, CanvasResourceReference>, signal?: AbortSignal) {
  const nodeByID = new Map(nodes.map((node) => [node.id, node]));
  return Promise.all(references.map(async (reference) => {
    if (reference.source === "attachment" && signal) return hydrateCanvasAgentAttachment(reference, signal);
    const node = nodeByID.get(reference.id);
    return node && referenceByID.has(reference.id) ? canvasAgentReferenceFromNode(node, referenceByID.get(reference.id)?.label || reference.label, signal) : reference;
  }));
}

async function canvasAgentReferenceFromNode(node: CanvasNode, label?: string, signal?: AbortSignal): Promise<CanvasAssistantReference> {
  const reference: CanvasAssistantReference = { id: node.id, type: node.type, title: node.title || node.type, label: label || node.title || node.id, url: node.url, thumbnailUrl: node.thumbnail_url, storageKey: node.storage_key, mimeType: node.mime_type };
  if (node.type === "document") reference.text = node.document_source;
  if (signal && (node.type === "image" || node.type === "panorama") && node.url) {
    reference.dataUrl = await canvasAgentImageURL(reference, signal);
  }
  return reference;
}
