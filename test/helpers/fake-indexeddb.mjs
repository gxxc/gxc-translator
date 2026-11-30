class FakeRequest {
  constructor(result, fail) {
    this.result = result;
    this.error = fail;
  }
}

class FakeStore {
  constructor(database, name) {
    this.database = database;
    this.name = name;
    this.keyPath = database.keyPaths.get(name);
  }

  get values() {
    return this.database.stores.get(this.name);
  }

  get(key) {
    return dispatch(new FakeRequest(keyPathValue(this.keyPath, this.values.get(key))));
  }

  getAll() {
    const values = [...this.values.values()];
    return dispatch(new FakeRequest(values.map((item) => keyPathValue(this.keyPath, item))));
  }

  put(value, key) {
    const stored = keyPathValue(this.keyPath, value);
    const storedKey = this.keyPath ? stored[this.keyPath] : key;
    if (!storedKey && storedKey !== 0) throw new Error("DataError");
    this.values.set(storedKey, stored);
    return new FakeRequest(storedKey);
  }

  delete(key) {
    this.values.delete(key);
    return new FakeRequest(undefined);
  }
}

function keyPathValue(keyPath, value) {
  return value && typeof value === "object" ? { ...value } : value;
}

function dispatch(request) {
  queueMicrotask(() => {
    if (request.error) request.onerror?.();
    else request.onsuccess?.();
  });
  return request;
}

class FakeDatabase {
  constructor(record) {
    this.record = record;
    this.stores = record.stores;
    this.keyPaths = record.keyPaths;
    this.objectStoreNames = { contains: (name) => record.stores.has(name) };
  }

  get version() {
    return this.record.version;
  }

  createObjectStore(name, options = {}) {
    if (this.stores.has(name)) throw new Error(`object store ${name} already exists`);
    this.stores.set(name, new Map());
    this.keyPaths.set(name, options.keyPath || "");
    return { name };
  }

  transaction(names) {
    const storeNames = Array.isArray(names) ? names : [names];
    for (const name of storeNames) {
      if (!this.stores.has(name)) {
        throw new Error(
          "Failed to execute 'transaction' on 'IDBDatabase': One of the specified object stores was not found."
        );
      }
    }
    const stores = Object.fromEntries(storeNames.map((name) => [name, new FakeStore(this, name)]));
    const transaction = {
      objectStore: (name) => stores[name],
      objectStoreNames: stores,
      error: null
    };
    return new Proxy(transaction, {
      set(target, property, value) {
        target[property] = value;
        if (property === "oncomplete") queueMicrotask(() => value());
        return true;
      }
    });
  }

  close() {}
}

export class FakeIndexedDB {
  constructor() {
    this.databases = new Map();
  }

  open(name = "gxc-dictionary", version = 1) {
    const request = {};
    queueMicrotask(() => {
      const record = this.databases.get(name) || { version: 0, stores: new Map(), keyPaths: new Map() };
      this.databases.set(name, record);
      const database = new FakeDatabase(record);
      request.result = database;
      if (version > record.version) {
        record.version = version;
        request.onupgradeneeded?.({ oldVersion: 0, newVersion: version, target: request });
      }
      request.onsuccess?.();
    });
    return request;
  }
}
