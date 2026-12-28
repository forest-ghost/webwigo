function openSaves() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("webwigo-foundation-v1", 1);
    let abandoned = false;
    request.onupgradeneeded = () => request.result.createObjectStore("saves");
    request.onsuccess = () => {
      if (abandoned) request.result.close();
      else resolve(request.result);
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => {
      abandoned = true;
      reject(new DOMException("Browser storage is blocked by another open page.", "StorageUnavailableError"));
    };
  });
}

function saveConflict() {
  return new DOMException("Progress changed in another tab. Resume the latest save.", "SaveConflictError");
}

// An explicit revision conflict is not the same as a quota or interrupted
// transaction. Capture the root request error before the transaction aborts.
const abortReasons = new WeakMap();
function abort(store, reason = saveConflict()) {
  abortReasons.set(store.transaction, reason);
  store.transaction.abort();
}
function interrupted() {
  return new DOMException("Storage write interrupted. Try again.", "AbortError");
}
// Old tabs can stay open indefinitely, even without a service worker. Keep
// their database and every legacy key intact. Numeric prefixes are outside
// all shipped string keys and string-led ranges, including pending deletes.
function protectedKey(key) {
  if (key instanceof IDBKeyRange)
    return IDBKeyRange.bound(protectedKey(key.lower),protectedKey(key.upper),key.lowerOpen,key.upperOpen);
  return [2].concat(key);
}
function protectedStore(raw) {
  return {
    transaction:raw.transaction,
    get:key => raw.get(protectedKey(key)),
    put(value,key) {
      try { return raw.put(value,protectedKey(key)); }
      catch (error) {
        // A synchronous DataCloneError in a request callback must abort all
        // earlier writes too, without reporting an unrelated AbortError.
        if (!abortReasons.has(raw.transaction)) abort(raw,error);
      }
    },
    delete:key => raw.delete(protectedKey(key)),
    count:key => raw.count(protectedKey(key)),
    getAll:key => raw.getAll(protectedKey(key)),
    openCursor:key => raw.openCursor(protectedKey(key))
  };
}


// The standalone host has one save slot. A v1 tab can continue to save
// without mutating the protected slot or losing its own receipts.
const initialized = new WeakMap();
function prepare(db) {
  const factory = indexedDB;
  if (initialized.has(factory)) return initialized.get(factory);
  const job = transact(db,"readwrite",raw => {
    const marker = raw.get([2,"initialized"]);
    marker.onsuccess = () => {
      if (marker.result) return;
      for (const key of ["current","cartridge","writer"]) {
        const req = raw.get(key);
        req.onsuccess = () => {
          if (req.result !== undefined) raw.add(req.result,protectedKey(key));
        };
      }
      const pending = raw.openCursor(IDBKeyRange.bound(["pending"],["pending",[]]));
      pending.onsuccess = () => {
        const row = pending.result;
        if (!row) return;
        raw.add(row.value,protectedKey(row.key));
        row.continue();
      };
      raw.add(true,[2,"initialized"]);
    };
    return () => undefined;
  },true).catch(error => { initialized.delete(factory); throw error; });
  initialized.set(factory,job);
  return job;
}
function transact(database, mode, action, legacy = false) {
  return new Promise((resolve, reject) => {
    const tx = database.transaction("saves", mode, {durability:"strict"});
    let result, requestError;
    tx.addEventListener("error", event => { requestError ||= event.target.error; });
    tx.oncomplete = () => {
      try { resolve(result()); } catch (error) { reject(error); }
    };
    tx.onabort = () => reject(abortReasons.get(tx) || requestError || tx.error || interrupted());
    const store = tx.objectStore("saves");
    try { result = action(legacy ? store : protectedStore(store)); }
    catch (error) { abort(store, error); }
  });
}
async function accessSave(mode, action) {
  const db = await openSaves();
  db.onversionchange = () => db.close();
  try {
    try { await prepare(db); }
    catch (error) {
      if (mode !== "readonly") throw error;
      const copied = await transact(db,mode,raw => {
        const marker = raw.get([2,"initialized"]);
        return () => marker.result;
      },true);
      if (copied) throw error;
      return transact(db,mode,action,true);
    }
    return await transact(db, mode, action);
  }
  finally { db.close(); }
}

