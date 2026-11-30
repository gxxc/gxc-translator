import { normalizeSettings } from "../lib/defaults.js";
import { canActivate, dictionaryOptions } from "../lib/dictionary-view.js";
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
  let loaded = false;
  try {
    dictionaries = await dictionaryStore.list();
    loaded = true;
  } catch {
    dictionaries = [];
  }

  if (loaded && activeDictionaryId && !dictionaries.some((dictionary) => dictionary.id === activeDictionaryId)) {
    try {
      await dictionaryStore.clearActive();
      activeDictionaryId = "";
      settings.activeDictionaryId = "";
    } catch {
      activeDictionaryId = "";
    }
  }

  const options = dictionaryOptions(dictionaries, activeDictionaryId);
  select.textContent = "";
  options.forEach((option) => {
    const node = document.createElement("option");
    node.value = option.value;
    node.textContent = option.label;
    node.disabled = option.disabled;
    if (option.danger) node.style.color = "var(--danger)";
    select.appendChild(node);
  });
  const known = options.some((option) => option.value === activeDictionaryId);
  if (known) select.value = activeDictionaryId;
  else select.selectedIndex = 0;
  const current = dictionaries.find((dictionary) => dictionary.id === activeDictionaryId);
  const currentDanger = Boolean(current) && !canActivate(current);
  select.classList.toggle("danger", currentDanger);
}

async function switchDictionary(id) {
  try {
    if (id) {
      await dictionaryStore.setActive(id);
    } else {
      await dictionaryStore.clearActive();
    }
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
