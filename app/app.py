"""
InstaKart - a demo online store instrumented for Prometheus.

Exposes HTTP + business metrics at /metrics so Prometheus (192.168.1.32:9090)
can scrape them and Grafana (192.168.1.32:3000) can chart them.
"""
import os
import random
import threading
import time
import uuid
from urllib.parse import urlencode

from flask import Flask, Response, abort, g, jsonify, render_template, request
from prometheus_client import (
    CONTENT_TYPE_LATEST,
    Counter,
    Gauge,
    Histogram,
    Info,
    generate_latest,
)

APP_NAME = "InstaKart"
APP_VERSION = os.getenv("APP_VERSION", "2.1.0")
APP_ENV = os.getenv("APP_ENV", "dev")
GRAFANA_URL = os.getenv("GRAFANA_URL", "http://192.168.1.32:3000").rstrip("/")
PROMETHEUS_URL = os.getenv("PROMETHEUS_URL", "http://192.168.1.32:9090").rstrip("/")

app = Flask(__name__)

# ---------------------------------------------------------------------------
# Metrics
# ---------------------------------------------------------------------------
# HTTP "golden signals": traffic, errors, latency, saturation.
HTTP_REQUESTS = Counter(
    "http_requests_total",
    "Total HTTP requests handled",
    ["method", "endpoint", "status"],
)
HTTP_LATENCY = Histogram(
    "http_request_duration_seconds",
    "HTTP request latency in seconds",
    ["method", "endpoint"],
    buckets=(0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5),
)
HTTP_IN_PROGRESS = Gauge(
    "http_requests_in_progress",
    "HTTP requests currently being served",
)

# Business metrics.
ORDERS = Counter(
    "app_orders_total",
    "Orders placed, by outcome",
    ["status"],  # success | failed
)
REVENUE = Counter(
    "app_revenue_rupees_total",
    "Revenue from successful orders, in Indian rupees",
)
ORDER_VALUE = Histogram(
    "app_order_value_rupees",
    "Value of successful orders, in Indian rupees",
    buckets=(250, 500, 1000, 2500, 5000, 10000, 25000, 50000, 100000, 250000),
)
PRODUCT_VIEWS = Counter(
    "app_product_views_total",
    "Product detail pages viewed, by category",
    ["category"],
)
SEARCHES = Counter(
    "app_searches_total",
    "Searches made in the store, by whether anything was found",
    ["result"],  # hit | no_results
)
ACTIVE_USERS = Gauge(
    "app_active_users",
    "Simulated number of shoppers currently active",
)
APP_INFO = Info("app", "Application build information")
APP_INFO.info({"version": APP_VERSION, "env": APP_ENV})

# ---------------------------------------------------------------------------
# Catalog (prices in INR). Brands are made up; "icon" picks the drawing in
# static/icons.svg and "hue" tints it.
# ---------------------------------------------------------------------------
CATEGORIES = [
    {"slug": "mobiles", "name": "Mobiles", "icon": "phone", "hue": 220},
    {"slug": "electronics", "name": "Electronics", "icon": "laptop", "hue": 200},
    {"slug": "fashion", "name": "Fashion", "icon": "tshirt", "hue": 15},
    {"slug": "home", "name": "Home & Furniture", "icon": "chair", "hue": 35},
    {"slug": "appliances", "name": "Appliances", "icon": "kettle", "hue": 185},
    {"slug": "beauty", "name": "Beauty", "icon": "perfume", "hue": 310},
    {"slug": "sports", "name": "Sports", "icon": "ball", "hue": 120},
]
CATEGORY_BY_SLUG = {c["slug"]: c for c in CATEGORIES}


