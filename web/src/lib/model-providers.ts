export const modelProviders = {
  openai: { name: "OpenAI", icon: "openai", monochrome: true },
  anthropic: { name: "Anthropic", icon: "claude-color" },
  google: { name: "Google Gemini", icon: "gemini-color" },
  xai: { name: "xAI", icon: "xai", monochrome: true },
  deepseek: { name: "DeepSeek", icon: "deepseek-color" },
  alibaba: { name: "通义 / Qwen", icon: "qwen-color" },
  bytedance: { name: "字节跳动", icon: "bytedance-color" },
  minimax: { name: "MiniMax", icon: "minimax-color" },
  kling: { name: "可灵 / Kling", icon: "kling-color" },
  moonshot: { name: "月之暗面 / Kimi", icon: "moonshot", monochrome: true },
  zhipu: { name: "智谱 / GLM", icon: "zhipu-color" },
  tencent: { name: "腾讯混元", icon: "hunyuan-color" },
  runway: { name: "Runway", icon: "runway", monochrome: true },
  luma: { name: "Luma", icon: "luma-color" },
  stability: { name: "Stability AI", icon: "stability-color" },
  flux: { name: "Black Forest Labs", icon: "flux", monochrome: true },
  agnes: { name: "Agnes AI", icon: "agnesai", monochrome: true },
};

export type ModelProvider = keyof typeof modelProviders;

export function modelGroupProvider(name: string, icon?: ModelProvider | "none"): ModelProvider | undefined {
  if (icon === "none") return;
  if (icon) return icon;
  return modelProvider(name);
}

export function modelProvider(model: string): ModelProvider | undefined {
  const name = model.toLowerCase();
  if (/(^|[\s/:_-])(gpt|chatgpt|openai|sora|dall-e|o[134])([\s_.:-]|$)/.test(name)) return "openai";
  if (/claude|anthropic/.test(name)) return "anthropic";
  if (/gemini|imagen|veo|google/.test(name)) return "google";
  if (/grok|xai/.test(name)) return "xai";
  if (/deepseek/.test(name)) return "deepseek";
  if (/qwen|wan[\d\s_.-]|wan$|tongyi|通义|万相/.test(name)) return "alibaba";
  if (/seedance|seedream|doubao|jimeng|即梦|^ch\d+-sd-/.test(name)) return "bytedance";
  if (/minimax|hailuo|海螺/.test(name)) return "minimax";
  if (/kling|可灵/.test(name)) return "kling";
  if (/kimi|moonshot/.test(name)) return "moonshot";
  if (/glm|cogview|cogvideo|zhipu/.test(name)) return "zhipu";
  if (/hunyuan|混元/.test(name)) return "tencent";
  if (/runway/.test(name)) return "runway";
  if (/luma|ray-[\d]/.test(name)) return "luma";
  if (/stable-diffusion|stability|^sd[\d.-]|sdxl/.test(name)) return "stability";
  if (/flux/.test(name)) return "flux";
  if (/agnes/.test(name)) return "agnes";
}

export function callMethodProvider(protocol: string, name: string): ModelProvider | undefined {
  if (["chat", "responses", "openai-image", "speech"].includes(protocol)) return "openai";
  if (protocol === "messages") return "anthropic";
  if (["gemini", "google-gemini-image"].includes(protocol)) return "google";
  if (protocol === "xai-image") return "xai";
  return modelProvider(name) || modelProvider(protocol);
}
