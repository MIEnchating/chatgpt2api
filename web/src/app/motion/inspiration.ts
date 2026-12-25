import type { MotionLayer, MotionPlan, MotionRenderer, MotionScene } from "@/lib/motion";

// Poses use percentages of the frame. Paths use local coordinates relative to the shorter side.
function path(color: string, points: number[][], from: number[], to = from): MotionLayer {
  return { color, path: points, from, to };
}

function disc(color: string, from: number[], to = from): MotionLayer {
  return { color, ellipse: [50, 50], from, to };
}

function lettering(text: string, color: string, from: number[], to = from): MotionLayer {
  return { text, bold: true, color, from, to };
}

const glint = [[0,-50], [5,-9,9,-5,42,0], [9,5,5,9,0,50], [-5,9,-9,5,-42,0], [-9,-5,-5,-9,0,-50]];
const cream = "#fff9df";

function orangeSlice(from: number[], to: number[]): MotionLayer[] {
  const spokes = Array.from({ length: 9 }, (_, i) => {
    const angle = i * 2 * Math.PI / 9;
    return [[0, 0], [40 * Math.cos(angle), 40 * Math.sin(angle)]];
  }).flat();
  return [
    disc("#ff7510", from, to),
    { ...disc(cream, from, to), ellipse: [46,46] },
    { ...disc("#ffb20e", from, to), ellipse: [41,41], endColor: "#ff6c09" },
    { ...path(cream, spokes, from, to), stroke: 3 },
  ];
}

function canPose(size: number) {
  return { from: [50,118,size,13], keys: [[0.32,50,46,size,13], [0.6,50,51,size,13]], to: [50,48,size,13] };
}

const can = canPose(88);
const drink: MotionLayer[] = [
  ...orangeSlice([114,70,44,-20], [69,8,56,96]),
  ...orangeSlice([32,120,72,0], [0,42,83,-72]),
  { ...can, color: "#07674d", endColor: "#003f37", path: [
    [-20,-46], [20,-46], [20,-40,25,-41,25,-34], [25,35], [25,41,20,41,20,46],
    [-20,46], [-20,41,-25,41,-25,35], [-25,-34], [-25,-41,-20,-40,-20,-46],
  ] },
  { ...can, color: "#93fede", opacity: [0.23,0.23], path: [[-21,-35],[-15,-39],[-15,39],[-21,35]] },
  { ...can, color: "#ffb612", endColor: "#ff6200", path: [[-25,28],[-16,7,13,37,25,8],[25,35],[25,41,20,41,20,46],[-20,46],[-20,41,-25,41,-25,35]] },
  { ...can, color: "#daf761", path: [[-2,20],[-6,6,8,4,14,5],[12,14,7,19,-2,20]] },
  ...[-46,46].map(y => ({ ...can, color: cream, stroke: 3, path: [[-20,y],[20,y]] })),
  { ...can, color: "#ffdd5b", path: [[-10,-23],[-10,-36,10,-36,10,-23]] },
  { ...can, color: cream, stroke: 1.6, path: [[-13,-20],[13,-20]] },
  { ...canPose(14), text: "ZEST", color: cream, bold: true },
  ...orangeSlice([68,127,53,0], [95,49,62,80]),
  ...[[30,23,12], [72,68,8], [14,54,6], [62,108,4], [93,51,7], [32,89,5]].map(([x,y,d]) =>
    ({ ...disc(cream, [x,y+30,d,0], [x+3,y-32,d,0]), stroke: 6, easing: "linear" as const })),
  path(cream, glint, [26,37,0,0], [26,23,18,45]),
  path(cream, glint, [70,76,16,0], [70,50,5,90]),
];