def _p(pid, name, brand, cat, price, mrp, rating, reviews, icon, hue, highlights, keywords="", fast=False):
    return {
        "id": pid, "name": name, "brand": brand, "category": cat,
        "category_name": CATEGORY_BY_SLUG[cat]["name"],
        "price": price, "mrp": mrp, "discount": round((mrp - price) * 100 / mrp),
        "rating": rating, "reviews": reviews, "icon": icon, "hue": hue,
        "highlights": highlights, "keywords": keywords, "fast": fast,
    }


PRODUCTS = [
    _p(1, "Nova X5 5G (Midnight Blue, 128 GB)", "Nova", "mobiles", 17999, 24999, 4.4, 48213, "phone", 222,
       ["8 GB RAM | 128 GB ROM", "6.6 inch Full HD+ display", "50 MP + 8 MP rear camera", "5000 mAh battery"],
       "phone smartphone mobile 5g android", True),
    _p(2, "Zentro Z12 Pro (Glacier Green, 256 GB)", "Zentro", "mobiles", 32999, 44999, 4.5, 12870, "phone", 160,
       ["12 GB RAM | 256 GB ROM", "6.7 inch AMOLED, 120 Hz", "64 MP OIS main camera", "67 W fast charging"],
       "phone smartphone mobile 5g amoled", True),
    _p(3, "Pixelon P3 Lite (Coral, 128 GB)", "Pixelon", "mobiles", 11499, 15999, 4.2, 91004, "phone", 8,
       ["6 GB RAM | 128 GB ROM", "6.5 inch HD+ display", "48 MP dual camera", "5000 mAh battery"],
       "phone smartphone mobile budget"),
    _p(4, "Nova Fold Mini (Graphite, 512 GB)", "Nova", "mobiles", 79999, 99999, 4.3, 2415, "phone", 262,
       ["12 GB RAM | 512 GB ROM", "6.7 inch foldable AMOLED", "50 MP triple camera", "Flex-hinge, IPX4"],
       "phone smartphone mobile foldable flip"),
    _p(5, "Zentro AirBook 14 (Ryzen 5, 16 GB, 512 GB SSD)", "Zentro", "electronics", 54990, 72990, 4.4, 6580,
       "laptop", 210, ["AMD Ryzen 5 7530U", "16 GB DDR4 | 512 GB SSD", "14 inch Full HD IPS", "1.4 kg, 10 hr battery"],
       "laptop notebook computer"),
    _p(6, "Auralux Wave ANC Wireless Headphones", "Auralux", "electronics", 3499, 7999, 4.3, 28644, "headphones", 330,
       ["Active noise cancellation", "40 hours playback", "Bluetooth 5.3, dual pairing", "Fast charge: 10 min = 5 hr"],
       "headphones headset audio bluetooth wireless", True),
    _p(7, "Pixelon Fit Smartwatch, 1.9 inch AMOLED", "Pixelon", "electronics", 2999, 6999, 4.1, 54310, "watch", 280,
       ["1.9 inch AMOLED display", "Bluetooth calling", "SpO2 and heart-rate tracking", "7 day battery"],
       "watch smartwatch fitness wearable"),
    _p(8, "Auralux Boom 20 W Bluetooth Speaker", "Auralux", "electronics", 1799, 3999, 4.4, 19227, "speaker", 25,
       ["20 W stereo output", "IPX7 waterproof", "12 hours playtime", "TWS pairing"],
       "speaker audio bluetooth music", True),
    _p(9, "KeyCraft K87 Mechanical Keyboard", "KeyCraft", "electronics", 2749, 4499, 4.5, 7912, "keyboard", 200,
       ["Hot-swappable red switches", "Tenkeyless 87-key layout", "Per-key RGB", "USB-C detachable cable"],
       "keyboard mechanical gaming computer"),
    _p(10, "Vistara 27 inch 4K IPS Monitor", "Vistara", "electronics", 21999, 32000, 4.4, 3148, "monitor", 190,
       ["27 inch 4K UHD IPS panel", "99% sRGB, HDR10", "USB-C with 65 W charging", "Height-adjustable stand"],
       "monitor display screen 4k"),
    _p(11, "Loom & Co Men's Solid Cotton Polo T-shirt", "Loom & Co", "fashion", 499, 1299, 4.0, 31500, "tshirt", 212,
       ["100% cotton pique", "Regular fit", "Machine wash", "Sizes S to XXL"],
       "tshirt t-shirt polo shirt men clothing", True),
    _p(12, "Stride Runner Pro Running Shoes", "Stride", "fashion", 1899, 3999, 4.2, 22870, "shoe", 14,
       ["Breathable knit upper", "Cushioned EVA sole", "Lightweight, 240 g", "Sizes 6 to 11"],
       "shoes sneakers running sports footwear"),
    _p(13, "Trailpack 30 L Laptop Backpack", "Trailpack", "fashion", 899, 2499, 4.3, 15640, "backpack", 140,
       ["Fits 15.6 inch laptops", "Water-resistant fabric", "3 compartments", "Padded shoulder straps"],
       "backpack bag laptop travel", True),
    _p(14, "Shade UV400 Polarised Sunglasses", "Shade", "fashion", 649, 1999, 4.1, 9210, "sunglasses", 42,
       ["UV400 protection", "Polarised lenses", "Lightweight metal frame", "Comes with case"],
       "sunglasses glasses eyewear"),
    _p(15, "Lumo LED Desk Lamp with 3 Light Modes", "Lumo", "home", 1199, 2499, 4.3, 8812, "lamp", 48,
       ["3 colour temperatures", "Touch dimmer", "Flexible gooseneck", "USB powered"],
       "lamp light led desk study"),
    _p(16, "ErgoSeat Mesh Office Chair", "ErgoSeat", "home", 6499, 12999, 4.2, 4307, "chair", 228,
       ["Breathable mesh back", "Adjustable lumbar support", "Height adjustable", "Supports up to 120 kg"],
       "chair office furniture seat ergonomic"),
    _p(17, "Kraft Home Non-stick Frying Pan, 26 cm", "Kraft Home", "home", 799, 1650, 4.2, 12996, "pan", 2,
       ["3-layer non-stick coating", "Induction and gas compatible", "Cool-touch handle", "PFOA free"],
       "pan cookware kitchen frying"),
    _p(18, "Brewster 1.5 L Electric Kettle", "Brewster", "appliances", 849, 1795, 4.3, 41233, "kettle", 185,
       ["1.5 litre stainless steel", "1500 W, boils in 4 min", "Auto shut-off", "360 degree swivel base"],
       "kettle electric kitchen tea appliance", True),
    _p(19, "Kraft Home 750 W Mixer Grinder, 3 Jars", "Kraft Home", "appliances", 2899, 5200, 4.1, 17640, "blender", 340,
       ["750 W copper motor", "3 stainless steel jars", "3 speed + pulse", "2 year warranty"],
       "mixer grinder blender juicer kitchen appliance"),
    _p(20, "CoolBreeze 400 mm Table Fan", "CoolBreeze", "appliances", 1749, 3290, 4.0, 10116, "fan", 198,
       ["400 mm sweep", "3 speed settings", "Wide-angle oscillation", "Low noise motor"],
       "fan table cooling appliance"),
    _p(21, "Glow Lab Vitamin C Face Serum, 30 ml", "Glow Lab", "beauty", 399, 699, 4.2, 26410, "serum", 36,
       ["10% vitamin C", "For all skin types", "Fragrance free", "Dermatologically tested"],
       "serum skincare face beauty", True),
    _p(22, "Aura Noir Eau de Parfum, 100 ml", "Aura", "beauty", 1299, 2999, 4.1, 6770, "perfume", 300,
       ["Long-lasting, 8+ hours", "Woody and amber notes", "Unisex", "100 ml spray"],
       "perfume fragrance scent beauty"),
    _p(23, "Kickstart Size 5 Training Football", "Kickstart", "sports", 549, 999, 4.2, 5320, "ball", 118,
       ["Size 5, match weight", "Machine-stitched PU", "Butyl bladder", "For grass and turf"],
       "football soccer ball sports"),
    _p(24, "FitForge 10 kg Adjustable Dumbbell Set", "FitForge", "sports", 1499, 2999, 4.3, 8140, "dumbbell", 0,
       ["2 x 5 kg adjustable", "Anti-slip chrome handles", "PVC-coated plates", "Home gym ready"],
       "dumbbell gym fitness weights sports", True),
]
PRODUCTS_BY_ID = {p["id"]: p for p in PRODUCTS}
DELIVERY_FREE_ABOVE = 499
DELIVERY_FEE = 40

