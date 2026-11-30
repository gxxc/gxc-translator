import { normalizeSettings, DICTIONARY_LIMIT, parseBulk } from "../lib/defaults.js";
import { formatSize, pairDictionaryFiles } from "../lib/dictionaries.js";
import { openMdict } from "../lib/mdict.js";
import { createDictionaryStore } from "../lib/dictionary-store.js";
import { createImporter, STAGES } from "../lib/dictionary-import.js";
import { canActivate, describeDictionary, sortDictionaries } from "../lib/dictionary-view.js";
import { detectDictionaryFormat } from "../lib/dictionary-format.js";

const $ = (id) => document.getElementById(id);
let settings = normalizeSettings();
let flashTimer = null;
let termFlashTimer = null;
let endpointFlashTimer = null;
let dictionaryEntries = [];
let dictionaryStore = null;
let importDictionary = null;
let importController = null;
let selectedDictionaryKeys = new Set();
let pickedDirectory = null;
let openEndpointId = null;
let openDictionaryId = null;
let openPersonaId = null;

init();

async function init() {
  bindControls();
  bindSectionNav();
  const stored = await chrome.storage.local.get("settings");
  settings = normalizeSettings(stored.settings);
  dictionaryStore = createDictionaryStore();
  importDictionary = createImporter({ store: dictionaryStore });
  fill();
  await dictionaryStore
    .pruneDuplicates()
    .then(() => renderStoredDictionaries())
    .catch((error) => setDictionaryHint(error.message || "词典存储不可用", "error"));
}

function bindControls() {
  $("addPersona").addEventListener("click", addPersona);
  $("addEndpoint").addEventListener("click", addEndpoint);
  $("keepAdd").addEventListener("click", addKeepTerm);
  $("keepInput").addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    addKeepTerm();
  });
  $("importTerms").addEventListener("click", importTerms);
  $("rescanDictionary").addEventListener("click", () => rescanCurrentDictionary());
  $("pickDictionary").addEventListener("click", pickDictionaryDirectory);
  $("cancelDictionary").addEventListener("click", cancelDictionaryConfirm);
  $("confirmDictionary").addEventListener("click", confirmDictionary);
  $("cancelDictionaryImport").addEventListener("click", cancelDictionaryImport);
  $("aiFallback").addEventListener("change", saveAiFallback);
  $("save").addEventListener("click", save);
}

function bindSectionNav() {
  const links = [...(document.querySelectorAll?.(".section-nav a") ?? [])];
  if (!links.length) return;

  const sections = links
    .map((link) => ({ link, node: document.getElementById(link.hash.slice(1)) }))
    .filter((item) => item.node);
  if (!sections.length) return;

  const setActive = (active) => {
    for (const { link } of sections) link.classList.toggle("active", link === active);
  };

  const sync = () => {
    let current = sections[0].link;
    for (const { link, node } of sections) {
      if (node.getBoundingClientRect().top <= 120) current = link;
    }
    const bottom =
      window.scrollY > 0 &&
      window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
    if (bottom) current = sections[sections.length - 1].link;
    setActive(current);
  };

  window.addEventListener("scroll", sync, { passive: true });
  sync();
}

function fill() {
  $("targetLang").value = settings.targetLang;
  $("displayMode").value = settings.displayMode;
  $("pageEnabled").checked = settings.pageEnabled;
  $("selectionEnabled").checked = settings.selectionEnabled;
  $("batchSize").value = settings.batchSize;
  $("concurrency").value = settings.concurrency;
  $("aiFallback").checked = settings.aiFallback;
  renderEndpoints();
  renderPersonas();
  renderTerms();
}