function pendingRange(stream, through = Number.MAX_SAFE_INTEGER) {
  return IDBKeyRange.bound(["pending",stream,0],["pending",stream,through]);
}

// Reload can close IndexedDB between checking the writer and recording
// a GPS fix. Keep just the uncommitted GPS prefix in this tab on pagehide.
// It is a recovery hint, never proof that a save succeeded.
const reloadFixes = "foundation.reload-fixes.v1";
async function recoverReloadFixes() {
  let raw, draft;
  try {
    raw = sessionStorage.getItem(reloadFixes);
    if (!raw) return;
    draft = JSON.parse(raw);
  } catch { return; }
  const {stream, after, fixes} = draft || {};
  if (typeof stream !== "string" || !stream || !Number.isSafeInteger(after) || after < 0 ||
      !Array.isArray(fixes) || !fixes.length || !fixes.every(fix =>
        Array.isArray(fix) && fix.length === 4 && fix.every(Number.isFinite) &&
        Math.abs(fix[0]) <= 90 && Math.abs(fix[1]) <= 180 && fix[2] > 0)) return;

  await accessSave("readwrite", store => {
    const writer = store.get("writer");
    const current = store.get("current");
    const receipts = store.getAll(pendingRange(stream));
    receipts.onsuccess = () => {
      // Never apply a draft after a takeover, restart or cartridge switch.
      if (writer.result !== stream || current.result?.stream !== stream) return;
      let last = current.result.through ?? 0;
      for (const receipt of receipts.result) {
        if (receipt.number !== last + 1) return;
        last = receipt.number;
        // The original transaction may have committed during navigation.
        if (last > after && (receipt.step.action !== "gps" ||
          JSON.stringify(receipt.step.location) !== JSON.stringify(fixes[last - after - 1]))) return;
      }
      if (last < after) return;
      for (let i = last - after; i < fixes.length; i++) {
        const number = after + i + 1;
        const step = {action:"gps",location:fixes[i]};
        store.put({number,step}, ["pending",stream,number]);
      }
    };
    return () => undefined;
  });
  try {
    if (sessionStorage.getItem(reloadFixes) === raw) sessionStorage.removeItem(reloadFixes);
  } catch {}
}

// Receipts are serialized independently of the engine queue. Increment the
// number only when a receipt commits: a failed append must not make a gap in
// replay or acknowledge a later tap before an earlier one is durable.
export async function openInputJournal(onFailure = () => {}) {
  let database, closed = false, sequence = 0, failure, tail = Promise.resolve();
  const stream = crypto.randomUUID();
  async function connect() {
    const opened = await openSaves();
    try { await prepare(opened); }
    catch (error) { opened.close(); throw error; }
    if (closed) { opened.close(); throw interrupted(); }
    database = opened;
    const disconnected = () => {
      opened.close();
      if (database === opened) database = undefined;
    };
    opened.onversionchange = disconnected;
    opened.onclose = disconnected;
  }
  await connect();
  const waiting = new Set();
  function capture(event) {
    if (event.persisted || closed || failure || !waiting.size) return;
    const fixes = [];
    for (const {step} of waiting) {
      // Do not store answers or skip a preceding command.
      if (step.action !== "gps") break;
      fixes.push(step.location);
    }
    if (!fixes.length) return;
    try { sessionStorage.setItem(reloadFixes, JSON.stringify({stream,after:sequence,fixes})); }
    catch { /* A restricted tab still has its committed IndexedDB journal. */ }
  }
  globalThis.addEventListener?.("pagehide",capture);
  function append(step, retry = false) {
    const entry = {step};
    waiting.add(entry);
    const job = tail.then(async () => {
      if (closed) throw interrupted();
      if (failure && !retry) throw failure;
      if (retry) {
        failure = undefined;
        if (!database) await connect();
      }
      if (!database) throw new DOMException("Save storage disconnected.", "StorageUnavailableError");
      const number = sequence + 1;
      await transact(database, "readwrite", store => {
        const writer = store.get("writer");
        writer.onsuccess = () => {
          if (writer.result !== stream) return abort(store);
          store.put({number,step}, ["pending",stream,number]);
        };
        return () => undefined;
      });
      sequence = number;
      return number;
    }).finally(() => waiting.delete(entry));
    // Keep the serialized tail usable; notify once per failed attempt.
    tail = job.catch(error => {
      if (!failure) {
        failure = error;
        try { onFailure(error); } catch {}
      }
    });
    return job;
  }
  return {
    stream,
    get failed() { return failure; },
    append(step) { return append(step); },
    retry(step) { return append(step, true); },
    close() {
      globalThis.removeEventListener?.("pagehide",capture);
      closed = true;
      database?.close();
      database = undefined;
    }
  };
}