SORTS = {
    "relevance": ("Relevance", None),
    "popularity": ("Popularity", lambda p: -p["reviews"]),
    "price_asc": ("Price: Low to High", lambda p: p["price"]),
    "price_desc": ("Price: High to Low", lambda p: -p["price"]),
    "discount": ("Discount", lambda p: -p["discount"]),
    "rating": ("Customer Rating", lambda p: -p["rating"]),
}
PRICE_STEPS = [500, 1000, 2500, 5000, 10000, 25000, 50000]


def inr(value):
    """Format a number as rupees with Indian digit grouping: 129999 -> ₹1,29,999."""
    n = int(round(float(value)))
    s = str(abs(n))
    if len(s) > 3:
        head, tail = s[:-3], s[-3:]
        groups = []
        while len(head) > 2:
            groups.insert(0, head[-2:])
            head = head[:-2]
        if head:
            groups.insert(0, head)
        s = ",".join(groups) + "," + tail
    return ("-" if n < 0 else "") + "₹" + s


def compact(value):
    """12870 -> 12,870 (Indian grouping, no currency sign)."""
    return inr(value).replace("₹", "")


app.jinja_env.filters["inr"] = inr
app.jinja_env.filters["compact"] = compact


def url_with(**changes):
    """The current URL with some query parameters changed (empty value = removed)."""
    args = request.args.to_dict()
    for key, value in changes.items():
        if value in (None, ""):
            args.pop(key, None)
        else:
            args[key] = value
    return request.path + ("?" + urlencode(args) if args else "")


