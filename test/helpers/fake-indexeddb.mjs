class FakeRequest {
  constructor(result, fail) {
    this.result = result;
    this.error = fail;
  }
}

class FakeStore {
  constructor(database, name, keyPath) {
    this.database = database;
    this.name = name;
    this.keyPath = keyPath;
  }

  get(key) {
    const values = this.database.data[this.name];
    return dispatch(new FakeRequest(keyPathValue(this.keyPath, values.get(key))));
  }

  getAll() {
    const values = [...this.database.data[this.name].values()];
    return dispatch(new FakeRequest(values.map((item) => keyPathValue(this.keyPath, item))));
  }

  put(value, key) {
    const values = this.database.data[this.name];
    const stored = keyPathValue(this.keyPath, value);
    const storedKey = this.keyPath ? stored[this.keyPath] : key;
    if (!storedKey && storedKey !== 0) throw new Error("DataError");
    values.set(storedKey, stored);
    return new FakeRequest(storedKey);
  }

  delete(key) {
    this.database.data[this.name].delete(key);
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
  constructor(data) {
    this.data = data;
    this.objectStoreNames = { contains: (name) => name === "dictionaries" || name === "indexes" };
  }

  transaction(names) {
    const storeNames = Array.isArray(names) ? names : [names];
    const stores = Object.fromEntries(
      storeNames.map((name) => [name, new FakeStore(this, name, name === "dictionaries" ? "id" : "")])
    );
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
    this.data = { dictionaries: new Map(), indexes: new Map() };
  }

  open() {
    const database = new FakeDatabase(this.data);
    const request = new FakeRequest(database);
    queueMicrotask(() => {
      request.onupgradeneeded?.();
      request.onsuccess?.();
    });
    return request;
  }
}
