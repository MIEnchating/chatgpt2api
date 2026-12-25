import { parse, serialize, serializeOuter, type DefaultTreeAdapterTypes } from "parse5";
import policy from "../../../../internal/service/canvas_content_policy.json";
import type { CanvasNode } from "@/services/api/canvas";
import type { CanvasConfigInput } from "./canvas-config-inputs";

export const contentFormats = { markdown: "Markdown", html: "HTML", svg: "SVG" } as const;
type Format = keyof typeof contentFormats;
const unsafeStyle = new RegExp(policy.unsafeStyle, "i");
const localPaint = new RegExp(policy.localPaint, "gi");
const maxBytes = 256 * 1024;
const encoder = new TextEncoder();
const blocked = "仅支持静态排版和图形，请移除脚本、交互元素或外部资源";
const previewHead = `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><style>:root{color-scheme:light dark}body{font:14px/1.6 system-ui;margin:16px;overflow-wrap:anywhere}svg{max-width:100%}</style>`;

export function contentInputText(inputs: readonly CanvasConfigInput[] = []) {
  const parts: string[] = [];
  let length = 0;
  for (const input of inputs) {
    if (input.type !== "text" || !input.text) continue;
    length += input.text.length;
    if (length > maxBytes) return null;
    parts.push(input.text);
  }
  return parts.join("\n\n");
}

function invalidStyle(value: string) {
  return unsafeStyle.test(value.replace(localPaint, ""));
}

type ContentPreview = { error: string } | { markup: string };

export function prepareContent(format: Format | undefined, source: string = "", input: string | null = ""): ContentPreview {
  if (!format || !Object.hasOwn(contentFormats, format) || typeof source !== "string") return { error: "内容格式无效" };
  if (source.length > maxBytes || encoder.encode(source).length > maxBytes) return { error: "源码不能超过 256 KiB" };
  const inputBytes = input === null ? maxBytes + 1 : encoder.encode(input).length;
  let remaining = maxBytes;
  const insert = (text: string) => text.replaceAll("{{input}}", () => {
    remaining -= inputBytes;
    return remaining >= 0 ? input || "" : "";
  });
  const tooLong = { error: "引用内容过长，请减少上游文字" };
  if (format === "markdown") {
    const markup = insert(source);
    return remaining < 0 ? tooLong : { markup };
  }

  // Parse offline. Only text nodes receive input, never CSS, attributes or markup.
  const tree = parse(source);
  let svg: DefaultTreeAdapterTypes.Element | undefined;
  const stack: Array<[DefaultTreeAdapterTypes.Node, number]> = [[tree, 0]];
  while (stack.length) {
    const [node, depth] = stack.pop()!;
    if (depth > 256) return { error: "内容嵌套过深" };
    if ("tagName" in node) {
      if (!policy.tags.includes(node.tagName.toLowerCase())) return { error: blocked };
      if (node.tagName === "svg" && !svg) svg = node;
      for (const attr of node.attrs) {
        if (attr.name === "xmlns" && attr.value === "http://www.w3.org/2000/svg") continue;
        if (!policy.attributes.includes(attr.name.toLowerCase()) || invalidStyle(attr.value)) return { error: blocked };
      }
    }
    if ("value" in node) {
      const parent = node.parentNode;
      if (parent && "tagName" in parent && parent.tagName === "style") {
        if (invalidStyle(node.value)) return { error: blocked };
      } else {
        node.value = insert(node.value);
        if (remaining < 0) return tooLong;
      }
    }
    if ("childNodes" in node) {
      for (let i = node.childNodes.length - 1; i >= 0; i--) stack.push([node.childNodes[i], depth + 1]);
    }
  }
  if (format === "html") return { markup: previewHead + serialize(tree) };
  if (!svg) return { markup: "" };
  if (!svg.attrs.some((attr) => attr.name === "xmlns")) svg.attrs.push({ name: "xmlns", value: "http://www.w3.org/2000/svg" });
  return { markup: serializeOuter(svg) };
}

export function validContentFields(node: Partial<CanvasNode>) {
  if (node.type !== "document") return node.document_format === undefined && node.document_source === undefined;
  return !("error" in prepareContent(node.document_format, node.document_source));
}