function renderEndpoints() {
  const container = $("endpoints");
  container.textContent = "";

  settings.endpoints.forEach((endpoint, index) => {
    const open = endpoint.id === openEndpointId;
    const card = document.createElement("div");
    card.className = open ? "persona endpoint open" : "persona endpoint";
    card.dataset.id = endpoint.id;

    const head = document.createElement("div");
    head.className = "persona-head endpoint-head";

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

    const badge = document.createElement("span");
    badge.className = "endpoint-badge";
    badge.textContent = "默认";
    badge.hidden = endpoint.id !== settings.activeEndpointId;

    const testButton = document.createElement("button");
    testButton.type = "button";
    testButton.className = "secondary";
    testButton.textContent = "测试连接";

    const testResult = document.createElement("span");
    testResult.className = "hint";

    const toggle = document.createElement("span");
    toggle.className = "endpoint-toggle";
    toggle.textContent = open ? "▾" : "▸";

    head.append(radio, title, badge, testResult, testButton, toggle);
    head.addEventListener("click", (event) => {
      if (event.target.closest("input, button")) return;
      openEndpointId = open ? null : endpoint.id;
      renderEndpoints();
    });
    testButton.addEventListener("click", () => testEndpoint(endpoint, testButton, testResult));

    card.append(head);

    if (!open) {
      container.appendChild(card);
      return;
    }

    const detail = document.createElement("div");
    detail.className = "endpoint-detail";

    const actions = document.createElement("div");
    actions.className = "endpoint-actions";

    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "remove";
    remove.textContent = "删除";
    remove.addEventListener("click", () => dropEndpoint(endpoint));

    actions.append(remove);

    const addressRow = document.createElement("div");
    addressRow.className = "row";

    const urlLabel = document.createElement("label");
    const urlText = document.createElement("span");
    urlText.textContent = "接口地址";
    const urlInput = document.createElement("input");
    urlInput.value = endpoint.baseUrl;
    urlInput.placeholder = "https://api.openai.com/v1";
    urlInput.spellcheck = false;
    urlInput.dataset.field = "baseUrl";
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

    const tempLabel = document.createElement("label");
    tempLabel.className = "narrow";
    const tempText = document.createElement("span");
    tempText.textContent = "温度";
    const tempInput = document.createElement("input");
    tempInput.type = "number";
    tempInput.min = "0";
    tempInput.max = "2";
    tempInput.step = "0.1";
    tempInput.value = endpoint.temperature;
    tempInput.dataset.field = "temperature";
    tempInput.addEventListener("input", () => {
      endpoint.temperature = Number(tempInput.value) || 0;
    });
    tempLabel.append(tempText, tempInput);

    addressRow.append(urlLabel, modelLabel, tempLabel);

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

    detail.append(actions, addressRow, keyLabel);
    card.append(detail);
    container.appendChild(card);
  });
}

function addEndpoint() {
  const endpoint = {
    id: crypto.randomUUID(),
    baseUrl: "",
    apiKey: "",
    model: "",
    temperature: 0.3
  };
  settings.endpoints.push(endpoint);
  openEndpointId = endpoint.id;
  renderEndpoints();
  const card = $("endpoints").querySelector(`.endpoint[data-id="${endpoint.id}"]`);
  card?.querySelector('input[data-field="baseUrl"]')?.focus();
}

