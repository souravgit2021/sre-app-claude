/* InstaKart - store front end. No build step, no dependencies. */
(() => {
  "use strict";

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const root = document.documentElement;
  const SPRITE = `/static/icons.svg?v=${root.dataset.v || ""}`;
  const FREE_ABOVE = Number(root.dataset.freeAbove || 499);
  const inrFmt = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
  const inr = (n) => inrFmt.format(n);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const icon = (name, cls = "ic") => `<svg class="${cls}" aria-hidden="true"><use href="${SPRITE}#i-${name}"/></svg>`;
  const art = (name, hue, cls = "pi") => `<svg class="${cls}" style="--h:${Number(hue)}" aria-hidden="true"><use href="${SPRITE}#p-${name}"/></svg>`;

  function deliveryDate(fast, seed = 0) {
    const d = new Date();
    d.setDate(d.getDate() + (fast ? 1 : 3 + (seed % 3)));
    return d.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
  }

  // ---------------------------------------------------------------------------
  // Toasts (snackbar at the bottom)
  // ---------------------------------------------------------------------------
  function toast(message, { kind = "success", link } = {}) {
    const box = $("#toasts");
    const el = document.createElement("div");
    el.className = `toast ${kind}`;
    el.innerHTML =
      `<span class="t-ic">${icon(kind === "error" ? "close" : "check")}</span><span>${esc(message)}</span>` +
      (link ? `<a href="${esc(link.href)}">${esc(link.text)}</a>` : "");
    box.appendChild(el);
    while (box.children.length > 3) box.firstElementChild.remove();
    setTimeout(() => {
      el.classList.add("leaving");
      el.addEventListener("animationend", () => el.remove(), { once: true });
    }, 3500);
  }

  // ---------------------------------------------------------------------------
  // Cart (kept in localStorage; the server only sees the final order)
  // ---------------------------------------------------------------------------
  const KEY = "instakart.cart";
  const loadCart = () => {
    try {
      const c = JSON.parse(localStorage.getItem(KEY) || "{}");
      return c && typeof c === "object" ? c : {};
    } catch (e) {
      return {};
    }
  };
  let cart = loadCart();
  const cartCount = () => Object.values(cart).reduce((n, q) => n + (Number(q) || 0), 0);

  function updateBadge(bump = false) {
    const badge = $("#cart-count");
    const n = cartCount();
    badge.textContent = n > 99 ? "99+" : String(n);
    badge.hidden = n === 0;
    $("#cart-link").setAttribute("aria-label", `Cart, ${n} item${n === 1 ? "" : "s"}`);
    if (bump) {
      badge.classList.remove("bump");
      void badge.offsetWidth; // restart the animation
      badge.classList.add("bump");
    }
  }
  function saveCart(bump = false) {
    try { localStorage.setItem(KEY, JSON.stringify(cart)); } catch (e) { /* private mode */ }
    updateBadge(bump);
  }
  function addToCart(id) {
    const before = cart[id] || 0;
    cart[id] = Math.min(10, before + 1);
    saveCart(true);
    return cart[id] > before;
  }

  function flash(btn) {
    if (btn.classList.contains("added")) return;
    const html = btn.innerHTML;
    btn.classList.add("added");
    btn.innerHTML = `${icon("check")}Added`;
    setTimeout(() => { btn.classList.remove("added"); btn.innerHTML = html; }, 1200);
  }

  document.addEventListener("click", (e) => {
    const add = e.target.closest("[data-add]");
    if (add) {
      const ok = addToCart(add.dataset.add);
      flash(add);
      toast(ok ? "Added to your cart" : "You can buy up to 10 of each item", {
        kind: ok ? "success" : "error",
        link: { href: "/cart", text: "View cart" },
      });
      return;
    }
    const buy = e.target.closest("[data-buy]");
    if (buy) {
      if (!cart[buy.dataset.buy]) addToCart(buy.dataset.buy);
      location.href = "/cart";
    }
  });

  // Keep several open tabs in step.
  window.addEventListener("storage", (e) => {
    if (e.key !== KEY) return;
    cart = loadCart();
    updateBadge();
    if (cartPage && !cartPage.dataset.done) renderCart();
  });

  // ---------------------------------------------------------------------------
  // Search suggestions
  // ---------------------------------------------------------------------------
  const q = $("#q");
  const list = $("#suggest");
  let catalog = null;
  let catalogReq = null;
  let options = [];
  let active = -1;

  const getCatalog = () =>
    catalog
      ? Promise.resolve(catalog)
      : (catalogReq ||= fetch("/api/products")
          .then((r) => (r.ok ? r.json() : []))
          .catch(() => [])
          .then((d) => (catalog = d)));

  function closeSuggest() {
    list.hidden = true;
    q.setAttribute("aria-expanded", "false");
    q.removeAttribute("aria-activedescendant");
    active = -1;
  }
  function setActive(i) {
    active = i;
    options.forEach((li, j) => li.setAttribute("aria-selected", j === i ? "true" : "false"));
    if (i >= 0) q.setAttribute("aria-activedescendant", options[i].id);
    else q.removeAttribute("aria-activedescendant");
  }

  q.addEventListener("focus", getCatalog, { once: true });
  q.addEventListener("input", async () => {
    const term = q.value.trim();
    if (!term) return closeSuggest();
    const data = await getCatalog();
    if (q.value.trim() !== term) return; // typed on meanwhile
    const terms = term.toLowerCase().split(/\s+/);
    const hits = data
      .filter((p) => terms.every((t) => `${p.name} ${p.brand} ${p.category_name} ${p.keywords}`.toLowerCase().includes(t)))
      .slice(0, 6);
    list.innerHTML =
      hits
        .map((p, i) => `<li role="option" id="sg-${i}" data-href="/product/${p.id}">${art(p.icon, p.hue)}<span class="s-name">${esc(p.name)}</span><span class="s-cat">${esc(p.category_name)}</span></li>`)
        .join("") +
      `<li role="option" class="s-all" id="sg-${hits.length}" data-href="/search?q=${encodeURIComponent(term)}">${icon("search")}<span class="s-name">Search for “${esc(term)}”</span></li>`;
    options = $$("li", list);
    list.hidden = false;
    q.setAttribute("aria-expanded", "true");
    setActive(-1);
  });
  q.addEventListener("keydown", (e) => {
    if (list.hidden) return;
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((active + 1) % options.length); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive(active <= 0 ? options.length - 1 : active - 1); }
    else if (e.key === "Escape") closeSuggest();
    else if (e.key === "Enter" && active >= 0) { e.preventDefault(); location.href = options[active].dataset.href; }
  });
  list.addEventListener("mousedown", (e) => {
    const li = e.target.closest("li[data-href]");
    if (li) { e.preventDefault(); location.href = li.dataset.href; }
  });
  q.addEventListener("blur", () => setTimeout(closeSuggest, 120));

  // Close the "More" menu when clicking elsewhere.
  document.addEventListener("click", (e) => {
    const more = $(".more[open]");
    if (more && !more.contains(e.target)) more.removeAttribute("open");
  });

  // ---------------------------------------------------------------------------
  // Home: offer carousel and the deals countdown
  // ---------------------------------------------------------------------------
  const carousel = $("#carousel");
  if (carousel) {
    const track = $("#slides");
    const slides = $$(".slide", track);
    const dots = $$("#dots button");
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let index = 0;
    let timer = null;
    slides.forEach((s) => { s.draggable = false; });

    const go = (k) => {
      index = (k + slides.length) % slides.length;
      track.style.transform = `translateX(-${index * 100}%)`;
      slides.forEach((s, j) => {
        s.setAttribute("aria-hidden", j === index ? "false" : "true");
        s.tabIndex = j === index ? 0 : -1;
      });
      dots.forEach((d, j) => d.setAttribute("aria-current", j === index ? "true" : "false"));
    };
    const stop = () => clearInterval(timer);
    const play = () => { stop(); if (!reduce) timer = setInterval(() => go(index + 1), 5000); };

    $(".prev", carousel).addEventListener("click", () => { go(index - 1); play(); });
    $(".next", carousel).addEventListener("click", () => { go(index + 1); play(); });
    dots.forEach((d, j) => d.addEventListener("click", () => { go(j); play(); }));
    carousel.addEventListener("mouseenter", stop);
    carousel.addEventListener("mouseleave", play);
    carousel.addEventListener("focusin", stop);
    carousel.addEventListener("focusout", play);

    // Swipe on touch screens; a swipe must not also follow the slide's link.
    let startX = null;
    let swiped = false;
    track.addEventListener("pointerdown", (e) => { startX = e.clientX; swiped = false; });
    track.addEventListener("pointerup", (e) => {
      if (startX == null) return;
      const dx = e.clientX - startX;
      startX = null;
      if (Math.abs(dx) > 50) { swiped = true; go(index + (dx < 0 ? 1 : -1)); play(); }
    });
    track.addEventListener("click", (e) => { if (swiped) { e.preventDefault(); swiped = false; } });
    document.addEventListener("visibilitychange", () => (document.hidden ? stop() : play()));

    go(0);
    play();
  }

  // Product rails: arrow buttons on devices with a mouse.
  $$(".rail").forEach((rail) => {
    const holder = document.createElement("div");
    holder.className = "rail-box";
    rail.before(holder);
    holder.appendChild(rail);
    const button = (dir) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = `rail-btn ${dir}`;
      b.setAttribute("aria-label", dir === "prev" ? "Scroll left" : "Scroll right");
      b.innerHTML = icon(dir === "prev" ? "chev-l" : "chev-r");
      b.addEventListener("click", () =>
        rail.scrollBy({ left: (dir === "prev" ? -0.8 : 0.8) * rail.clientWidth, behavior: "smooth" })
      );
      holder.appendChild(b);
      return b;
    };
    const prev = button("prev");
    const next = button("next");
    const update = () => {
      prev.hidden = rail.scrollLeft < 8;
      next.hidden = rail.scrollLeft + rail.clientWidth >= rail.scrollWidth - 8;
    };
    rail.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    update();
  });

  const countdown = $("#countdown");
  if (countdown) {
    const pad = (n) => String(n).padStart(2, "0");
    const tick = () => {
      const now = new Date();
      const end = new Date(now);
      end.setHours(24, 0, 0, 0);
      let s = Math.max(0, Math.floor((end - now) / 1000));
      const h = Math.floor(s / 3600);
      const m = Math.floor((s % 3600) / 60);
      s %= 60;
      countdown.textContent = `${pad(h)}h : ${pad(m)}m : ${pad(s)}s`;
    };
    tick();
    setInterval(tick, 1000);
  }

  // ---------------------------------------------------------------------------
  // Listing: filters apply as soon as they change
  // ---------------------------------------------------------------------------
  $$(".autosubmit").forEach((el) => el.addEventListener("change", () => el.form.submit()));

  // On narrow screens the filter panel starts collapsed.
  const filters = $(".filters");
  const fToggle = $(".f-toggle");
  if (filters && fToggle) {
    const setOpen = (open) => {
      filters.classList.toggle("collapsed", !open);
      fToggle.setAttribute("aria-expanded", String(open));
      fToggle.textContent = open ? "Hide" : "Show";
    };
    setOpen(!window.matchMedia("(max-width: 900px)").matches);
    fToggle.addEventListener("click", () => setOpen(filters.classList.contains("collapsed")));
  }

  // ---------------------------------------------------------------------------
  // Product page: delivery date by pincode
  // ---------------------------------------------------------------------------
  const pinForm = $("#pin-form");
  if (pinForm) {
    const pdp = $(".pdp");
    const input = $("#pin");
    const out = $("#pin-result");
    const check = () => {
      const v = input.value.trim();
      if (!/^[1-9]\d{5}$/.test(v)) {
        out.className = "pin-result err";
        out.textContent = "Please enter a valid 6-digit pincode.";
        return;
      }
      try { localStorage.setItem("instakart.pin", v); } catch (e) { /* ignore */ }
      const fast = pdp.dataset.fast === "1";
      const free = Number(pdp.dataset.price) >= FREE_ABOVE;
      out.className = "pin-result";
      out.innerHTML =
        `Delivery to <b>${esc(v)}</b> by <b>${deliveryDate(fast, Number(v))}</b> | ` +
        (free ? '<b class="green">Free</b>' : inr(40)) +
        (fast ? " · Insta delivery" : "");
    };
    pinForm.addEventListener("submit", (e) => { e.preventDefault(); check(); });
    input.addEventListener("input", () => { input.value = input.value.replace(/\D/g, "").slice(0, 6); });
    try {
      const saved = localStorage.getItem("instakart.pin");
      if (saved) { input.value = saved; check(); }
    } catch (e) { /* ignore */ }
  }

  // ---------------------------------------------------------------------------
  // Cart page
  // ---------------------------------------------------------------------------
  const cartPage = $("#cart-page");
  let renderCart = () => {};
  if (cartPage) {
    const items = JSON.parse($("#catalog").textContent);
    const byId = Object.fromEntries(items.map((p) => [String(p.id), p]));
    const FEE = Number(cartPage.dataset.fee);
    const FREE = Number(cartPage.dataset.freeAbove);
    const box = $("#cart-items");
    const lines = () =>
      Object.entries(cart)
        .filter(([id, qty]) => byId[id] && qty > 0)
        .map(([id, qty]) => ({ p: byId[id], qty: Math.min(10, Number(qty)) }));

    // Forget ids that are no longer in the catalog.
    for (const id of Object.keys(cart)) if (!byId[id]) delete cart[id];
    saveCart();

    const showPanels = (on) => {
      $("#price-box").hidden = !on;
      $("#place-bar").hidden = !on;
      cartPage.classList.toggle("solo", !on);
    };

    renderCart = () => {
      const ls = lines();
      if (!ls.length) {
        box.innerHTML = $("#tpl-empty").innerHTML;
        $("#cart-n").textContent = "";
        showPanels(false);
        return;
      }
      const sum = (f) => ls.reduce((s, l) => s + f(l), 0);
      const n = sum((l) => l.qty);
      const mrp = sum((l) => l.p.mrp * l.qty);
      const price = sum((l) => l.p.price * l.qty);
      const delivery = price >= FREE ? 0 : FEE;

      $("#cart-n").textContent = `(${n})`;
      box.innerHTML = ls
        .map(({ p, qty }) => `
        <div class="cart-item">
          <a href="/product/${p.id}" tabindex="-1" aria-hidden="true"><div class="pimg pimg-sm" style="--h:${Number(p.hue)}">${art(p.icon, p.hue)}</div></a>
          <div>
            <a class="ci-name" href="/product/${p.id}">${esc(p.name)}</a>
            <div class="ci-seller">Seller: InstaRetail${p.fast ? `<span class="insta">${icon("bolt")}Insta</span>` : ""}</div>
            <div class="price-row"><s class="mrp">${inr(p.mrp * qty)}</s><span class="price">${inr(p.price * qty)}</span><span class="off">${p.discount}% off</span></div>
            <div class="ci-ctrls">
              <div class="stepper" role="group" aria-label="Quantity of ${esc(p.name)}">
                <button type="button" data-act="dec" data-id="${p.id}" aria-label="Decrease quantity"${qty <= 1 ? " disabled" : ""}>−</button>
                <output>${qty}</output>
                <button type="button" data-act="inc" data-id="${p.id}" aria-label="Increase quantity"${qty >= 10 ? " disabled" : ""}>+</button>
              </div>
              <button type="button" class="ci-remove" data-act="rm" data-id="${p.id}">Remove</button>
            </div>
          </div>
          <div class="ci-del">Delivery by ${deliveryDate(p.fast, p.id)}</div>
        </div>`)
        .join("");

      $("#pd-items").textContent = `Price (${n} item${n === 1 ? "" : "s"})`;
      $("#pd-mrp").textContent = inr(mrp);
      $("#pd-disc").textContent = `−${inr(mrp - price)}`;
      $("#pd-del").innerHTML = delivery ? inr(delivery) : `<s class="muted">${inr(FEE)}</s> <b class="green">Free</b>`;
      $("#pd-total").textContent = inr(price + delivery);
      $("#pd-save").textContent = `You will save ${inr(mrp - price + (delivery ? 0 : FEE))} on this order`;
      showPanels(true);
    };

    box.addEventListener("click", (e) => {
      const b = e.target.closest("[data-act]");
      if (!b) return;
      const id = b.dataset.id;
      if (b.dataset.act === "inc") cart[id] = Math.min(10, (cart[id] || 0) + 1);
      if (b.dataset.act === "dec") cart[id] = Math.max(1, (cart[id] || 1) - 1);
      if (b.dataset.act === "rm") {
        delete cart[id];
        toast("Item removed from your cart");
      }
      saveCart();
      renderCart();
    });

    $("#place-order").addEventListener("click", async () => {
      const ls = lines();
      if (!ls.length) return;
      const btn = $("#place-order");
      btn.disabled = true;
      btn.innerHTML = '<span class="spinner" aria-hidden="true"></span>Placing order…';
      try {
        const r = await fetch("/api/orders", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ items: ls.map((l) => ({ id: l.p.id, qty: l.qty })) }),
        });
        const data = await r.json().catch(() => ({}));
        if (r.ok) {
          cart = {};
          saveCart();
          cartPage.dataset.done = "1";
          box.innerHTML = $("#tpl-done").innerHTML;
          $(".done-id", box).textContent = data.order_id;
          $(".done-total", box).textContent = inr(data.total);
          $("#cart-n").textContent = "";
          showPanels(false);
          window.scrollTo({ top: 0, behavior: "smooth" });
        } else {
          toast(data.error || `Order failed (HTTP ${r.status}). Please try again.`, { kind: "error" });
        }
      } catch (err) {
        toast("Network error. Please try again.", { kind: "error" });
      } finally {
        btn.disabled = false;
        btn.textContent = "Place order";
      }
    });

    renderCart();
  }

  updateBadge();
})();
