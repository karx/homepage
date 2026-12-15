/*! kaaro-canopy v0.1.0 | MIT | https://github.com/karx/kaaroCanopy */

// src/tokenize.js
var EDGE = /^[\p{P}\p{S}]+|[\p{P}\p{S}]+$/gu;
var RUN = /\S+/gu;
function displayWord(raw) {
  return String(raw).normalize("NFC").replace(EDGE, "");
}
function normalizeWord(raw) {
  return displayWord(raw).toLocaleLowerCase();
}
function wordsIn(str) {
  const out = [];
  const s = String(str ?? "");
  for (const m of s.matchAll(RUN)) {
    const word = displayWord(m[0]);
    if (!word) continue;
    out.push({ raw: m[0], word, key: word.toLocaleLowerCase(), start: m.index, end: m.index + m[0].length });
  }
  return out;
}
function tokenize(text) {
  const tokens = [];
  const lines = [];
  let stanza = 0;
  let gap = false;
  const src = String(text ?? "").replace(/\r\n?/g, "\n").split("\n");
  for (const row of src) {
    const ws = wordsIn(row);
    if (!ws.length) {
      if (lines.length) gap = true;
      continue;
    }
    if (gap) {
      stanza++;
      gap = false;
    }
    const line = { index: lines.length, stanza, text: row.trim(), tokens: [] };
    for (const w of ws) {
      const t = { index: tokens.length, line: line.index, key: w.key, word: w.word, raw: w.raw };
      tokens.push(t);
      line.tokens.push(t.index);
    }
    lines.push(line);
  }
  return { tokens, lines };
}

// src/model.js
function node(key, word) {
  return { key, word, count: 0, hits: [], kids: /* @__PURE__ */ new Map() };
}
function insert(root, seq, occ, tokens) {
  let n = root;
  for (const ti of seq) {
    const t = tokens[ti];
    let c = n.kids.get(t.key);
    if (!c) {
      c = node(t.key, t.word);
      n.kids.set(t.key, c);
    }
    c.count++;
    c.hits.push({ occ, token: ti });
    n = c;
  }
}
function finalize(raw, maxBranches, reversed) {
  const words = [raw.word];
  let cur = raw;
  while (cur.kids.size === 1) {
    const only = cur.kids.values().next().value;
    if (only.count !== cur.count) break;
    words.push(only.word);
    cur = only;
  }
  const kids = sortKids([...cur.kids.values()]);
  const children = cap(kids.map((k) => finalize(k, maxBranches, reversed)), maxBranches);
  const label = (reversed ? words.slice().reverse() : words).join(" ");
  return {
    label,
    words: reversed ? words.slice().reverse() : words,
    count: raw.count,
    hits: raw.hits,
    occs: raw.hits.map((h2) => h2.occ),
    children
  };
}
function sortKids(kids) {
  return kids.sort((a, b) => b.count - a.count || a.hits[0].token - b.hits[0].token);
}
function cap(list, maxBranches) {
  if (list.length <= maxBranches) return list;
  const keep = list.slice(0, Math.max(1, maxBranches - 1));
  const rest = list.slice(keep.length);
  keep.push({
    label: "+" + rest.length + " more",
    words: [],
    count: rest.reduce((s, n) => s + n.count, 0),
    hits: [],
    occs: rest.flatMap((n) => n.occs),
    children: [],
    more: rest.length
  });
  return keep;
}
function buildTree(doc, focusIndex, opts = {}) {
  const mode = opts.mode === "suffix" ? "suffix" : "double";
  const maxBranches = Math.max(1, opts.maxBranches ?? 6);
  const maxDepth = Math.max(1, opts.maxDepth ?? 6);
  const { tokens, lines } = doc;
  const focus = tokens[focusIndex];
  if (!focus) return null;
  const occurrences = [];
  const sRoot = node(focus.key, focus.word);
  const pRoot = node(focus.key, focus.word);
  for (const t of tokens) {
    if (t.key !== focus.key) continue;
    occurrences.push(t.index);
    const lt = lines[t.line].tokens;
    const pos = lt.indexOf(t.index);
    insert(sRoot, lt.slice(pos + 1, pos + 1 + maxDepth), t.index, tokens);
    if (mode === "double") insert(pRoot, lt.slice(Math.max(0, pos - maxDepth), pos).reverse(), t.index, tokens);
  }
  const side = (root, reversed) => cap(sortKids([...root.kids.values()]).map((k) => finalize(k, maxBranches, reversed)), maxBranches);
  return {
    focus: { index: focusIndex, key: focus.key, word: focus.word, line: focus.line, count: occurrences.length, occurrences },
    suffix: side(sRoot, false),
    prefix: mode === "double" ? side(pRoot, true) : []
  };
}
function targetFor(branch, focusIndex) {
  if (!branch || !branch.hits || !branch.hits.length) return null;
  const mine = branch.hits.find((h2) => h2.occ === focusIndex);
  return (mine || branch.hits[0]).token;
}

