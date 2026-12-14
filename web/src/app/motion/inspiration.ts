import type { MotionLayer, MotionPlan, MotionScene } from "@/lib/motion";

function silhouette(color: string, path: number[][], from: number[], to = from, endColor?: string): MotionLayer {
  return { color, path, from, to, endColor, easing: "linear" };
}

const sea: MotionLayer[] = [
  { ellipse: [50, 50], color: "#fffbd4", endColor: "#ffe59d", from: [65, 29, 37, 0], to: [65, 43, 37, 0] },
  silhouette("#e99888", [[-125, 14], [-65, -30, -57, 12, -24, -5], [6, -23, 13, 10, 49, -1], [83, -14, 115, 14, 125, 0], [125, 40], [-125, 40]], [52, 51, 100, 0], [48, 51, 100, 0], "#ffe5a1"),
  silhouette("#966188", [[-125,-32], [-69,-26,-62,4,-29,-3], [6,-10,19,15,57,1], [83,-9,102,2,125,-9], [125,45], [-125,45]], [56,51,100,0], [48,51,100,0], "#ffc596"),
  silhouette("#514073", [[-125,-28], [-70,-34,-69,-3,-38,-3], [-16,-4,-3,18,33,7], [69,-3,84,-33,125,-12], [125,45], [-125,45]], [58,55,100,0], [44,55,100,0], "#e79996"),
  silhouette("#ffcb96", [[-180,-50],[180,-50],[180,55],[-180,55]], [50,93,60,0], [50,93,60,0], "#7866a1"),
  ...Array.from({ length: 8 }, (_, i): MotionLayer => ({
    ellipse: [50, 2], color: "#ffefd0", opacity: [0.95, 0.6], easing: "linear",
    from: [64 + 1.6 * Math.sin(i), 64 + i * 2, 25 - i * 2, 0],
    to: [65 - 1.8 * Math.sin(i), 64 + i * 2, 13 + (i % 3) * 4, 0],
  })),
  silhouette("#3e305b", [[-120,-12],[-87,-13,-63,-12,-43,6],[-32,9,-29,11,-26,11],[-120,11]], [60,59,100,0], [39,59,100,0]),
  silhouette("#30294c", [[-51,21],[49,21],[35,32],[-32,32]], [37,69,24,0], [54,69,24,0]),
  silhouette("#fff8db", [[-9,-64],[-9,17],[39,17],[19,-2,0,-27,-9,-64]], [37,69,24,0], [54,69,24,0]),
  silhouette("#ed5749", [[-14,-52],[-14,17],[-45,17]], [37,69,24,0], [54,69,24,0]),
  silhouette("#30294c", [[-10,-70],[-10,22],[-13,22],[-13,-70]], [37,69,24,0], [54,69,24,0]),
  silhouette("#fff6d7", [[-80,33],[37,33],[-37,37]], [37,69,24,0], [54,69,24,0]),
  ...[0, 1, 2].map(i => silhouette("#382f53", [[-50,-14],[-20,-18,-4,-4,0,4],[18,-12,24,-19,50,-14],[23,-10,9,5,0,21],[-11,3,-30,-8,-50,-14]],
    [17 + 6*i,26 - i*4,6-i,8], [51 + i*5,14 + 3*i,5-i,-10])),
  silhouette("#29223f", [[-120,-20],[-52,-3,-45,18,-9,16],[18,14,21,20,30,23],[150,31],[150,45],[-120,45]], [55,77,100,0], [22,77,100,0]),
  silhouette("#211933", [[-40,30],[8,15,35,-2,52,-3],[93,-6,92,-12,130,-32],[130,36],[-40,36]], [67,84,100,0], [36,84,100,0]),
];

const scent: MotionLayer[] = [
  { color: "#f0c59e", ellipse: [50, 50], from: [73, 65, 74, 0], to: [73, 51, 74, 0], endColor: "#fff6dc" },
  { color: "#5c422d", opacity: [0.25, 0.1], ellipse: [50, 5], from: [69, 87, 61, 0], to: [69, 87, 58, 0] },
  ...[0, 1, 2, 3, 4].map(i => silhouette("#446847", [[0,0],[2,-45,13,-73,36,-75],[41,-38,22,-14,0,0]], [75,83,55,-25 + 8*i], [75,83,61,-48 + 20*i], "#153f31")),
  silhouette("#422116", [[-17,-45],[17,-45],[17,-31],[17,-25,36,-26,36,-11],[36,43],[36,50,32,50,29,50],[-29,50],[-36,50,-36,49,-36,43],[-36,-11],[-36,-26,-17,-25,-17,-31]], [65,58,56,0], [65,56,60,0], "#be611c"),
  silhouette("#251b15", [[-21,-66],[21,-66],[21,-43],[-21,-43]], [65,58,56,0], [65,56,60,0]),
  silhouette("#fff2d7", [[-35,-8],[35,-8],[35,35],[-35,35]], [65,58,56,0], [65,56,60,0]),
  { text: "N° 01", color: "#302a1c", font: "serif", from: [65,65,10,0], to: [65,64,11,0] },
  { text: "Folia", color: "#283e24", font: "serif", from: [22,50,28,0], to: [25,50,28,0], easing: "out" },
  { text: "E A U   D E   P A R F U M", color: "#505538", from: [24,72,4,0], to: [24,68,4,0], opacity: [0,1], timing: [0.1,0.45] },
];

