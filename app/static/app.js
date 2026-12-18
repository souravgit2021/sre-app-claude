/* Demo Shop - front end. No build step, no dependencies. */
(() => {
  "use strict";

  const $ = (s, r = document) => r.querySelector(s);
  const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
  const usd2 = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2 });
  const int = new Intl.NumberFormat("en-US");
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  // ---------------------------------------------------------------------------
  // Icons (24x24 line drawings)
  // ---------------------------------------------------------------------------
  const ICONS = {
    keyboard: '<rect x="2" y="6" width="20" height="12" rx="2.5"/><path d="M6 10h.01M9.5 10h.01M13 10h.01M16.5 10h.01M6 14h.01M18 14h.01M9 14h6"/>',
    mouse: '<rect x="6" y="3" width="12" height="18" rx="6"/><path d="M12 7v4"/>',
    monitor: '<rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8M12 17v4"/>',
    headset: '<path d="M3 18v-6a9 9 0 0 1 18 0v6"/><path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z"/>',
    webcam: '<circle cx="12" cy="10" r="7"/><circle cx="12" cy="10" r="3"/><path d="M8 21h8M12 17v4"/>',
    speaker: '<rect x="4" y="2" width="16" height="20" rx="2.5"/><circle cx="12" cy="14" r="4"/><path d="M12 6.5h.01"/>',
    star: '<path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4 6.1 20.5l1.2-6.5L2.5 9.4l6.6-.9z" fill="currentColor" stroke="none"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    bag: '<path d="M6 7h12l-1.2 11.1a2 2 0 0 1-2 1.9H9.2a2 2 0 0 1-2-1.9L6 7z"/><path d="M9 7V6a3 3 0 0 1 6 0v1"/>',
  };
  const icon = (name, cls = "ic") =>
    `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ""}</svg>`;

  // ---------------------------------------------------------------------------
  // Theme
  // ---------------------------------------------------------------------------
  const root = document.documentElement;
  const prefersDark = window.matchMedia("(prefers-color-scheme: dark)");
  const currentTheme = () => root.dataset.theme || (prefersDark.matches ? "dark" : "light");
  $("#theme-toggle").addEventListener("click", () => {
    const next = currentTheme() === "dark" ? "light" : "dark";
    root.dataset.theme = next;
    try { localStorage.setItem("theme", next); } catch (e) { /* private mode */ }
    drawSpark(); // chart colours come from CSS variables
  });

  // ---------------------------------------------------------------------------
  // Toasts
  // ---------------------------------------------------------------------------
  function toast(title, detail = "", kind = "info") {
    const el = document.createElement("div");
    el.className = `toast ${kind}`;
    const glyph = kind === "success" ? "✓" : kind === "error" ? "!" : "i";
    el.innerHTML = `<span class="t-ic" aria-hidden="true">${glyph}</span><div><strong>${esc(title)}</strong>${detail ? `<span class="muted small">${esc(detail)}</span>` : ""}</div>`;
    $("#toasts").appendChild(el);
    setTimeout(() => {
      el.classList.add("leaving");
      el.addEventListener("animationend", () => el.remove(), { once: true });
    }, 4200);
  }

  // ---------------------------------------------------------------------------
  // Products
  // ---------------------------------------------------------------------------
  let products = [];
  let byId = {};
  let category = "All";
  let query = "";

  async function loadProducts() {
    try {
      const r = await fetch("/api/products");
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      products = await r.json();
      byId = Object.fromEntries(products.map((p) => [p.id, p]));
      renderFilters();
      renderProducts();
      renderCart();
    } catch (e) {
      $("#products").innerHTML = `<div class="empty-state">Could not load products (${esc(e.message)}). <button class="link-sm" id="retry">Retry</button></div>`;
      $("#retry").addEventListener("click", loadProducts);
    }
  }

  function renderFilters() {
    const cats = ["All", ...new Set(products.map((p) => p.category))];
    $("#filters").innerHTML = cats
      .map((c) => `<button type="button" class="chip" data-cat="${esc(c)}" aria-pressed="${c === category}">${esc(c)}</button>`)
      .join("");
  }

  $("#filters").addEventListener("click", (e) => {
    const b = e.target.closest(".chip");
    if (!b) return;
    category = b.dataset.cat;
    renderFilters();
    renderProducts();
  });
  $("#search").addEventListener("input", (e) => {
    query = e.target.value.trim().toLowerCase();
    renderProducts();
  });

  function renderProducts() {
    const list = products.filter(
      (p) =>
        (category === "All" || p.category === category) &&
        (!query || `${p.name} ${p.tagline} ${p.category}`.toLowerCase().includes(query))
    );
    if (!list.length) {
      $("#products").innerHTML = `<div class="empty-state">No products match “${esc(query)}”.</div>`;
      return;
    }
    $("#products").innerHTML = list
      .map(
        (p, i) => `
      <article class="product" style="--h:${Number(p.hue)};animation-delay:${i * 40}ms">
        <div class="art">${icon(p.icon)}<span class="cat">${esc(p.category)}</span></div>
        <div class="p-body">
          <div class="p-row"><h3>${esc(p.name)}</h3><span class="price">${usd.format(p.price)}</span></div>
          <p class="tagline">${esc(p.tagline)}</p>
          <div class="p-row">
            <span class="rating">${icon("star")}${p.rating.toFixed(1)} <span class="muted">(${int.format(p.reviews)})</span></span>
            <button type="button" class="btn btn-soft add" data-id="${p.id}">${icon("plus")}Add to cart</button>
          </div>
        </div>
      </article>`
      )
      .join("");
  }

  $("#products").addEventListener("click", (e) => {
    const b = e.target.closest(".add");
    if (!b) return;
    const p = byId[b.dataset.id];
    addToCart(p.id);
    b.classList.add("added");
    b.innerHTML = `${icon("check")}Added`;
    setTimeout(() => {
      b.classList.remove("added");
      b.innerHTML = `${icon("plus")}Add to cart`;
    }, 1200);
  });

  // ---------------------------------------------------------------------------
  // Cart
  // ---------------------------------------------------------------------------
  let cart = {};
  try { cart = JSON.parse(localStorage.getItem("cart") || "{}"); } catch (e) { cart = {}; }
  const saveCart = () => { try { localStorage.setItem("cart", JSON.stringify(cart)); } catch (e) { /* ignore */ } };
  const cartLines = () => Object.entries(cart).filter(([id, q]) => byId[id] && q > 0).map(([id, q]) => ({ p: byId[id], qty: q }));

  function addToCart(id) {
    cart[id] = Math.min(10, (cart[id] || 0) + 1);
    saveCart();
    renderCart();
    const badge = $("#cart-count");
    badge.classList.remove("bump");
    void badge.offsetWidth; // restart the animation
    badge.classList.add("bump");
  }

  function renderCart() {
    const lines = cartLines();
    const count = lines.reduce((n, l) => n + l.qty, 0);
    const total = lines.reduce((s, l) => s + l.qty * l.p.price, 0);
    const badge = $("#cart-count");
    badge.textContent = count;
    badge.hidden = count === 0;
    $("#cart-open").setAttribute("aria-label", `Open cart, ${count} item${count === 1 ? "" : "s"}`);
    $("#cart-subtotal").textContent = usd2.format(total);
    $("#cart-total").textContent = usd2.format(total);
    $("#checkout").disabled = count === 0;
    $("#checkout").textContent = count ? `Checkout · ${usd2.format(total)}` : "Checkout";

    if (!lines.length) {
      $("#cart-items").innerHTML = `<div class="cart-empty">${icon("bag")}<strong>Your cart is empty</strong><span class="small">Add something from the shop to place an order.</span></div>`;
      return;
    }
    $("#cart-items").innerHTML = lines
      .map(
        ({ p, qty }) => `
      <div class="cart-item">
        <div class="cart-thumb" style="--h:${Number(p.hue)}">${icon(p.icon)}</div>
        <div>
          <div class="cart-name">${esc(p.name)}</div>
          <div class="cart-price">${usd.format(p.price)} each</div>
          <div class="stepper" role="group" aria-label="Quantity of ${esc(p.name)}">
            <button type="button" data-act="dec" data-id="${p.id}" aria-label="Decrease">−</button>
            <span>${qty}</span>
            <button type="button" data-act="inc" data-id="${p.id}" aria-label="Increase">+</button>
          </div>
        </div>
        <div class="cart-line">
          <strong>${usd2.format(p.price * qty)}</strong>
          <button type="button" class="remove" data-act="rm" data-id="${p.id}">Remove</button>
        </div>
      </div>`
      )
      .join("");
  }

  $("#cart-items").addEventListener("click", (e) => {
    const b = e.target.closest("[data-act]");
    if (!b) return;
    const id = b.dataset.id;
    if (b.dataset.act === "inc") cart[id] = Math.min(10, (cart[id] || 0) + 1);
    if (b.dataset.act === "dec") cart[id] = (cart[id] || 0) - 1;
    if (b.dataset.act === "rm" || cart[id] <= 0) delete cart[id];
    saveCart();
    renderCart();
  });

  const drawer = $("#drawer");
  const overlay = $("#overlay");
  let lastFocus = null;
  function openCart() {
    lastFocus = document.activeElement;
    overlay.hidden = false;
    requestAnimationFrame(() => overlay.classList.add("show"));
    drawer.classList.add("open");
    drawer.setAttribute("aria-hidden", "false");
    setTimeout(() => $("#cart-close").focus(), 50);
  }
  function closeCart() {
    overlay.classList.remove("show");
    drawer.classList.remove("open");
    drawer.setAttribute("aria-hidden", "true");
    setTimeout(() => { overlay.hidden = true; }, 250);
    if (lastFocus) lastFocus.focus();
  }
  $("#cart-open").addEventListener("click", openCart);
  $("#cart-close").addEventListener("click", closeCart);
  overlay.addEventListener("click", closeCart);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && drawer.classList.contains("open")) closeCart(); });

  $("#checkout").addEventListener("click", async () => {
    const lines = cartLines();
    if (!lines.length) return;
    const btn = $("#checkout");
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner" aria-hidden="true"></span>Placing order…';
    try {
      const r = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: lines.map((l) => ({ id: l.p.id, qty: l.qty })) }),
      });
      const data = await r.json().catch(() => ({}));
      if (r.ok) {
        cart = {};
        saveCart();
        closeCart();
        toast(`Order ${data.order_id} placed`, `${usd2.format(data.total)} · counted in app_orders_total{status="success"}`, "success");
      } else {
        toast("Payment failed", `${data.error || `HTTP ${r.status}`} Counted as a failed order.`, "error");
      }
    } catch (e) {
      toast("Network error", e.message, "error");
    } finally {
      renderCart();
    }
  });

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
  const ms = (v) => (v >= 1000 ? `${(v / 1000).toFixed(2)} s` : `${Math.round(v)} ms`);

  function log(label, pillText, kind) {
    const ol = $("#log");
    const empty = ol.querySelector(".log-empty");
    if (empty) empty.remove();
    const li = document.createElement("li");
    const now = new Date().toLocaleTimeString([], { hour12: false });
    li.innerHTML = `<time>${now}</time><span>${esc(label)}</span><span class="pill ${kind}">${esc(pillText)}</span>`;
    ol.prepend(li);
    while (ol.children.length > 8) ol.lastElementChild.remove();
  }
  $("#log-clear").addEventListener("click", () => {
    $("#log").innerHTML = '<li class="log-empty muted small">Nothing yet. Press a button above.</li>';
  });

  const LAB = {
    async burst() {
      const paths = ["/api/products", "/api/products/1", "/api/products/2", "/api/products/3", "/api/products/4", "/api/products/5", "/api/products/6"];
      const res = await Promise.all(Array.from({ length: 25 }, () => timed("GET", paths[Math.floor(Math.random() * paths.length)])));
      const ok = res.filter((r) => kindOf(r.status) === "ok").length;
      const avg = res.reduce((s, r) => s + r.ms, 0) / res.length;
      log(`GET /api/products × 25 · avg ${ms(avg)}`, `${ok}/25 OK`, ok === 25 ? "ok" : "warn");
    },
    async orders() {
      let ok = 0;
      for (let i = 0; i < 5; i++) {
        const r = await timed("POST", "/api/orders");
        if (r.status === 201) ok++;
      }
      log("POST /api/orders × 5", `${ok} placed · ${5 - ok} failed`, ok === 5 ? "ok" : "warn");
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
      try { await LAB[b.dataset.action](); } finally { b.disabled = false; pollMetrics(); }
    })
  );

  // ---------------------------------------------------------------------------
  // Live metrics: scrape our own /metrics like Prometheus does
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

  async function pollMetrics() {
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
      revenue: sum(s, "app_revenue_dollars_total"),
      users: sum(s, "app_active_users"),
    };
    const prev = history.at(-1);
    if (prev && snap.total < prev.total) { history = []; rates = []; } // app restarted: counters reset
    if (prev && history.length) {
      const dt = snap.t - prev.t;
      if (dt > 0.2) rates.push(Math.max(0, (snap.total - prev.total) / dt));
      else return; // ignore an extra poll fired right after another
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
    $("#kpi-rev").textContent = usd.format(b.revenue);
    $("#kpi-users").textContent = int.format(Math.round(b.users));
    $("#kpi-orders").textContent = int.format(Math.round(b.ok));
    $("#kpi-orders-sub").textContent = `${int.format(Math.round(b.failed))} failed`;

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
    const w = svg.clientWidth, h = svg.clientHeight;
    if (!w || !h) return;
    const css = getComputedStyle(root);
    const color = css.getPropertyValue("--series-1").trim();
    const grid = css.getPropertyValue("--grid").trim();
    const axis = css.getPropertyValue("--axis").trim();
    const text2 = css.getPropertyValue("--text-2").trim();
    const surface = css.getPropertyValue("--surface").trim();

    svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
    svg.replaceChildren();
    $("#spark-empty").hidden = rates.length >= 2;

    const padTop = 16, padBottom = 2;
    const yMax = niceMax(Math.max(...rates, 0.5) * 1.15);
    const step = w / (MAX_POINTS - 2);
    const x = (i) => w - (rates.length - 1 - i) * step;
    const y = (v) => h - padBottom - (v / yMax) * (h - padTop - padBottom);
    geom = { x, y, step };

    const el = (tag, attrs) => {
      const n = document.createElementNS(NS, tag);
      for (const k in attrs) n.setAttribute(k, attrs[k]);
      svg.appendChild(n);
      return n;
    };
    // Recessive grid: a hairline at the top of the scale and the mid line, a firmer baseline.
    el("line", { x1: 0, x2: w, y1: y(yMax), y2: y(yMax), stroke: grid, "stroke-width": 1 });
    el("line", { x1: 0, x2: w, y1: y(yMax / 2), y2: y(yMax / 2), stroke: grid, "stroke-width": 1 });
    el("line", { x1: 0, x2: w, y1: h - padBottom, y2: h - padBottom, stroke: axis, "stroke-width": 1 });
    const lbl = el("text", { x: 0, y: y(yMax) - 4, fill: text2, "font-size": 11 });
    lbl.textContent = `${yMax} req/s`;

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
      // Direct label on the latest point only.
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

  // ---------------------------------------------------------------------------
  // Boot
  // ---------------------------------------------------------------------------
  renderCart();
  loadProducts();
  pollMetrics();
  setInterval(() => { if (!document.hidden) pollMetrics(); }, POLL_MS);
})();