@app.context_processor
def _globals():
    return {
        "app_name": APP_NAME,
        "version": APP_VERSION,
        "env": APP_ENV,
        "grafana_url": GRAFANA_URL,
        "prometheus_url": PROMETHEUS_URL,
        "categories": CATEGORIES,
        "free_above": DELIVERY_FREE_ABOVE,
        "sprite": f"/static/icons.svg?v={APP_VERSION}",
        "url_with": url_with,
    }


# ---------------------------------------------------------------------------
# Request instrumentation
# ---------------------------------------------------------------------------
@app.before_request
def _start_timer():
    if request.path == "/metrics":
        return
    g.start = time.perf_counter()
    HTTP_IN_PROGRESS.inc()


@app.after_request
def _record_metrics(response):
    if request.path == "/metrics" or "start" not in g:
        return response
    # Use the route template (e.g. /product/<int:pid>) to keep label
    # cardinality low; unknown paths are grouped as "unmatched".
    endpoint = request.url_rule.rule if request.url_rule else "unmatched"
    elapsed = time.perf_counter() - g.start
    HTTP_LATENCY.labels(request.method, endpoint).observe(elapsed)
    HTTP_REQUESTS.labels(request.method, endpoint, str(response.status_code)).inc()
    HTTP_IN_PROGRESS.dec()
    g.pop("start", None)
    return response


@app.teardown_request
def _teardown(exc):
    # If a request crashed before after_request ran, still release the gauge.
    if exc is not None and "start" in g:
        HTTP_IN_PROGRESS.dec()


