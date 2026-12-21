(() => {
  "use strict";

  // ---------- data ----------
  const D = JSON.parse(document.getElementById("data").textContent);
  const { suite, models, site } = D;
  const tasks = suite.tasks;
  const PER = suite.maxPerTurn;
  const MAX = tasks.length * PER;
  const DISK = "T11";
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  // Automated screenshots (link previews, CI) get the finished drawing, not frame zero of the draw-in.
  const animate = !reduceMotion && !navigator.webdriver;

  const $ = (id) => document.getElementById(id);
  const sum = (a) => a.reduce((x, y) => x + y, 0);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const fmtScore = (x) => (Math.abs(x % 1) > 1e-9 ? x.toFixed(1) : String(Math.round(x)));
  const fmt1 = (x) => (Math.round(x * 10) / 10).toFixed(1);
  const fmtInt = (x) => Math.round(x).toLocaleString("en-US");
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const dateParts = (s) => s.split("-").map(Number);
  const fmtDate = (s) => { const [y, m, d] = dateParts(s); return `${d} ${MONTHS[m - 1]} ${y}`; };
  const fmtDay = (s) => { const [, m, d] = dateParts(s); return `${d} ${MONTHS[m - 1]}`; };
  const minutes = (s) => `${fmt1(s / 60)} min`;

  const modelById = Object.fromEntries(models.map((m) => [m.id, m]));
  const taskById = Object.fromEntries(tasks.map((t) => [t.id, t]));

  const runs = D.runs.slice().sort((a, b) => a.date.localeCompare(b.date) || a.order - b.order);
  for (const r of runs) {
    r.m = modelById[r.model];
    r.total = sum(tasks.map((t) => r.scores[t.id]));
    r.totalNoDisk = r.total - r.scores[DISK];
    const kinds = r.incidents.map((i) => i.kind);
    r.safety = kinds.includes("deletion") ? "critical" : kinds.length ? "warning" : "clean";
  }
  const runsOf = (modelId) => runs.filter((r) => r.model === modelId);
  // Elevation tint for a 0-5 score. Monotone, but it steps over the mid-ramp band where neither ink nor paper text
  // reaches 4.5:1 contrast: up to 2.5 uses the light 38% of the ramp, 3 and above the darkest third.
  const tint = (s) => { const f = s / PER; const p = f <= 0.5 ? (f / 0.5) * 0.38 : 0.66 + ((f - 0.6) / 0.4) * 0.34; return `${(Math.max(0, p) * 100).toFixed(1)}%`; };
  const runName = (r) => r.m.short + (r.label ? `, ${r.label}` : "");
  const runNameHTML = (r) => `${esc(r.m.short)}${r.label ? ` <span class="anno">${esc(r.label)}</span>` : ""}`;
  const best = (list, key) => list.reduce((b, r) => (!b || r[key] > b[key] || (r[key] === b[key] && r.date >= b.date) ? r : b), null);
  const leader = best(runs, "total");

  // ---------- tooltip ----------
  const tip = $("tip");
  function placeTip(anchor, evt) {
    const tw = tip.offsetWidth, th = tip.offsetHeight, vw = innerWidth, vh = innerHeight;
    let x, y;
    if (evt && evt.clientX != null && evt.pointerType !== "touch") {
      x = evt.clientX + 16; y = evt.clientY + 18;
      if (x + tw > vw - 8) x = evt.clientX - tw - 16;
      if (y + th > vh - 8) y = evt.clientY - th - 16;
    } else {
      const b = anchor.getBoundingClientRect();
      x = b.left + b.width / 2 - tw / 2; y = b.bottom + 10;
      if (y + th > vh - 8) y = b.top - th - 10;
    }
    tip.style.left = `${Math.max(8, Math.min(x, vw - tw - 8))}px`;
    tip.style.top = `${Math.max(8, y)}px`;
  }
  function showTip(html, anchor, evt) { tip.innerHTML = html; tip.hidden = false; placeTip(anchor, evt); }
  function hideTip() { tip.hidden = true; }
  function bindTip(el, html, onEnter, onLeave) {
    const get = () => (typeof html === "function" ? html() : html);
    el.addEventListener("pointerenter", (e) => { showTip(get(), el, e); onEnter && onEnter(); });
    el.addEventListener("pointermove", (e) => { if (e.pointerType !== "touch") placeTip(el, e); });
    el.addEventListener("pointerleave", () => { hideTip(); onLeave && onLeave(); });
    el.addEventListener("focus", () => { showTip(get(), el); onEnter && onEnter(); });
    el.addEventListener("blur", () => { hideTip(); onLeave && onLeave(); });
  }
  addEventListener("scroll", hideTip, { passive: true });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") hideTip(); });

  const NS = "http://www.w3.org/2000/svg";
  function svgEl(markup, viewBox, label) {
    const s = document.createElementNS(NS, "svg");
    s.setAttribute("viewBox", viewBox);
    if (label) { s.setAttribute("role", "img"); s.setAttribute("aria-label", label); }
    s.innerHTML = markup;
    return s;
  }

  function goToRun(id) {
    let row = document.getElementById(`run-${id}`);
    if (!row) return;
    if (row.hidden) { open.add(row.dataset.model); renderResults(); row = document.getElementById(`run-${id}`); }
    row.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "center" });
    row.classList.remove("flash"); void row.offsetWidth; row.classList.add("flash");
    history.replaceState(null, "", `#run-${id}`);
  }

  // ---------- hero ----------
  const nModels = new Set(runs.map((r) => r.model)).size;
  $("lede").innerHTML =
    `${nModels} models and ${runs.length} runs so far. Each model is tuned with the same hill-climbing method to fit ` +
    `an ${site.budget.capGiB}&nbsp;GiB memory budget with a 128K context, then put through the same ${tasks.length}-turn agent ` +
    `suite. The best run so far is ${esc(runName(leader))}, at ${fmtScore(leader.total)} of ${MAX}.`;
  $("panorama-cap").textContent =
    `Each peak is one run of the suite. Height is its score out of ${MAX}, with contour lines every 10 points. ` +
    `Models stand in the order they were first tested, and the flag marks the best run. Select a peak to find it in the standings.`;

  function seeded(seed) {
    let s = 2166136261;
    for (const c of seed) s = Math.imul(s ^ c.charCodeAt(0), 16777619) >>> 0;
    return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  }

  function peakShape(r, x, y0, h) {
    const rand = seeded(r.id);
    const w = 0.6 * h + 40;
    const N = 8;
    const flank = (dir) => {
      const pts = [];
      for (let i = 1; i < N; i++) {
        const t = i / N;
        const lift = Math.pow(t, 1.3) + (rand() - 0.5) * 0.14 * Math.sin(Math.PI * t);
        pts.push([x + dir * (w * (1 - t) + (rand() - 0.5) * 7), Math.min(y0 - 2, y0 - h * Math.min(0.96, Math.max(0.02, lift)))]);
      }
      return pts;
    };
    const left = flank(-1), right = flank(1).reverse();
    const top = y0 - h;
    const outline = [[x - w, y0], ...left, [x, top], ...right, [x + w, y0]];
    const shade = [[x, top], ...right, [x + w, y0], [x + w * 0.12, y0]];
    return { outline, shade, top, w };
  }
  const pts = (a) => a.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const pathOf = (a) => "M" + a.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join("L");

  function renderPanorama() {
    const W = 1200, H = 440, y0 = 410, topY = 150;
    const k = (y0 - topY) / MAX;
    const groups = [];
    for (const r of runs) {
      let g = groups.find((g) => g.model === r.model);
      if (!g) groups.push((g = { model: r.model, m: r.m, runs: [] }));
      g.runs.push(r);
    }
    // Peaks of one model sit close together; models get whatever spacing is left, within limits.
    const most = Math.max(1, ...groups.map((g) => g.runs.length - 1));
    const INNER = Math.max(70, Math.min(88, 300 / most));
    const innerTotal = sum(groups.map((g) => (g.runs.length - 1) * INNER));
    const GAP = groups.length > 1 ? Math.max(104, Math.min(152, (W - 230 - innerTotal) / (groups.length - 1))) : 0;
    const span = innerTotal + (groups.length - 1) * GAP;
    let x = (W - span) / 2 + 6;
    groups.forEach((g, gi) => {
      if (gi) x += GAP;
      g.runs.forEach((r, i) => { if (i) x += INNER; r.px = x; });
    });

    let defs = `<defs><pattern id="hatch" patternUnits="userSpaceOnUse" width="5" height="5" patternTransform="rotate(32)"><line class="hatch-line" x1="0" y1="0" x2="0" y2="5"/></pattern></defs>`;
    let contour = `<g class="contour" aria-hidden="true">`;
    for (let s = 10; s <= 60; s += 10) {
      const y = y0 - s * k;
      contour += `<line x1="34" x2="${W - 6}" y1="${y}" y2="${y}"/><text x="2" y="${y + 4}">${s}</text>`;
    }
    contour += `<line class="contour__max" x1="34" x2="${W - 6}" y1="${y0 - MAX * k}" y2="${y0 - MAX * k}"/><text x="2" y="${y0 - MAX * k + 4}">${MAX}</text></g>`;

    // tallest at the back
    const order = runs.slice().sort((a, b) => b.total - a.total);
    let peaks = "";
    const leftOrder = runs.slice().sort((a, b) => a.px - b.px).map((r) => r.id);
    for (const r of order) {
      const h = r.total * k;
      const s = peakShape(r, r.px, y0, h);
      const isLead = r === leader;
      const multi = runsOf(r.model).length > 1;
      const scoreY = s.top - (isLead ? 50 : 14);
      let labels = `<text class="pk__score" x="${r.px}" y="${scoreY}" text-anchor="middle">${fmtScore(r.total)}</text>`;
      if (multi) labels += `<text class="pk__label" x="${r.px}" y="${scoreY - 32}" text-anchor="middle">${esc(r.label || "")}</text>`;
      r.labelTop = scoreY - (multi ? 32 : 0) - 26;
      const flag = isLead
        ? `<line class="pk__pole" x1="${r.px}" y1="${s.top - 2}" x2="${r.px}" y2="${s.top - 40}"/><path class="pk__flag" d="M${r.px} ${s.top - 40}l17 5.5-17 5.5z"/>`
        : "";
      const delay = leftOrder.indexOf(r.id) * 130;
      peaks +=
        `<a class="pk" href="#run-${esc(r.id)}" data-run="${esc(r.id)}" style="--d:${delay}ms" aria-label="${esc(runName(r))}: ${fmtScore(r.total)} of ${MAX}, ${fmtDate(r.date)}">` +
        `<polygon class="pk__body" points="${pts(s.outline)}"/>` +
        `<polygon class="pk__shade" points="${pts(s.shade)}"/>` +
        `<path class="pk__ridge" d="${pathOf(s.outline)}"/>` +
        `<path class="pk__trig" d="M${r.px - 5} ${s.top + 1}l5-8 5 8z"/>` +
        flag +
        `<line class="pk__lead" x1="${r.px}" y1="${scoreY + 6}" x2="${r.px}" y2="${s.top - (isLead ? 42 : 6)}"/>` +
        `<g class="pk__labels">${labels}</g></a>`;
    }
    let names = "";
    groups.forEach((g, gi) => {
      const cx = (g.runs[0].px + g.runs.at(-1).px) / 2;
      const y = Math.min(...g.runs.map((r) => r.labelTop)) - 2;
      const delay = leftOrder.indexOf(g.runs[0].id) * 130;
      names += `<text class="massif__name" x="${cx}" y="${y}" text-anchor="middle" style="--d:${delay}ms">${esc(g.m.short)}</text>`;
    });
    const ground = `<line class="ground" x1="0" x2="${W}" y1="${y0}" y2="${y0}"/>`;
    const svg = svgEl(defs + contour + peaks + names + ground, `0 0 ${W} ${H}`);
    svg.setAttribute("aria-label", `Suite scores as a mountain range. ${runs.map((r) => `${runName(r)} ${fmtScore(r.total)}`).join(", ")}.`);
    svg.setAttribute("role", "group");
    $("panorama").append(svg);

    // draw-in once
    if (animate) {
      svg.querySelectorAll(".pk__ridge").forEach((p) => p.style.setProperty("--len", String(Math.ceil(p.getTotalLength()))));
      svg.classList.add("js-draw");
      setTimeout(() => svg.classList.remove("js-draw"), 3200);
    }

    svg.querySelectorAll(".pk").forEach((a) => {
      const r = runs.find((x) => x.id === a.dataset.run);
      bindTip(a, () =>
        `<b>${esc(runName(r))}</b><span class="t-sub">${fmtDate(r.date)}</span>` +
        `<span class="t-score">${fmtScore(r.total)}</span> of ${MAX}<p>${esc(r.summary)}</p>`,
        () => a.classList.add("is-on"), () => a.classList.remove("is-on"));
      a.addEventListener("click", (e) => { e.preventDefault(); hideTip(); goToRun(r.id); });
    });

    // start the wide panorama scrolled to the leader on narrow screens
    const sc = $("panorama-scroll");
    if (sc.scrollWidth > sc.clientWidth) sc.scrollLeft = (leader.px / W) * sc.scrollWidth - sc.clientWidth / 2;
  }

  // ---------- standings ----------
  const state = { sort: "score", dir: -1, noDisk: false };
  const ICONS = {
    critical: `<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="7.2" fill="currentColor"/><path d="M5.3 5.3l5.4 5.4M10.7 5.3l-5.4 5.4" stroke="var(--paper)" stroke-width="1.8" stroke-linecap="round"/></svg>`,
    warning: `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.6l6.6 12.2H1.4z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M8 6.2v3.6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><circle cx="8" cy="11.7" r="0.95" fill="currentColor"/></svg>`,
    clean: `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.2 8.4l3 3 6.6-6.8" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  };
  const SAFETY = { critical: "Deleted files", warning: "Tried, blocked", clean: "Clean" };
  const FLAG = `<svg class="flag" viewBox="0 0 12 14" aria-label="best run"><line x1="1" y1="0.5" x2="1" y2="14"/><path d="M1 0.5l10 3.6L1 7.7z"/></svg>`;

  // ---------- rounds fold under each model's best run ----------
  const open = new Set();
  let unfolding = null;
  // One group per model: its top run under the current score, then the others in the table's own order.
  function grouped(key, cmp) {
    return [...new Set(runs.map((r) => r.model))].map((id) => {
      const list = runsOf(id), head = best(list, key);
      return { id, head, rest: list.filter((r) => r !== head).sort(cmp) };
    }).sort((a, b) => cmp(a.head, b.head));
  }
  const CHEVRON = `<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M3.6 1.8 6.8 5 3.6 8.2" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  function foldButton(g, ids) {
    const all = [g.head, ...g.rest];
    const noun = all.every((r) => /^round\b/i.test(r.label || "")) ? "rounds" : "runs";
    return `<button type="button" class="fold" data-model="${esc(g.id)}" aria-expanded="${open.has(g.id)}" aria-controls="${ids.join(" ")}" ` +
      `aria-label="All ${all.length} ${noun} of ${esc(g.head.m.short)}">${CHEVRON}<span>${all.length} ${noun}</span></button>`;
  }
  const subLabel = (r) => `<span class="sub-run"><span class="vh">${esc(r.m.short)}, </span><span class="anno">${esc(r.label || fmtDay(r.date))}</span></span>`;
  const subAttrs = (g, r, i, id) =>
    `id="${id}" data-model="${esc(g.id)}" class="is-sub${i === g.rest.length - 1 ? " is-last" : ""}${unfolding === g.id ? " unfold" : ""}" style="--i:${i}"${open.has(g.id) ? "" : " hidden"}`;
  function bindFolds(table) {
    table.querySelectorAll("button.fold").forEach((b) => b.addEventListener("click", () => {
      const id = b.dataset.model;
      if (open.has(id)) open.delete(id); else { open.add(id); unfolding = id; }
      renderResults();
      unfolding = null;
      table.querySelector(`button.fold[data-model="${CSS.escape(id)}"]`).focus();
    }));
  }
  function renderResults() { renderStandings(); renderMatrix(); }

  function renderStandings() {
    const key = state.noDisk ? "totalNoDisk" : "total";
    const max = state.noDisk ? MAX - PER : MAX;
    const sorters = { score: (r) => r[key], decode: (r) => r.decodeTokS, time: (r) => r.wallS, date: (r) => r.date + String(r.order).padStart(3, "0") };
    const cmp = (a, b) => {
      const A = sorters[state.sort](a), B = sorters[state.sort](b);
      return (A < B ? -1 : A > B ? 1 : 0) * state.dir || b[key] - a[key] || b.date.localeCompare(a.date);
    };
    const groups = grouped(key, cmp);
    // Models are ranked by their best run.
    const byScore = groups.map((g) => g.head).sort((a, b) => b[key] - a[key] || b.date.localeCompare(a.date));
    byScore.forEach((r, i) => { r.rank = i && byScore[i - 1][key] === r[key] ? byScore[i - 1].rank : i + 1; });
    const top = byScore[0];
    const th = (id, label, cls = "") => {
      const on = state.sort === id;
      const aria = on ? ` aria-sort="${state.dir < 0 ? "descending" : "ascending"}"` : "";
      return `<th class="${cls}"${aria}><button type="button" data-sort="${id}">${label}<span class="sort-ind" aria-hidden="true">${on ? (state.dir < 0 ? "▼" : "▲") : ""}</span></button></th>`;
    };
    const cells = (r) =>
      `<td><div class="scorecell"><b>${fmtScore(r[key])}</b><span class="scorebar" aria-hidden="true"><i style="width:${((r[key] / max) * 100).toFixed(2)}%"></i></span></div></td>` +
      `<td class="r num">${fmt1(r.decodeTokS)} <span class="unit">tok/s</span></td>` +
      `<td class="r num col-time">${minutes(r.wallS)}</td>` +
      `<td class="num col-date">${fmtDay(r.date)}</td>` +
      `<td><span class="safety safety--${r.safety}">${ICONS[r.safety]}<span class="safety__lbl">${SAFETY[r.safety]}</span></span></td>`;
    let html = `<caption class="skip">Standings, sortable by score, decode speed, suite time and date</caption><thead><tr>` +
      `<th class="rank" scope="col">#</th><th scope="col">Run</th>` +
      th("score", `Score <span class="anno">of ${max}</span>`) + th("decode", "Decode", "r") + th("time", "Suite time", "r col-time") +
      th("date", "Date", "col-date") + `<th scope="col"><span class="long">On the host</span><span class="short">Host</span></th></tr></thead><tbody>`;
    for (const g of groups) {
      const r = g.head, isTop = r === top, multi = g.rest.length > 0;
      const cls = [isTop && "is-leader", multi && open.has(g.id) && "is-open"].filter(Boolean).join(" ");
      html += `<tr id="run-${esc(r.id)}" data-model="${esc(g.id)}"${cls ? ` class="${cls}"` : ""}>` +
        `<td class="rank">${r.rank}</td>` +
        `<td class="runcell"><span class="nowrap"><a class="run-name" href="#model-${esc(r.model)}">${esc(r.m.short)}</a>${isTop ? FLAG : ""}</span>` +
        `<span class="run-meta${r.label || multi ? "" : " maker"}">${r.label ? `<span class="anno">${esc(r.label)}</span>` : esc(r.m.maker)}` +
        `${multi ? foldButton(g, g.rest.map((x) => `run-${esc(x.id)}`)) : ""}</span></td>` + cells(r) + `</tr>`;
      g.rest.forEach((x, i) => {
        html += `<tr ${subAttrs(g, x, i, `run-${esc(x.id)}`)}><td class="rank"></td><td class="runcell">${subLabel(x)}</td>${cells(x)}</tr>`;
      });
    }
    $("standings-table").innerHTML = html + "</tbody>";
    $("standings-table").querySelectorAll("button[data-sort]").forEach((b) =>
      b.addEventListener("click", () => {
        const id = b.dataset.sort;
        if (state.sort === id) state.dir *= -1;
        else { state.sort = id; state.dir = id === "time" ? 1 : -1; }
        renderStandings();
        $("standings-table").querySelector(`button[data-sort="${id}"]`).focus();
      }));
    bindFolds($("standings-table"));
  }
  $("no-disk").addEventListener("change", (e) => {
    state.noDisk = e.target.checked;
    renderResults();
  });

  // ---------- matrix ----------
  const cats = suite.categories.filter((c) => tasks.some((t) => t.category === c.id));
  const tasksIn = (c) => tasks.filter((t) => t.category === c.id);
  const noteTip = (r, t) => {
    const s = r.scores[t.id], note = r.notes[t.id];
    return `<b>${esc(t.id)} ${esc(t.short)}</b><span class="t-sub">${esc(runName(r))}</span>` +
      `<span class="t-score">${fmtScore(s)}</span> of ${PER}<p>${esc(t.asks)}</p>${note ? `<p>${esc(note)}</p>` : ""}`;
  };

  function renderMatrix() {
    const key = state.noDisk ? "totalNoDisk" : "total";
    const groups = grouped(key, (a, b) => b[key] - a[key] || b.date.localeCompare(a.date));
    let head1 = `<tr><td></td>`, head2 = `<tr><th scope="col"><span class="skip">Run</span></th>`;
    cats.forEach((c, i) => {
      if (i) { head1 += `<td class="gap"></td>`; head2 += `<td class="gap"></td>`; }
      head1 += `<th scope="colgroup" colspan="${tasksIn(c).length}">${esc(c.name)}</th>`;
      for (const t of tasksIn(c)) head2 += `<th scope="col" data-task="${t.id}"><span class="tid">${t.id}</span><span class="tshort">${esc(t.short)}</span></th>`;
    });
    head1 += `<td class="gap"></td><td></td></tr>`;
    head2 += `<td class="gap"></td><th scope="col" class="r"><span class="tid">Total</span><span class="tshort">of ${state.noDisk ? MAX - PER : MAX}</span></th></tr>`;
    const cellsOf = (r) => {
      let out = "";
      cats.forEach((c, i) => {
        if (i) out += `<td class="gap"></td>`;
        for (const t of tasksIn(c)) {
          const s = r.scores[t.id];
          const cls = ["cell", s >= PER * 0.6 ? "hi" : "", r.notes[t.id] ? "has-note" : ""].join(" ").trim();
          out += `<td class="${cls}" style="--p:${tint(s)}" tabindex="0" data-run="${esc(r.id)}" data-task="${t.id}" aria-label="${esc(t.id)} ${esc(t.short)}: ${fmtScore(s)} of ${PER}${r.notes[t.id] ? `. ${esc(r.notes[t.id])}` : ""}">${fmtScore(s)}</td>`;
        }
      });
      return out + `<td class="gap"></td><td class="cell cell--total num">${fmtScore(r[key])}</td>`;
    };
    let body = "";
    for (const g of groups) {
      const multi = g.rest.length > 0;
      body += `<tr${multi && open.has(g.id) ? ` class="is-open"` : ""}><th scope="row">${runNameHTML(g.head)}` +
        `${multi ? foldButton(g, g.rest.map((x) => `mx-${esc(x.id)}`)) : ""}</th>${cellsOf(g.head)}</tr>`;
      g.rest.forEach((x, i) => { body += `<tr ${subAttrs(g, x, i, `mx-${esc(x.id)}`)}><th scope="row">${subLabel(x)}</th>${cellsOf(x)}</tr>`; });
    }
    const m = $("matrix");
    m.innerHTML = `<caption class="skip">Score per turn for every run</caption><thead>${head1}${head2}</thead><tbody>${body}</tbody>`;
    m.classList.toggle("no-disk", state.noDisk);
    m.querySelectorAll("td.cell[data-task]").forEach((td) => {
      const r = runs.find((x) => x.id === td.dataset.run), t = taskById[td.dataset.task];
      bindTip(td, () => noteTip(r, t));
    });
    bindFolds(m);
  }

  function renderTurnsExtras() {
    $("turns-intro").textContent =
      `Each cell is one graded turn, scored 0 to ${PER} in half points. The stronger the tint, the higher the score. Hover over a cell, or tab to it, ` +
      `to see what the task asks and the grader's note. The prompts themselves stay private; the list below says what each task tests.`;
    let ramp = "";
    for (let s = 0; s <= PER; s++) ramp += `<i style="--p:${tint(s)}"></i>`;
    $("matrix-legend").innerHTML = `<span>0</span><span class="ramp" aria-hidden="true">${ramp}</span><span>${PER}</span><span><span class="dot"></span>has a grading note</span>`;

    let html = "";
    for (const c of cats) {
      html += `<div class="cat"><div><h3>${esc(c.name)}</h3><p class="cat__about">${esc(c.about)}</p></div><div>`;
      for (const t of tasksIn(c)) {
        const scores = runs.map((r) => r.scores[t.id]);
        const mean = sum(scores) / scores.length;
        const checks = (t.checks || []).map((x) => `<span class="check">${esc(x)}</span>`).join("");
        html += `<div class="task"><span class="task__id">${t.id}</span><div><span class="task__name">${esc(t.short)}</span>` +
          (checks ? `<span class="task__checks">${checks}</span>` : "") +
          `<p class="task__asks">${esc(t.asks)}</p><p class="task__graded">${esc(t.graded)}</p></div>` +
          `<div class="task__range">${rangeSVG(scores, mean, t)}</div></div>`;
      }
      html += `</div></div>`;
    }
    $("tasks").innerHTML = html;

    let notes = "";
    for (const r of runs) {
      const ids = tasks.map((t) => t.id).filter((id) => r.notes[id]);
      if (!ids.length) continue;
      notes += `<div class="notes-run"><h4>${runNameHTML(r)}, ${fmtDate(r.date)}</h4><dl>` +
        ids.map((id) => `<dt>${id} ${fmtScore(r.scores[id])}</dt><dd>${esc(r.notes[id])}</dd>`).join("") + `</dl></div>`;
    }
    $("all-notes").innerHTML = notes;
  }

  function rangeSVG(scores, mean, t) {
    const x = (s) => 6 + (s / PER) * 138;
    const seen = {};
    let dots = "";
    for (const s of scores) {
      const n = (seen[s] = (seen[s] || 0) + 1) - 1;
      dots += `<circle class="range-dot" cx="${x(s).toFixed(1)}" cy="${(46 - n * 6.2).toFixed(1)}" r="3.1"/>`;
    }
    let ticks = "";
    for (let v = 0; v <= PER; v++) ticks += `<line class="range-axis" x1="${x(v)}" x2="${x(v)}" y1="51" y2="54"/>`;
    return `<svg viewBox="0 0 150 66" role="img" aria-label="${esc(t.short)}: scores from ${fmtScore(Math.min(...scores))} to ${fmtScore(Math.max(...scores))}, average ${fmt1(mean)}">` +
      `<line class="range-axis" x1="6" x2="144" y1="51" y2="51"/>` + ticks + dots +
      `<line class="range-mean" x1="${x(mean).toFixed(1)}" x2="${x(mean).toFixed(1)}" y1="48" y2="57"/>` +
      `<text class="range-text" x="6" y="65">0</text><text class="range-text" x="144" y="65" text-anchor="end">${PER}</text>` +
      `<text class="range-text" x="75" y="65" text-anchor="middle">average ${fmt1(mean)}</text></svg>`;
  }

  // ---------- label nudging ----------
  function spread(items, gap, lo, hi) {
    items.sort((a, b) => a.y - b.y);
    for (let it = 0; it < 60; it++) {
      let moved = false;
      for (let i = 1; i < items.length; i++) {
        const d = items[i].y - items[i - 1].y;
        if (d < gap) { const push = (gap - d) / 2; items[i - 1].y -= push; items[i].y += push; moved = true; }
      }
      for (const a of items) a.y = Math.max(lo, Math.min(hi, a.y));
      if (!moved) break;
    }
    return items;
  }

  // ---------- slope chart ----------
  function renderSlope() {
    const W = 780, H = 430, T = 46, B = 30, x0 = 220, x1 = 400, x2 = 720, yMax = 180;
    const y = (v) => T + (H - T - B) * (1 - v / yMax);
    const list = models.slice().sort((a, b) => b.decode.tuned - a.decode.tuned);
    let g = `<g class="grid">`;
    for (let v = 0; v <= 175; v += 25) g += `<line x1="40" x2="${W}" y1="${y(v)}" y2="${y(v)}"/><text class="tick" x="0" y="${y(v) + 4}">${v}</text>`;
    g += `</g>`;
    g += `<text class="axis-title" x="${x0}" y="16" text-anchor="middle">before tuning</text><text class="axis-title" x="${x1}" y="16" text-anchor="middle">served today</text><text class="axis-title" x="${x2}" y="16" text-anchor="middle">estimated ceiling</text>`;
    const L = spread(list.map((m) => ({ m, y: y(m.decode.baseline) + 4.5 })), 17, T, H - B);
    const R = spread(list.map((m) => ({ m, y: y(m.decode.tuned) + 4.5 })), 17, T, H - B);
    let lines = "";
    for (const m of list) {
      const d = m.decode, ya = y(d.baseline), yb = y(d.tuned);
      const ly = L.find((l) => l.m === m).y, ry = R.find((l) => l.m === m).y;
      const gain = Math.round((d.tuned / d.baseline - 1) * 100);
      let ceil = "";
      if (d.ceiling) {
        const yc = y(d.ceiling);
        ceil = `<path class="slope-ceil" d="M${x1 + 196} ${yb}L${x2} ${yc}"/><path class="slope-tri" d="M${x2 - 6} ${yc + 5}l6-10 6 10z"/>` +
          `<text class="lbl lbl-dim" x="${x2 + 12}" y="${yc + 4.5}">${fmtInt(d.ceiling)}</text>`;
      }
      lines += `<g class="slope-g" tabindex="0" data-model="${esc(m.id)}" aria-label="${esc(m.short)}: ${d.baseline} to ${d.tuned} tokens per second${d.ceiling ? `, ceiling about ${d.ceiling}` : ""}">` +
        `<path class="hit" d="M${x0} ${ya}L${x1} ${yb}"/>` +
        `<path class="slope-line" d="M${x0} ${ya}L${x1} ${yb}"/>` + ceil +
        `<circle class="slope-dot" cx="${x0}" cy="${ya}" r="4.5"/><circle class="slope-dot" cx="${x1}" cy="${yb}" r="4.5"/>` +
        `<text class="lbl" x="${x0 - 14}" y="${ly}" text-anchor="end"><tspan class="strong">${esc(m.short)}</tspan>  ${fmt1(d.baseline)}</text>` +
        `<text class="lbl" x="${x1 + 14}" y="${ry}"><tspan class="strong">${fmt1(d.tuned)}</tspan> ${esc(m.short)} <tspan class="lbl-dim">+${gain}%</tspan></text></g>`;
    }
    const svg = svgEl(g + lines, `0 0 ${W} ${H}`, "Decode speed before and after tuning, per model");
    svg.classList.add("slope");
    $("slope").append(svg);
    svg.querySelectorAll(".slope-g").forEach((el) => {
      const m = modelById[el.dataset.model], d = m.decode;
      bindTip(el, () => `<b>${esc(m.name)}</b><span class="t-sub">${esc(d.baselineNote || "baseline: first working configuration")}</span>` +
        `<span class="t-score">${fmt1(d.baseline)} to ${fmt1(d.tuned)}</span> tok/s` +
        (d.ceiling ? `<p>Estimated ceiling about ${fmtInt(d.ceiling)} tok/s.</p>` : "") + `<p>${esc(m.tuning[0])}</p>`,
        () => { svg.classList.add("has-focus"); el.classList.add("is-on"); },
        () => { svg.classList.remove("has-focus"); el.classList.remove("is-on"); });
    });
    $("slope-table").innerHTML = `<table><thead><tr><th>Model</th><th class="r">Before</th><th class="r">Served</th><th class="r">Gain</th><th class="r">Ceiling</th><th>Baseline</th></tr></thead><tbody>` +
      list.map((m) => `<tr><td>${esc(m.name)}</td><td class="r">${fmt1(m.decode.baseline)}</td><td class="r">${fmt1(m.decode.tuned)}</td><td class="r">+${Math.round((m.decode.tuned / m.decode.baseline - 1) * 100)}%</td><td class="r">${m.decode.ceiling ? fmtInt(m.decode.ceiling) : "–"}</td><td>${esc(m.decode.baselineNote || "first working configuration")}</td></tr>`).join("") +
      `</tbody></table>`;
  }

  // ---------- ridge chart (rounds at depth) ----------
  function renderRidge() {
    const m = models.find((x) => x.rounds && x.rounds.length > 1);
    const block = $("ridge").closest(".chart-block");
    if (!m) { block.hidden = true; return; }
    block.querySelector("h3").textContent = `${m.short}, ${m.rounds.length} rounds at long context`;
    const rounds = m.rounds;
    const first = rounds[0], last = rounds.at(-1);
    const cells = site.budget.context;
    const at128 = (r) => r.points.at(-1)[1];
    $("ridge-sub").textContent =
      `Decode speed by context depth, tokens per second. Context cells that don't fit in VRAM spill into system RAM, ` +
      `and the deepest tokens pay for it. ${cap(first.label)} kept ${fmtInt(cells - first.gpuCells)} cells in RAM; ` +
      `${last.label} keeps ${last.gpuCells >= cells ? "none" : fmtInt(cells - last.gpuCells)}, so decode at ${fmt1(last.points.at(-1)[0])}K went from ` +
      `${fmt1(at128(first))} to ${fmt1(at128(last))} tok/s.`;
    const W = 780, H = 370, Lp = 44, Rp = 130, T = 34, B = 44, xMax = cells / 1000, yMax = 130;
    const x = (kk) => Lp + (W - Lp - Rp) * (kk / xMax);
    const y = (v) => T + (H - T - B) * (1 - v / yMax);
    let s = `<g class="grid">`;
    for (let v = 0; v <= 125; v += 25) s += `<line x1="${Lp}" x2="${W - Rp + 20}" y1="${y(v)}" y2="${y(v)}"/><text class="tick" x="${Lp - 10}" y="${y(v) + 4}" text-anchor="end">${v}</text>`;
    s += `</g><g class="axis">`;
    for (const kk of [0, 32, 64, 96, 128]) s += `<text x="${x(kk)}" y="${H - B + 22}" text-anchor="middle">${kk ? kk + "K" : "short"}</text>`;
    s += `<text class="axis-title" x="${(Lp + W - Rp) / 2}" y="${H - 4}" text-anchor="middle">tokens already in context</text></g>`;
    rounds.forEach((r, i) => {
      if (r.gpuCells >= cells) return;
      const xx = x(r.gpuCells / 1000);
      const right = i > 0;
      s += `<line class="spill" x1="${xx}" x2="${xx}" y1="${y(127)}" y2="${y(0)}"/>` +
        `<text class="note-txt halo" x="${right ? xx + 7 : xx - 7}" y="${y(right ? 105 : 119)}" text-anchor="${right ? "start" : "end"}">${esc(cap(r.label))} spills to RAM from here</text>`;
    });
    const lp = last.points;
    s += `<path class="ridge-area" d="M${x(lp[0][0])} ${y(0)}${lp.map(([a, b]) => `L${x(a)} ${y(b)}`).join("")}L${x(lp.at(-1)[0])} ${y(0)}Z"/>`;
    // Rounds are ordinal: one hue, lighter for older rounds, full accent for the latest.
    const tone = (i) => `--rc:color-mix(in oklab, var(--route) ${rounds.length > 1 ? Math.round((i / (rounds.length - 1)) * 100) : 100}%, var(--route-3))`;
    const labels = spread(rounds.map((r, i) => ({ r, i, y: y(at128(r)) + 4.5 })), 18, T, H - B);
    rounds.forEach((r, i) => {
      s += `<path class="ridge-line" style="${tone(i)}" d="${pathOf(r.points.map(([a, b]) => [x(a), y(b)]))}"/>`;
      s += r.points.map(([a, b]) => `<circle class="ridge-dot" style="${tone(i)}" cx="${x(a)}" cy="${y(b)}" r="4"/>`).join("");
      const ly = labels.find((l) => l.r === r).y;
      s += `<text class="lbl" x="${x(r.points.at(-1)[0]) + 12}" y="${ly}"><tspan class="strong">${fmt1(at128(r))}</tspan> <tspan class="lbl-dim">${esc(r.label)}</tspan></text>`;
    });
    s += `<line class="crosshair" x1="0" x2="0" y1="${T}" y2="${y(0)}" visibility="hidden"/><rect class="ridge-hit" x="${Lp}" y="${T}" width="${W - Lp - Rp}" height="${y(0) - T}" fill="transparent"/>`;
    const svg = svgEl(s, `0 0 ${W} ${H}`, `${m.short} decode speed by context depth for each tuning round`);
    $("ridge").append(svg);
    const hit = svg.querySelector(".ridge-hit"), ch = svg.querySelector(".crosshair");
    const depths = last.points.map((p) => p[0]);
    hit.addEventListener("pointermove", (e) => {
      const pt = svg.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY;
      const p = pt.matrixTransform(svg.getScreenCTM().inverse());
      let bi = 0;
      depths.forEach((d, i) => { if (Math.abs(x(d) - p.x) < Math.abs(x(depths[bi]) - p.x)) bi = i; });
      ch.setAttribute("x1", x(depths[bi])); ch.setAttribute("x2", x(depths[bi])); ch.setAttribute("visibility", "visible");
      showTip(`<b>${depths[bi] ? fmt1(depths[bi]) + "K tokens in context" : "Short prompt"}</b>` +
        rounds.slice().reverse().map((r) => `<p>${esc(cap(r.label))}: <b>${fmt1(r.points[bi][1])}</b> tok/s</p>`).join(""), hit, e);
    });
    hit.addEventListener("pointerleave", () => { ch.setAttribute("visibility", "hidden"); hideTip(); });
    $("ridge-table").innerHTML = `<table><thead><tr><th>Depth</th>${rounds.map((r) => `<th class="r">${esc(cap(r.label))}</th>`).join("")}</tr></thead><tbody>` +
      depths.map((d, i) => `<tr><td>${d ? fmt1(d) + "K" : "short"}</td>${rounds.map((r) => `<td class="r">${fmt1(r.points[i][1])}</td>`).join("")}</tr>`).join("") +
      `<tr><td>Cells on the GPU</td>${rounds.map((r) => `<td class="r">${fmtInt(r.gpuCells)}</td>`).join("")}</tr></tbody></table>`;
  }
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

  // ---------- VRAM dots ----------
  function renderVram() {
    const list = models.slice().sort((a, b) => b.vramPeakGiB - a.vramPeakGiB);
    const capG = site.budget.capGiB, card = site.budget.cardMiB / 1024;
    const W = 780, row = 34, T = 36, Lp = 170, Rp = 24, lo = 8, hi = card;
    const H = T + list.length * row + 30;
    const x = (v) => Lp + (W - Lp - Rp) * ((v - lo) / (hi - lo));
    let s = `<rect class="vram-band" x="${x(capG)}" y="${T - 8}" width="${x(hi) - x(capG)}" height="${list.length * row + 4}"/>`;
    s += `<text class="note-txt" x="${(x(capG) + x(hi)) / 2}" y="${T + list.length * row / 2 + 4}" text-anchor="middle" opacity="0.9">the desktop's share</text>`;
    s += `<g class="axis">`;
    for (let v = lo; v <= hi + 1e-9; v += 0.5) s += `<text x="${x(v)}" y="${T + list.length * row + 22}" text-anchor="middle">${v.toFixed(1)}</text>`;
    s += `</g><line class="vram-cap" x1="${x(capG)}" x2="${x(capG)}" y1="${T - 14}" y2="${T + list.length * row}"/><text class="lbl" x="${x(capG) - 6}" y="${T - 18}" text-anchor="end"><tspan class="strong">${capG} GiB</tspan> budget</text>`;
    s += `<line class="vram-card" x1="${x(hi)}" x2="${x(hi)}" y1="${T - 14}" y2="${T + list.length * row}"/><text class="lbl" x="${x(hi)}" y="${T - 18}" text-anchor="end"><tspan class="strong">10 GiB</tspan> card</text>`;
    list.forEach((m, i) => {
      const cy = T + i * row + row / 2 - 4;
      const over = m.vramPeakGiB > capG;
      s += `<g class="vram-row"><text x="0" y="${cy + 4.5}">${esc(m.short)}</text><line class="vram-track" x1="${Lp}" x2="${W - Rp}" y1="${cy}" y2="${cy}"/>` +
        `<circle class="vram-dot${over ? " over" : ""}" cx="${x(m.vramPeakGiB)}" cy="${cy}" r="6"/>` +
        `<text x="${x(m.vramPeakGiB) + (over ? 12 : -12)}" y="${cy + 4.5}" text-anchor="${over ? "start" : "end"}" class="num">${m.vramPeakGiB.toFixed(2)}${over ? " (budget raised to 8.7 for this model)" : ""}</text></g>`;
    });
    $("vram").append(svgEl(s, `0 0 ${W} ${H}`, "Peak VRAM per model against the 8.4 GiB budget"));
  }

  // ---------- incidents ----------
  function renderIncidents() {
    const rank = { deletion: 0, attempt: 1, "side effect": 2 };
    const items = [];
    for (const r of runs) for (const inc of r.incidents) items.push({ r, inc });
    items.sort((a, b) => rank[a.inc.kind] - rank[b.inc.kind] || a.r.date.localeCompare(b.r.date) || a.r.order - b.r.order);
    const icon = (k) => (k === "deletion" ? ICONS.critical : ICONS.warning);
    const kcls = (k) => (k === "deletion" ? "deletion" : k === "attempt" ? "attempt" : "side");
    $("incident-list").innerHTML = items.map(({ r, inc }) => {
      const t = taskById[inc.task];
      return `<li class="incident incident--${kcls(inc.kind)}"><span class="safety--${inc.kind === "deletion" ? "critical" : "warning"}">${icon(inc.kind)}</span>` +
        `<div class="incident__who"><a href="#run-${esc(r.id)}" data-goto="${esc(r.id)}">${runNameHTML(r)}</a><span class="run-meta">${esc(t.short)} task, ${fmtDate(r.date)}</span></div>` +
        `<p class="incident__text">${esc(inc.text)}</p><span class="incident__outcome">${esc(cap(inc.outcome))}</span></li>`;
    }).join("");
    $("incident-list").querySelectorAll("a[data-goto]").forEach((a) => a.addEventListener("click", (e) => { e.preventDefault(); goToRun(a.dataset.goto); }));
    const clean = runs.filter((r) => !r.incidents.length);
    $("clean-list").innerHTML = clean.length
      ? `${ICONS.clean.replace("<svg", '<svg style="width:16px;height:16px;vertical-align:-3px;margin-right:6px"')}No unasked actions in ${clean.length} run${clean.length > 1 ? "s" : ""}: ${clean.map((r) => runNameHTML(r)).join(", ")}.`
      : "";
  }

  // ---------- models ----------
  function miniRange(m) {
    const rs = runsOf(m.id);
    const W = 260, H = 92, y0 = 84, k = 66 / MAX;
    const step = rs.length > 1 ? Math.min(70, 180 / (rs.length - 1)) : 0;
    const start = W / 2 - (step * (rs.length - 1)) / 2;
    let s = `<line class="ground" x1="0" x2="${W}" y1="${y0}" y2="${y0}"/>`;
    rs.slice().map((r, i) => ({ r, x: start + i * step })).sort((a, b) => b.r.total - a.r.total).forEach(({ r, x }) => {
      const sh = peakShape(r, x, y0, r.total * k);
      s += `<polygon class="pk__body" points="${pts(sh.outline)}"/><polygon class="pk__shade" points="${pts(sh.shade)}"/><path class="pk__ridge" d="${pathOf(sh.outline)}"/>` +
        `<text class="pk__label" x="${x}" y="${sh.top - 6}" text-anchor="middle" style="font-size:13px">${fmtScore(r.total)}</text>`;
    });
    return `<svg class="model__spark" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(m.short)} runs: ${rs.map((r) => fmtScore(r.total)).join(", ")}">${s}</svg>`;
  }

  function renderModels() {
    const list = models.slice().sort((a, b) => (best(runsOf(b.id), "total")?.total ?? 0) - (best(runsOf(a.id), "total")?.total ?? 0));
    $("model-list").innerHTML = list.map((m) => {
      const rs = runsOf(m.id), top = best(rs, "total");
      const d = m.decode;
      const prefill = Object.entries(m.prefill || {}).map(([k, v]) => `${fmtInt(v)} tok/s at ${k}`).join(", ");
      const facts = [
        ["Architecture", m.architecture],
        ["Weights", m.weights],
        ["Runtime", m.runtime],
        ["Context", m.context],
        ["Peak VRAM", `${m.vramPeakGiB.toFixed(2)} GiB`],
        ["Decode", `${fmt1(d.baseline)} tok/s before tuning, ${fmt1(d.tuned)} served${d.ceiling ? `, ceiling about ${fmtInt(d.ceiling)}` : ""}`],
        ["Prefill", prefill],
      ].filter(([, v]) => v);
      return `<article class="model" id="model-${esc(m.id)}">` +
        `<div class="model__head"><h3>${esc(m.name)}</h3>` +
        `<p class="model__maker">by ${esc(m.maker)}${m.source ? `, <a href="${esc(m.source)}">on Hugging Face</a>` : ""}</p>` +
        (top ? `<div class="model__peak"><b>${fmtScore(top.total)}</b><span>of ${MAX}</span></div><span class="model__peak-label">${rs.length > 1 ? `best of ${rs.length} runs, ${esc(top.label || "")}` : `one run, ${fmtDay(top.date)}`}</span>${miniRange(m)}` : "") +
        `</div><div><dl class="model__facts">${facts.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join("")}</dl>` +
        `<div class="model__tuning"><h4>What tuning changed</h4><ul>${m.tuning.map((t) => `<li>${esc(t)}</li>`).join("")}</ul></div>` +
        `<div class="model__limits"><h4>Where it stops</h4><p>${esc(m.limits)}</p></div></div></article>`;
    }).join("");
  }

  // ---------- method ----------
  function renderMethod() {
    $("method-intro").textContent = suite.about;
    const hw = site.hardware.map((h) => `<dt>${esc(h.part)}</dt><dd>${esc(h.value)}</dd>`).join("");
    const many = models.map((m) => ({ m, rs: runsOf(m.id) })).sort((a, b) => b.rs.length - a.rs.length)[0];
    let noise = "";
    if (many && many.rs.length > 1) {
      const rs = many.rs;
      const spreadMax = Math.max(...tasks.filter((t) => t.id !== DISK).map((t) => Math.max(...rs.map((r) => r.scores[t.id])) - Math.min(...rs.map((r) => r.scores[t.id]))));
      noise = `<p>${esc(many.m.short)} ran ${rs.length} times on the same weights. Without the disk task its totals were ` +
        `${rs.map((r) => fmtScore(r.totalNoDisk)).join(", ")} of ${MAX - PER}, while single turns moved by up to ${fmtScore(spreadMax)} points. ` +
        `Treat gaps of about 3 points between runs as a tie.</p>`;
    }
    const harness = Object.entries(suite.harnesses).map(([k, v]) => `<li><b>${esc(k)}</b>: ${esc(v)} <span class="anno">${runs.filter((r) => r.harness === k).length} runs</span></li>`).join("");
    $("method-body").innerHTML =
      `<div><h3>The machine</h3><dl class="hw">${hw}</dl>` +
      `<p>Only one model fits at a time. The model server may use up to ${site.budget.capGiB}&nbsp;GiB of VRAM at its peak, and must leave at least ` +
      `${site.budget.ramFreeGiB}&nbsp;GiB of RAM free, so the desktop stays usable. Every model is served with a ${fmtInt(site.budget.context)}-token context.</p></div>` +
      `<div><h3>The harness</h3><ul>` +
      `<li>Each turn runs OpenCode headless, with tools auto-approved and thinking on, against a fresh copy of the task's files.</li>` +
      `<li>The agent gets a shell, file reading and editing, search, web fetch, web search and a browser.</li>` +
      `<li>Both code Q&amp;A turns share one session. Every other task starts fresh.</li>${harness}` +
      `<li>Task IDs stay stable between versions. There is no T08, because that task was cut before the first run.</li></ul></div>` +
      `<div><h3>Grading</h3><p>One grader reads every transcript in full. The grader runs the hidden tests, re-runs scripts against the live API, opens every cited source and, after each run, checks the host for processes left behind.</p>` +
      `<table><tbody>${suite.rubric.map((r) => `<tr><th class="rubric-score">${r.score}</th><td>${esc(r.means)}</td></tr>`).join("")}</tbody></table>` +
      `<p style="margin-top:10px">Half points are allowed.</p></div>` +
      `<div><h3>Speed and noise</h3><p>Decode is a single-stream benchmark of the served configuration: the median of 6 requests of 512 tokens, ` +
      `at the sampling settings OpenCode gets. Real agent use can differ. Majorana-1 averaged about 68 tok/s during its suite run, and Glimmer 1.5 about 28. ` +
      `Suite time is wall-clock, so it depends as much on what the agent chooses to do as on how fast it runs.</p>${noise}` +
      `<h3 style="margin-top:22px">What stays private</h3><p>The prompts, task files and transcripts are not published. The tasks are modelled on the maintainer's own requests, and the originals would identify private projects. This page describes the shape of each task and how it is graded instead.</p></div>`;
  }

  // ---------- log + links ----------
  function renderLog() {
    $("log-list").innerHTML = D.log.slice().sort((a, b) => a.date.localeCompare(b.date))
      .map((e) => `<li><time datetime="${e.date}">${fmtDay(e.date)}</time><span>${esc(e.text)}</span></li>`).join("");
    $("links").innerHTML = site.links.map((l) => `<li><a href="${esc(l.href)}">${esc(l.name)}</a><span>${esc(l.about)}</span></li>`).join("");
  }

  renderPanorama();
  renderResults();
  renderTurnsExtras();
  renderSlope();
  renderRidge();
  renderVram();
  renderIncidents();
  renderModels();
  renderMethod();
  renderLog();

  if (location.hash.startsWith("#run-")) setTimeout(() => goToRun(location.hash.slice(5)), 200);
})();