export function writeSave(cartridge, game, name, recovery = {}, owner) {
  if (!game && recovery.steps?.[0]?.action !== "start") throw new Error("Foundation did not produce a save.");
  return accessSave("readwrite", store => {
    const previous = store.get("current");
    previous.onsuccess = () => {
      const prior = previous.result;
      if (!!owner !== !!prior || (owner && (prior?.id !== owner.id || prior?.stream !== owner.stream ||
          prior?.through !== owner.through || prior?.revision !== owner.revision))) {
        abort(store);
        return;
      }
      if (prior?.stream && prior.stream !== recovery.stream && owner.pendingCount === undefined) return abort(store);
      if (prior?.id && prior.id !== recovery.id && !owner.restart) return abort(store);
      function commit() {
        if (prior?.stream && prior.stream !== recovery.stream) {
          if (owner.keepPending) store.put(prior,["unreplayed",prior.stream]);
          else store.delete(pendingRange(prior.stream));
        }
        if (recovery.stream) store.delete(pendingRange(recovery.stream, recovery.through));
        if (!recovery.id || prior?.id !== recovery.id || prior.cartridge) {
          if (!cartridge) return abort(store);
          store.put(cartridge, "cartridge");
        }
        store.put(recovery.stream || null, "writer");
        store.put({game, name, ...recovery}, "current");
      }
      // A fix or tap can arrive while another tab is replaying the save.
      // Never discard receipts that the resuming tab did not see.
      if (prior?.stream && owner?.pendingCount !== undefined) {
        const count = store.count(pendingRange(prior.stream));
        count.onsuccess = () => {
          if (count.result !== owner.pendingCount) abort(store);
          else commit();
        };
      } else commit();
    };
    return () => undefined;
  });
}

// Reconcile an interrupted fix on launch, before a different game can
// archive this one. Leave Resume available if storage must be retried.
export async function hasSave() {
  try { await recoverReloadFixes(); }
  catch { /* readSave retries before exposing the saved game. */ }
  return accessSave("readonly", store => {
    const count = store.count("current");
    return () => count.result > 0;
  });
}

// Read the cover source without taking ownership or replaying pending actions.
export function readCartridge() {
  return accessSave("readonly", store => {
    const record = store.get("current");
    let cartridge;
    record.onsuccess = () => {
      if (record.result && !record.result.cartridge) cartridge = store.get("cartridge");
    };
    return () => record.result?.cartridge || cartridge?.result;
  });
}

export async function readSave() {
  await recoverReloadFixes();
  return accessSave("readonly", store => {
    const record = store.get("current");
    const cartridge = store.get("cartridge");
    let pending;
    record.onsuccess = () => {
      if (record.result?.stream) pending = store.getAll(pendingRange(record.result.stream));
    };
    return () => record.result && {
      ...record.result, cartridge: record.result.cartridge || cartridge.result,
      cartridgeStored: !record.result.cartridge && cartridge.result != null,
      pending: pending?.result || []
    };
  });
}
