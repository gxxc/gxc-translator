import { normalizeSettings, DICTIONARY_LIMIT, parseBulk } from "../lib/defaults.js";

const $ = (id) => document.getElementById(id);
let settings = normalizeSettings();
let flashTimer = null;
let termFlashTimer = null;
let endpointFlashTimer = null;

init();

async function init() {
  const stored = await chrome.storage.local.get("settings");
  settings = normalizeSettings(stored.settings);
  fill();

  $("addPersona").addEventListener("click", addPersona);
  $("addEndpoint").addEventListener("click", addEndpoint);
  $("keepAdd").addEventListener("click", addKeepTerm);
  $("keepInput").addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    addKeepTerm();
  });
  $("importTerms").addEventListener("click", importTerms);
  $("save").addEventListener("click", save);
}

function fill() {
  $("temperature").value = settings.temperature;
  $("targetLang").value = settings.targetLang;
  $("displayMode").value = settings.displayMode;
  $("pageEnabled").checked = settings.pageEnabled;
  $("selectionEnabled").checked = settings.selectionEnabled;
  $("batchSize").value = settings.batchSize;
  $("concurrency").value = settings.concurrency;
  renderEndpoints();
  renderPersonas();
  renderTerms();
}

function renderEndpoints() {
  const container = $("endpoints");
  container.textContent = "";

  settings.endpoints.forEach((endpoint, index) => {
    const card = document.createElement("div");
    card.className = "persona";

    const head = document.createElement("div");
    head.className = "persona-head";

    const radio = document.createElement("input");
    radio.type = "radio";
    radio.name = "activeEndpoint";
    radio.checked = endpoint.id === settings.activeEndpointId;
    radio.title = "设为默认接口";
    radio.addEventListener("change", () => {
      settings.activeEndpointId = endpoint.id;
      renderEndpoints();
    });

    const title = document.createElement("span");
    title.className = "endpoint-title";
    title.textContent = endpoint.model || `接口 ${index + 1}`;

    const testButton = document.createElement("button");
    testButton.type = "button";
    testButton.className = "secondary";
    testButton.textContent = "测试连接";

    const testResult = document.createElement("span");
    testResult.className = "hint";

    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "remove";
    remove.textContent = "删除";
    remove.addEventListener("click", () => dropEndpoint(endpoint));

    head.append(radio, title, testButton, testResult, remove);

    const addressRow = document.createElement("div");
    addressRow.className = "row";

    const urlLabel = document.createElement("label");
    const urlText = document.createElement("span");
    urlText.textContent = "接口地址";
    const urlInput = document.createElement("input");
    urlInput.value = endpoint.baseUrl;
    urlInput.placeholder = "https://api.openai.com/v1";
    urlInput.spellcheck = false;
    urlInput.addEventListener("input", () => {
      endpoint.baseUrl = urlInput.value;
    });
    urlLabel.append(urlText, urlInput);

    const modelLabel = document.createElement("label");
    const modelText = document.createElement("span");
    modelText.textContent = "模型";
    const modelInput = document.createElement("input");
    modelInput.value = endpoint.model;
    modelInput.placeholder = "gpt-4o-mini";
    modelInput.spellcheck = false;
    modelInput.addEventListener("input", () => {
      endpoint.model = modelInput.value;
      title.textContent = modelInput.value || `接口 ${index + 1}`;
    });
    modelLabel.append(modelText, modelInput);

    addressRow.append(urlLabel, modelLabel);

    const keyLabel = document.createElement("label");
    const keyText = document.createElement("span");
    keyText.textContent = "API Key";
    const keyInput = document.createElement("input");
    keyInput.type = "password";
    keyInput.value = endpoint.apiKey;
    keyInput.placeholder = "sk-...";
    keyInput.spellcheck = false;
    keyInput.addEventListener("input", () => {
      endpoint.apiKey = keyInput.value;
    });
    keyLabel.append(keyText, keyInput);

    testButton.addEventListener("click", () => testEndpoint(endpoint, testButton, testResult));

    card.append(head, addressRow, keyLabel);
    container.appendChild(card);
  });
}

function addEndpoint() {
  settings.endpoints.push({
    id: crypto.randomUUID(),
    baseUrl: "",
    apiKey: "",
    model: ""
  });
  renderEndpoints();
}

function dropEndpoint(endpoint) {
  if (endpoint.id === settings.activeEndpointId) {
    endpointFlash("正在使用的接口不能删除，请先切换默认接口", "error");
    return;
  }
  settings.endpoints = settings.endpoints.filter((item) => item.id !== endpoint.id);
  renderEndpoints();
  endpointFlash("已删除接口", "ok");
}