# ---------------------------------------------------------------------------
# Store pages
# ---------------------------------------------------------------------------
def _simulated_db_wait(lo=0.004, hi=0.03):
    time.sleep(random.uniform(lo, hi))


@app.get("/")
def home():
    _simulated_db_wait()
    by_discount = sorted(PRODUCTS, key=lambda p: -p["discount"])
    rows = [
        {"title": "Best of Electronics", "sub": "Phones, laptops, audio and wearables", "link": "/category/electronics",
         "items": [p for p in PRODUCTS if p["category"] in ("electronics", "mobiles")][:10]},
        {"title": "Fashion top picks", "sub": "Style, beauty and sports gear", "link": "/category/fashion",
         "items": [p for p in PRODUCTS if p["category"] in ("fashion", "beauty", "sports")]},
        {"title": "Home & Kitchen essentials", "sub": "Furniture, cookware and appliances", "link": "/category/home",
         "items": [p for p in PRODUCTS if p["category"] in ("home", "appliances")]},
    ]
    return render_template("home.html", deals=by_discount[:10], rows=rows)


def _int_arg(name):
    try:
        return int(request.args.get(name, ""))
    except ValueError:
        return None


def _listing(category=None):
    q = request.args.get("q", "").strip()[:80]
    sort = request.args.get("sort", "relevance")
    if sort not in SORTS:
        sort = "relevance"
    min_rating = _int_arg("rating")
    min_discount = _int_arg("discount")
    max_price = _int_arg("max_price")
    cat_slug = category["slug"] if category else request.args.get("category", "")
    if cat_slug and cat_slug not in CATEGORY_BY_SLUG:
        cat_slug = ""

    _simulated_db_wait(0.01, 0.06)
    items = PRODUCTS
    if cat_slug:
        items = [p for p in items if p["category"] == cat_slug]
    if q:
        terms = q.lower().split()
        items = [p for p in items
                 if all(t in f'{p["name"]} {p["brand"]} {p["category_name"]} {p["keywords"]}'.lower() for t in terms)]
        SEARCHES.labels("hit" if items else "no_results").inc()
    if min_rating:
        items = [p for p in items if p["rating"] >= min_rating]
    if min_discount:
        items = [p for p in items if p["discount"] >= min_discount]
    if max_price:
        items = [p for p in items if p["price"] <= max_price]
    key = SORTS[sort][1]
    if key:
        items = sorted(items, key=key)

    return render_template(
        "listing.html",
        items=items,
        q=q,
        category=CATEGORY_BY_SLUG.get(cat_slug),
        sort=sort,
        sorts=SORTS,
        min_rating=min_rating,
        min_discount=min_discount,
        max_price=max_price,
        price_steps=PRICE_STEPS,
    )


@app.get("/search")
def search():
    return _listing()


@app.get("/category/<slug>")
def category_page(slug):
    if slug not in CATEGORY_BY_SLUG:
        abort(404)
    return _listing(CATEGORY_BY_SLUG[slug])


@app.get("/product/<int:pid>")
def product_page(pid):
    p = PRODUCTS_BY_ID.get(pid)
    if not p:
        abort(404)
    _simulated_db_wait(0.01, 0.05)
    PRODUCT_VIEWS.labels(p["category"]).inc()
    similar = [x for x in PRODUCTS if x["category"] == p["category"] and x["id"] != pid]
    similar += [x for x in PRODUCTS if x["category"] != p["category"]][: max(0, 6 - len(similar))]
    return render_template("product.html", p=p, similar=similar[:6])


@app.get("/cart")
def cart_page():
    catalog = [{k: p[k] for k in ("id", "name", "brand", "price", "mrp", "discount", "icon", "hue", "fast")}
               for p in PRODUCTS]
    return render_template("cart.html", catalog=catalog, fee=DELIVERY_FEE)


@app.get("/monitor")
def monitor_page():
    return render_template("monitor.html")