function dropEndpoint(endpoint) {
  if (endpoint.id === settings.activeEndpointId) {
    endpointFlash("正在使用的接口不能删除，请先切换默认接口", "error");
    return;
  }
  openEndpointId = null;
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
    const open = persona.id === openPersonaId;
    const card = document.createElement("div");
    card.className = ["persona persona-item", open ? "open" : ""].filter(Boolean).join(" ");
    card.dataset.id = persona.id;

    const head = document.createElement("div");
    head.className = "persona-head persona-item-head";

    const radio = document.createElement("input");
    radio.type = "radio";
    radio.name = "activePersona";
    radio.checked = persona.id === settings.activePersonaId;
    radio.title = "设为默认人设";
    radio.addEventListener("change", () => {
      settings.activePersonaId = persona.id;
      renderPersonas();
    });

    const title = document.createElement("span");
    title.className = "persona-title";
    title.textContent = persona.name || "未命名人设";

    const badge = document.createElement("span");
    badge.className = "persona-badge";
    badge.textContent = "默认";
    badge.hidden = persona.id !== settings.activePersonaId;

    const toggle = document.createElement("span");
    toggle.className = "persona-toggle";
    toggle.textContent = open ? "▾" : "▸";

    head.append(radio, title, badge, toggle);
    head.addEventListener("click", (event) => {
      if (event.target.closest("input, button")) return;
      openPersonaId = open ? null : persona.id;
      renderPersonas();
    });

    card.append(head);

    if (!open) {
      container.appendChild(card);
      return;
    }

    const detail = document.createElement("div");
    detail.className = "persona-detail";

    const actions = document.createElement("div");
    actions.className = "persona-actions";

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
      openPersonaId = null;
      renderPersonas();
    });
    actions.append(remove);

    const nameLabel = document.createElement("label");
    const nameText = document.createElement("span");
    nameText.textContent = "人设名称";
    const nameInput = document.createElement("input");
    nameInput.value = persona.name;
    nameInput.placeholder = "人设名称";
    nameInput.dataset.field = "name";
    nameInput.addEventListener("input", () => {
      persona.name = nameInput.value;
      title.textContent = nameInput.value || "未命名人设";
    });
    nameLabel.append(nameText, nameInput);

    const prompt = document.createElement("textarea");
    prompt.rows = 4;
    prompt.value = persona.prompt;
    prompt.placeholder = "翻译风格与要求，例如：保持技术术语英文原文，语气简洁。";
    prompt.addEventListener("input", () => {
      persona.prompt = prompt.value;
    });

    detail.append(actions, nameLabel, prompt);
    card.append(detail);
    container.appendChild(card);
  });
}