const mint = "#63ffc3";
const sales = [10, 28, 22, 50, 44, 80, 73, 114];
const trend = sales.map((amount, i) => [7 + i*12, 96 - amount*0.7]);
const report: MotionLayer[] = [
  ...trend.map(([x]) => ({ ...path("#173739", [[0,-50],[0,50]], [x,50,100,0]), stroke: 0.55 })),
  ...[16,40,64,88].map(y => ({ ...path("#173739", [[-90,0],[90,0]], [50,y,100,0]), stroke: 0.55 })),
  { ...path("#26e59e", [...trend.map(([x,y]) => [x*16/9,y]), [91*16/9,100], [7*16/9,100]], [0,0,100,0]),
    opacity: [0,0.18], timing: [0.42,0.52] },
  ...trend.slice(1).map(([x,y], i) => {
    const [left, top] = trend[i];
    return {
      ...path(mint, [[0,0],[(x-left)*16/9,y-top]], [left,top,0,0], [left,top,100,0]),
      stroke: 2.6, timing: [i*0.06, (i+1)*0.06], easing: "linear" as const,
    };
  }),
  ...[trend[3],trend[7]].flatMap(([x,y]) => [
    { ...disc(mint, [x,y,0,0], [x,y,30,0]), timing: [0.42,0.85], opacity: [0.65,0] },
    { ...disc(mint, [x,y,0,0], [x,y,7,0]), timing: [0.42,0.48] },
    { ...disc("#061b21", [x,y,0,0], [x,y,3,0]), timing: [0.42,0.48] },
  ]),
  { ...lettering("+128%", "#f1fffb", [29,44,24,0], [29,34,24,0]), opacity: [0,1], timing: [0.1,0.42] },
  { ...lettering("Q3   /   SALES", mint, [22,15,7,0]), opacity: [0,1], timing: [0,0.2] },
];

const mountain = [51,66,100,0];
const train = { from: [122,83,100,0], to: [-8,83,100,0], easing: "linear" as const };
const travel: MotionLayer[] = [
  disc("#fc6044", [72,49,44,0], [72,29,44,0]),
  { ...lettering("FUJI", cream, [38,50,37,0], [38,23,37,0]), easing: "out" },
  ...[[10,30,30], [78,42,26], [83,45,14]].map(([x,y,w]) =>
    ({ color: "#ffedce", ellipse: [50,3], from: [x-4,y,w,0], to: [x+7,y,w,0] })),
  path("#7398ad", [[-120,-7],[-77,-26],[-42,-8],[4,-16],[44,-9],[83,-19],[120,-5],[120,8],[-120,8]], [56,67,100,0], [46,67,100,0]),
  path("#2d6692", [[-95,0],[-51,-7,-33,-14,-10,-31],[-6,-30],[0,-32],[9,-31],[33,-13,48,-8,91,0]], mountain),
  path("#1b486e", [[0,-31],[9,-31],[33,-13,48,-8,91,0],[12,0],[18,-4],[-3,-1],[12,-9],[3,-8]], mountain),
  path("#fff7dd", [[-38,-14],[-24,-20,-16,-27,-10,-31],[-6,-30],[0,-32],[9,-31],[18,-24,25,-19,34,-15],[18,-20],[21,-16],[7,-23],[4,-16],[2,-23],[-9,-14],[-6,-21],[-24,-13],[-19,-19]], mountain),
  path("#73b9c7", [[-99,0],[99,0],[99,23],[-99,23]], [50,65,100,0]),
  ...[0,1,2].map(i => ({ color: "#ffdb9c", ellipse: [49,2], from: [72,66+2*i,24-i*5,0], to: [72,66+2*i,10+i*6,0] })),
  ...[0,1,2].map(i => path("#173356", [[-50,-20],[-20,-18,-4,-4,0,4],[18,-12,24,-19,50,-23],[20,-14,9,5,0,21],[-11,3,-30,-8,-50,-20]],
    [74+i*5,24-i*3,7-i,12], [96+i*4,8+i*3,6-i,-18])),
  path("#173451", [[-120,-10],[-58,7],[31,8],[78,-7],[125,-5],[125,20],[-120,20]], [60,74,100,0], [40,74,100,0]),
  path("#112a44", [[-99,0],[99,0],[99,15],[-99,15]], [50,86,100,0]),
  { ...train, color: "#0c1b30", stroke: 2, path: [[-29,-9],[-24,-14],[-13,-14],[-18,-9]] },
  { ...train, color: "#ef4224", path: [[-47,4],[-47,-2,-41,-10,-37,-10],[49,-10],[49,4]] },
  { ...train, color: "#fff0ca", stroke: 1.6, path: [[-37,-10],[49,-10]] },
  { ...train, color: "#ffebba", stroke: 1.6, path: [[-45,1],[49,1]] },
  ...Array.from({ length: 10 }, (_, i) =>
    ({ ...train, color: "#122e48", stroke: 4.5, path: [[-38+i*9,-5],[-35+i*9,-5]] })),
];

