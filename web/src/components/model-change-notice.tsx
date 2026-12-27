import { validModelChanges, type ModelChangeDraft, type ModelChange } from "@/lib/model-changes";
import { useStableCallback } from "@/lib/use-stable-callback";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { BrainIcon } from "@phosphor-icons/react/dist/csr/Brain";
import { CubeIcon } from "@phosphor-icons/react/dist/csr/Cube";
import { ModelChangeContext, ModelDraftContext, type ModelNotice } from "@/components/model-change-context";
import { Marker, MarkerContent, MarkerIcon } from "@/components/ui/marker";

export function ModelChangeMarker({ kind, children }: { kind: "model" | "effort"; children: string }) {
  const Icon = kind === "effort" ? BrainIcon : CubeIcon;
  return <Marker variant="separator" role="status" data-model-change={kind}>
    <MarkerContent className="inline-flex max-w-[calc(100%-3rem)] items-center gap-2">
      <MarkerIcon><Icon /></MarkerIcon>
      <span className="min-w-0 [overflow-wrap:anywhere]">{children}</span>
    </MarkerContent>
  </Marker>;
}

const ChangesByTurn = createContext<ReadonlyMap<string, ModelChange[]>>(new Map());

export function ModelChangeTimeline({ changes, draft, onRecord, children }: {
  draft: ModelChangeDraft;
  changes?: ModelChange[];
  onRecord: (change: Omit<ModelChange, "afterId">) => void;
  children: ReactNode;
}) {
  const record = useStableCallback(({ props }: ModelNotice) => {
    onRecord({ kind: props.kind, text: props.children });
  });
  const byTurn = useMemo(() => {
    const grouped = new Map<string, ModelChange[]>();
    for (const change of validModelChanges(changes)) {
      const group = grouped.get(change.afterId);
      if (group) group.push(change);
      else grouped.set(change.afterId, [change]);
    }
    return grouped;
  }, [changes]);
  return <ModelChangeContext value={record}>
    <ModelDraftContext value={draft}><ChangesByTurn value={byTurn}>{children}</ChangesByTurn></ModelDraftContext>
  </ModelChangeContext>;
}

export function ModelChangeHistory({ afterId = "" }: { afterId?: string }) {
  const changes = useContext(ChangesByTurn).get(afterId);
  return changes?.map(({ kind, text }, index) => <ModelChangeMarker key={index} kind={kind}>{text}</ModelChangeMarker>);
}

const CurrentChange = createContext<{
  notice: ModelNotice | null;
  headingOpen: boolean;
  setHeadingOpen?: (open: boolean) => void;
}>({ notice: null, headingOpen: false });

export function ModelChangeProvider({ children, draft, submitted }: { children: ReactNode; draft: ModelChangeDraft; submitted?: ModelChange }) {
  const [change, setChange] = useState<ModelNotice | null>(null);
  const [headingOpen, setHeadingOpen] = useState(false);
  useEffect(() => {
    if (submitted) setChange(<ModelChangeMarker kind="model">{submitted.text}</ModelChangeMarker>);
  }, [submitted]);
  useEffect(() => {
    if (!change) return;
    const timer = window.setTimeout(() => setChange(null), 4500);
    return () => window.clearTimeout(timer);
  }, [change]);
  return <ModelChangeContext value={setChange}>
    <ModelDraftContext value={draft}><CurrentChange value={{ notice: change, headingOpen, setHeadingOpen }}>{children}</CurrentChange></ModelDraftContext>
  </ModelChangeContext>;
}

export function ModelChangeNotice() {
  const { notice, headingOpen } = useContext(CurrentChange);
  if (headingOpen && notice?.props.kind === "effort") return null;
  return notice && <div className="min-w-0 shrink-0 pb-2">{notice}</div>;
}

// Keep the feedback visible while the open picker covers the composer.
export function EffortHeading() {
  const { notice, setHeadingOpen } = useContext(CurrentChange);
  useEffect(() => {
    setHeadingOpen?.(true);
    return () => setHeadingOpen?.(false);
  }, [setHeadingOpen]);
  if (notice?.props.kind === "effort") return notice;
  return <span className="flex min-h-5 items-center gap-1.5 text-xs font-medium"><BrainIcon aria-hidden="true" className="size-4" /><span>思考强度</span></span>;
}