async function testEndpoint(endpoint, button, resultNode) {
  button.disabled = true;
  resultNode.textContent = "测试中…";
  resultNode.className = "hint";

  const response = await send({
    type: "gxc:test",
    settings: { ...readForm(), activeEndpointId: endpoint.id }
  });

  button.disabled = false;
  resultNode.textContent = response.ok ? `连接成功：${response.text}` : response.error || "连接失败";
  resultNode.className = `hint ${response.ok ? "ok" : "error"}`;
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

function renderTerms() {
  const keep = settings.dictionary.filter((term) => term.mode !== "translate");
  const trans = settings.dictionary.filter((term) => term.mode === "translate");

  $("termCount").textContent = `${settings.dictionary.length} / ${DICTIONARY_LIMIT}`;
  $("keepCount").textContent = keep.length;
  $("transCount").textContent = trans.length;

  const pending = trans.filter((term) => !term.target).length;
  const note = $("laneNote");
  note.textContent = pending
    ? `${pending} 条待填译文，填好后才会生效`
    : "在左侧点「→」把词升级到这里，再填写译文。";
  note.className = pending ? "hint lane-note pending-tag" : "hint lane-note";

  renderKeep(keep);
  renderTrans(trans);
}

function renderKeep(items) {
  const box = $("keepChips");
  box.textContent = "";

  if (items.length === 0) {
    const empty = document.createElement("span");
    empty.className = "hint";
    empty.textContent = "还没有词条";
    box.appendChild(empty);
    return;
  }

  for (const term of items) {
    const chip = document.createElement("span");
    chip.className = "chip";

    const label = document.createElement("span");
    label.textContent = term.source;

    const upgrade = document.createElement("button");
    upgrade.type = "button";
    upgrade.className = "chip-action";
    upgrade.textContent = "→";
    upgrade.title = "升级为固定翻译";
    upgrade.addEventListener("click", () => upgradeTerm(term));

    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "chip-action";
    remove.textContent = "×";
    remove.title = "删除";
    remove.addEventListener("click", () => dropTerm(term));

    chip.append(label, upgrade, remove);
    box.appendChild(chip);
  }
}

function renderTrans(items) {
  const box = $("transRows");
  box.textContent = "";

  if (items.length === 0) {
    const empty = document.createElement("span");
    empty.className = "hint";
    empty.textContent = "还没有词条";
    box.appendChild(empty);
    return;
  }

  for (const term of items) {
    const row = document.createElement("div");
    row.className = term.target ? "map-row" : "map-row pending";

    const label = document.createElement("span");
    label.className = "src";
    label.textContent = term.source;

    const input = document.createElement("input");
    input.value = term.target;
    input.placeholder = "译文（必填）";
    input.spellcheck = false;
    input.dataset.termId = term.id;
    input.addEventListener("input", () => {
      term.target = input.value;
    });
    input.addEventListener("change", renderTerms);

    const demote = document.createElement("button");
    demote.type = "button";
    demote.className = "chip-action";
    demote.textContent = "←";
    demote.title = "改回固定不翻译";
    demote.addEventListener("click", () => demoteTerm(term));

    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "chip-action";
    remove.textContent = "×";
    remove.title = "删除";
    remove.addEventListener("click", () => dropTerm(term));

    const actions = document.createElement("span");
    actions.className = "row-actions";
    actions.append(demote, remove);

    row.append(label, input, actions);
    box.appendChild(row);
  }
}

function upgradeTerm(term) {
  term.mode = "translate";
  renderTerms();
  const input = document.querySelector(`input[data-term-id="${term.id}"]`);
  if (input) input.focus();
}

function demoteTerm(term) {
  term.mode = "keep";
  term.target = "";
  renderTerms();
}

function dropTerm(term) {
  settings.dictionary = settings.dictionary.filter((item) => item.id !== term.id);
  renderTerms();
}

function addKeepTerm() {
  const value = $("keepInput").value.trim();
  if (!value) return;

  if (settings.dictionary.some((item) => item.source.toLowerCase() === value.toLowerCase())) {
    termFlash("这个词已在术语库中");
    return;
  }
  if (settings.dictionary.length >= DICTIONARY_LIMIT) {
    termFlash(`术语库最多 ${DICTIONARY_LIMIT} 条`);
    return;
  }

  settings.dictionary.push({ id: crypto.randomUUID(), source: value, target: "", mode: "keep" });
  $("keepInput").value = "";
  renderTerms();
}

function importTerms() {
  const existing = new Set(settings.dictionary.map((term) => term.source.toLowerCase()));
  let added = 0;
  let duplicate = 0;

  for (const { source, target } of parseBulk($("bulk").value)) {
    const key = source.toLowerCase();
    if (existing.has(key)) {
      duplicate += 1;
      continue;
    }
    if (settings.dictionary.length >= DICTIONARY_LIMIT) break;

    existing.add(key);
    settings.dictionary.push({
      id: crypto.randomUUID(),
      source,
      target,
      mode: target ? "translate" : "keep"
    });
    added += 1;
  }

  $("bulk").value = "";
  renderTerms();
  termFlash(duplicate > 0 ? `导入 ${added} 条，跳过重复 ${duplicate} 条` : `导入 ${added} 条`);
}

function readForm() {
  return {
    ...settings,
    temperature: Number($("temperature").value) || 0,
    targetLang: $("targetLang").value.trim() || "简体中文",
    displayMode: $("displayMode").value,
    pageEnabled: $("pageEnabled").checked,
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

function termFlash(text) {
  const node = $("termHint");
  node.textContent = text;
  node.className = "hint ok";
  clearTimeout(termFlashTimer);
  termFlashTimer = setTimeout(() => {
    node.textContent = "";
    node.className = "hint";
  }, 2000);
}

function endpointFlash(text, kind) {
  const node = $("endpointHint");
  node.textContent = text;
  node.className = `hint ${kind}`.trim();
  clearTimeout(endpointFlashTimer);
  endpointFlashTimer = setTimeout(() => {
    node.textContent = "";
    node.className = "hint";
  }, 2400);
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
