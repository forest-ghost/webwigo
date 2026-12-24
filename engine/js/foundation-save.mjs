function openSaves() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("webwigo-foundation-v1", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("saves");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function saveConflict() {
  return new DOMException("Progress changed in another tab. Resume the latest save.", "SaveConflictError");
}

async function accessSave(mode, action) {
  const database = await openSaves();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction("saves", mode);
      const result = action(transaction.objectStore("saves"));
      transaction.oncomplete = () => resolve(result());
      transaction.onabort = () => reject(transaction.error || saveConflict());
    });
  } finally {
    database.close();
  }
}

function pendingRange(stream, through = Number.MAX_SAFE_INTEGER) {
  return IDBKeyRange.bound(["pending",stream,0],["pending",stream,through]);
}

// Keep a connection ready while playing. The transaction begins in the GPS
// or tap handler, even when a previous worker operation is still waiting.
export async function openInputJournal(onFailure) {
  const database = await openSaves();
  database.onversionchange = () => database.close();
  const stream = crypto.randomUUID();
  let sequence = 0;
  return {
    stream,
    append(step) {
      const number = ++sequence;
      try {
        const tx = database.transaction("saves", "readwrite");
        tx.onabort = () => onFailure(tx.error || saveConflict());
        const store = tx.objectStore("saves");
        const writer = store.get("writer");
        // Queue the write immediately. Roll it back if a second tab took over.
        writer.onsuccess = () => { if (writer.result !== stream) tx.abort(); };
        store.put({number,step}, ["pending",stream,number]);
      } catch (error) { onFailure(error); }
      return number;
    },
    close() { database.close(); }
  };
}

export function writeSave(cartridge, game, name, recovery = {}, owner) {
  if (!game && recovery.steps?.[0]?.action !== "start") throw new Error("Foundation did not produce a save.");
  return accessSave("readwrite", store => {
    const previous = store.get("current");
    previous.onsuccess = () => {
      const prior = previous.result;
      if (owner && (prior?.id !== owner.id || prior?.stream !== owner.stream ||
          prior?.through !== owner.through || prior?.revision !== owner.revision)) {
        store.transaction.abort();
        return;
      }
      function commit() {
        if (prior?.stream && prior.stream !== recovery.stream)
          store.delete(pendingRange(prior.stream));
        if (recovery.stream) store.delete(pendingRange(recovery.stream, recovery.through));
        if (!recovery.id || prior?.id !== recovery.id || prior.cartridge)
          store.put(cartridge, "cartridge");
        store.put(recovery.stream || null, "writer");
        store.put({game, name, ...recovery}, "current");
      }
      // A fix or tap can arrive while another tab is replaying the save.
      // Never discard receipts that the resuming tab did not see.
      if (prior?.stream && owner?.pendingCount !== undefined) {
        const count = store.count(pendingRange(prior.stream));
        count.onsuccess = () => {
          if (count.result !== owner.pendingCount) store.transaction.abort();
          else commit();
        };
      } else commit();
    };
    return () => undefined;
  });
}

// Check for progress without fetching the cartridge or its replay data.
export function hasSave() {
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

export function readSave() {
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
