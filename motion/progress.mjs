// Forward frame counts even while the overall percentage stays unchanged.
export function reportMotionProgress({progress, stageProgress}) {
  if (stageProgress?.code === "capture" || stageProgress?.code === "encode") {
    console.log(stageProgress.code + "=" + stageProgress.done);
  }
  console.log("progress=" + Math.floor(progress));
}