const timer: MotionLayer[] = [
  ...[0,1,2,3].map(i => ({
    ...disc("#e9dfff", [50,48,98+i*20,0], [50,48,138+i*20,0]),
    stroke: 0.7, opacity: [0.75,0], timing: [0.28,1],
  })),
  { ...disc("#281a84", [50,51,84,0]), opacity: [0.32,0.32] },
  { ...disc("#f8f4ff", [50,48,84,0]), endColor: "#cbb9ff" },
  { ...disc("#5d48dd", [50,48,77,0]), stroke: 1.3 },
  ...Array.from({ length: 12 }, (_, i) =>
    ({ ...path("#816be7", [[0,-36],[0,-34]], [50,48,100,i*30]), stroke: 1.3 })),
  // Switch digits between frames, keeping the first and last readings visible at the endpoints.
  ...["25:00","24:59","24:58","24:57"].map((text, i) => ({
    ...lettering(text, "#34268f", [50,44,i === 0 ? 19 : 0,0], [50,44,i === 3 ? 19 : 0,0]),
    keys: [[0.01,50,44,19,0], [0.99,50,44,19,0]],
    timing: [Math.max(0,i*0.25-0.004),(i+1)*0.25-0.002],
  })),
  disc("#6044ee", [50,64,15,0]),
  { ...path("#ffffff", [[-2.5,-3.5],[3.5,0],[-2.5,3.5]], [50,64,100,0]), timing: [0.21,0.25], opacity: [1,0] },
  ...[-1.8,1.8].map(x => ({ ...path("#ffffff", [[x,-2.6],[x,2.6]], [50,64,100,0]), stroke: 2, timing: [0.24,0.28], opacity: [0,1] })),
  { ...disc("#6a43f9", [50,64,12,0], [50,64,40,0]), stroke: 4, opacity: [1,0], timing: [0.22,0.42] },
  ...[true,false].map(outline => ({
    color: outline ? "#ffffff" : "#281970", stroke: outline ? 4 : 0,
    path: [[0,0],[33,15],[18,19],[27,34],[19,39],[10,23],[0,34]],
    from: [87,90,76,-12], keys: [[0.2,51,64,76,-12],[0.25,51,64,58,-12],[0.5,65,58,76,-12]], to: [71,66,76,-12],
  })),
];

const vinyl = { from: [116,55,107,0], to: [79,55,107,270], easing: "out" as const };
const jazz: MotionLayer[] = [
  { ...vinyl, color: "#17141f", ellipse: [50,50] },
  ...Array.from({ length: 9 }, (_, i) =>
    ({ ...vinyl, color: "#51404f", ellipse: [20+3.4*i,20+3.4*i], stroke: 0.7 })),
  { ...vinyl, color: "#ff603a", ellipse: [17,17] },
  { ...vinyl, color: "#fff1d6", ellipse: [4,4] },
  ...[0,1].map(i => ({
    ...path("#fff1d6", [[-5,-19],[-16,-46],[1,-49],[0,-20]], [79,55,100,180*i], [79,55,100,180*i+150]),
    opacity: [0,0.24], timing: [0.3,1],
  })),
  ...[0,1,2].map(i => ({
    ...lettering("JAZZ", "#1b1224", [-40,26+26*i,30,-10], [26,26+26*i,30,-10]),
    stroke: i === 1 ? 0 : 2, timing: [i*0.06,0.42+i*0.06], easing: "out" as const,
  })),
  {
    color: "#ecff69",
    path: Array.from({ length: 28 }, (_, i) => {
      const angle = i * Math.PI / 14, radius = i % 2 ? 38 : 50;
      return [Math.cos(angle) * radius, Math.sin(angle) * radius];
    }),
    from: [62,68,0,-65], to: [62,68,49,38], timing: [0.24,0.62], easing: "out",
  },
  { ...lettering("06.21", "#1b1224", [62,68,0,-65], [62,68,11,9]), timing: [0.24,0.62], easing: "out" },
];

