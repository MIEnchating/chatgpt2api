import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { canvasGenerationInputs, canvasGenerationInputsFromIndex, canvasSnapshotInputIndex } from "../src/app/canvas/canvas-config-inputs.ts";

const nodes = Array.from({ length: 5000 }, (_, index) => ({ id: `n${index}`, type: "image", url: `/fixture/${index}.png` }));
const connections = nodes.slice(1).map((node, index) => ({ id: `e${index}`, from_node_id: `n${index}`, to_node_id: node.id }));
const iterations = 500;
function measure(read) {
  let found = 0;
  const milliseconds = [];
  for (let run = 0; run < 4; run++) {
    const start = performance.now();
    for (let index = 0; index < iterations; index++) found += read(`n${index + 1}`).length;
    milliseconds.push(Number((performance.now() - start).toFixed(2)));
  }
  assert.equal(found, iterations * milliseconds.length);
  return milliseconds;
}
const report = {
  nodes: nodes.length, connections: connections.length, queriesPerRun: iterations,
  buildEachQueryMs: measure((id) => canvasGenerationInputs(id, nodes, connections)),
  reuseSnapshotMs: measure((id) => canvasGenerationInputsFromIndex(id, canvasSnapshotInputIndex(nodes, connections))),
  scope: "Input index queries only; this does not measure page rendering or frame rate.",
};
await mkdir("../assets", { recursive: true });
await writeFile("../assets/basketikun-input-index-benchmark.json", JSON.stringify(report, null, 2));
console.log(JSON.stringify(report));
