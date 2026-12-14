import React from "react";
import * as remotion from "remotion";
import * as three from "three";
import "./fonts.css";

// Run the compiled browser source with the same React instance as the host.
const { code, imageFiles, audio, width, height, fps, seconds } = remotion.getInputProps();
window.motionLibraries = { react: React, remotion, three };
const script = document.createElement("script");
script.textContent = code;
document.head.appendChild(script);
const Film = window.MotionFilm?.default;
if (!Film) throw Error("Film.jsx 缺少默认导出的 React 组件");
const images = imageFiles.map(name => remotion.staticFile(name));

function Scene() {
  return <>
    <Film images={images} />
    {audio && <remotion.Audio src={remotion.staticFile("sound.wav")} />}
  </>;
}

remotion.registerRoot(() => <remotion.Composition
  id="Film" component={Scene} width={width} height={height} fps={fps} durationInFrames={seconds*fps}
/>);