// src/layout.js
var ROW = 32;
var GAP = 24;
var PAD = 16;
var FOCUS_SIZE = 28;
function sizeFor(count) {
  if (count >= 5) return 20;
  if (count >= 3) return 18;
  if (count === 2) return 16;
  return 14;
}
var approx = (text, size) => [...String(text)].length * size * 0.56;
function elbow(x1, y1, x2, y2, dir) {
  const a = x1 + dir * 4;
  const b = x2 - dir * 4;
  const m = x1 + dir * (GAP / 2);
  if (Math.abs(y1 - y2) < 0.5) return "M" + r(a) + " " + r(y1) + "H" + r(b);
  return "M" + r(a) + " " + r(y1) + "H" + r(m) + "V" + r(y2) + "H" + r(b);
}
var r = (n) => Math.round(n * 10) / 10;
function layoutTree(tree, opts = {}) {
  const measure = opts.measure || approx;
  const fw = measure(tree.focus.word, FOCUS_SIZE, true);
  const root = { kind: "focus", label: tree.focus.word, x: 0, y: 0, w: fw, size: FOCUS_SIZE, anchor: "middle", current: true, side: null, depth: 0, ref: null };
  const nodes = [root];
  const links = [];
  for (const [side, dir] of [["suffix", 1], ["prefix", -1]]) {
    const kids = tree[side] || [];
    if (!kids.length) continue;
    let row = 0;
    const placed = [];
    const pending = [];
    const place = (n, edge, depth) => {
      const size = n.more ? 12 : sizeFor(n.count);
      const w = measure(n.label, size, false);
      const x = edge + dir * GAP;
      const outer = x + dir * w;
      const p = {
        kind: n.more ? "more" : "branch",
        label: n.label,
        x,
        y: 0,
        w,
        size,
        anchor: dir > 0 ? "start" : "end",
        side,
        depth,
        current: !n.more && n.occs.includes(tree.focus.index),
        count: n.count,
        ref: n
      };
      if (n.children.length) {
        const cs = n.children.map((c) => place(c, outer, depth + 1));
        p.y = (cs[0].y + cs[cs.length - 1].y) / 2;
        for (const c of cs) pending.push({ from: p, fx: outer, to: c, dir });
      } else {
        p.y = row++ * ROW;
      }
      placed.push(p);
      return p;
    };
    const top = kids.map((k) => place(k, dir * fw / 2, 1));
    for (const c of top) pending.push({ from: root, fx: dir * fw / 2, to: c, dir });
    const shift = -((row - 1) * ROW) / 2;
    for (const p of placed) p.y += shift;
    for (const l of pending) {
      links.push({ side, current: l.to.current, d: elbow(l.fx, l.from.y, l.to.x, l.to.y, l.dir) });
    }
    nodes.push(...placed);
  }
  let half = fw / 2, minY = -ROW / 2, maxY = ROW / 2;
  for (const n of nodes) {
    const far = n.anchor === "middle" ? n.w / 2 : Math.abs(n.x) + n.w;
    half = Math.max(half, far);
    minY = Math.min(minY, n.y - ROW / 2);
    maxY = Math.max(maxY, n.y + ROW / 2);
  }
  half += PAD;
  const viewBox = [r(-half), r(minY - PAD), r(half * 2), r(maxY - minY + PAD * 2)];
  return { nodes, links, viewBox };
}

