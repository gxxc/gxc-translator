(() => {
  if (window.__gxcPageTranslator) return;
  window.__gxcPageTranslator = true;

  const BLOCK_SELECTOR =
    "p,li,h1,h2,h3,h4,h5,h6,blockquote,dd,dt,figcaption,td,th,div,section,article,main,aside";
  const SKIP_SELECTOR =
    "pre,code,kbd,samp,script,style,noscript,textarea,input,select,option,svg,canvas,iframe,video,audio,[contenteditable=''],[contenteditable='true'],[translate='no'],.gxc-translation,.gxc-original,.gxc-ui";
  const CODE_SKIP_SELECTOR =
    "script,style,noscript,textarea,input,select,option,[contenteditable=''],[contenteditable='true'],[translate='no'],.gxc-ui,.gxc-translation,.gxc-original";
  const GUTTER_CLASS = /line-?numbers?|lineno|gutter|linenos/i;
  const MIN_LENGTH = 12;
  const MAX_LENGTH = 3000;
  const LATIN_RATIO = 0.6;

  const defaults = {
    targetLang: "简体中文",
    displayMode: "bilingual",
    batchSize: 8,
    concurrency: 3,
    pageEnabled: true
  };

  let settings = { ...defaults };
  let running = false;
  let stopped = false;
  let active = 0;
  let total = 0;
  let done = 0;
  let failed = 0;
  let lastError = "";
  let seen = new WeakSet();
  let badge = null;
  let badgeTimer = null;
  let scanTimer = null;

  const pending = [];

  init();

  async function init() {
    const stored = await chrome.storage.local.get("settings");
    settings = { ...defaults, ...(stored.settings || {}) };
    watchSettings();
    observe();
  }

  function watchSettings() {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === "local" && changes.settings) {
        settings = { ...defaults, ...(changes.settings.newValue || {}) };
      }
    });
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === "gxc:toast") {
      showBadge(String(message.text || ""), true);
      return false;
    }

    if (message?.type !== "gxc:page") return false;

    if (message.action === "status") {
      sendResponse({ ok: true, running, done, total, enabled: settings.pageEnabled !== false });
      return false;
    }

    if (message.action === "restore") {
      stop();
      restore();
      sendResponse({ ok: true, running: false });
      return false;
    }

    if (settings.pageEnabled === false) {
      showBadge("网页翻译已关闭", true);
      sendResponse({ ok: false, error: "网页翻译已关闭" });
      return false;
    }

    if (message.action === "start") {
      start();
      sendResponse({ ok: true, running });
    } else if (message.action === "toggle") {
      if (running || hasTranslations()) {
        stop();
        restore();
        sendResponse({ ok: true, running: false });
      } else {
        start();
        sendResponse({ ok: true, running });
      }
    }

    return false;
  });

  function hasTranslations() {
    return !!document.querySelector(".gxc-translation");
  }

  function start() {
    if (running) return;

    const items = [...collect(), ...collectCodeBlocks()];
    if (items.length === 0) {
      showBadge(hasTranslations() ? "本页已翻译" : "本页没有英文内容", true);
      return;
    }

    stopped = false;
    running = true;
    total = items.length;
    done = 0;
    failed = 0;
    lastError = "";
    pending.length = 0;
    pending.push(...items);

    showBadge(`0/${total}`);
    pump();
  }

  function stop() {
    stopped = true;
    for (const item of pending) seen.delete(item.el);
    pending.length = 0;
  }

  function collect() {
    const items = [];
    if (!document.body) return items;

    const elements = document.body.querySelectorAll(BLOCK_SELECTOR);
    for (const el of elements) {
      if (seen.has(el)) continue;
      if (el.closest(SKIP_SELECTOR)) continue;
      if (el.querySelector(".gxc-translation")) continue;
      if (el.getClientRects().length === 0) continue;

      const text = normalizeText(el.innerText);
      if (text.length < MIN_LENGTH || text.length > MAX_LENGTH) continue;
      if (!isEnglishText(text)) continue;
      if (el.querySelector("pre")) continue;
      if (el.querySelector(BLOCK_SELECTOR)) continue;

      seen.add(el);
      items.push({ el, text });
    }

    return items;
  }

  function collectCodeBlocks() {
    const items = [];
    if (!document.body) return items;

    for (const pre of document.body.querySelectorAll("pre")) {
      if (seen.has(pre)) continue;
      if (pre.closest(CODE_SKIP_SELECTOR)) continue;
      if (pre.closest("table") || pre.querySelector("table")) {
        seen.add(pre);
        continue;
      }
      if (hasLineGutter(pre)) {
        seen.add(pre);
        continue;
      }
      if (pre.getClientRects().length === 0) continue;

      const structure = readCodeLines(pre);
      if (!structure) {
        seen.add(pre);
        continue;
      }

      const plan = __gxcCodeComments.planComments(structure.texts);
      if (plan.entries.length === 0) {
        seen.add(pre);
        continue;
      }

      seen.add(pre);
      const lines = structure.inline ? wrapPlainLines(structure) : structure.lineEls;
      items.push({ kind: "code", el: pre, lines, inline: structure.inline, plan });
    }

    return items;
  }

  function hasLineGutter(pre) {
    if (GUTTER_CLASS.test(String(pre.className))) return true;
    if (pre.closest("[class*='line-number'],.linenodiv,.gutter,.lineno")) return true;
    if (pre.querySelector(".line-numbers-rows,.linenodiv,.gutter,.lineno,[class*='line-number']")) return true;

    const container = pre.parentElement;
    const neighbours = [
      pre.previousElementSibling,
      container?.previousElementSibling,
      ...[...(container?.children || [])].filter((el) => el !== pre && !el.contains(pre))
    ].filter(Boolean);

    for (const el of neighbours) {
      if (el.contains(pre) || el.querySelector?.("pre")) continue;
      const text = el.textContent.replace(/\s+/g, " ").trim();
      if (!text || text.length > 200) continue;
      if (/^\d+( \d+)*$/.test(text)) return true;
    }

    return false;
  }

  function readCodeLines(pre) {
    const lineEls = Array.from(pre.querySelectorAll("span.line, div.line")).filter(
      (el) => !el.parentElement?.closest("span.line, div.line")
    );

    if (lineEls.length > 0) {
      return {
        inline: false,
        lineEls,
        texts: lineEls.map((el) => el.textContent.replace(/\n$/, ""))
      };
    }

    const code = pre.querySelector(":scope > code") || pre;
    if (code.children.length > 0) return null;

    return { inline: true, code, texts: code.textContent.split("\n") };
  }

  function wrapPlainLines(structure) {
    const code = structure.code;
    const nodes = [];
    code.textContent = "";

    structure.texts.forEach((text, index) => {
      if (index > 0) code.appendChild(document.createTextNode("\n"));
      const span = document.createElement("span");
      span.className = "gxc-code-line";
      span.textContent = text;
      code.appendChild(span);
      nodes.push(span);
    });

    return nodes;
  }

  function normalizeText(text) {
    return String(text || "").replace(/\s+/g, " ").trim();
  }

  function isEnglishText(text) {
    const letters = text.match(/\p{L}/gu);
    if (!letters) return false;

    let latin = 0;
    for (const letter of letters) {
      if (/[A-Za-z\u00C0-\u024F\u1E00-\u1EFF]/.test(letter)) latin += 1;
    }

    return latin / letters.length >= LATIN_RATIO;
  }

  function pump() {
    while (!stopped && active < settings.concurrency && pending.length > 0) {
      const batch = pending.splice(0, settings.batchSize);
      active += 1;

      translateBatch(batch).finally(() => {
        active -= 1;
        if (active === 0 && pending.length === 0) {
          finish();
        } else {
          pump();
        }
      });
    }

    if (stopped && active === 0) finish();
  }

  async function translateBatch(batch) {
    const plain = batch.filter((item) => item.kind !== "code");
    const code = batch.filter((item) => item.kind === "code");

    if (plain.length > 0) await translatePlain(plain);
    for (const item of code) await translateCode(item);
  }

  async function translatePlain(batch) {
    const texts = batch.map((item) => item.text);
    let response = await send({ type: "gxc:translate", texts });

    if (!response.ok) {
      await sleep(800);
      response = await send({ type: "gxc:translate", texts });
    }

    if (!response.ok || !Array.isArray(response.translations)) {
      lastError = response.error || "翻译请求失败";
      if (/API Key|尚未配置|认证失败/.test(lastError)) stop();
      failed += batch.length;
      done += batch.length;
      updateBadge();
      return;
    }

    batch.forEach((item, index) => {
      const value = response.translations[index];
      if (typeof value === "string" && value.trim()) {
        apply(item, value.trim());
      } else {
        failed += 1;
      }
      done += 1;
    });

    updateBadge();
  }

  async function translateCode(item) {
    const values = [];

    for (const chunk of item.plan.batches) {
      const response = await send({
        type: "gxc:translate",
        texts: chunk.map((entry) => entry.masked),
        kind: "comment"
      });

      if (
        !response.ok ||
        !Array.isArray(response.translations) ||
        response.translations.length !== chunk.length
      ) {
        lastError = response.error || lastError;
        failed += 1;
        done += 1;
        updateBadge();
        return;
      }

      values.push(...response.translations);
    }

    applyCode(item, values);
    done += 1;
    updateBadge();
  }

  function apply(item, translation) {
    if (!item.el.isConnected) return;

    if (settings.displayMode === "translation") {
      const original = document.createElement("span");
      original.className = "gxc-original";
      while (item.el.firstChild) original.appendChild(item.el.firstChild);
      item.el.appendChild(original);
    }

    const node = document.createElement("span");
    node.className = "gxc-translation";
    node.textContent = translation;

    item.el.appendChild(node);
    item.el.dataset.gxcDone = "1";
  }

  function applyCode(item, translations) {
    if (!item.el.isConnected) return;

    const edits = __gxcCodeComments.buildEdits(
      item.plan.entries,
      translations,
      settings.displayMode
    );
    const entries = new Map(item.plan.entries.map((entry) => [entry.index, entry]));

    for (const edit of edits) {
      const line = item.lines[edit.index];
      const entry = entries.get(edit.index);
      if (!line || !entry || !line.isConnected) continue;

      if (typeof edit.replaceBody === "string") {
        replaceInLine(line, entry.body, edit.replaceBody);
      } else if (typeof edit.insertLine === "string") {
        insertLine(item, line, entry, edit.insertLine);
      }
    }

  }

  function insertLine(item, line, entry, text) {
    const node = document.createElement("span");
    node.className = "gxc-translation gxc-code-translation";
    node.textContent = text;

    const source = findTextNode(line, entry.body)?.parentElement;
    if (source) copyTextStyle(source, node);

    if (item.inline) {
      node.classList.add("is-inline");
      const newline = document.createTextNode("\n");
      line.after(newline);
      newline.after(node);
    } else {
      node.classList.add("is-block");
      line.insertAdjacentElement("afterend", node);
    }
  }

  function copyTextStyle(source, target) {
    const style = getComputedStyle(source);
    target.style.color = style.color;
    target.style.fontFamily = style.fontFamily;
    target.style.fontSize = style.fontSize;
    target.style.fontStyle = style.fontStyle;
    target.style.fontWeight = style.fontWeight;
    target.style.lineHeight = style.lineHeight;
  }

  function findTextNode(root, body) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();

    while (node) {
      if (node.data.includes(body)) return node;
      node = walker.nextNode();
    }

    return null;
  }

  function replaceInLine(line, body, translation) {
    const node = findTextNode(line, body);
    if (!node) return false;

    const at = node.data.indexOf(body);
    const fragment = document.createDocumentFragment();
    if (at > 0) fragment.appendChild(document.createTextNode(node.data.slice(0, at)));

    const original = document.createElement("span");
    original.className = "gxc-original";
    original.textContent = body;
    fragment.appendChild(original);

    const shown = document.createElement("span");
    shown.className = "gxc-translation gxc-code-translation is-inline";
    shown.textContent = translation;
    fragment.appendChild(shown);

    const rest = node.data.slice(at + body.length);
    if (rest) fragment.appendChild(document.createTextNode(rest));

    node.replaceWith(fragment);
    return true;
  }

  function restore() {
    document.querySelectorAll(".gxc-original").forEach((wrapper) => {
      const parent = wrapper.parentElement;
      if (!parent) return;
      while (wrapper.firstChild) parent.insertBefore(wrapper.firstChild, wrapper);
      wrapper.remove();
    });

    document.querySelectorAll(".gxc-code-translation.is-inline").forEach((node) => {
      const previous = node.previousSibling;
      if (previous?.nodeType === 3 && previous.data === "\n") previous.remove();
    });
    document.querySelectorAll(".gxc-translation").forEach((node) => node.remove());
    document.querySelectorAll(".gxc-code-line").forEach((span) => {
      const parent = span.parentElement;
      if (!parent) return;
      parent.replaceChild(document.createTextNode(span.textContent), span);
    });
    document.querySelectorAll("[data-gxc-done]").forEach((el) => {
      delete el.dataset.gxcDone;
    });

    pending.length = 0;
    active = 0;
    total = 0;
    done = 0;
    failed = 0;
    running = false;
    stopped = true;
    seen = new WeakSet();
    hideBadge();
  }

  function finish() {
    if (!running) return;
    running = false;

    if (failed > 0 && lastError) {
      showBadge(truncate(lastError, 60), true);
    } else if (stopped) {
      showBadge(`已停止 ${done}/${total}`, true);
    } else if (failed > 0) {
      showBadge(`完成 ${done}/${total}，失败 ${failed}`, true);
    } else {
      showBadge(`翻译完成 ${total} 段`, true);
    }
  }

  function updateBadge() {
    if (!running) return;
    showBadge(`${done}/${total}`);
  }

  function observe() {
    const observer = new MutationObserver((records) => {
      if (!running) return;

      let relevant = false;
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (node.nodeType !== 1) continue;
          if (node.classList?.contains("gxc-translation")) continue;
          if (node.classList?.contains("gxc-original")) continue;
          if (node.classList?.contains("gxc-ui")) continue;
          relevant = true;
        }
      }

      if (relevant) scheduleScan();
    });

    observer.observe(document.documentElement, { childList: true, subtree: true });
  }

  function scheduleScan() {
    clearTimeout(scanTimer);
    scanTimer = setTimeout(() => {
      if (!running) return;
      const items = [...collect(), ...collectCodeBlocks()];
      if (items.length === 0) return;

      total += items.length;
      pending.push(...items);
      updateBadge();
      pump();
    }, 800);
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

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function truncate(text, max) {
    return text.length > max ? `${text.slice(0, max)}…` : text;
  }

  function ensureBadge() {
    if (badge) return badge;

    const host = document.createElement("div");
    host.className = "gxc-ui";
    host.style.cssText =
      "position:fixed;right:16px;bottom:16px;z-index:2147483647;display:block;";

    const shadow = host.attachShadow({ mode: "open" });
    shadow.innerHTML = `
      <style>
        :host { all: initial; }
        .box {
          display: flex; align-items: center; gap: 10px;
          background: #1f2430; color: #fff;
          font: 13px/1.4 system-ui, -apple-system, "Segoe UI", sans-serif;
          padding: 8px 14px; border-radius: 999px;
          box-shadow: 0 6px 24px rgba(0, 0, 0, 0.25);
          opacity: 1; transition: opacity 0.3s ease;
        }
        button {
          all: unset; cursor: pointer; color: #9fb4ff; font-size: 12px;
        }
        button:hover { color: #c9d6ff; }
      </style>
      <div class="box">
        <span class="text"></span>
        <button class="stop">停止</button>
      </div>
    `;

    shadow.querySelector(".stop").addEventListener("click", () => stop());
    document.documentElement.appendChild(host);

    badge = {
      host,
      box: shadow.querySelector(".box"),
      text: shadow.querySelector(".text"),
      stop: shadow.querySelector(".stop")
    };

    return badge;
  }

  function showBadge(text, autoHide) {
    const current = ensureBadge();
    current.text.textContent = text;
    current.box.style.display = "flex";
    current.box.style.opacity = "1";
    current.stop.style.display = running ? "inline" : "none";

    clearTimeout(badgeTimer);
    if (autoHide) {
      badgeTimer = setTimeout(() => hideBadge(), 2000);
    }
  }

  function hideBadge() {
    if (!badge) return;
    badge.box.style.opacity = "0";
    badgeTimer = setTimeout(() => {
      if (badge) badge.box.style.display = "none";
    }, 320);
  }
})();
