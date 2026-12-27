export function openWorkerEngine(script = new URL("./foundation-worker.mjs", import.meta.url)) {
  const worker = new Worker(script, {type: "module"});
  const pending = new Map();
  let counter = 0;
  let failure;
  function fail(error) {
    failure = error;
    worker.terminate();
    pending.forEach(request => {
      clearTimeout(request.timeout);
      request.reject(error);
    });
    pending.clear();
  }
  worker.addEventListener("error", event => fail(new Error(event.message || "Foundation stopped unexpectedly.")));
  worker.addEventListener("message", ({data: {id, result, error}}) => {
    const request = pending.get(id);
    if (!request) return;
    pending.delete(id);
    clearTimeout(request.timeout);
    if (error) request.reject(new Error(error));
    else request.resolve(result);
  });
  return {
    get failed() { return Boolean(failure); },
    pauseTimers(pause) { if (!failure) worker.postMessage({pause}); },
    run(...args) {
      if (failure) return Promise.reject(failure);
      return new Promise((resolve, reject) => {
        const id = ++counter;
        const booting = args[0] === "boot";
        const timeout = setTimeout(() => fail(new Error(booting
          ? "The player engine took too long to load. Check your connection and try Play again."
          : "The cartridge stopped responding. Try Play again or resume your last save.")),
          booting ? 45000 : 15000);
        pending.set(id, {resolve, reject, timeout});
        try { worker.postMessage({id, args}); }
        catch (error) { pending.delete(id); clearTimeout(timeout); reject(error); }
      });
    },
    close() { fail(new Error("Cartridge closed.")); }
  };
}

// Only the startup screen calls this. An installation that misses the deadline
// can finish in the background, but must never reload a running adventure.
export async function updateOnLaunch(show) {
  const service = navigator.serviceWorker;
  const original = service?.controller;
  if (!original || !navigator.onLine || document.visibilityState !== "visible") return false;
  const start = Date.now();
  // Leave time for the full update on a mobile connection.
  // A stalled check must still let the cached player start.
  const launchUpdates = document.documentElement.hasAttribute("data-launch-updates");
  const deadline = start + (launchUpdates ? 30000 : 5000);
  let timer, hint, listener, port;
  function by(time, task) {
    clearTimeout(timer);
    return Promise.race([task, new Promise(resolve => {
      timer = setTimeout(() => resolve(null), Math.max(0, time - Date.now()));
    })]);
  }
  try {
    const registration = await by(start + 1500, service.getRegistration());
    if (!registration) return false;
    if ((launchUpdates || !registration.waiting) && !registration.installing) {
      await by(start + (launchUpdates ? 4000 : 1500), registration.update());
    }
    const next = registration.waiting || registration.installing;
    if (!next) return false;
    hint = setTimeout(() => show("updating"), Math.max(0, start + 1400 - Date.now()));
    if (next.state === "installing") {
      await by(deadline, new Promise(resolve => {
        next.addEventListener("statechange", resolve, {once:true});
      }));
    }
    if (next.state !== "installed" || Date.now() >= deadline ||
        service.controller !== original || document.visibilityState !== "visible") return false;

    // Ask the waiting worker to protect existing players before takeover. Leave
    // time for controllerchange even if installation used the entire budget.
    const channel = new MessageChannel();
    port = channel.port1;
    const activated = new Promise(resolve => {
      listener = () => resolve(service.controller === next);
      service.addEventListener("controllerchange", listener);
      port.onmessage = () => resolve(false);
      next.postMessage({type:"activate-at-launch", until:Date.now()+800}, [channel.port2]);
    });
    return await by(Date.now()+1600, activated) === true;
  } catch {
    // Offline, incomplete downloads and older workers keep the installed player.
    return false;
  } finally {
    clearTimeout(timer);
    clearTimeout(hint);
    if (listener) service.removeEventListener("controllerchange", listener);
    port?.close();
  }
}

export async function monitorOffline(show) {
  show("downloading");
  const service = navigator.serviceWorker;
  if (!service) return show("failed");
  // Only the worker that precaches the engine can confirm this page is ready.
  function askController() {
    service.controller?.postMessage("check-offline-ready");
  }
  service.addEventListener("message", event => {
    if (event.source === service.controller && event.data === "explorer-offline-ready") show("ready");
  });
  service.addEventListener("controllerchange", askController);
  const registration = await service.register(new URL("../sw.js", import.meta.url), {updateViaCache:"none"});
  function watchInstall() {
    const worker = registration.installing || registration.waiting;
    // A waiting or failed update does not change the installed player in this tab.
    if (service.controller || !worker) return askController();
    show("downloading");
    function changed() {
      if (worker.state === "redundant") {
        if (service.controller) askController();
        else show("failed");
      }
      if (worker.state === "activated") askController();
    }
    worker.addEventListener("statechange", changed);
    changed();
  }
  registration.addEventListener("updatefound", watchInstall);
  watchInstall();
}
