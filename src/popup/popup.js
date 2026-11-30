import { normalizeSettings } from "../lib/defaults.js";
import { canActivate, dictionaryOptions, resolveSelection } from "../lib/dictionary-view.js";
import { createDictionaryStore } from "../lib/dictionary-store.js";

const $ = (id) => document.getElementById(id);
const dictionaryStore = createDictionaryStore();
let settings = normalizeSettings();
let activeDictionaryId = "";
let statusTimer = null;

init();

async function init() {
  const stored = await chrome.storage.local.get("settings");
  settings = normalizeSettings(stored.settings);
  activeDictionaryId = settings.activeDictionaryId;
  render();
  await renderDictionaries();

  $("endpointSelect").addEventListener("change", (event) => {
    settings.activeEndpointId = event.target.value;
    persist();
    setStatus("已切换接口");
  });
  $("dictionarySelect").addEventListener("change", (event) => {
    switchDictionary(event.target.value);
  });
  $("pageEnabled").addEventListener("change", (event) => {
    toggle("pageEnabled", event.target.checked);
  });
  $("selectionEnabled").addEventListener("change", (event) => {
    toggle("selectionEnabled", event.target.checked);
  });
  $("selectionAuto").addEventListener("change", (event) => {
    toggle("selectionAuto", event.target.checked);
  });
  $("options").addEventListener("click", () => {
    chrome.runtime.openOptionsPage();
    window.close();
  });
}

function render() {
  const select = $("endpointSelect");
  select.textContent = "";
  settings.endpoints.forEach((endpoint) => {
    const option = document.createElement("option");
    option.value = endpoint.id;
    option.textContent = endpoint.model || "未配置模型";
    select.appendChild(option);
  });
  select.value = settings.activeEndpointId;
  $("pageEnabled").checked = settings.pageEnabled;
  $("selectionEnabled").checked = settings.selectionEnabled;
  $("selectionAuto").checked = settings.selectionAuto;
}

async function renderDictionaries() {
  const select = $("dictionarySelect");
  let dictionaries = [];
  let loadError = null;
  try {
    dictionaries = await dictionaryStore.list();
  } catch (error) {
    loadError = error;
  }

  if (
    !loadError &&
    activeDictionaryId &&
    !dictionaries.some((dictionary) => dictionary.id === activeDictionaryId)
  ) {
    try {
      await dictionaryStore.clearActive();
      activeDictionaryId = "";
      settings.activeDictionaryId = "";
    } catch {
      activeDictionaryId = "";
    }
  }

  const options = loadError
    ? [{ value: "", label: "词典库读取失败", disabled: true, danger: false, directAi: false }]
    : dictionaryOptions(dictionaries);

  select.textContent = "";
  options.forEach((option) => {
    const node = document.createElement("option");
    node.value = option.value;
    node.textContent = option.label;
    node.disabled = option.disabled;
    if (option.danger) node.style.color = "var(--danger)";
    select.appendChild(node);
  });
  select.value = resolveSelection(options, activeDictionaryId);
  const current = dictionaries.find((dictionary) => dictionary.id === activeDictionaryId);
  const currentDanger = Boolean(current) && !canActivate(current);
  select.classList.toggle("danger", currentDanger);

  if (loadError) setStatus(loadError.message || "词典库读取失败");
}

async function switchDictionary(id) {
  try {
    await dictionaryStore.select(id);
    activeDictionaryId = id;
    settings.activeDictionaryId = id;
    await renderDictionaries();
    setStatus("已切换词典");
  } catch (error) {
    setStatus(error.message || "切换词典失败");
    await renderDictionaries();
  }
}

async function toggle(key, value) {
  settings = normalizeSettings({ ...settings, [key]: value });
  persist();
  setStatus(value ? "已开启" : "已关闭");
}

async function persist() {
  await chrome.storage.local.set({ settings });
}

function setStatus(text) {
  $("status").textContent = text;
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => {
    $("status").textContent = "";
  }, 1600);
}