const planet = [50,50,100,-19];
const saturn: MotionLayer[] = [
  ...Array.from({ length: 13 }, (_, i) => {
    const x = (7+i*29)%100, y = (11+i*41)%100;
    return disc("#f1dfff", [x,y,0.7+i%3*0.4,0], [x-4,y+2,1.4-i%3*0.4,0]);
  }),
  ...[[23,25,10],[82,70,8],[61,8,5],[12,81,6]].map(([x,y,d]) =>
    path(cream, glint, [x,y,d,0], [x,y,d*0.55,90])),
  { ...disc("#ac84ff", [50,50,78,0], [50,50,84,0]), opacity: [0.16,0.05] },
  { ...disc("#ffc58a", planet), ellipse: [70,13], stroke: 5 },
  { ...disc("#f9cbff", planet), ellipse: [77,16], stroke: 1 },
  { ...disc("#fff8d8", [50,50,69,-32]), endColor: "#e35668" },
  { ...path("#ee6965", [[-34,0],[-21,9,22,10,34,0],[33,9],[16,18,-18,18,-33,9]], planet), opacity: [0.58,0.58] },
  { ...path("#692964", [[-29,18],[0,23,27,0,16,-30],[48,-12,28,31,6,34],[-9,37,-24,28,-29,18]], planet), opacity: [0.52,0.52] },
  { ...path("#371859", [[-33,9],[-26,22,27,22,33,9]], planet), stroke: 5, opacity: [0.48,0.48] },
  { ...path("#ffdbab", [[-70,0],[-70,17.3,70,17.3,70,0]], planet), stroke: 5 },
  { ...path("#f9cbff", [[-77,0],[-77,21.3,77,21.3,77,0]], planet), stroke: 1 },
  { ...disc("#ffffec", [7,46,7,0], [89,16,9,0]), via: [32,141], endColor: "#9885ff", easing: "linear" },
];

const flight: MotionLayer[] = [
  ...Array.from({ length: 7 }, (_, i) =>
    ({ ...path("#5dc2cc", [[0,0],[0,100]], [5+i*15,0,100,0]), stroke: 0.6 })),
  ...[15,42,69,96].map(y => ({ ...path("#5dc2cc", [[-90,0],[90,0]], [50,y,100,0]), stroke: 0.6 })),
  path("#ffe9ad", [[-90,-50],[-60,-50],[-64,-32],[-45,-19],[-51,-4],[-30,7],[-37,28],[-64,39],[-68,58],[-90,58]], [50,50,100,0]),
  path("#ffe9ad", [[90,-40],[77,-27],[80,-18],[65,-10],[54,-13],[43,3],[51,20],[29,31],[23,54],[90,54]], [50,50,100,0]),
  ...[[18,70],[82,58]].flatMap(([x,y]) => [disc(cream, [x,y,16,0]), disc("#f34d28", [x,y,10,0])]),
  // Sample the plane's quadratic path so the trail follows the same arc.
  ...Array.from({ length: 11 }, (_, i) => {
    const t = (i+1)/12;
    return { ...disc("#125079", [18+64*t,70-168*t+156*t*t,3,0]), timing: [t-0.04,t], opacity: [0,1] };
  }),
  ...[true,false].map(shadow => ({
    ...path(shadow ? "#155379" : "#ffffff", [[50,0],[44,-6,24,-5,14,-5],[-12,-40],[-19,-40],[-9,-5],[-32,-4],[-41,-15],[-46,-15],[-42,0],
      [-46,15],[-41,15],[-32,4],[-9,5],[-19,40],[-12,40],[14,5],[24,5,44,6,50,0]],
      [18,shadow ? 76 : 70,40,-56], [82,shadow ? 64 : 58,40,52]),
    via: [50,shadow ? -8 : -14], easing: "linear" as const, opacity: shadow ? [0.26,0.26] : [1,1],
  })),
];

const latte: MotionLayer[] = [
  { ...disc("#0b3831", [53,57,86,0]), opacity: [0.55,0.55] },
  { ...disc("#ffefc7", [50,50,86,0]), endColor: "#e8b070" },
  { ...disc("#ad6736", [50,50,77,0]), stroke: 1.3 },
  { ...path(cream, [[26,-8],[54,-16,54,16,26,8]], [50,50,100,50], [50,50,100,-25]), stroke: 6 },
  disc(cream, [50,50,69,0]),
  { ...disc("#6a2810", [50,50,62,0]), endColor: "#df8837" },
  { ...disc("#f6b862", [50,50,57,0]), stroke: 3 },
  ...[0,1,2,3,4].map(i => ({
    ...path(i % 2 ? "#c96f2b" : cream, [[0,-19],[-42,-64,-77,0,0,45],[77,0,42,-64,0,-19]],
      [50,50,0,60], [50,50,47-i*7,-25]),
    timing: [0.06*i,0.48+0.1*i], easing: "out" as const,
  })),
  ...[[15,22],[10,43],[81,83],[89,68]].flatMap(([x,y], i) => {
    const from = [x-5,y+8,16,i*75], to = [x+4,y-5,16,i*75+65];
    return [
      { color: "#783512", endColor: "#29170e", ellipse: [32,50], from, to },
      { ...path("#db8040", [[0,-48],[-20,-6,19,8,0,48]], from, to), stroke: 5 },
    ];
  }),
];