// src/render-svg.js
var NS = "http://www.w3.org/2000/svg";
function createMeasure(el) {
  const cache = /* @__PURE__ */ new Map();
  let ctx = null;
  let family = "sans-serif";
  try {
    ctx = el.ownerDocument.createElement("canvas").getContext("2d");
    const view = el.ownerDocument.defaultView;
    family = view && view.getComputedStyle(el).fontFamily || family;
  } catch (e) {
    ctx = null;
  }
  return (text, size, bold) => {
    const k = size + "|" + (bold ? 1 : 0) + "|" + text;
    let w = cache.get(k);
    if (w == null) {
      if (ctx) {
        ctx.font = (bold ? "700 " : "400 ") + size + "px " + family;
        w = ctx.measureText(text).width;
      } else w = [...text].length * size * 0.56;
      cache.set(k, w);
    }
    return w;
  };
}
function make(d, tag, attrs) {
  const n = d.createElementNS(NS, tag);
  for (const k in attrs) n.setAttribute(k, attrs[k]);
  return n;
}
function createSvg(d, titleId) {
  const svg = make(d, "svg", { class: "kc-svg", role: "img", "aria-labelledby": titleId, preserveAspectRatio: "xMidYMid meet", focusable: "false" });
  const title = make(d, "title", { id: titleId });
  svg.append(title);
  return { svg, title };
}
function renderTree(svg, title, L, label) {
  const d = svg.ownerDocument;
  title.textContent = label;
  svg.setAttribute("viewBox", L.viewBox.join(" "));
  const old = svg.querySelector("g.kc-tree");
  const g = make(d, "g", { class: "kc-tree kc-enter" });
  for (const l of L.links) {
    g.append(make(d, "path", { d: l.d, class: "kc-link" + (l.current ? " kc-link--current" : "") }));
  }
  const picks = /* @__PURE__ */ new Map();
  L.nodes.forEach((n, i) => {
    const cls = ["kc-node", "kc-node--" + n.kind];
    if (n.current && n.kind !== "focus") cls.push("kc-node--current");
    const t = make(d, "text", {
      x: Math.round(n.x * 10) / 10,
      y: Math.round(n.y * 10) / 10,
      "text-anchor": n.anchor,
      "dominant-baseline": "central",
      "font-size": n.size,
      class: cls.join(" ")
    });
    t.textContent = n.label;
    if (n.kind === "branch") {
      t.dataset.kcNode = String(i);
      picks.set(String(i), n.ref);
    }
    if (n.kind === "focus") {
      g.append(make(d, "rect", { class: "kc-focus-bar", x: -n.w / 2, y: n.size / 2 + 2, width: n.w, height: 2 }));
    }
    g.append(t);
  });
  if (old) old.replaceWith(g);
  else svg.append(g);
  return picks;
}

