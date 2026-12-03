// One worker of scripts/docs-examples.mjs: runs the examples of the rules it is given and posts
// [id, result] pairs back.
import { parentPort, workerData } from "node:worker_threads";
import { exampleOutput } from "./docs-examples.mjs";
import { loadPacks } from "./rule-meta.mjs";

const { root, ids } = workerData;
const packs = await loadPacks(root);
const results = [];
for (const id of ids) {
  // `pack/rule`, or `pack/convention/rule`: the key is everything after the pack.
  const slash = id.indexOf("/");
  const name = id.slice(0, slash);
  const key = id.slice(slash + 1);
  const plugin = packs.find((pack) => pack.plugin.name === name)?.plugin;
  if (plugin === undefined) throw new Error(`no pack ${name}`);
  const rule = plugin.rules[key];
  // The other packs whose analyses the rule reads (`errors/throws`) are in its examples' config.
  const reads = rule.kind === "project" ? (rule.reads ?? []) : [];
  const publishers = reads
    .filter((read) => read.split("/")[0] !== name)
    .map((read) => {
      const publisher = packs.find((pack) => pack.plugin.name === read.split("/")[0])?.plugin;
      if (publisher === undefined) throw new Error(`${id} reads ${read}: no such pack`);
      return publisher;
    });
  results.push([id, await exampleOutput(root, plugin, key, rule.meta.explain, publishers)]);
}
parentPort?.postMessage(results);
