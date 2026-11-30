import test from "node:test";
import assert from "node:assert/strict";
import { resolveAudio } from "../src/lib/audio.js";

const MP3 = "\\media\\english\\ameProns\\above1.mp3";

function reader(resources, options = {}) {
  return {
    audio: options.noAudio
      ? undefined
      : {
          resource: async (key) =>
            Object.prototype.hasOwnProperty.call(resources, key) ? resources[key] : null
        }
  };
}

function deps({ activeId = "", readers = {}, opened = [] } = {}) {
  return {
    openReader: async (id) => {
      opened.push(id);
      return readers[id] || null;
    },
    activeId: async () => activeId,
    opened
  };
}

const bytes = (text) => new TextEncoder().encode(text);

test("opens the reader of the requested dictionary id", async () => {
  const env = deps({
    activeId: "longman",
    readers: {
      longman: reader({ [MP3]: bytes("LONG") }),
      oxford: reader({ [MP3]: bytes("OXFO") })
    }
  });

  const result = await resolveAudio(
    { key: "sound://media/english/ameProns/above1.mp3", dictionaryId: "oxford" },
    env
  );

  assert.deepEqual(env.opened, ["oxford"]);
  assert.equal(result.ok, true);
  assert.equal(result.mime, "audio/mpeg");
  assert.equal(result.base64, "T1hGTw==");
});

test("falls back to the active dictionary when the request carries no id", async () => {
  const env = deps({
    activeId: "longman",
    readers: {
      longman: reader({ [MP3]: bytes("LONG") }),
      oxford: reader({ [MP3]: bytes("OXFO") })
    }
  });

  const result = await resolveAudio({ key: "sound://media/english/ameProns/above1.mp3" }, env);

  assert.deepEqual(env.opened, ["longman"]);
  assert.equal(result.base64, "TE9ORw==");
});

test("same-named keys in two dictionaries read their own audio", async () => {
  const env = deps({
    readers: {
      longman: reader({ [MP3]: bytes("LONG") }),
      oxford: reader({ [MP3]: bytes("OXFO") })
    }
  });

  const a = await resolveAudio({ key: "sound://media/english/ameProns/above1.mp3", dictionaryId: "longman" }, env);
  const b = await resolveAudio({ key: "sound://media/english/ameProns/above1.mp3", dictionaryId: "oxford" }, env);

  assert.equal(a.base64, "TE9ORw==");
  assert.equal(b.base64, "T1hGTw==");
  assert.notEqual(a.base64, b.base64);
});

test("reports missing dictionary when neither request nor active id provides one", async () => {
  const env = deps({ activeId: "" });
  const result = await resolveAudio({ key: "sound://media/english/ameProns/above1.mp3" }, env);

  assert.deepEqual(result, { ok: false, error: "没有当前词典" });
  assert.deepEqual(env.opened, []);
});

test("reports an unusable reader for the requested id", async () => {
  const env = deps({ activeId: "longman", readers: {} });
  const result = await resolveAudio(
    { key: "sound://media/english/ameProns/above1.mp3", dictionaryId: "oxford" },
    env
  );

  assert.deepEqual(env.opened, ["oxford"]);
  assert.deepEqual(result, { ok: false, error: "词典文件权限已失效，请到设置页重新授权" });
});

test("reports a dictionary without audio resources", async () => {
  const env = deps({
    readers: { longman: reader({}, { noAudio: true }) }
  });
  const result = await resolveAudio({ key: MP3, dictionaryId: "longman" }, env);

  assert.deepEqual(result, { ok: false, error: "当前词典没有发音资源" });
});

test("rejects unsupported audio formats", async () => {
  const env = deps({ readers: { longman: reader({}) } });
  const result = await resolveAudio({ key: "sound://media/english/ameProns/above1.wav", dictionaryId: "longman" }, env);

  assert.deepEqual(result, { ok: false, error: "不支持的音频格式" });
});

test("reports a missing audio resource", async () => {
  const env = deps({ readers: { longman: reader({}) } });
  const result = await resolveAudio({ key: MP3, dictionaryId: "longman" }, env);

  assert.deepEqual(result, { ok: false, error: "发音资源不存在" });
});