const festival: MotionLayer[] = [
  ...[-1, 0, 1].map((row): MotionLayer => ({
    text: "PLAY", bold: true, stroke: row === 0 ? 0 : 1.2, color: "#153ee4",
    from: [50 - 25 * row, 50 + 34 * row, 47, -9], to: [50 + 25 * row, 50 + 34 * row, 47, -9], easing: "linear",
  })),
  { ellipse: [50,50], color: "#ff6549", from: [95,5,0,-35], to: [79,69,46,14], timing: [0.05,0.5], easing: "out" },
  { text: "周末见", bold: true, color: "#161514", from: [95,5,0,-35], to: [79,69,12,14], timing: [0.05,0.5], easing: "out" },
];

const examples: [string, string, string[], MotionLayer[]][] = [
  ["山水插画", "做一条 15 秒的旅行短片。夕阳下，一艘红白小帆船驶过层层紫色山峦，飞鸟掠过水面，近处山影快速后移，远处晚霞渐暗。", ["#ff897d", "#ffe89e"], sea],
  ["香氛广告", "为 Folia 做一条植物香水广告。奶油色背景，琥珀色玻璃瓶和浅色标签，绿叶在瓶后舒展，品牌名用细衬线字缓缓浮现。", ["#f6ead3", "#fffced"], scent],
  ["活力海报", "给周末音乐市集做张会动的海报，荧光黄搭配钴蓝，实心和空心的 PLAY 上下错位滑动，最后盖上「周末见」的红色圆贴。", ["#e6ff62"], festival],
  ["唱片封面", "为一张叫 ECHO 的电子专辑做动态封面。深蓝底、粉色唱片和细密的黑色音轨，唱片斜向滑入，白色等宽字跟着低音切入。", ["#292056","#100a21"], [
    { color: "#ffa8b9", endColor: "#fc568b", ellipse: [50,50], from: [105,55,115,0], to: [71,55,115,0], easing: "out" },
    ...Array.from({ length: 12 }, (_, i): MotionLayer => ({
      color: "#24133b", stroke: 0.5, ellipse: [20+i*2.5,20+i*2.5], from: [105,55,115,0], to: [71,55,115,0], easing: "out",
    })),
    { color: "#19102c", ellipse: [50,50], from: [105,55,36,0], to: [71,55,36,0], easing: "out" },
    { color: "#ff9db2", ellipse: [50,50], from: [105,55,5,0], to: [71,55,5,0], easing: "out" },
    { color: "#fff9ea", text: "ECHO", font: "monospace", bold: true, from: [10,50,34,0], to: [33,50,34,0], easing: "out" },
  ]],
];

export const previews = examples.map(([name, prompt, background, layers]) => {
  const scene: MotionScene = { shape: "vector", title: "", caption: "", note: 0, color: background[0], background, layers };
  const plan: MotionPlan = {
    size: "16:9", resolution: "720p", audio: false, seconds: 4,
    options: { style: "paper", count: 1, scenes: [scene], transition: "fade", fps: 24, font: "sans-serif", music: "keys", volume: 0, bpm: 120 },
  };
  return { name, prompt, plan };
});

previews.unshift({
  name: "动效作品集",
  prompt: "做一个15秒的动效视频，展示你作为动效设计师的最高水平，就当放进简历的作品集，全力以赴",
  plan: {
    size: "16:9", resolution: "1080p", audio: false, seconds: 3,
    options: {
      style: "studio", count: 1, transition: "cut", fps: 24, font: "sans-serif", music: "foley", volume: 0, bpm: 120,
      scenes: [{ shape: "silk", title: "", caption: "", note: 0, color: "#8061fb", ink: "#b5fcff",
        background: ["#111026", "#050514"], camera: [27, 8, 0.94], weave: [5, 3, 93] }],
    },
  },
}, {
  name: "三维动效",
  prompt: "做一条 15 秒的三维作品集。让同一批 2304 个方块从空中漂浮，卷成三股螺旋通道，再排成波浪墙，最后汇成 FIELD。暖纸色背景，墨黑配少量朱红，先给我看计划。",
  plan: {
    size: "16:9", resolution: "1080p", audio: false, seconds: 4,
    options: {
      style: "paper", count: 1, transition: "cut", fps: 30, font: "sans-serif", music: "pulse", volume: 0, bpm: 150,
      scenes: [{ shape: "voxelTunnel", title: "", caption: "", note: 0, color: "#f44318", ink: "#191914",
        background: ["#f5f2e9", "#e9e2d3"], camera: [0, 0, 0.86] }],
    },
  },
});
