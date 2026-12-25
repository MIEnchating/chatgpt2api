export type ContentEditableMentionKeyAction =
  | { type: "move"; offset: -1 | 1 }
  | { type: "select" }
  | { type: "close" };

type ReferenceSerializer = (element: HTMLElement) => string | null | undefined;

const TEXT_NODE_TYPE = 3;

export function getContentEditableMentionKeyAction(
  key: string,
  candidateCount: number,
): ContentEditableMentionKeyAction | null {
  if (candidateCount <= 0) return null;
  if (key === "ArrowDown") return { type: "move", offset: 1 };
  if (key === "ArrowUp") return { type: "move", offset: -1 };
  if (key === "Enter") return { type: "select" };
  if (key === "Escape") return { type: "close" };
  return null;
}

export function moveContentEditableMentionIndex(activeIndex: number, candidateCount: number, offset: -1 | 1) {
  if (candidateCount <= 0) return activeIndex;
  return (activeIndex + offset + candidateCount) % candidateCount;
}

export function insertPlainTextAtContentEditableSelection(text: string) {
  const selection = window.getSelection();
  const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
  if (!range) return false;
  range.deleteContents();
  const textNode = document.createTextNode(text);
  range.insertNode(textNode);
  range.setStartAfter(textNode);
  range.collapse(true);
  selection?.removeAllRanges();
  selection?.addRange(range);
  return true;
}

// Let the browser perform the deletion so that undo restores the chip and caret.
export function selectAdjacentReference(event: Pick<KeyboardEvent, "key" | "altKey" | "ctrlKey" | "metaKey">, editor: HTMLElement) {
  const { key } = event;
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  const selection = window.getSelection();
  if (!selection?.rangeCount || !selection.isCollapsed || !editor.contains(selection.anchorNode)) return;
  const { startContainer, startOffset } = selection.getRangeAt(0);
  const back = key === "Backspace";
  let target: Node | null = startContainer instanceof Text ? startContainer : startContainer.childNodes[startOffset - Number(back)];
  while (target instanceof Text) {
    const offset = target === startContainer ? startOffset : back ? target.length : 0;
    const between = back ? target.data.slice(0, offset) : target.data.slice(offset);
    if (/[^\uFEFF]/.test(between)) return;
    target = back ? target.previousSibling : target.nextSibling;
  }
  if (target instanceof HTMLElement && target.contentEditable === "false" &&
    (target.dataset.attachmentId || target.dataset.refLabel || target.dataset.referenceNodeId)) selectReference(target);
}

export function selectReference(chip: HTMLElement) {
  const range = document.createRange();
  range.selectNode(chip);
  const before = chip.previousSibling;
  const after = chip.nextSibling;
  if (before instanceof Text && before.data.endsWith("\uFEFF")) range.setStart(before, before.length - 1);
  if (after instanceof Text && after.data.startsWith("\uFEFF")) range.setEnd(after, 1);
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}

export function serializeContentEditable(editor: HTMLElement, serializeReference: ReferenceSerializer) {
  return serializeContentEditableNodes(editor.childNodes, serializeReference).replace(/\uFEFF/g, "");
}

export function copyContentEditableSelection(editor: HTMLElement, clipboard: DataTransfer, serialize: (selection: HTMLElement) => string) {
  const selection = window.getSelection();
  if (!selection?.rangeCount || selection.isCollapsed) return false;
  const range = selection.getRangeAt(0);
  if (!editor.contains(range.startContainer) || !editor.contains(range.endContainer)) return false;
  const fragment = document.createElement("div");
  fragment.append(range.cloneContents());
  clipboard.setData("text/plain", serialize(fragment));
  return true;
}

export function canvasSkillQuery(text: string) {
  return /(?:^|\s)\/([^\s/@]*)$/.exec(text)?.[1];
}

export function removeActiveContentEditableMention(trigger: "@" | "/" = "@") {
  const selection = window.getSelection();
  if (!selection?.rangeCount) return;
  const range = selection.getRangeAt(0);
  const text = contentEditableTextBeforeCaret();
  const query = trigger === "/" ? canvasSkillQuery(text) : /@([^\s@]*)$/.exec(text)?.[1];
  if (query === undefined) return;
  let node: Node | null = range.startContainer;
  let offset = range.startOffset;
  let length = query.length + 1;
  if (node.nodeType !== TEXT_NODE_TYPE) {
    node = node.childNodes[offset - 1];
    offset = node?.textContent?.length || 0;
  }
  while (node?.nodeType === TEXT_NODE_TYPE && offset < length) {
    length -= offset;
    node = node.previousSibling;
    offset = node?.textContent?.length || 0;
  }
  if (node?.nodeType !== TEXT_NODE_TYPE) return;
  range.setStart(node, offset - length);
  range.deleteContents();
  return true;
}

export function contentEditableTextBeforeCaret() {
  const selection = window.getSelection();
  if (!selection?.rangeCount) return "";
  const range = selection.getRangeAt(0).cloneRange();
  const element = range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement;
  const editor = element?.closest("[contenteditable='true']");
  if (!editor) return "";
  range.setStart(editor, 0);
  return range.toString();
}

export function placeContentEditableCaretAtEnd(element: HTMLElement) {
  const range = document.createRange();
  range.selectNodeContents(element);
  range.collapse(false);
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}

function serializeContentEditableNodes(nodes: NodeListOf<ChildNode>, serializeReference: ReferenceSerializer): string {
  let result = "";
  let pendingBreaks = 0;
  let previousBlock = false;
  let previousEmptyBlock = false;
  let hasPrevious = false;
  for (const node of Array.from(nodes)) {
    const element = node instanceof HTMLElement ? node : null;
    if (element?.tagName === "BR") { pendingBreaks += 1; continue; }
    const block = element?.tagName === "DIV" || element?.tagName === "P";
    const content = node.nodeType === TEXT_NODE_TYPE ? node.textContent || "" : element ? serializeReference(element) || serializeContentEditableNodes(element.childNodes, serializeReference) : "";
    if (!block && !content) continue;
    if (block || previousBlock) {
      if (hasPrevious && (previousEmptyBlock || !result.endsWith("\n"))) result += "\n";
    } else result += "\n".repeat(pendingBreaks);
    pendingBreaks = 0;
    result += content;
    previousBlock = block;
    previousEmptyBlock = block && !content;
    hasPrevious = true;
  }
  // The last BR is a browser caret placeholder; earlier BRs are intentional lines.
  return result + "\n".repeat(Math.max(0, pendingBreaks - 1));
}

export function appendContentEditableInline(editor: HTMLElement, ...nodes: Node[]) {
  let line = editor;
  while (line.lastChild instanceof HTMLElement && (line.lastChild.tagName === "DIV" || line.lastChild.tagName === "P")) line = line.lastChild;
  if (line.lastChild instanceof HTMLBRElement) line.lastChild.remove();
  line.append(...nodes);
}
