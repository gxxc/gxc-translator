import { normalizeSettings } from "../lib/defaults.js";

const $ = (id) => document.getElementById(id);
let settings = normalizeSettings();
let statusTimer = null;

init();

async function init() {
  const stored = await chrome.storage.local.get("settings");
  settings = normalizeSettings(stored.settings);
  render();

  $("endpointSelect").addEventListener("change", (event) => {
    settings.activeEndpointId = event.target.value;
    persist();
    setStatus("已切换接口");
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
