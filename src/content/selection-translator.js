(() => {
  if (window.__gxcSelectionTranslator) return;
  window.__gxcSelectionTranslator = true;

  const TEXT_MAX = 3000;
  const BLOCK_SELECTOR =
    "p,li,h1,h2,h3,h4,h5,h6,blockquote,dd,dt,figcaption,td,th,div,section,article,main,aside";
  const SKIP_SELECTOR =
    "pre,code,kbd,samp,script,style,noscript,textarea,input,select,option,svg,canvas,iframe,video,audio,[contenteditable=''],[contenteditable='true']";
  const POS_NAMES = {
    n: "名词",
    v: "动词",
    vt: "及物动词",
    vi: "不及物动词",
    adj: "形容词",
    adv: "副词",
    prep: "介词",
    conj: "连词",
    pron: "代词",
    num: "数词",
    art: "冠词",
    aux: "助动词",
    int: "感叹词",
    phr: "短语"
  };

  let enabled = true;
  let pageEnabled = true;
  let host = null;
  let shadow = null;
  let menuHost = null;
  let menuShadow = null;
  let requestId = 0;
  let pointer = null;
  let cardRect = null;
  let pendingSelection = null;

  const inlineJobs = new WeakMap();

  chrome.storage.local.get("settings").then(({ settings }) => {
    enabled = settings?.selectionEnabled !== false;
    pageEnabled = settings?.pageEnabled !== false;
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.settings) {
      enabled = changes.settings.newValue?.selectionEnabled !== false;
      pageEnabled = changes.settings.newValue?.pageEnabled !== false;
    }
  });

  document.addEventListener("mousedown", onMouseDown, true);
  document.addEventListener("contextmenu", onContextMenu, true);
  document.addEventListener("keydown", onKeyDown, true);
  document.addEventListener("scroll", closeMenu, true);
  window.addEventListener("resize", dismiss, { passive: true });

  function onKeyDown(event) {
    if (event.key === "Escape") dismiss();
  }

  function onMouseDown(event) {
    pointer = { x: event.clientX, y: event.clientY };
    pendingSelection = event.button === 2 ? captureSelection() : null;
    if (host && !event.composedPath().includes(host)) close();
    if (menuHost && !event.composedPath().includes(menuHost)) closeMenu();
  }

  function dismiss() {
    close();
    closeMenu();
  }

  function onContextMenu(event) {
    if (!enabled) return;
    if (event.composedPath().some((node) => node === host || node === menuHost)) return;

    const snapshot = pendingSelection || captureSelection();
    pendingSelection = null;
    if (!snapshot) return;
    if (!snapshot.rects.some((rect) => hits(rect, event))) return;

    event.preventDefault();
    event.stopPropagation();
    closeMenu();
    openMenu(event.clientX, event.clientY, snapshot);
  }

  function hits(rect, event) {
    return (
      event.clientX >= rect.left &&
      event.clientX <= rect.right &&
      event.clientY >= rect.top &&
      event.clientY <= rect.bottom
    );
  }

  function captureSelection() {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null;
    if (isEditable(selection.anchorNode)) return null;

    const text = clean(selection.toString());
    if (!text || text.length > TEXT_MAX) return null;

    const range = selection.getRangeAt(0);
    const rects = Array.from(range.getClientRects());
    if (rects.length === 0) return null;

    const fallback = pointer ? document.elementFromPoint(pointer.x, pointer.y) : null;
    const block = blockOf(selection.anchorNode) || blockOf(fallback);
    if (!block) return null;

    const first = rects[0];
    return {
      text,
      block,
      rects,
      rect: { left: first.left, top: first.top, bottom: first.bottom }
    };
  }

  function openMenu(x, y, snapshot) {
    menuHost = document.createElement("div");
    menuHost.className = "gxc-ui";
    menuHost.style.cssText = "position:fixed;left:0;top:0;z-index:2147483647;display:block;";

    menuShadow = menuHost.attachShadow({ mode: "open" });
    menuShadow.innerHTML = `
      <style>
        :host { all: initial; }
        .menu {
          box-sizing: border-box; min-width: 252px; padding: 6px;
          background: #ffffff; color: #1a1d24;
          border: 1px solid rgba(0, 0, 0, 0.08); border-radius: 10px;
          box-shadow: 0 16px 40px rgba(0, 0, 0, 0.22);
          font: 13px/1.5 system-ui, -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif;
        }
        button {
          display: flex; align-items: center; justify-content: space-between;
          gap: 16px; width: 100%; padding: 7px 10px;
          border: 0; border-radius: 6px; background: none;
          color: inherit; font: inherit; text-align: left; cursor: pointer;
        }
        button:hover { background: rgba(37, 99, 235, 0.08); color: #2563eb; }
        .sub { color: #6b7280; font-size: 11px; }
        button:hover .sub { color: #2563eb; }
        .sep { height: 1px; margin: 5px 7px; background: rgba(0, 0, 0, 0.08); }
        @media (prefers-color-scheme: dark) {
          .menu { background: #23272f; color: #e5e7eb; border-color: rgba(255, 255, 255, 0.1); }
          button:hover { background: rgba(122, 162, 255, 0.14); color: #93b4ff; }
          .sub { color: #9ca3af; }
          button:hover .sub { color: #93b4ff; }
          .sep { background: rgba(255, 255, 255, 0.1); }
        }
      </style>
      <div class="menu" role="menu">
        <button type="button" data-act="word"><span>划词翻译</span><span class="sub">词性 · 释义</span></button>
        <button type="button" data-act="paragraph"><span>划段翻译</span><span class="sub">原文下方显示</span></button>
        <button type="button" data-act="glossary"><span>加入术语表（不翻译）</span><span class="sub">仅单个单词</span></button>
        <div class="sep"></div>
        <button type="button" data-act="page"><span>翻译整个网页</span><span class="sub"></span></button>
        <button type="button" data-act="restore"><span>还原原网页</span><span class="sub"></span></button>
      </div>
    `;

    menuShadow.addEventListener("click", (event) => {
      const button = event.target.closest("[data-act]");
      if (!button) return;
      const action = button.dataset.act;
      closeMenu();
      runMenuAction(action, snapshot);
    });

    if (!pageEnabled) {
      menuShadow.querySelectorAll('[data-act="page"], [data-act="restore"]').forEach((button) => {
        button.remove();
      });
      menuShadow.querySelector(".sep")?.remove();
    }

    document.documentElement.appendChild(menuHost);
    positionMenu(x, y);
  }

  function positionMenu(x, y) {
    const menu = menuShadow.querySelector(".menu");
    const rect = menu.getBoundingClientRect();
    const left = Math.max(8, Math.min(x, window.innerWidth - rect.width - 8));
    const top = Math.max(8, Math.min(y, window.innerHeight - rect.height - 8));
    menuHost.style.left = `${left}px`;
    menuHost.style.top = `${top}px`;
  }

  function closeMenu() {
    if (menuHost) {
      menuHost.remove();
      menuHost = null;
      menuShadow = null;
    }
  }

  function runMenuAction(action, snapshot) {
    if (action === "word") {
      showWord(snapshot);
    } else if (action === "paragraph") {
      inlineTranslate(snapshot.block, snapshot.text);
    } else if (action === "glossary") {
      send({ type: "gxc:glossary", text: snapshot.text });
    } else if (action === "page") {
      send({ type: "gxc:page", action: "start" });
    } else if (action === "restore") {
      send({ type: "gxc:page", action: "restore" });
    }
  }

  function clean(value) {
    return String(value || "").replace(/\s+/g, " ").trim();
  }

  function isEditable(node) {
    const el = node?.nodeType === 1 ? node : node?.parentElement;
    return !!el?.closest?.(
      "input,textarea,[contenteditable=''],[contenteditable='true']"
    );
  }

  function blockOf(node) {
    const el = node?.nodeType === 1 ? node : node?.parentElement;
    if (!el || el.closest(SKIP_SELECTOR) || el.closest(".gxc-ui")) return null;
    return el.closest(BLOCK_SELECTOR);
  }

  function inlineTranslate(block, text) {
    block.querySelectorAll(":scope > .gxc-selection-translation").forEach((node) => node.remove());

    const job = (inlineJobs.get(block) || 0) + 1;
    inlineJobs.set(block, job);

    const node = document.createElement("span");
    node.className = "gxc-translation gxc-selection-translation pending";
    node.textContent = "翻译中…";
    block.appendChild(node);

    send({ type: "gxc:translate", texts: [text] }).then((response) => {
      if (inlineJobs.get(block) !== job || !node.isConnected) return;
      node.classList.remove("pending");

      const value = response.ok ? response.translations?.[0] : "";
      if (typeof value === "string" && value.trim()) {
        node.textContent = value.trim();
        return;
      }

      node.classList.add("error");
      node.textContent = response.error || "翻译失败";
      setTimeout(() => {
        if (inlineJobs.get(block) === job && node.isConnected) node.remove();
      }, 6000);
    });
  }

  function showWord(payload) {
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
          box-sizing: border-box; width: 360px; max-height: 60vh; overflow: auto;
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
        .word { display: flex; align-items: baseline; gap: 9px; }
        .term {
          font-size: 20px; font-weight: 600; letter-spacing: -0.01em;
          word-break: break-word;
        }
        .phonetic { color: #6b7280; font-size: 13px; word-break: break-all; }
        .senses { margin-top: 6px; }
        .group-title {
          display: flex; gap: 6px; align-items: baseline;
          margin-top: 8px; padding-bottom: 3px; color: #6b7280; font-size: 12px;
          border-bottom: 1px solid rgba(0, 0, 0, 0.07);
        }
        .group-title b { color: #2563eb; font-style: italic; font-size: 12px; }
        .senses ol { margin: 4px 0 0; padding-left: 20px; }
        .senses li { padding: 1px 0; word-break: break-word; }
        .loading { color: #9ca3af; padding: 8px 0; }
        .error { color: #dc2626; font-size: 13px; padding: 8px 0; }
        button {
          all: unset; cursor: pointer; font-size: 12px; color: #2563eb;
          padding: 2px 6px; border-radius: 6px;
        }
        button:hover { background: rgba(37, 99, 235, 0.08); }
        @media (prefers-color-scheme: dark) {
          .card { background: #1f2430; color: #e5e7eb; border-color: rgba(255, 255, 255, 0.1); }
          .head, .phonetic, .group-title { color: #9ca3af; }
          .group-title { border-bottom-color: rgba(255, 255, 255, 0.09); }
          button { color: #93b4ff; }
        }
      </style>
      <div class="card">
        <div class="head">
          <span>GXC 词典</span>
          <span class="actions">
            <button class="copy">复制</button>
            <button class="close">关闭</button>
          </span>
        </div>
        <div class="word"><span class="term"></span><span class="phonetic"></span></div>
        <div class="body"><div class="loading">查询中…</div></div>
      </div>
    `;

    let copyText = payload.text;

    shadow.querySelector(".term").textContent = payload.text;
    shadow.querySelector(".close").addEventListener("click", close);
    shadow.querySelector(".copy").addEventListener("click", () => {
      navigator.clipboard.writeText(copyText).catch(() => {});
    });

    document.documentElement.appendChild(host);
    cardRect = payload.rect;
    position(cardRect);
    lookup(id, payload.text, (entry) => {
      copyText = formatEntry(entry);
    });
  }

  function formatEntry(entry) {
    const head = entry.phonetic ? `${entry.word} ${entry.phonetic}` : entry.word;
    const lines = entry.senses.map((sense, index) => {
      const pos = sense.pos ? `${sense.pos} ` : "";
      return `${index + 1}. ${pos}${sense.def}`;
    });
    return [head, ...lines].join("\n");
  }

  function position(rect) {
    const width = 360;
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

  async function lookup(id, text, onEntry) {
    const response = await send({ type: "gxc:lookup", text });
    if (id !== requestId || !shadow) return;

    const body = shadow.querySelector(".body");
    body.textContent = "";

    if (!response.ok || !response.entry) {
      const error = document.createElement("div");
      error.className = "error";
      error.textContent = response.error || "查询失败";
      body.append(error);
      settle();
      return;
    }

    const entry = response.entry;
    shadow.querySelector(".term").textContent = entry.word || text;
    shadow.querySelector(".phonetic").textContent = entry.phonetic || "";
    body.append(renderSenses(entry));
    onEntry(entry);
    settle();
  }

  function settle() {
    if (cardRect) position(cardRect);
  }

  function renderSenses(entry) {
    const list = document.createElement("div");
    list.className = "senses";

    const groups = [];
    for (const sense of entry.senses) {
      const tail = groups[groups.length - 1];
      if (tail && tail.pos === sense.pos) tail.items.push(sense.def);
      else groups.push({ pos: sense.pos, items: [sense.def] });
    }

    for (const group of groups) {
      if (group.pos) {
        const head = document.createElement("div");
        head.className = "group-title";
        const pos = document.createElement("b");
        pos.textContent = group.pos;
        const name = document.createElement("span");
        const label = posName(group.pos);
        if (label) {
          name.textContent = label;
          head.append(pos, name);
        } else {
          head.append(pos);
        }
        list.append(head);
      }

      const ol = document.createElement("ol");
      for (const item of group.items) {
        const li = document.createElement("li");
        li.textContent = item;
        ol.append(li);
      }
      list.append(ol);
    }

    return list;
  }

  function posName(pos) {
    return POS_NAMES[pos.replace(/\.$/, "").toLowerCase()] || "";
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
      cardRect = null;
    }
  }
})();
