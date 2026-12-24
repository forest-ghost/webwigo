import { createEngine } from "./foundation-client.mjs";

const engine = createEngine();
let tail = Promise.resolve();

self.addEventListener("message", ({data: {id, args}}) => {
  tail = tail.then(async () => {
    try {
      const run = await engine;
      self.postMessage({id, result: args[0] === "boot" ? null : await run(...args)});
    } catch (error) {
      self.postMessage({id, error: error.message});
    }
  });
});
