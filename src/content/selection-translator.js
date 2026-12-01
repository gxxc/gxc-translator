(() => {
  if (window.__gxcSelectionTranslator) return;
  window.__gxcSelectionTranslator = true;

  const { choosePlacement } = globalThis.__gxcPlacement;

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

  const WORD_MAX = 80;
  const AUTO_DELAY = 250;

  let enabled = true;
  let pageEnabled = true;
  let selectionAuto = true;
  let host = null;
  let shadow = null;
  let menuHost = null;
  let menuShadow = null;
  let requestId = 0;
  let pointer = null;
  let cardRect = null;
  let pendingSelection = null;
  let cardQuery = "";
  let cardAuto = false;
  let autoTimer = 0;
  let autoPending = "";
  let downPoint = null;
  let downSelection = "";

  const inlineJobs = new WeakMap();

  chrome.storage.local.get("settings").then(({ settings }) => {
    enabled = settings?.selectionEnabled !== false;
    pageEnabled = settings?.pageEnabled !== false;
    selectionAuto = settings?.selectionAuto !== false;
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.settings) {
      enabled = changes.settings.newValue?.selectionEnabled !== false;
      pageEnabled = changes.settings.newValue?.pageEnabled !== false;
      selectionAuto = changes.settings.newValue?.selectionAuto !== false;
    }
  });

  document.addEventListener("mousedown", onMouseDown, true);
  document.addEventListener("mouseup", onMouseUp, true);
  document.addEventListener("contextmenu", onContextMenu, true);
  document.addEventListener("keydown", onKeyDown, true);
  document.addEventListener("scroll", closeMenu, true);
  window.addEventListener("resize", dismiss, { passive: true });

  function autoOn() {
    return enabled && selectionAuto;
  }

  function onKeyDown(event) {
    if (event.key === "Escape") dismiss();
  }

  function onMouseDown(event) {
    pointer = { x: event.clientX, y: event.clientY };
    pendingSelection = event.button === 2 ? captureSelection() : null;
    downPoint = { x: event.clientX, y: event.clientY };
    downSelection = clean(window.getSelection()?.toString());
    clearTimeout(autoTimer);
    autoTimer = 0;
    if (host && !event.composedPath().includes(host)) close();
    if (menuHost && !event.composedPath().includes(menuHost)) closeMenu();
  }

  function onMouseUp(event) {
    if (event.button !== 0 || !autoOn()) return;
    if (event.composedPath().some((node) => node === host || node === menuHost)) return;

    pointer = { x: event.clientX, y: event.clientY };
    clearTimeout(autoTimer);
    const snapshot = captureSelection();
    if (!snapshot) {
      autoTimer = 0;
      return;
    }

    const moved =
      !downPoint || Math.abs(event.clientX - downPoint.x) > 4 || Math.abs(event.clientY - downPoint.y) > 4;
    if (!moved && event.detail < 2 && snapshot.text === downSelection) {
      autoTimer = 0;
      return;
    }

    autoTimer = setTimeout(() => runAuto(snapshot.text), AUTO_DELAY);
  }

  function runAuto(text) {
    autoTimer = 0;
    if (!autoOn()) return;

    const snapshot = captureSelection();
    if (!snapshot || snapshot.text !== text) return;
    if (!looksLikeWord(snapshot.text)) return;
    if (autoPending === snapshot.text) return;
    if (host && cardQuery === clean(snapshot.text)) return;

    showWord(snapshot, true);
    autoPending = snapshot.text;
  }

  function looksLikeWord(text) {
    const value = clean(text);
    if (!value || value.length > WORD_MAX) return false;
    if (/[\u2E80-\u9FFF\u3040-\u30FF\uAC00-\uD7AF\uF900-\uFAFF]/.test(value)) return false;
    return value.split(" ").length <= 4;
  }

  function dismiss() {
    clearTimeout(autoTimer);
    autoTimer = 0;
    close();
    closeMenu();
  }

  function onContextMenu(event) {
    if (!enabled) return;
    clearTimeout(autoTimer);
    autoTimer = 0;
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

    return {
      text,
      block,
      rects,
      rect: unionRect(rects)
    };
  }

  function unionRect(rects) {
    let left = Infinity;
    let top = Infinity;
    let right = -Infinity;
    let bottom = -Infinity;
    for (const rect of rects) {
      left = Math.min(left, rect.left);
      top = Math.min(top, rect.top);
      right = Math.max(right, rect.right);
      bottom = Math.max(bottom, rect.bottom);
    }
    return { left, top, right, bottom };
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

    if (autoOn()) {
      menuShadow.querySelector('[data-act="word"]')?.remove();
    }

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
      if (snapshot.block) inlineTranslate(snapshot.block, snapshot.text);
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

  function showWord(payload, auto = false) {
    close();
    const id = ++requestId;
    cardQuery = payload.text;
    cardAuto = auto;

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
          display: flex; align-items: center;
          gap: 8px; margin-bottom: 8px; color: #6b7280; font-size: 12px;
        }
        .actions { display: flex; gap: 4px; margin-left: auto; }
        .word { display: flex; align-items: baseline; gap: 9px; }
        .term {
          font-size: 20px; font-weight: 600; letter-spacing: -0.01em;
          word-break: break-word;
        }
        .word-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 2px; }
        .homograph { color: #6b7280; font-size: 12px; }
        .redirect { color: #6b7280; font-size: 12px; }
        .badge {
          flex: 0 0 auto; padding: 1px 6px; border-radius: 999px; font-size: 11px;
          color: #2563eb; background: rgba(37, 99, 235, 0.1);
        }
        .badge.ai { color: #7c3aed; background: rgba(124, 58, 237, 0.1); }
        .label { padding: 0 5px; border: 1px solid rgba(107, 114, 128, 0.35); border-radius: 5px; font-size: 10px; color: #6b7280; }
        .phonetics { margin: 2px 0 0; }
        .phonetic-block + .phonetic-block { margin-top: 6px; padding-top: 7px; border-top: 1px solid rgba(0, 0, 0, 0.07); }
        .phonetic-head { display: flex; align-items: baseline; gap: 6px; margin-bottom: 3px; color: #6b7280; font-size: 12px; }
        .phonetic-head code { color: #9ca3af; font-size: 9.5px; letter-spacing: 0.12em; }
        .phonetic-row { display: flex; align-items: center; gap: 5px; padding: 1px 0; }
        .phonetic-row .pos-tag {
          padding: 1px 7px; border-radius: 999px; font-size: 10px; line-height: 16px;
          color: #2563eb; background: rgba(37, 99, 235, 0.1);
        }
        .phonetic-row .ipa { color: #374151; font-size: 13.5px; word-break: break-all; }
        .phonetic-row .ipa .diffmark { color: #9ca3af; }
        .phonetic-row button {
          display: inline-flex; align-items: center; gap: 2px;
          padding: 0 6px; height: 19px; border-radius: 999px;
          background: rgba(37, 99, 235, 0.1); color: #2563eb;
          font-size: 10.5px; font-weight: 600;
        }
        .phonetic-row button:hover { background: rgba(37, 99, 235, 0.18); }
        .senses { margin-top: 6px; }
        .group-title {
          display: flex; gap: 6px; align-items: baseline;
          margin-top: 8px; padding-bottom: 3px; color: #6b7280; font-size: 12px;
          border-bottom: 1px solid rgba(0, 0, 0, 0.07);
        }
        .group-title b { color: #2563eb; font-style: italic; font-size: 12px; }
        .senses ol { margin: 4px 0 0; padding-left: 20px; }
        .senses li { padding: 1px 0; word-break: break-word; }
        .signpost { color: #6b7280; }
        .def-en { display: block; }
        .def-zh { display: block; color: #4b5563; }
        .example {
          margin-top: 4px; padding: 5px 7px; border-left: 2px solid rgba(37, 99, 235, 0.4);
          background: rgba(37, 99, 235, 0.04); color: #4b5563; font-size: 12px;
        }
        .example button { margin-left: 5px; vertical-align: baseline; }
        .senses button.expand { margin-top: 4px; }
        .entry-html {
          margin-top: 6px; max-height: 320px; overflow: auto;
          font-size: 13px; line-height: 1.55; word-break: break-word;
        }
        .entry-html img { display: none; }
        .loading { color: #9ca3af; padding: 8px 0; }
        .error { color: #dc2626; font-size: 13px; padding: 8px 0; }
        button {
          all: unset; cursor: pointer; font-size: 12px; color: #2563eb;
          padding: 2px 6px; border-radius: 6px;
        }
        button:hover { background: rgba(37, 99, 235, 0.08); }
        @media (prefers-color-scheme: dark) {
          .card { background: #1f2430; color: #e5e7eb; border-color: rgba(255, 255, 255, 0.1); }
          .head, .phonetic-head, .group-title { color: #9ca3af; }
          .phonetic-row .ipa { color: #cdd3de; }
          .phonetic-block + .phonetic-block { border-top-color: rgba(255, 255, 255, 0.09); }
          .phonetic-row .pos-tag { color: #93b4ff; background: rgba(147, 180, 255, 0.14); }
          .phonetic-row button { color: #93b4ff; background: rgba(147, 180, 255, 0.14); }
          .phonetic-row button:hover { background: rgba(147, 180, 255, 0.22); }
          .group-title { border-bottom-color: rgba(255, 255, 255, 0.09); }
          button { color: #93b4ff; }
          .def-zh, .example, .signpost, .homograph, .redirect { color: #9ca3af; }
          .example { background: rgba(147, 180, 255, 0.07); }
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
        <div class="word"><span class="term"></span></div>
        <div class="phonetics"></div>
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
    position();
    lookup(id, payload.text, (entry) => {
      copyText = entry.html
        ? entryTextFromHtml(entry.html)
        : entry.homographs
          ? formatLongman(entry)
          : formatEntry(entry);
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

  function formatLongman(entry) {
    const lines = [];
    entry.homographs.forEach((homograph) => {
      homograph.posGroups.forEach((group) => {
        lines.push(`${homograph.index ? `${homograph.index} ` : ""}${group.pos || ""}`.trim());
        group.senses.forEach((sense, index) => {
          const example = sense.example?.en ? ` 例：${sense.example.en}` : "";
          lines.push(`${index + 1}. ${sense.defEn}${sense.defZh ? ` ${sense.defZh}` : ""}${example}`);
        });
      });
    });
    return [entry.word, ...lines].join("\n");
  }

  const BLOCKED_TAGS = new Set([
    "SCRIPT", "STYLE", "LINK", "META", "IFRAME", "OBJECT", "EMBED", "FORM",
    "INPUT", "BUTTON", "TEXTAREA", "SELECT", "VIDEO", "AUDIO", "SOURCE", "IMG"
  ]);

  function sanitizeEntryHtml(html) {
    const doc = new DOMParser().parseFromString(`<div>${String(html || "")}</div>`, "text/html");
    const root = doc.body.firstElementChild;
    if (!root) return "";
    for (const element of [...root.querySelectorAll("*")]) {
      if (BLOCKED_TAGS.has(element.tagName)) {
        element.remove();
        continue;
      }
      for (const attribute of [...element.attributes]) {
        const name = attribute.name.toLowerCase();
        if (name.startsWith("on") || name === "href") element.removeAttribute(attribute.name);
        else if (name === "src" && !/^data:image\//i.test(attribute.value)) element.removeAttribute(attribute.name);
      }
    }
    return root.innerHTML;
  }

  function entryTextFromHtml(html) {
    const doc = new DOMParser().parseFromString(`<div>${String(html || "")}</div>`, "text/html");
    return String(doc.body.textContent || "")
      .replace(/[ \t]+/g, " ")
      .replace(/\s*\n\s*/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  function position() {
    if (!host || !shadow || !cardRect) return;
    const card = shadow.querySelector(".card");
    const viewport = {
      width: document.documentElement.clientWidth,
      height: document.documentElement.clientHeight
    };
    card.style.width = `${Math.min(360, viewport.width - 16)}px`;
    card.style.maxHeight = "";
    const box = card.getBoundingClientRect();
    const placement = choosePlacement({
      selection: cardRect,
      card: { width: box.width, height: box.height },
      viewport
    });
    if (!placement) return;
    if (placement.maxHeight) card.style.maxHeight = `${placement.maxHeight}px`;
    host.style.left = `${placement.left}px`;
    host.style.top = `${placement.top}px`;
  }

  async function lookup(id, text, onEntry) {
    const response = await send({ type: "gxc:lookup", text });
    if (text === autoPending) autoPending = "";
    if (id !== requestId || !shadow) return;

    const body = shadow.querySelector(".body");
    body.textContent = "";

    if (!response.ok || !response.entry) {
      if (cardAuto) {
        close();
        return;
      }

      const error = document.createElement("div");
      error.className = "error";
      const messages = {
        needsPermission: "词典文件权限已失效，请到设置页重新授权",
        notFound: "朗文未收录，AI 兜底已关闭",
        tooLong: "选中内容太长，请使用「划段翻译」",
        notWord: "选中内容像是整句，请使用「划段翻译」"
      };
      error.textContent = messages[response.code] || response.error || "查询失败";
      body.append(error);
      settle();
      return;
    }

    const entry = response.entry;
    const { phoneticRows, phoneticRowsFromText } = await loadDictionaryView();
    const rows = entry.source === "ai"
      ? phoneticRowsFromText(entry.phonetic)
      : entry.html ? null : phoneticRows(entry);
    renderEntry(entry, text, rows);
    onEntry(entry);
    settle();
  }

  function settle() {
    if (cardRect) position();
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

  function renderEntry(entry, text, rows) {
    const body = shadow.querySelector(".body");
    const dictionaryId = entry.dictionaryId;
    shadow.querySelector(".term").textContent = entry.word || text;
    const head = shadow.querySelector(".head");
    const phonetics = shadow.querySelector(".phonetics");
    phonetics.textContent = "";

    const addBadge = (label, className) => {
      const source = document.createElement("span");
      source.className = className;
      source.textContent = label;
      head.insertBefore(source, head.querySelector(".actions"));
    };

    if (entry.source === "ai") {
      addBadge("AI", "badge ai");
      if (entry.phonetic) phonetics.append(renderPhoneticBlocks(rows, dictionaryId, "", false));
      body.append(renderSenses(entry));
      return;
    }

    if (entry.html) {
      addBadge("词典", "badge");
      const root = document.createElement("div");
      root.className = "entry-html";
      root.innerHTML = sanitizeEntryHtml(entry.html);
      body.append(root);
      return;
    }

    addBadge(entry.source === "cambridge" ? "剑桥" : "朗文", "badge");

    const meta = document.createElement("div");
    meta.className = "word-meta";
    if (entry.redirectFrom) {
      const redirect = document.createElement("span");
      redirect.className = "redirect";
      redirect.textContent = `${entry.redirectFrom} → ${entry.word}`;
      meta.append(redirect);
    }

    phonetics.append(renderPhoneticBlocks(rows, dictionaryId, entry.audio));
    body.append(meta, renderLongman(entry, dictionaryId));
  }

  function renderPhoneticBlocks(rows, dictionaryId, audio, labelled = true) {
    const container = document.createDocumentFragment();
    const groups = [
      { accent: "uk", label: "英音", code: "UK", rows: rows.uk },
      { accent: "us", label: "美音", code: "US", rows: rows.us }
    ];
    for (const group of groups) {
      if (!group.rows.length) continue;
      const audioKey = playableAudio(audio?.[group.accent]);
      const block = document.createElement("div");
      block.className = "phonetic-block";

      if (labelled) {
        const label = document.createElement("div");
        label.className = "phonetic-head";
        const name = document.createElement("span");
        name.textContent = group.label;
        const code = document.createElement("code");
        code.textContent = group.code;
        label.append(name, code);
        block.append(label);
      }

      for (const row of group.rows) {
        const line = document.createElement("div");
        line.className = "phonetic-row";

        if (audioKey) {
          const button = document.createElement("button");
          button.type = "button";
          button.textContent = group.accent === "uk" ? "英" : "美";
          button.addEventListener("click", () => playAudio(audioKey, dictionaryId));
          line.append(button);
        }

        if (rows.showTags[group.accent] && row.pos.length) {
          const tag = document.createElement("span");
          tag.className = "pos-tag";
          tag.textContent = row.pos.join(" ");
          line.append(tag);
        }

        const ipa = document.createElement("span");
        ipa.className = "ipa";
        const text = String(row.ipa || "").trim();
        if (text) {
          const dash = text.startsWith("-") ? 0 : text.lastIndexOf("-");
          if (dash >= 0) {
            if (dash > 0) ipa.append(document.createTextNode(`/${text.slice(0, dash)}`));
            else ipa.append(document.createTextNode("/"));
            const mark = document.createElement("span");
            mark.className = "diffmark";
            mark.textContent = "-";
            ipa.append(mark, document.createTextNode(`${text.slice(dash + 1)}/`));
          } else {
            ipa.textContent = `/${text}/`;
          }
        }
        line.append(ipa);

        block.append(line);
      }
      container.append(block);
    }
    return container;
  }

  function playableAudio(key) {
    return key && /\.mp3$/i.test(key) ? key : "";
  }

  function renderLongman(entry, dictionaryId) {
    const root = document.createElement("div");
    root.className = "senses";
    entry.homographs.forEach((homograph) => {
      homograph.posGroups.forEach((group) => {
        const title = document.createElement("div");
        title.className = "group-title";
        const pos = document.createElement("b");
        pos.textContent = group.pos || "";
        const name = document.createElement("span");
        const label = posName(group.pos || "");
        name.textContent = [homograph.index ? String(homograph.index) : "", label].filter(Boolean).join(" · ");
        if (name.textContent || pos.textContent) title.append(pos, name);
        root.append(title);

        const ol = document.createElement("ol");
        ol.hidden = group.senses.length === 0;
        group.senses.slice(0, 8).forEach((sense) => ol.append(renderSense(sense, dictionaryId)));
        root.append(ol);

        if (group.senses.length > 8) {
          const expand = document.createElement("button");
          expand.className = "expand";
          expand.textContent = `展开全部 ${group.senses.length}`;
          expand.addEventListener("click", () => {
            ol.textContent = "";
            group.senses.forEach((sense) => ol.append(renderSense(sense, dictionaryId)));
            expand.remove();
            settle();
          });
          root.append(expand);
        }
      });
    });
    return root;
  }

  function renderSense(sense, dictionaryId) {
    const li = document.createElement("li");
    if (sense.signpost) {
      const signpost = document.createElement("span");
      signpost.className = "signpost";
      signpost.textContent = `${sense.signpost} `;
      li.append(signpost);
    }

    const english = document.createElement("span");
    english.className = "def-en";
    english.textContent = sense.defEn;
    li.append(english);
    if (sense.defZh) {
      const chinese = document.createElement("span");
      chinese.className = "def-zh";
      chinese.textContent = sense.defZh;
      li.append(chinese);
    }

    const labels = document.createElement("div");
    (sense.labels || []).forEach((label) => {
      const badge = document.createElement("span");
      badge.className = "label";
      badge.textContent = label;
      labels.append(badge);
    });
    if (labels.childElementCount) li.append(labels);

    if (sense.example && (sense.example.en || sense.example.zh)) {
      const example = document.createElement("div");
      example.className = "example";
      const text = [sense.example.en, sense.example.zh].filter(Boolean).join("  ");
      example.append(document.createTextNode(text));
      if (sense.example.audio) {
        const button = document.createElement("button");
        button.textContent = "▶";
        button.addEventListener("click", () => playAudio(sense.example.audio, dictionaryId));
        example.append(button);
      }
      li.append(example);
    }
    return li;
  }

  async function playAudio(key, dictionaryId) {
    const response = await send({
      type: "gxc:audio",
      key,
      ...(dictionaryId ? { dictionaryId } : {})
    });
    if (!response.ok) {
      toast("发音暂时不可用");
      return;
    }
    try {
      new Audio(`data:${response.mime || "audio/mpeg"};base64,${response.base64}`).play().catch(() => toast("发音暂时不可用"));
    } catch {
      toast("发音暂时不可用");
    }
  }

  function toast(text) {
    if (!shadow || !host) return;
    shadow.querySelectorAll(".audio-toast").forEach((node) => node.remove());
    const note = document.createElement("div");
    note.className = "audio-toast error";
    note.textContent = text;
    shadow.querySelector(".body").append(note);
    setTimeout(() => note.remove(), 2500);
  }

  function posName(pos) {
    return POS_NAMES[pos.replace(/\.$/, "").toLowerCase()] || "";
  }

  let dictionaryViewModule;
  function loadDictionaryView() {
    if (!dictionaryViewModule) {
      dictionaryViewModule = import(chrome.runtime.getURL("src/lib/dictionary-view.js"));
    }
    return dictionaryViewModule;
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
    cardQuery = "";
    cardAuto = false;
    autoPending = "";
    if (host) {
      host.remove();
      host = null;
      shadow = null;
      cardRect = null;
    }
  }
})();