function addPersona() {
  const persona = {
    id: crypto.randomUUID(),
    name: "新人设",
    prompt: ""
  };
  settings.personas.push(persona);
  openPersonaId = persona.id;
  renderPersonas();
  const card = $("personas").querySelector(`.persona-item[data-id="${persona.id}"]`);
  card?.querySelector('input[data-field="name"]')?.focus();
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

async function pickDictionaryDirectory() {
  let directory;
  try {
    directory = await window.showDirectoryPicker({ mode: "read" });
  } catch (error) {
    resetDictionarySelection(error.name === "AbortError" ? "已取消选择目录" : "无法选择目录");
    return;
  }
  pickedDirectory = directory;

  $("dictionaryHint").textContent = "正在读取目录…";
  $("dictionaryHint").className = "hint";
  $("dictionaryPath").value = directory.name;
  const directFiles = [];
  try {
    for await (const handle of directory.values()) {
      if (handle.kind === "file") directFiles.push(await handle.getFile());
    }
  } catch (error) {
    resetDictionarySelection(error.name === "NotAllowedError" ? "没有读取所选目录的权限" : "读取目录失败");
    return;
  }

  const pairs = pairDictionaryFiles(directFiles);
  if (pairs.length === 0) {
    resetDictionarySelection("当前目录没有 .mdx/.mdd，请选择具体词典文件夹。根目录那一层通常只有子文件夹，没有词典文件。", "error");
    return;
  }

  const probed = [];
  for (const pair of pairs) {
    probed.push(await probeDictionaryPair(directory, pair));
  }

  if (probed.every((entry) => !entry.supported)) {
    resetDictionarySelection(describeProbeFailure(probed), "error");
    renderDictionaryEntries(probed);
    return;
  }

  dictionaryEntries = probed;
  selectedDictionaryKeys = new Set(probed.filter((entry) => entry.supported).map((entry) => entry.key));
  renderDictionaryEntries();
  showDictionaryConfirm(probed.length === 1);
}

function describeProbeFailure(entries) {
  const errors = [...new Set(entries.map((entry) => entry.probeError).filter(Boolean))];
  if (errors.length > 0) return `读取词典失败：${errors.join("；")}`;
  return "无法读取词典文件，请换一个目录或文件重试。";
}

function renderDictionaryEntries(entries = dictionaryEntries) {
  const box = $("dictionaryResults");
  box.textContent = "";

  for (const entry of entries) {
    const item = document.createElement("div");
    item.className = entry.supported ? "dictionary-item" : "dictionary-item unsupported";

    const label = document.createElement("label");
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.value = entry.key;
    checkbox.checked = selectedDictionaryKeys.has(entry.key);
    checkbox.disabled = !entry.supported;
    checkbox.addEventListener("change", () => {
      if (checkbox.checked) selectedDictionaryKeys.add(entry.key);
      else selectedDictionaryKeys.delete(entry.key);
    });

    const name = document.createElement("span");
    name.className = "dictionary-name";
    name.textContent = entry.name;

    const status = document.createElement("span");
    status.className = "hint";
    status.textContent = entry.supported
      ? entry.format === "generic"
        ? "可导入（通用渲染）"
        : "可导入"
      : "读取失败";

    label.append(checkbox, name, status);

    const detail = document.createElement("div");
    detail.className = "hint";
    detail.textContent = [
      `MDX：${entry.mdx.name}（${formatSize(entry.mdx.size)}）`,
      entry.mdd ? `MDD：${entry.mdd.name}（${formatSize(entry.mdd.size)}）` : "MDD：无",
      entry.audio ? "音频：有" : "音频：无",
      entry.probeError ? `读取失败：${entry.probeError}` : ""
    ].filter(Boolean).join(" · ");

    item.append(label, detail);
    box.appendChild(item);
  }
}

function showDictionaryConfirm(immediate) {
  const selected = dictionaryEntries.filter((entry) => entry.supported && selectedDictionaryKeys.has(entry.key));
  if (selected.length === 0) {
    resetDictionarySelection("请至少选择一本支持格式的词典", "error");
    return;
  }
  $("dictionaryConfirm").hidden = false;
  $("confirmDictionary").textContent = immediate
    ? `确认导入：${selected[0].name}`
    : `导入（已选 ${selected.length} 本）`;
  $("confirmDictionary").disabled = false;
}

function resetDictionarySelection(message, kind = "") {
  dictionaryEntries = [];
  selectedDictionaryKeys = new Set();
  $("dictionaryResults").textContent = "";
  $("dictionaryConfirm").hidden = true;
  $("confirmDictionary").disabled = false;
  $("dictionaryHint").textContent = message;
  $("dictionaryHint").className = `hint ${kind}`.trim();
}

function cancelDictionaryConfirm() {
  resetDictionarySelection("已取消，未写入任何存储", "ok");
}

async function confirmDictionary() {
  if (importController) return;
  const selected = dictionaryEntries.filter((entry) => entry.supported && selectedDictionaryKeys.has(entry.key));
  if (selected.length === 0) return;

  $("dictionaryConfirm").hidden = true;
  $("confirmDictionary").disabled = true;
  $("cancelDictionary").disabled = true;
  $("dictionaryProgress").hidden = false;
  $("dictionaryProgressBar").style.width = "0%";
  $("dictionaryStage").textContent = "准备导入…";
  $("dictionaryHint").textContent = "";
  importController = new AbortController();

  try {
    const existing = await dictionaryStore.list().catch(() => []);
    let lastImportedId = "";
    for (const entry of selected) {
      const same = existing.find(
        (item) =>
          String(item.mdxName || "").toLowerCase() === entry.mdx.name.toLowerCase() &&
          Number(item.mdxSize) === entry.mdx.size
      );
      const id = same?.id || crypto.randomUUID();
      await importDictionary(
        {
          id,
          name: entry.name,
          mdxHandle: entry.mdxHandle,
          mddHandle: entry.mddHandle,
          dirHandle: pickedDirectory,
          mdxSize: entry.mdx.size,
          mddSize: entry.mdd?.size || 0,
          format: entry.format,
          pathNote: $("dictionaryPath").value.trim() || entry.key
        },
        {
          onProgress: renderDictionaryProgress,
          signal: importController.signal
        }
      );
      lastImportedId = id;
    }
    openDictionaryId = lastImportedId;
    await renderStoredDictionaries();
    $("dictionaryHint").textContent = "导入完成";
    $("dictionaryHint").className = "hint ok";
  } catch (error) {
    const canceled = error.name === "AbortError";
    $("dictionaryHint").textContent = canceled ? "导入已取消" : error.message || "导入失败";
    $("dictionaryHint").className = `hint ${canceled ? "" : "error"}`.trim();
    await renderStoredDictionaries();
  } finally {
    importController = null;
    $("dictionaryProgress").hidden = true;
    $("confirmDictionary").disabled = false;
    $("cancelDictionary").disabled = false;
    dictionaryEntries = [];
    selectedDictionaryKeys = new Set();
    $("dictionaryResults").textContent = "";
  }
}

async function cancelDictionaryImport() {
  if (importController) {
    importController.abort();
    $("dictionaryStage").textContent = "正在取消…";
  }
}

function renderDictionaryProgress(progress) {
  const percent = Math.max(0, Math.min(100, Math.round(progress.percent || 0)));
  $("dictionaryProgressBar").style.width = `${percent}%`;
  $("dictionaryPercent").textContent = `${percent}%`;
  $("dictionaryStage").textContent = STAGES.includes(progress.stage) ? progress.stage : progress.stage || "";
}

function renderDirectAiItem(activeId) {
  const item = document.createElement("div");
  item.className = ["dictionary-item stored", activeId === "" ? "active" : ""].filter(Boolean).join(" ");
  item.dataset.id = "direct-ai";
  item.dataset.directAi = "true";

  const head = document.createElement("div");
  head.className = "dictionary-head";

  const radio = document.createElement("input");
  radio.type = "radio";
  radio.name = "activeDictionary";
  radio.checked = activeId === "";
  radio.addEventListener("change", () => activateDictionary(""));

  const name = document.createElement("span");
  name.className = "dictionary-name";
  name.textContent = "不用本地词典";

  const badge = document.createElement("span");
  badge.className = "dictionary-badge";
  badge.textContent = "当前";
  badge.hidden = activeId !== "";

  head.append(radio, name, badge);
  item.appendChild(head);
  return item;
}

async function renderStoredDictionaries() {
  const box = $("storedDictionaries");
  box.textContent = "";
  const dictionaries = await dictionaryStore.list();
  settings.activeDictionaryId = await dictionaryStore.activeId();
  const sorted = sortDictionaries(dictionaries, settings.activeDictionaryId);
  box.appendChild(renderDirectAiItem(settings.activeDictionaryId));

  if (dictionaries.length === 0) {
    const empty = document.createElement("p");
    empty.className = "hint";
    empty.textContent = "尚未导入本地词典。";
    box.appendChild(empty);
    return;
  }

  for (const dictionary of sorted) {
    const view = describeDictionary(dictionary);
    const open = dictionary.id === openDictionaryId;
    const item = document.createElement("div");
    item.className = [
      "dictionary-item stored",
      dictionary.id === settings.activeDictionaryId ? "active" : "",
      open ? "open" : ""
    ]
      .filter(Boolean)
      .join(" ");
    item.dataset.id = dictionary.id;

    const head = document.createElement("div");
    head.className = "dictionary-head";
    const radio = document.createElement("input");
    radio.type = "radio";
    radio.name = "activeDictionary";
    radio.checked = dictionary.id === settings.activeDictionaryId;
    radio.disabled = !canActivate(dictionary);
    radio.addEventListener("change", async () => {
      await dictionaryStore.setActive(dictionary.id);
      settings.activeDictionaryId = dictionary.id;
      renderStoredDictionaries();
    });

    const name = document.createElement("span");
    name.className = "dictionary-name";
    name.textContent = dictionary.name;

    const badge = document.createElement("span");
    badge.className = "dictionary-badge";
    badge.textContent = "当前";
    badge.hidden = dictionary.id !== settings.activeDictionaryId;

    const toggle = document.createElement("span");
    toggle.className = "dictionary-toggle";
    toggle.textContent = open ? "▾" : "▸";

    head.append(radio, name, badge, toggle);
    head.addEventListener("click", (event) => {
      if (event.target.closest("input, button")) return;
      openDictionaryId = open ? null : dictionary.id;
      renderStoredDictionaries();
    });

    item.appendChild(head);

    if (!open) {
      box.appendChild(item);
      continue;
    }

    const detail = document.createElement("div");
    detail.className = "dictionary-detail";

    const files = document.createElement("div");
    files.className = "dictionary-files hint";
    files.textContent = [
      view.files,
      view.summary,
      view.audio,
      new Date(dictionary.importedAt).toLocaleString()
    ].join(" · ");

    const status = document.createElement("div");
    status.className = `dictionary-status ${view.status === "ok" ? "" : "warning"}`.trim();
    status.textContent = view.statusText;

    const note = document.createElement("label");
    note.className = "dictionary-note";
    const noteText = document.createElement("span");
    noteText.textContent = "来源备注（仅显示，不用于读取）";
    const noteInput = document.createElement("input");
    noteInput.value = dictionary.pathNote || "";
    noteInput.placeholder = "填目录名或完整路径";
    noteInput.spellcheck = false;
    const noteAction = document.createElement("button");
    noteAction.type = "button";
    noteAction.className = "secondary";
    noteAction.textContent = "保存备注";
    noteAction.addEventListener("click", async () => {
      await dictionaryStore.update(dictionary.id, { pathNote: noteInput.value.trim() });
      await renderStoredDictionaries();
    });
    note.append(noteText, noteInput, noteAction);

    const imported = document.createElement("div");
    imported.className = "hint";
    imported.textContent = `导入时间：${new Date(dictionary.importedAt).toLocaleString()}`;

    const actions = document.createElement("div");
    actions.className = "dictionary-row-actions";
    const setActiveButton = document.createElement("button");
    setActiveButton.type = "button";
    setActiveButton.className = "secondary";
    setActiveButton.textContent = dictionary.id === settings.activeDictionaryId ? "当前词典" : "设为当前";
    setActiveButton.disabled = !canActivate(dictionary) || dictionary.id === settings.activeDictionaryId;
    setActiveButton.addEventListener("click", () => activateDictionary(dictionary.id));

    const reauthorize = document.createElement("button");
    reauthorize.type = "button";
    reauthorize.className = "secondary";
    reauthorize.textContent = "重新授权";
    reauthorize.addEventListener("click", () => reauthorizeDictionary(dictionary));

    const rescan = document.createElement("button");
    rescan.type = "button";
    rescan.className = "secondary";
    rescan.textContent = "重新扫描";
    rescan.addEventListener("click", () => rescanDictionary(dictionary.id));

    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "secondary";
    remove.textContent = "移除";
    remove.addEventListener("click", () => removeDictionary(dictionary.id));

    actions.append(setActiveButton, reauthorize, rescan, remove);

    detail.append(status, files, note, actions, imported);
    item.appendChild(detail);
    box.appendChild(item);
  }
}

async function activateDictionary(id) {
  try {
    if (id) await dictionaryStore.setActive(id);
    else await dictionaryStore.clearActive();
    settings.activeDictionaryId = id;
    await renderStoredDictionaries();
  } catch (error) {
    setDictionaryHint(error.message || "切换词典失败", "error");
  }
}

async function removeDictionary(id) {
  try {
    await dictionaryStore.remove(id);
    openDictionaryId = null;
    settings.activeDictionaryId = await dictionaryStore.activeId();
    await renderStoredDictionaries();
  } catch (error) {
    setDictionaryHint(error.message || "移除词典失败", "error");
  }
}

async function reauthorizeDictionary(dictionary) {
  try {
    const handles = [dictionary.mdxHandle, dictionary.mddHandle].filter(Boolean);
    if (handles.length === 0) throw new Error("缺少文件句柄，请重新选择词典目录");
    for (const handle of handles) {
      const permission = await handle.requestPermission({ mode: "read" });
      if (permission !== "granted") throw new Error("未授予文件读取权限");
    }
    await dictionaryStore.update(dictionary.id, { status: "ok", verifiedAt: Date.now() });
    await renderStoredDictionaries();
    setDictionaryHint("已重新授权", "ok");
  } catch (error) {
    setDictionaryHint(error.message || "重新授权失败", "error");
  }
}

async function rescanCurrentDictionary() {
  const id = settings.activeDictionaryId || (await dictionaryStore.activeId());
  if (!id) {
    setDictionaryHint("没有当前词典，请先导入", "error");
    return;
  }
  await rescanDictionary(id);
}

async function rescanDictionary(id) {
  if (importController) return;
  const dictionary = await dictionaryStore.get(id).catch(() => null);
  const directory = dictionary?.dirHandle;
  const permitted =
    directory &&
    typeof directory.queryPermission === "function" &&
    (await directory.queryPermission({ mode: "read" })) === "granted";

  if (!directory || !permitted) {
    setDictionaryHint("请重新选择词典目录", "error");
    await pickDictionaryDirectory();
    return;
  }

  setDictionaryHint("正在重新扫描…");
  const files = [];
  try {
    for await (const handle of directory.values()) {
      if (handle.kind === "file") files.push(await handle.getFile());
    }
  } catch (error) {
    setDictionaryHint(error.message || "读取目录失败", "error");
    return;
  }

  const mdxName = String(dictionary.mdxName || "").toLowerCase();
  const mddName = String(dictionary.mddName || "").toLowerCase();
  const pair = pairDictionaryFiles(files).find(
    (entry) =>
      entry.mdx.name.toLowerCase() === mdxName &&
      (!mddName || entry.mdd?.name.toLowerCase() === mddName)
  );

  if (!pair) {
    setDictionaryHint("目录里没有同名 MDX/MDD 文件", "error");
    return;
  }

  const probed = await probeDictionaryPair(directory, pair);
  if (!probed?.supported) {
    setDictionaryHint(probed?.probeError || "读取词典失败，无法重新扫描", "error");
    return;
  }

  try {
    $("dictionaryProgress").hidden = false;
    $("dictionaryProgressBar").style.width = "0%";
    $("dictionaryStage").textContent = "准备导入…";
    importController = new AbortController();
    await importDictionary(
      {
        id,
        name: dictionary.name,
        mdxHandle: probed.mdxHandle,
        mddHandle: probed.mddHandle,
        dirHandle: directory,
        mdxSize: probed.mdx.size,
        mddSize: probed.mdd?.size || 0,
        format: probed.format,
        pathNote: dictionary.pathNote || ""
      },
      { onProgress: renderDictionaryProgress, signal: importController.signal, preserveExisting: true }
    );
    await renderStoredDictionaries();
    setDictionaryHint("重新扫描完成", "ok");
  } catch (error) {
    const canceled = error.name === "AbortError";
    setDictionaryHint(canceled ? "重新扫描已取消" : error.message || "重新扫描失败", canceled ? "" : "error");
  } finally {
    importController = null;
    $("dictionaryProgress").hidden = true;
  }
}

async function probeDictionaryPair(directory, entry) {
  let format = "";
  let probeError = "";
  let mdxHandle = null;
  let mddHandle = null;
  try {
    mdxHandle = await directory.getFileHandle(entry.mdx.name);
    mddHandle = entry.mdd ? await directory.getFileHandle(entry.mdd.name) : null;
    format = await detectDictionaryFormat(await openMdict(await mdxHandle.getFile()));
  } catch (error) {
    probeError = error.message || "读取 MDX 失败";
  }
  return { ...entry, mdxHandle, mddHandle, format, supported: !probeError, probeError };
}

function setDictionaryHint(text, kind = "") {
  $("dictionaryHint").textContent = text;
  $("dictionaryHint").className = `hint ${kind}`.trim();
}

async function saveAiFallback(event) {
  settings.aiFallback = event.target.checked;
  const stored = await chrome.storage.local.get("settings");
  settings = normalizeSettings({ ...stored.settings, ...settings, aiFallback: settings.aiFallback });
  await chrome.storage.local.set({ settings });
  $("aiFallback").checked = settings.aiFallback;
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
