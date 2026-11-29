import { normalizeSettings } from "../lib/defaults.js";

const $ = (id) => document.getElementById(id);
let settings = normalizeSettings();
let statusTimer = null;

init();

async function init() {
  const stored = await chrome.storage.local.get("settings");
  settings = normalizeSettings(stored.settings);
  render();

  $("pageEnabled").addEventListener("change", (event) => {
    toggle("pageEnabled", event.target.checked);
  });
  $("selectionEnabled").addEventListener("change", (event) => {
    toggle("selectionEnabled", event.target.checked);
  });
  $("options").addEventListener("click", () => {
    chrome.runtime.openOptionsPage();
    window.close();
  });
}

function render() {
  $("model").textContent = settings.model || "未配置模型";
  $("pageEnabled").checked = settings.pageEnabled;
  $("selectionEnabled").checked = settings.selectionEnabled;
}

async function toggle(key, value) {
  settings = normalizeSettings({ ...settings, [key]: value });
  await chrome.storage.local.set({ settings });
  setStatus(value ? "已开启" : "已关闭");
}

function setStatus(text) {
  $("status").textContent = text;
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => {
    $("status").textContent = "";
  }, 1600);
}
