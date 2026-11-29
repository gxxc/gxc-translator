(() => {
  if (window.__gxcSelectionTranslator) return;
  window.__gxcSelectionTranslator = true;

  let enabled = true;
  let host = null;
  let shadow = null;
  let requestId = 0;

  chrome.storage.local.get("settings").then(({ settings }) => {
    enabled = settings?.selectionEnabled !== false;
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.settings) {
      enabled = changes.settings.newValue?.selectionEnabled !== false;
    }
  });

  document.addEventListener("mouseup", onMouseUp, true);
  document.addEventListener("mousedown", onMouseDown, true);
  document.addEventListener("keydown", onKeyDown, true);
  window.addEventListener("resize", close, { passive: true });

  function onKeyDown(event) {
    if (event.key === "Escape") close();
  }

  function onMouseDown(event) {
    if (host && !event.composedPath().includes(host)) close();
  }

  function onMouseUp(event) {
    if (!enabled || event.button !== 0) return;
    if (host && event.composedPath().includes(host)) return;

    setTimeout(() => {
      const selection = window.getSelection();
      if (!selection || selection.isCollapsed) return;

      const text = selection.toString().replace(/\s+/g, " ").trim();
      if (!text || text.length > 1500) return;
      if (isEditable(selection.anchorNode)) return;

      const range = selection.getRangeAt(0);
      const rect = range.getBoundingClientRect();
      if (!rect || (!rect.width && !rect.height)) return;

      show(rect, text);
    }, 10);
  }

  function isEditable(node) {
    const el = node?.nodeType === 1 ? node : node?.parentElement;
    return !!el?.closest?.(
      "input,textarea,[contenteditable=''],[contenteditable='true']"
    );
  }

  function show(rect, text) {
    close();
    const id = ++requestId;

    host = document.createElement("div");
    host.className = "gxc-ui";
    host.style.cssText = "position:fixed;left:0;top:0;z-index:2147483647;display:block;";

    shadow = host.attachShadow({ mode: "open" });
    shadow.innerHTML = `
      <style>
        :host { all: initial; }
        .card {
          box-sizing: border-box; width: 344px; max-height: 60vh; overflow: auto;
          background: #ffffff; color: #1a1d24;
          border: 1px solid rgba(0, 0, 0, 0.08); border-radius: 14px;
          box-shadow: 0 12px 40px rgba(0, 0, 0, 0.18);
          font: 14px/1.6 system-ui, -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif;
          padding: 12px 14px;
        }
        .head {
          display: flex; justify-content: space-between; align-items: center;
          gap: 8px; margin-bottom: 8px; color: #6b7280; font-size: 12px;
        }
        .actions { display: flex; gap: 4px; }
        .src {
          color: #6b7280; font-size: 12px; line-height: 1.5; margin-bottom: 8px;
          word-break: break-word; display: -webkit-box; -webkit-line-clamp: 2;
          -webkit-box-orient: vertical; overflow: hidden;
        }
        .result { white-space: pre-wrap; word-break: break-word; min-height: 1.6em; }
        .result.loading { color: #9ca3af; }
        .result.error { color: #dc2626; font-size: 13px; }
        button {
          all: unset; cursor: pointer; font-size: 12px; color: #2563eb;
          padding: 2px 6px; border-radius: 6px;
        }
        button:hover { background: rgba(37, 99, 235, 0.08); }
        @media (prefers-color-scheme: dark) {
          .card { background: #1f2430; color: #e5e7eb; border-color: rgba(255, 255, 255, 0.1); }
          .src { color: #9ca3af; }
          button { color: #93b4ff; }
        }
      </style>
      <div class="card">
        <div class="head">
          <span>GXC 翻译</span>
          <span class="actions">
            <button class="copy">复制</button>
            <button class="close">关闭</button>
          </span>
        </div>
        <div class="src"></div>
        <div class="result loading">翻译中…</div>
      </div>
    `;

    shadow.querySelector(".src").textContent = text;
    shadow.querySelector(".close").addEventListener("click", close);
    shadow.querySelector(".copy").addEventListener("click", () => {
      const value = shadow.querySelector(".result").textContent;
      if (value) navigator.clipboard.writeText(value).catch(() => {});
    });

    document.documentElement.appendChild(host);
    position(rect);
    translate(id, text);
  }

  function position(rect) {
    const width = 344;
    const margin = 8;
    const maxLeft = Math.max(margin, window.innerWidth - width - margin);
    const left = Math.min(Math.max(margin, rect.left), maxLeft);

    host.style.left = `${left}px`;
    host.style.top = `${rect.bottom + 8}px`;

    requestAnimationFrame(() => {
      if (!host) return;
      const height = host.getBoundingClientRect().height;
      if (rect.bottom + 8 + height > window.innerHeight - margin) {
        host.style.top = `${Math.max(margin, rect.top - height - 8)}px`;
      }
    });
  }

  async function translate(id, text) {
    const response = await send({ type: "gxc:translate", texts: [text] });
    if (id !== requestId || !shadow || !host) return;

    const result = shadow.querySelector(".result");
    result.classList.remove("loading");

    if (response.ok && typeof response.translations?.[0] === "string") {
      result.textContent = response.translations[0];
    } else {
      result.classList.add("error");
      result.textContent = response.error || "翻译失败";
    }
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

  function close() {
    requestId += 1;
    if (host) {
      host.remove();
      host = null;
      shadow = null;
    }
  }
})();