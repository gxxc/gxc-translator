import { normalizeSettings } from "../lib/defaults.js";

const $ = (id) => document.getElementById(id);
let settings = normalizeSettings();
let flashTimer = null;

init();

async function init() {
  const stored = await chrome.storage.local.get("settings");
  settings = normalizeSettings(stored.settings);
  fill();

  $("addPersona").addEventListener("click", addPersona);
  $("save").addEventListener("click", save);
  $("test").addEventListener("click", test);
}

function fill() {
  $("baseUrl").value = settings.baseUrl;
  $("apiKey").value = settings.apiKey;
  $("model").value = settings.model;
  $("temperature").value = settings.temperature;
  $("targetLang").value = settings.targetLang;
  $("displayMode").value = settings.displayMode;
  $("selectionEnabled").checked = settings.selectionEnabled;
  $("batchSize").value = settings.batchSize;
  $("concurrency").value = settings.concurrency;
  renderPersonas();
}

function renderPersonas() {
  const container = $("personas");
  container.textContent = "";

  settings.personas.forEach((persona) => {
    const card = document.createElement("div");
    card.className = "persona";

    const head = document.createElement("div");
    head.className = "persona-head";

    const radio = document.createElement("input");
    radio.type = "radio";
    radio.name = "activePersona";
    radio.checked = persona.id === settings.activePersonaId;
    radio.title = "设为默认人设";
    radio.addEventListener("change", () => {
      settings.activePersonaId = persona.id;
    });

    const name = document.createElement("input");
    name.className = "persona-name";
    name.value = persona.name;
    name.placeholder = "人设名称";
    name.addEventListener("input", () => {
      persona.name = name.value;
    });

    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "remove";
    remove.textContent = "删除";
    remove.disabled = settings.personas.length === 1;
    remove.addEventListener("click", () => {
      if (settings.personas.length === 1) return;
      settings.personas = settings.personas.filter((item) => item.id !== persona.id);
      if (settings.activePersonaId === persona.id) {
        settings.activePersonaId = settings.personas[0].id;
      }
      renderPersonas();
    });

    const prompt = document.createElement("textarea");
    prompt.rows = 4;
    prompt.value = persona.prompt;
    prompt.placeholder = "翻译风格与要求，例如：保持技术术语英文原文，语气简洁。";
    prompt.addEventListener("input", () => {
      persona.prompt = prompt.value;
    });

    head.append(radio, name, remove);
    card.append(head, prompt);
    container.appendChild(card);
  });
}

function addPersona() {
  settings.personas.push({
    id: crypto.randomUUID(),
    name: "新人设",
    prompt: ""
  });
  renderPersonas();
}

function readForm() {
  return {
    ...settings,
    baseUrl: $("baseUrl").value.trim(),
    apiKey: $("apiKey").value.trim(),
    model: $("model").value.trim(),
    temperature: Number($("temperature").value) || 0,
    targetLang: $("targetLang").value.trim() || "简体中文",
    displayMode: $("displayMode").value,
    selectionEnabled: $("selectionEnabled").checked,
    batchSize: Number($("batchSize").value) || 8,
    concurrency: Number($("concurrency").value) || 3
  };
}

async function save() {
  settings = normalizeSettings(readForm());
  await chrome.storage.local.set({ settings });
  fill();
  flash("已保存");
}

async function test() {
  const button = $("test");
  button.disabled = true;
  setTest("测试中…", "");

  const response = await send({ type: "gxc:test", settings: readForm() });
  button.disabled = false;

  if (response.ok) {
    setTest(`连接成功：${response.text}`, "ok");
  } else {
    setTest(response.error || "连接失败", "error");
  }
}

function setTest(text, kind) {
  const node = $("testResult");
  node.textContent = text;
  node.className = `hint ${kind}`.trim();
}

function flash(text) {
  const node = $("saveHint");
  node.textContent = text;
  node.className = "hint ok";
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => {
    node.textContent = "";
    node.className = "hint";
  }, 2000);
}

function send(message) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(message, (response) => {
      if (chrome.runtime.lastError) {
        resolve({ ok: false, error: chrome.runtime.lastError.message });
      } else {
        resolve(response || { ok: false, error: "扩展后台无响应" });
      }
    });
  });
}