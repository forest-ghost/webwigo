import { createEngine } from "./foundation-client.mjs";

// Foundation's managed timers run on this dedicated worker independently
// of the UI snapshot poll. Hold due callbacks during storage recovery so
// Lua cannot advance behind a failed save. The page and GPS clock stay live.
const schedule = self.setTimeout.bind(self);
const cancel = self.clearTimeout.bind(self);
const held = new Map();
let paused = false;
self.setTimeout = (callback, delay, ...args) => {
  const run = () => {
    if (paused) held.set(token, run);
    else callback(...args);
  };
  const token = schedule(run, delay);
  return token;
};
self.clearTimeout = token => {
  held.delete(token);
  cancel(token);
};
function pauseTimers(value) {
  paused = value;
  if (!paused) for (const [token, run] of held) {
    schedule(() => { if (held.delete(token)) run(); }, 0);
  }
}

const engine = createEngine();
let tail = Promise.resolve();

self.addEventListener("message", ({data: {id, args, pause}}) => {
  if (typeof pause === "boolean") return pauseTimers(pause);
  tail = tail.then(async () => {
    try {
      const run = await engine;
      self.postMessage({id, result: args[0] === "boot" ? null : await run(...args)});
    } catch (error) {
      self.postMessage({id, error: error.message});
    }
  });
});
