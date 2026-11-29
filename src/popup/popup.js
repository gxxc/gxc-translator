const $ = (id) => document.getElementById(id);
let tabId = null;
let running = false;

init();

async function init() {
  const stored = await chrome.storage.local.get("settings");
  settings = stored.settings || {};
  $("model").textContent = settings.model || "未配置模型";

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  tabId = tab?.id ?? null;

  const status = await ask({ type: "gxc:page", action: "status" });
  running = !!status?.running;
  render();

  $("translate").addEventListener("click", translate);
  $("restore").addEventListener("click", restore);
  $("options").addEventListener("click", () => {
    chrome.runtime.openOptionsPage();
    window.close();
  });
}

function render() {
  $("translate").disabled = running;
  if (running) {
    setStatus("正在翻译当前页面…");
  } else {
    setStatus("");
  }
}

async function translate() {
  if (tabId == null) return;

  const local = /localhost|127\.0\.0\.1/.test(settings.baseUrl || "");
  if (!settings.apiKey && !local) {
    setStatus("请先在设置中填写 API Key", true);
    return;
  }

  const ready = await ensureInjected();
  if (!ready) {
    setStatus("当前页面无法注入脚本，请换一个普通网页", true);
    return;
  }

  const response = await ask({ type: "gxc:page", action: "start" });
  if (!response?.ok) {
    setStatus("启动失败，请刷新页面后重试", true);
    return;
  }

  running = true;
  render();
  setTimeout(() => window.close(), 500);
}

async function restore() {
  const response = await ask({ type: "gxc:page", action: "restore" });
  running = false;
  render();
  if (!response?.ok) setStatus("还原失败，请刷新页面后重试", true);
}

async function ensureInjected() {
  const status = await ask({ type: "gxc:page", action: "status" });
  if (status?.ok) return true;
  if (tabId == null) return false;

  try {
    await chrome.scripting.insertCSS({
      target: { tabId },
      files: ["src/content/content.css"]
    });
    await chrome.scripting.executeScript({
      target: { tabId },
      files: [
        "src/content/page-translator.js",
        "src/content/selection-translator.js"
      ]
    });
    return true;
  } catch {
    return false;
  }
}

function setStatus(text, isError) {
  const node = $("status");
  node.textContent = text;
  node.className = isError ? "status error" : "status";
}

function ask(message) {
  return new Promise((resolve) => {
    if (tabId == null) return resolve(null);
    chrome.tabs.sendMessage(tabId, message, (response) => {
      if (chrome.runtime.lastError) resolve(null);
      else resolve(response || null);
    });
  });
}