// src/reader.js
var BLOCK = /^(P|DIV|LI|H[1-6]|BLOCKQUOTE|PRE|SECTION|ARTICLE|UL|OL|TABLE|TR|DD|DT|FIGURE|HEADER|FOOTER|ASIDE)$/;
var SKIP = /^(SCRIPT|STYLE|TEMPLATE|NOSCRIPT|SVG|BUTTON|SELECT|TEXTAREA|INPUT)$/;
function wrapReader(root) {
  const d = root.ownerDocument;
  const tokens = [];
  const lines = [];
  const wordEls = [];
  const lineEls = [];
  const segs = [];
  let cur = [];
  let stanza = 0;
  let stanzaPending = false;
  const endLine = (block) => {
    if (cur.length) {
      const idx = lines.length;
      lines.push({ index: idx, stanza, text: cur.map((i) => tokens[i].raw).join(" "), tokens: cur });
      cur = [];
    }
    if (block && lines.length) stanzaPending = true;
  };
  const wrapText = (tn) => {
    const text = tn.data;
    const ws = wordsIn(text);
    if (!ws.length) return;
    if (stanzaPending && cur.length === 0) {
      stanza++;
      stanzaPending = false;
    }
    const lineIdx = lines.length;
    const frag = d.createDocumentFragment();
    const first = ws[0].start;
    const last = ws[ws.length - 1].end;
    if (first > 0) frag.append(text.slice(0, first));
    const seg = d.createElement("span");
    seg.className = "kc-seg";
    seg.dataset.kcLine = String(lineIdx);
    let at = first;
    for (const w of ws) {
      if (w.start > at) seg.append(text.slice(at, w.start));
      const s = d.createElement("span");
      s.className = "kc-word";
      s.textContent = w.raw;
      const t = { index: tokens.length, line: lineIdx, key: w.key, word: w.word, raw: w.raw };
      s.dataset.kcI = String(t.index);
      tokens.push(t);
      wordEls.push(s);
      cur.push(t.index);
      seg.append(s);
      at = w.end;
    }
    frag.append(seg);
    if (last < text.length) frag.append(text.slice(last));
    (lineEls[lineIdx] || (lineEls[lineIdx] = [])).push(seg);
    segs.push(seg);
    tn.replaceWith(frag);
  };
  const walk = (el) => {
    for (const child of [...el.childNodes]) {
      if (child.nodeType === 3) {
        wrapText(child);
        continue;
      }
      if (child.nodeType !== 1) continue;
      const tag = child.tagName.toUpperCase();
      if (tag === "BR") {
        endLine(false);
        continue;
      }
      if (SKIP.test(tag) || child.hidden || child.getAttribute("aria-hidden") === "true") continue;
      const block = BLOCK.test(tag);
      if (block) endLine(true);
      walk(child);
      if (block) endLine(true);
    }
  };
  walk(root);
  endLine(false);
  let curWord = -1;
  let curLine = -1;
  return {
    doc: { tokens, lines },
    wordEl: (i) => wordEls[i] || null,
    lineEls: (l) => lineEls[l] || [],
    highlight(i) {
      const t = tokens[i];
      if (curWord >= 0 && wordEls[curWord]) {
        wordEls[curWord].classList.remove("kc-word--current");
        wordEls[curWord].removeAttribute("aria-current");
      }
      if (t && t.line !== curLine) {
        for (const s of lineEls[curLine] || []) s.classList.remove("kc-seg--current");
        for (const s of lineEls[t.line] || []) s.classList.add("kc-seg--current");
        curLine = t.line;
      }
      if (t && wordEls[i]) {
        wordEls[i].classList.add("kc-word--current");
        wordEls[i].setAttribute("aria-current", "true");
      }
      curWord = t ? i : -1;
    },
    unwrap() {
      for (const s of segs) if (s.isConnected) s.replaceWith(d.createTextNode(s.textContent));
      root.normalize();
    }
  };
}

// src/player.js
var MIN_SPEED = 80;
var MAX_SPEED = 5e3;
var clampSpeed = (ms) => Math.min(MAX_SPEED, Math.max(MIN_SPEED, Number(ms) || 250));
function createPlayer({ onTick, onStop, speed = 250 }) {
  let timer = 0;
  let playing = false;
  let ms = clampSpeed(speed);
  const arm = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!playing) return;
      if (onTick() === false) stop(true);
      else arm();
    }, ms);
  };
  function stop(ended) {
    clearTimeout(timer);
    if (!playing) return;
    playing = false;
    onStop && onStop(!!ended);
  }
  return {
    get playing() {
      return playing;
    },
    get speed() {
      return ms;
    },
    start() {
      if (playing) return false;
      playing = true;
      arm();
      return true;
    },
    stop,
    setSpeed(v) {
      ms = clampSpeed(v);
      if (playing) arm();
      return ms;
    },
    destroy() {
      playing = false;
      clearTimeout(timer);
    }
  };
}