@app.errorhandler(404)
def not_found(_e):
    if request.path.startswith("/api/"):
        return jsonify(error="not found"), 404
    return render_template("404.html"), 404


# ---------------------------------------------------------------------------
# JSON API
# ---------------------------------------------------------------------------
@app.get("/api")
def api_index():
    return jsonify(
        app="instakart",
        version=APP_VERSION,
        endpoints=[
            "GET / (store home)",
            "GET /search?q=&category=&sort=&rating=&discount=&max_price=",
            "GET /category/<slug>",
            "GET /product/<id>",
            "GET /cart",
            "GET /monitor (live ops)",
            "GET /api/products",
            "GET /api/products/<id>",
            "POST /api/orders",
            "GET /api/slow",
            "GET /api/error",
            "GET /health",
            "GET /metrics",
        ],
    )


@app.get("/health")
def health():
    return jsonify(status="ok")


@app.get("/api/products")
def list_products():
    _simulated_db_wait(0.005, 0.05)
    return jsonify(PRODUCTS)


@app.get("/api/products/<int:pid>")
def get_product(pid):
    _simulated_db_wait(0.005, 0.03)
    p = PRODUCTS_BY_ID.get(pid)
    if not p:
        return jsonify(error="not found"), 404
    return jsonify(p)


@app.post("/api/orders")
def create_order():
    """Place an order.

    Body (optional): {"items": [{"id": 1, "qty": 2}, ...]} as sent by the web UI.
    With no body (e.g. from loadgen.py) a random order of 1-2 products is placed.
    """
    payload = request.get_json(silent=True) or {}
    items = []
    if payload.get("items"):
        for raw in payload["items"]:
            try:
                pid, qty = int(raw.get("id")), int(raw.get("qty", 1))
            except (TypeError, ValueError, AttributeError):
                return jsonify(error="invalid item"), 400
            if pid not in PRODUCTS_BY_ID or not 1 <= qty <= 10:
                return jsonify(error=f"invalid item id={pid} qty={qty}"), 400
            items.append((PRODUCTS_BY_ID[pid], qty))
    else:
        for p in random.sample(PRODUCTS, random.randint(1, 2)):
            items.append((p, random.randint(1, 2)))

    time.sleep(random.uniform(0.05, 0.3))
    # ~5% of orders fail, e.g. a payment provider error.
    if random.random() < 0.05:
        ORDERS.labels("failed").inc()
        return jsonify(error="Payment declined by the bank. Please try again."), 502

    subtotal = sum(p["price"] * q for p, q in items)
    delivery = 0 if subtotal >= DELIVERY_FREE_ABOVE else DELIVERY_FEE
    total = subtotal + delivery
    ORDERS.labels("success").inc()
    REVENUE.inc(total)
    ORDER_VALUE.observe(total)
    return jsonify(
        order_id=f"IK{uuid.uuid4().int % 10**12:012d}",
        items=[{"id": p["id"], "name": p["name"], "qty": q, "price": p["price"]} for p, q in items],
        subtotal=subtotal,
        delivery=delivery,
        total=total,
    ), 201


@app.get("/api/slow")
def slow():
    time.sleep(random.uniform(0.5, 2.5))
    return jsonify(status="done, slowly")


@app.get("/api/error")
def error():
    return jsonify(error="simulated failure"), 500


@app.get("/metrics")
def metrics():
    return Response(generate_latest(), mimetype=CONTENT_TYPE_LATEST)


# ---------------------------------------------------------------------------
# Background simulation of active shoppers (so the gauge moves)
# ---------------------------------------------------------------------------
def _simulate_active_users():
    users = 40
    while True:
        users = max(0, min(400, users + random.randint(-6, 8)))
        ACTIVE_USERS.set(users)
        time.sleep(5)


threading.Thread(target=_simulate_active_users, daemon=True).start()


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.getenv("PORT", "8000")))
