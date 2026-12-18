/* InstaKart - Live Ops page: reads our own /metrics like Prometheus does. */
(() => {
  "use strict";

  const $ = (s, r = document) => r.querySelector(s);
  const root = document.documentElement;
  const int = new Intl.NumberFormat("en-IN");
  const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const ms = (v) => (v >= 1000 ? `${(v / 1000).toFixed(2)} s` : `${Math.round(v)} ms`);

  // ---------------------------------------------------------------------------
  // Traffic lab
  // ---------------------------------------------------------------------------
  async function timed(method, path, body) {
    const t0 = performance.now();
    try {
      const r = await fetch(path, {
        method,
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
        cache: "no-store",
      });
      return { status: r.status, ms: performance.now() - t0 };
    } catch (e) {
      return { status: 0, ms: performance.now() - t0 };
    }
  }
  const kindOf = (s) => (s >= 200 && s < 400 ? "ok" : s >= 400 && s < 500 ? "warn" : "err");

  function log(label, tagText, kind) {
    const ol = $("#log");
    const empty = ol.querySelector(".log-empty");
    if (empty) empty.remove();
    const li = document.createElement("li");
    const now = new Date().toLocaleTimeString("en-IN", { hour12: false });
    li.innerHTML = `<time>${now}</time><span>${esc(label)}</span><span class="tag ${kind}">${esc(tagText)}</span>`;
    ol.prepend(li);
    while (ol.children.length > 8) ol.lastElementChild.remove();
  }
  $("#log-clear").addEventListener("click", () => {
    $("#log").innerHTML = '<li class="log-empty muted small">Nothing yet. Press a button above.</li>';
  });

  const PAGES = [
    "/", "/search?q=phone", "/search?q=shoes", "/search?q=headphones", "/search?q=hoverboard",
    "/category/mobiles", "/category/electronics", "/category/fashion", "/category/appliances", "/cart",
  ];
  const randomPage = () =>
    Math.random() < 0.5 ? `/product/${1 + Math.floor(Math.random() * 24)}` : PAGES[Math.floor(Math.random() * PAGES.length)];

  const LAB = {
    async browse() {
      const res = await Promise.all(Array.from({ length: 25 }, () => timed("GET", randomPage())));
      const ok = res.filter((r) => kindOf(r.status) === "ok").length;
      const avg = res.reduce((s, r) => s + r.ms, 0) / res.length;
      log(`Browsed 25 pages · avg ${ms(avg)}`, `${ok}/25 OK`, ok === 25 ? "ok" : "warn");
    },
    async orders() {
      let ok = 0;
      for (let i = 0; i < 5; i++) {
        const r = await timed("POST", "/api/orders");
        if (r.status === 201) ok++;
      }
      log("POST /api/orders × 5", `${ok} placed · ${5 - ok} declined`, ok === 5 ? "ok" : "warn");
    },
    async slow() {
      const r = await timed("GET", "/api/slow");
      log(`GET /api/slow · ${ms(r.ms)}`, String(r.status || "ERR"), kindOf(r.status));
    },
    async error() {
      const r = await timed("GET", "/api/error");
      log(`GET /api/error · ${ms(r.ms)}`, String(r.status || "ERR"), kindOf(r.status));
    },
    async notfound() {
      const r = await timed("GET", "/this-page-does-not-exist");
      log(`GET /this-page-does-not-exist · ${ms(r.ms)}`, String(r.status || "ERR"), kindOf(r.status));
    },
  };

  document.querySelectorAll(".lab-btn").forEach((b) =>
    b.addEventListener("click", async () => {
      b.disabled = true;
      try { await LAB[b.dataset.action](); } finally { b.disabled = false; poll(); }
    })
  );

  // ---------------------------------------------------------------------------
  // Metrics polling
  // ---------------------------------------------------------------------------
  const POLL_MS = 2000;
  const MAX_POINTS = 61; // 2 minutes at 2 s
  const WINDOW = 15; // samples for the 30 s KPIs
  let history = []; // cumulative snapshots
  let rates = []; // req/s between consecutive snapshots
  let hoverIdx = null;

  function parseMetrics(text) {
    const samples = [];
    for (const line of text.split("\n")) {
      if (!line || line[0] === "#") continue;
      const m = line.match(/^([a-zA-Z_:][a-zA-Z0-9_:]*)(?:\{(.*)\})?\s+(\S+)/);
      if (!m) continue;
      const labels = {};
      if (m[2]) for (const lm of m[2].matchAll(/([a-zA-Z_]\w*)="((?:[^"\\]|\\.)*)"/g)) labels[lm[1]] = lm[2];
      samples.push({ name: m[1], labels, value: parseFloat(m[3]) });
    }
    return samples;
  }
  const sum = (samples, name, pred = () => true) =>
    samples.reduce((s, x) => (x.name === name && pred(x.labels) ? s + x.value : s), 0);

  async function poll() {
    let text;
    try {
      const r = await fetch("/metrics", { cache: "no-store" });
      if (!r.ok) throw new Error();
      text = await r.text();
    } catch (e) {
      setStatus("down", "Offline");
      return;
    }
    setStatus("live", "Live");
    const s = parseMetrics(text);
    const snap = {
      t: performance.now() / 1000,
      total: sum(s, "http_requests_total"),
      err: sum(s, "http_requests_total", (l) => (l.status || "").startsWith("5")),
      durSum: sum(s, "http_request_duration_seconds_sum"),
      durCount: sum(s, "http_request_duration_seconds_count"),
      ok: sum(s, "app_orders_total", (l) => l.status === "success"),
      failed: sum(s, "app_orders_total", (l) => l.status === "failed"),
      revenue: sum(s, "app_revenue_rupees_total"),
      users: sum(s, "app_active_users"),
      views: sum(s, "app_product_views_total"),
      searches: sum(s, "app_searches_total"),
      noResults: sum(s, "app_searches_total", (l) => l.result === "no_results"),
    };
    const prev = history.at(-1);
    if (prev && snap.total < prev.total) { history = []; rates = []; } // app restarted: counters reset
    const last = history.at(-1);
    if (last) {
      const dt = snap.t - last.t;
      if (dt <= 0.2) return; // ignore an extra poll fired right after another
      rates.push(Math.max(0, (snap.total - last.total) / dt));
    }
    history.push(snap);
    if (history.length > MAX_POINTS) history.shift();
    if (rates.length > MAX_POINTS - 1) rates.shift();
    renderKpis();
    drawSpark();
  }

  function setStatus(state, text) {
    $("#status").dataset.state = state;
    $("#status-text").textContent = text;
  }

  function renderKpis() {
    const b = history.at(-1);
    const a = history.at(Math.max(0, history.length - 1 - WINDOW));
    // Headline rate: 10 s average, steadier than a single 2 s sample.
    const r0 = history.at(Math.max(0, history.length - 6));
    $("#rps-now").textContent = b.t > r0.t ? ((b.total - r0.total) / (b.t - r0.t)).toFixed(1) : "0.0";
    $("#kpi-total").textContent = int.format(Math.round(b.total));
    $("#kpi-users").textContent = int.format(Math.round(b.users));
    $("#kpi-orders").textContent = int.format(Math.round(b.ok));
    $("#kpi-orders-sub").textContent = `${int.format(Math.round(b.failed))} declined`;
    $("#kpi-rev").textContent = inr.format(b.revenue);
    $("#kpi-views").textContent = int.format(Math.round(b.views));
    $("#kpi-search").textContent = int.format(Math.round(b.searches));
    $("#kpi-search-sub").textContent = `${int.format(Math.round(b.noResults))} with no results`;

    const dTotal = b.total - a.total;
    const health = $("#kpi-err-health");
    if (dTotal > 0) {
      const er = (b.err - a.err) / dTotal;
      $("#kpi-err").textContent = `${(er * 100).toFixed(1)}%`;
      const level = er > 0.05 ? "crit" : er > 0.02 ? "warn" : "good";
      health.dataset.level = level;
      health.textContent = { good: "Healthy", warn: "Elevated", crit: "High" }[level];
      health.hidden = false;
    } else {
      $("#kpi-err").textContent = "–";
      health.hidden = true;
    }
    const dCount = b.durCount - a.durCount;
    $("#kpi-lat").textContent = dCount > 0 ? ms(((b.durSum - a.durSum) / dCount) * 1000) : "–";
  }

  // Sparkline: one series (no legend), 2px line, light area, crosshair tooltip.
  const svg = $("#spark-svg");
  const tip = $("#spark-tip");
  const NS = "http://www.w3.org/2000/svg";
  let geom = null;

  function niceMax(v) {
    if (v <= 1) return 1;
    const p = Math.pow(10, Math.floor(Math.log10(v)));
    const n = v / p;
    return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
  }

  function drawSpark() {
    const w = svg.clientWidth;
    const h = svg.clientHeight;
    if (!w || !h) return;
    const css = getComputedStyle(root);
    const color = css.getPropertyValue("--series-1").trim();
    const grid = css.getPropertyValue("--grid").trim();
    const axis = css.getPropertyValue("--axis").trim();
    const text2 = css.getPropertyValue("--chart-text").trim();
    const surface = css.getPropertyValue("--surface").trim();

    svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
    svg.replaceChildren();
    $("#spark-empty").hidden = rates.length >= 2;

    const padTop = 16;
    const padBottom = 2;
    const yMax = niceMax(Math.max(...rates, 0.5) * 1.15);
    const step = w / (MAX_POINTS - 2);
    const x = (i) => w - (rates.length - 1 - i) * step;
    const y = (v) => h - padBottom - (v / yMax) * (h - padTop - padBottom);
    geom = { step };

    const el = (tag, attrs) => {
      const n = document.createElementNS(NS, tag);
      for (const k in attrs) n.setAttribute(k, attrs[k]);
      svg.appendChild(n);
      return n;
    };
    // Recessive grid: hairlines at the top of the scale and the middle, a firmer baseline.
    el("line", { x1: 0, x2: w, y1: y(yMax), y2: y(yMax), stroke: grid, "stroke-width": 1 });
    el("line", { x1: 0, x2: w, y1: y(yMax / 2), y2: y(yMax / 2), stroke: grid, "stroke-width": 1 });
    el("line", { x1: 0, x2: w, y1: h - padBottom, y2: h - padBottom, stroke: axis, "stroke-width": 1 });
    el("text", { x: 0, y: y(yMax) - 4, fill: text2, "font-size": 11 }).textContent = `${yMax} req/s`;

    if (rates.length < 2) return;
    const pts = rates.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`);
    el("path", {
      d: `M${x(0)},${h - padBottom}L${pts.join("L")}L${x(rates.length - 1)},${h - padBottom}Z`,
      fill: color, "fill-opacity": 0.12, stroke: "none",
    });
    el("path", { d: `M${pts.join("L")}`, fill: "none", stroke: color, "stroke-width": 2, "stroke-linejoin": "round", "stroke-linecap": "round" });

    const i = hoverIdx != null && hoverIdx < rates.length ? hoverIdx : null;
    if (i != null) {
      el("line", { x1: x(i), x2: x(i), y1: padTop - 6, y2: h - padBottom, stroke: axis, "stroke-width": 1 });
      el("circle", { cx: x(i), cy: y(rates[i]), r: 4.5, fill: color, stroke: surface, "stroke-width": 2 });
      const ago = Math.round(((rates.length - 1 - i) * POLL_MS) / 1000);
      tip.innerHTML = `<strong>${rates[i].toFixed(2)} req/s</strong><br>${ago === 0 ? "now" : `${ago} s ago`}`;
      tip.style.left = `${Math.min(Math.max(x(i), 50), w - 50)}px`;
      tip.hidden = false;
    } else {
      tip.hidden = true;
      el("circle", { cx: x(rates.length - 1), cy: y(rates.at(-1)), r: 3.5, fill: color, stroke: surface, "stroke-width": 2 });
    }
    svg.setAttribute("aria-label", `Requests per second over the last 2 minutes. Latest ${rates.at(-1).toFixed(1)}, peak ${Math.max(...rates).toFixed(1)}.`);
  }

  svg.addEventListener("pointermove", (e) => {
    if (!geom || rates.length < 2) return;
    const px = e.clientX - svg.getBoundingClientRect().left;
    const i = Math.round(rates.length - 1 - (svg.clientWidth - px) / geom.step);
    hoverIdx = Math.min(rates.length - 1, Math.max(0, i));
    drawSpark();
  });
  svg.addEventListener("pointerleave", () => { hoverIdx = null; drawSpark(); });
  window.addEventListener("resize", drawSpark);

  poll();
  setInterval(() => { if (!document.hidden) poll(); }, POLL_MS);
})();