const course: MotionLayer[] = [
  ...[16,64,79].map(y => ({ ...path("#9099eb", [[-90,0],[90,0]], [50,y,100,0]), stroke: 0.6 })),
  { ...lettering("Aa", cream, [-25,45,71,0], [30,40,71,0]), timing: [0,0.35], easing: "out" },
  ...[0,1,2].map(i => ({
    ...path(["#ff6737","#fec955","#fff4d8"][i], [[-22,-22],[22,-22],[22,22],[-22,22]], [78,-40,100,-80], [78,39,100,i*22]),
    timing: [i*0.08,0.36+i*0.08], easing: "out" as const,
  })),
  disc("#1931c1", [78,39,0,0], [78,39,23,0]),
  { ...lettering("TYPE    /    EP. 01", cream, [31,105,8,0], [31,89,8,0]), timing: [0.18,0.4] },
];

const sale: MotionLayer[] = [
  ...Array.from({ length: 12 }, (_, i) => path("#ff752d", [[0,0],[126,-17],[126,17]], [50,50,100,i*30], [50,50,100,i*30+60])),
  { ...path("#ffe747", [[-65,-31],[49,-31],[74,0],[49,31],[-65,31]], [50,50,0,-55], [50,50,100,-9]),
    keys: [[0.5,50,50,110,-6]], timing: [0,0.38] },
  { ...lettering("50%", "#231831", [31,53,0,-9], [44,53,38,-9]), timing: [0.14,0.36] },
  { ...disc("#ff4116", [82,41,0,0], [82,41,10,0]), timing: [0.2,0.38] },
  { ...path("#231831", [[0,0],[6,-36,45,-18,62,-47]], [82,41,100,0]), stroke: 2, opacity: [0,1], timing: [0.35,0.44] },
  ...[[11,24],[88,75]].map(([x,y]) => path(cream, glint, [x,y,6,0], [x,y,25,90])),
];

function vector(background: string[], layers: MotionLayer[]): MotionScene {
  return { shape: "vector", title: "", caption: "", note: 0, color: background[0], background, layers };
}

function podcastLine(text: string, color: string): MotionScene {
  return vector(["#1d2031", "#131320"], [
    lettering("ON AIR    /    07", color, [50,17,8,0]),
    { ...lettering(text, cream, [50,54,21,0], [50,43,21,0]), timing: [0,0.25], easing: "out" },
    ...Array.from({ length: 23 }, (_, i) => {
      const x = 9 + i*3.72;
      const height = (n: number) => 6 + 25*Math.abs(Math.sin(i*0.45+n));
      return {
        ...path(color, [[0,-50],[0,50]], [x,78,height(0),0], [x,78,height(5),0]),
        keys: [1,2,3,4].map(n => [n/5,x,78,height(n),0]), stroke: 14,
      };
    }),
  ]);
}

function preview(name: string, seconds: number, description: string, ...scenes: MotionScene[]) {
  const plan: MotionPlan = {
    size: "16:9", resolution: "720p", audio: false, seconds: 4,
    options: {
      style: "paper", count: scenes.length, transition: "cut", fps: 24, font: "sans-serif", music: "keys", volume: 0, bpm: 120, scenes,
    },
  };
  return { name, seconds, prompt: `做一条 ${seconds} 秒的${description}`, plan };
}

export type MotionInspiration = {
  focus: string;
  placeholder: string;
  previews: ReturnType<typeof preview>[];
};

