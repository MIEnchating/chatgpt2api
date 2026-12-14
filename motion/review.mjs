import { execFileSync } from "node:child_process";

const jpeg = data => "data:image/jpeg;base64," + data.toString("base64");

// Keep the two large previews per shot. Pack actual cut frames into one review-only image.
export async function inspectShots({ shots, seconds, fps }, capture) {
  const frames = [], edges = [], samples = [];
  for (const [i, shot] of shots.entries()) {
    console.log("shot=" + (i + 1));
    const first = Math.ceil(shot.start * fps);
    const last = Math.ceil((shots[i + 1]?.start ?? seconds) * fps) - 1;
    const early = first + Math.floor((last - first) * 0.18);
    const late = first + Math.ceil((last - first) * 0.72);
    const images = new Map();
    for (const frame of new Set([first, early, late, last])) {
      images.set(frame, await capture(frame, i + 1));
    }
    edges.push(images.get(first), images.get(last));
    for (const frame of [early, late]) {
      frames.push({ time: frame / fps, image: jpeg(images.get(frame)) });
      samples.push(images.get(frame));
    }
  }
  console.log("shot=0");
  if ([...samples, ...edges].every(image => image.equals(samples[0]))) {
    throw Error("所有镜头的抽帧完全相同，请检查时间线与画面更新");
  }

  const decode = ["-v","error","-threads","1","-f","mjpeg","-i","pipe:0","-filter_threads","1","-vf"];
  const cols = shots.length <= 3 ? 2 : 4;
  const tile = `tile=${cols}x${Math.ceil(edges.length / cols)}:nb_frames=${edges.length}:padding=4:color=gray`;
  const sheet = execFileSync("ffmpeg", [...decode, "scale=256:256:force_original_aspect_ratio=decrease," + tile,
    "-frames:v","1","-threads","1","-c:v","mjpeg","-q:v","4","-f","image2pipe","pipe:1"], { input: Buffer.concat(edges), maxBuffer: 2 << 20 });

  // Compare low-resolution RGB samples. A deliberate hold or reprise is valid.
  const pixels = execFileSync("ffmpeg", [...decode, "scale=24:24:flags=area",
    "-threads","1","-pix_fmt","rgb24","-f","rawvideo","pipe:1"], { input: Buffer.concat(samples) });
  const size = 24 * 24 * 3;
  function similar(a, b) {
    let difference = 0;
    for (let k = 0; k < size; k++) difference += Math.abs(pixels[a * size + k] - pixels[b * size + k]);
    return difference / size < 3;
  }
  const hints = [];
  for (let i = 0; i < shots.length; i++) {
    if (similar(2*i, 2*i+1)) hints.push(`第${i+1}镜两张镜内抽帧变化很小`);
    for (let j = 0; j < i; j++) {
      if (similar(2*i, 2*j) && similar(2*i+1, 2*j+1)) {
        hints.push(`第${i+1}镜与第${j+1}镜两组抽帧近似`);
        break;
      }
    }
  }
  return { frames, cuts: jpeg(sheet), feedback: hints.join("。") };
}