// src/index.js
var version = "0.1.0";
var SPEEDS = [[600, "Slow"], [400, "Calm"], [250, "Read"], [150, "Fast"]];
var EVENTS = ["focus", "play", "pause", "end", "speed"];
function uid() {
  return "kc-" + Math.random().toString(36).slice(2, 9);
}
function h(d, tag, props, kids) {
  const n = d.createElement(tag);
  for (const k in props || {}) {
    if (k === "class") n.className = props[k];
    else if (k === "text") n.textContent = props[k];
    else n.setAttribute(k, props[k]);
  }
  for (const c of kids || []) n.append(c);
  return n;
}
function createCanopy(el, opts = {}) {
  if (!el || el.nodeType !== 1) throw new TypeError("createCanopy: el must be an Element");
  const o = Object.assign({ focusIndex: 0, mode: "double", speed: 250, maxBranches: 6, maxDepth: 6, theme: "auto", reducedMotion: "auto", controls: true, follow: true, label: "Word tree" }, opts);
  const d = el.ownerDocument;
  const win = d.defaultView;
  const ac = new AbortController();
  const sig = { signal: ac.signal };
  const handlers = Object.fromEntries(EVENTS.map((e) => [e, /* @__PURE__ */ new Set()]));
  const id = uid();
  const reader = o.reader ? wrapReader(o.reader) : null;
  const doc = reader ? reader.doc : tokenize(o.text || "");
  const total = doc.tokens.length;
  const mq = win && win.matchMedia ? win.matchMedia("(prefers-reduced-motion: reduce)") : null;
  const reduced = () => o.reducedMotion === true ? true : o.reducedMotion === false ? false : !!(mq && mq.matches);
  const applyMotion = () => {
    const v = reduced() ? "reduce" : "full";
    el.dataset.kcMotion = v;
    if (o.reader) o.reader.dataset.kcMotion = v;
  };
  if (mq && mq.addEventListener) mq.addEventListener("change", applyMotion, sig);
  el.classList.add("kc");
  el.dataset.kcTheme = o.theme;
  if (o.reader) {
    o.reader.classList.add("kc-reader");
    o.reader.dataset.kcTheme = o.theme;
  }
  applyMotion();
  const posEl = h(d, "span", { class: "kc-eyebrow-data" });
  const lineEl = h(d, "span", { class: "kc-eyebrow-data" });
  const countEl = h(d, "span", { class: "kc-eyebrow-data" });
  const eyebrow = h(d, "p", { class: "kc-eyebrow" }, [h(d, "span", { class: "kc-eyebrow-title", text: "Canopy" }), posEl, lineEl, countEl]);
  const hintId = id + "-hint";
  const stage = h(d, "div", { class: "kc-stage", tabindex: "0", role: "group", "aria-roledescription": "word tree", "aria-label": o.label, "aria-describedby": hintId });
  const { svg, title } = createSvg(d, id + "-title");
  stage.append(svg);
  const live = h(d, "p", { class: "kc-sr", "aria-live": "polite", "aria-atomic": "true" });
  const hint = h(d, "p", { class: "kc-hint", id: hintId });
  hint.innerHTML = '<kbd>\u2190</kbd><kbd>\u2192</kbd> word <span aria-hidden="true">\xB7</span> <kbd>\u2191</kbd><kbd>\u2193</kbd> line <span aria-hidden="true">\xB7</span> <kbd>Space</kbd> play or pause <span aria-hidden="true">\xB7</span> click any word';
  let playBtn = null, prevBtn = null, nextBtn = null, speedSel = null;
  const parts = [eyebrow, stage];
  if (o.controls) {
    playBtn = h(d, "button", { type: "button", class: "kc-btn kc-btn--primary" });
    prevBtn = h(d, "button", { type: "button", class: "kc-btn", "aria-label": "Previous word" }, [h(d, "span", { "aria-hidden": "true", text: "\u2190" }), h(d, "span", { class: "kc-btn-text", text: " Prev" })]);
    nextBtn = h(d, "button", { type: "button", class: "kc-btn", "aria-label": "Next word" }, [h(d, "span", { class: "kc-btn-text", text: "Next " }), h(d, "span", { "aria-hidden": "true", text: "\u2192" })]);
    speedSel = h(d, "select", { class: "kc-select", id: id + "-speed" });
    for (const [ms, name] of SPEEDS) speedSel.append(h(d, "option", { value: String(ms), text: name + " " + ms + "ms" }));
    const speedLabel = h(d, "label", { class: "kc-label", for: id + "-speed", text: "Speed" });
    parts.push(h(d, "div", { class: "kc-controls" }, [playBtn, prevBtn, nextBtn, h(d, "span", { class: "kc-speed" }, [speedLabel, speedSel])]));
  }
  parts.push(hint, live);
  el.replaceChildren(...parts);
  let measure = createMeasure(svg);
  const measureReset = () => {
    measure = createMeasure(svg);
  };
  let focus = -1;
  let picks = /* @__PURE__ */ new Map();
  let destroyed = false;
  const emit = (name, detail) => {
    for (const fn of handlers[name]) {
      try {
        fn(detail);
      } catch (e) {
        (win && win.console || console).error(e);
      }
    }
    el.dispatchEvent(new CustomEvent("kaarocanopy:" + name, { detail }));
  };
  const say = (msg) => {
    live.textContent = msg;
  };
  const player = createPlayer({
    speed: o.speed,
    onTick: () => {
      if (focus >= total - 1) return false;
      setFocus(focus + 1, { source: "play" });
      return focus < total - 1;
    },
    onStop: (ended) => {
      syncPlay();
      emit("pause", { index: focus, ended });
      if (ended) {
        emit("end", { index: focus });
        say("End of poem.");
      }
    }
  });
  if (speedSel) {
    const s = String(player.speed);
    if (![...speedSel.options].some((op) => op.value === s)) speedSel.append(h(d, "option", { value: s, text: "Custom " + s + "ms" }));
    speedSel.value = s;
  }
  function syncPlay() {
    if (!playBtn) return;
    playBtn.replaceChildren(h(d, "span", { "aria-hidden": "true", class: "kc-glyph", text: player.playing ? "\u275A\u275A" : "\u25B6" }), player.playing ? " Pause" : " Play");
    playBtn.disabled = total === 0;
    if (prevBtn) prevBtn.disabled = focus <= 0;
    if (nextBtn) nextBtn.disabled = focus >= total - 1;
  }
  function lineVisible(segs) {
    const r2 = segs[0].getBoundingClientRect();
    const er = el.getBoundingClientRect();
    const vh = win.innerHeight || d.documentElement.clientHeight;
    const top = er.top <= 1 && er.bottom > 0 && er.bottom < vh * 0.6 ? er.bottom : 0;
    return r2.top >= top && r2.bottom <= vh;
  }
  function render() {
    if (!total) {
      svg.removeAttribute("viewBox");
      const old = svg.querySelector("g.kc-tree");
      if (old) old.remove();
      title.textContent = "No words to map.";
      posEl.textContent = "No words";
      lineEl.textContent = "";
      countEl.textContent = "";
      return;
    }
    const tree = buildTree(doc, focus, o);
    const L = layoutTree(tree, { measure });
    const t = doc.tokens[focus];
    const label = "Word tree centred on \u201C" + t.word + "\u201D: " + tree.prefix.length + " branches before, " + tree.suffix.length + " after.";
    picks = renderTree(svg, title, L, label);
    posEl.textContent = "Word " + (focus + 1) + " / " + total;
    lineEl.textContent = "Line " + (t.line + 1) + " / " + doc.lines.length;
    countEl.textContent = "\xD7" + tree.focus.count + " in poem";
  }
  function setFocus(i, meta) {
    if (destroyed || !total) return api;
    const source = meta && meta.source || "api";
    const next = Math.max(0, Math.min(total - 1, Math.trunc(Number(i) || 0)));
    if (next === focus) return api;
    focus = next;
    render();
    if (reader) {
      reader.highlight(focus);
      const t2 = doc.tokens[focus];
      const segs = reader.lineEls(t2.line);
      if (o.follow && source !== "reader" && source !== "init" && segs.length && win && !lineVisible(segs)) {
        segs[0].scrollIntoView({ block: "center", behavior: reduced() ? "auto" : "smooth" });
      }
    }
    syncPlay();
    const t = doc.tokens[focus];
    const detail = { index: focus, word: t.word, key: t.key, line: t.line, source };
    if (source !== "play" && source !== "api" && source !== "init") say(t.word + ", line " + (t.line + 1));
    emit("focus", detail);
    return api;
  }
  function play() {
    if (destroyed || !total || player.playing) return api;
    if (focus >= total - 1) setFocus(0, { source: "play" });
    player.start();
    syncPlay();
    say("Playing.");
    emit("play", { index: focus });
    return api;
  }
  function pause() {
    if (player.playing) {
      player.stop(false);
      say("Paused at \u201C" + doc.tokens[focus].word + "\u201D.");
    }
    return api;
  }
  function toggle() {
    return player.playing ? pause() : play();
  }
  function step(delta = 1, meta) {
    pause();
    return setFocus(focus + (Math.trunc(Number(delta)) || 0), meta || { source: "step" });
  }
  function stepLine(delta) {
    const t = doc.tokens[focus];
    const l = doc.lines[Math.max(0, Math.min(doc.lines.length - 1, t.line + delta))];
    pause();
    return setFocus(l.tokens[0], { source: "key" });
  }
  el.addEventListener("keydown", (e) => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || !total) return;
    const tag = e.target && e.target.tagName;
    if (tag === "SELECT") return;
    const onButton = tag === "BUTTON";
    let done = true;
    switch (e.key) {
      case "ArrowRight":
        step(1, { source: "key" });
        break;
      case "ArrowLeft":
        step(-1, { source: "key" });
        break;
      case "ArrowDown":
        stepLine(1);
        break;
      case "ArrowUp":
        stepLine(-1);
        break;
      case "Home":
        pause();
        setFocus(0, { source: "key" });
        break;
      case "End":
        pause();
        setFocus(total - 1, { source: "key" });
        break;
      case "Escape":
        if (player.playing) pause();
        else done = false;
        break;
      case " ":
      case "Spacebar":
      case "k":
      case "K":
        if (onButton && e.key !== "k" && e.key !== "K") done = false;
        else toggle();
        break;
      default:
        done = false;
    }
    if (done) e.preventDefault();
  }, sig);
  svg.addEventListener("click", (e) => {
    const n = e.target.closest && e.target.closest("[data-kc-node]");
    if (!n) return;
    const tgt = targetFor(picks.get(n.dataset.kcNode), focus);
    if (tgt != null) {
      pause();
      setFocus(tgt, { source: "tree" });
    }
  }, sig);
  if (o.reader) {
    o.reader.addEventListener("click", (e) => {
      const w = e.target.closest && e.target.closest(".kc-word");
      if (!w || !o.reader.contains(w)) return;
      const sel = win && win.getSelection && win.getSelection();
      if (sel && String(sel).length) return;
      pause();
      setFocus(Number(w.dataset.kcI), { source: "reader" });
    }, sig);
  }
  if (playBtn) playBtn.addEventListener("click", () => toggle(), sig);
  if (prevBtn) prevBtn.addEventListener("click", () => step(-1, { source: "button" }), sig);
  if (nextBtn) nextBtn.addEventListener("click", () => step(1, { source: "button" }), sig);
  if (speedSel) speedSel.addEventListener("change", () => setSpeed(Number(speedSel.value)), sig);
  function setSpeed(ms) {
    const v = player.setSpeed(clampSpeed(ms));
    if (speedSel && speedSel.value !== String(v)) {
      if (![...speedSel.options].some((op) => op.value === String(v))) speedSel.append(h(d, "option", { value: String(v), text: "Custom " + v + "ms" }));
      speedSel.value = String(v);
    }
    emit("speed", { speed: v });
    return api;
  }
  function on(name, fn) {
    if (!handlers[name]) throw new Error('kaaroCanopy: unknown event "' + name + '"');
    handlers[name].add(fn);
    return () => handlers[name].delete(fn);
  }
  function off(name, fn) {
    if (handlers[name]) handlers[name].delete(fn);
    return api;
  }
  function setTheme(theme) {
    o.theme = theme === "light" || theme === "dark" ? theme : "auto";
    el.dataset.kcTheme = o.theme;
    if (o.reader) o.reader.dataset.kcTheme = o.theme;
    measureReset();
    render();
    return api;
  }
  function getState() {
    const t = doc.tokens[focus];
    return { index: focus, word: t ? t.word : null, line: t ? t.line : -1, total, lines: doc.lines.length, playing: player.playing, speed: player.speed };
  }
  function destroy() {
    if (destroyed) return;
    destroyed = true;
    player.destroy();
    ac.abort();
    for (const k in handlers) handlers[k].clear();
    if (reader) {
      reader.unwrap();
      o.reader.classList.remove("kc-reader");
      delete o.reader.dataset.kcTheme;
      delete o.reader.dataset.kcMotion;
    }
    el.replaceChildren();
    el.classList.remove("kc");
    delete el.dataset.kcTheme;
    delete el.dataset.kcMotion;
  }
  const api = { setFocus: (i) => setFocus(i, { source: "api" }), play, pause, toggle, setTheme, step: (n) => step(n, { source: "api" }), next: () => step(1, { source: "api" }), prev: () => step(-1, { source: "api" }), setSpeed, on, off, getState, destroy, doc };
  focus = -1;
  if (total) setFocus(o.focusIndex, { source: "init" });
  else render();
  syncPlay();
  return api;
}
export {
  buildTree,
  createCanopy,
  displayWord,
  layoutTree,
  normalizeWord,
  targetFor,
  tokenize,
  version,
  wordsIn
};