export const inspiration: Record<MotionRenderer, MotionInspiration> = {
  hyperframes: {
    focus: "连续运镜 · 形态变化",
    placeholder: "比如，镜头穿过一片旋转的鲜橙，跟着气泡绕到饮料罐正面…",
    previews: [
      preview("新品广告", 12,
        "ZEST 鲜橙气泡水上新广告。开场用一片旋转的橙子铺满画面，镜头穿过果肉，跟着气泡绕到墨绿罐身正面。开罐时橙片一前一后飞过，近处的橙片擦过镜头，露出产品特写和标语「一口，夏天就开了」。",
        vector(["#ff8814", "#ffd84e"], drink)),
      preview("品牌片头", 6,
        "LUMA 影像工作室片头。暗夜蓝背景上，一束光折射出几片半透明的水晶花瓣。镜头沿着棱边滑行，退远时花瓣正好合成一枚立体标志。最后一道高光扫出 LUMA 字标，停一秒。",
        { shape: "bloom", title: "LUMA", frame: "split", caption: "", note: 0, color: "#977aff", ink: "#ddffff", background: ["#191648","#06071d"], camera: [30,9,1.15] }),
      preview("旅行片头", 8,
        "河口湖旅行 Vlog 片头。用复古旅行海报的配色，橘红的太阳从富士山背后升起，湖面泛起碎金，白色大字 FUJI 从雪峰后露出。一列红色电车从右往左驶过，镜头贴近车窗，用窗框转场到正片。",
        vector(["#ff9773", "#fff4bd"], travel)),
      preview("新店开业", 10,
        "咖啡店开业短片。镜头跟着一颗旋转的咖啡豆落进杯中，涟漪变成层层心形拉花。镜头升到正上方，露出墨绿桌面和奶油色杯碟。杯口热气连成「早安」，落款「巷口咖啡 · 5 月 1 日早八点见」。",
        vector(["#176554", "#093931"], latte)),
      preview("科普短片", 20,
        "儿童科普动画，开场提问「土星环是一整块吗？」从紫色星空中的土星推近，浅金色光环逐渐分解成大小不一的冰块和少量岩屑。镜头跟随一颗冰块升到俯视角度，让内圈颗粒比外圈转得快。拉远回到开场，用字幕收尾「看起来像一整圈，其实是无数颗粒在绕着土星转」。",
        vector(["#10102d", "#443379"], saturn)),
      preview("航线动画", 9,
        "海岛旅行路线动画。在复古海图上标出「港城」和「月牙岛」，让一架白色小飞机沿弧线飞过碧蓝海面，身后逐点留下航迹。镜头跟着机翼倾斜，穿过云层，落地时把终点圆点放大成「海岛三日游」标题。",
        vector(["#9be8ec","#32bbd5"], flight)),
    ],
  },
  remotion: {
    focus: "分层排版 · 节奏剪辑",
    placeholder: "比如，做一条季度战报，让折线随鼓点升起，最后定格在同比增幅…",
    previews: [
      preview("数据战报", 15,
        `第三季度销售战报，给团队复盘会开场。深色网格上，用薄荷绿折线画出最近八个季度的销售额。示例数据依次为 ${sales.join("、")} 万元。每拍点亮一个季度，再单独对比去年同期的 50 万元和本季的 114 万元，数字滚动到「同比 +128%」。最后定格两秒，方便截图。`,
        vector(["#061b21", "#091014"], report)),
      preview("活动预告", 15,
        "天台爵士夜预告。粉色海报上，三行 JAZZ 跟着鼓点错拍滑入，黑胶唱片从右侧滚进来，荧光黄票贴盖上「06.21」。最后把唱片推到画面一侧，留出 3 秒展示「6 月 21 日 19:30 · 河岸天台 · 入口处免费领票」。",
        vector(["#ff9ab7", "#ff7591"], jazz)),
      preview("课程片头", 8,
        "排版入门课片头。第 1 秒在钴蓝底上画出基线，大字 Aa 贴线滑入。第 3 秒让三个色块依次叠放，每落下一块就切换一次字重。第 6 秒把色块排成一列，左侧对齐显示「第一课 · 字重与层次」。",
        vector(["#3045da","#1528a7"], course)),
      preview("电商促销", 10,
        "周末闪购预告。前 2 秒让黄色价签弹入橙红色放射背景，重拍放大「50% OFF」。接下来每两秒切换一个品类，依次展示背包、帽子和水杯的剪影，价签位置保持不变。最后两秒显示「周六 10 点开抢 · 指定款半价」。",
        vector(["#f43323","#ff4b11"], sale)),
      preview("应用演示", 10,
        "专注计时 App 功能演示。前 3 秒在淡紫色背景上叠放圆形计时器和光标，点击播放键的瞬间扩散涟漪。跟着秒针声从 25:00 快切到 10:00 和 00:00。第 8 秒弹出「已专注 25 分钟」，最后停在「休息 5 分钟」按钮上。",
        vector(["#5631ce", "#bba2ff"], timer)),
      preview("播客切片", 12,
        "播客《下班以后》第 7 期的金句短片。先用两秒亮出节目名，再把「不必等到准备好，先开始，再改进」按停顿分成三屏。深蓝底配米白粗字，底部声波跟着节奏跳动。每次切句时更换声波颜色，最后两秒显示「第 7 期 · 如何迈出第一步」。",
        podcastLine("不必等到准备好", "#f8a7d6"), podcastLine("先开始", "#d2ff60"), podcastLine("再改进", "#7ae3ff")),
    ],
  },
};
