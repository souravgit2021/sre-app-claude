"""
Demo Shop API - a small web app instrumented for Prometheus.

Exposes business + HTTP metrics at /metrics so Prometheus (192.168.1.32:9090)
can scrape them and Grafana (192.168.1.32:3000) can chart them.
"""
import os
import random
import threading
import time
import uuid

from flask import Flask, Response, g, jsonify, render_template, request
from prometheus_client import (
    CONTENT_TYPE_LATEST,
    Counter,
    Gauge,
    Histogram,
    Info,
    generate_latest,
)

APP_VERSION = os.getenv("APP_VERSION", "1.1.0")
APP_ENV = os.getenv("APP_ENV", "dev")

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
    "app_revenue_dollars_total",
    "Revenue from successful orders, in dollars",
)
ORDER_VALUE = Histogram(
    "app_order_value_dollars",
    "Value of successful orders, in dollars",
    buckets=(5, 10, 25, 50, 100, 250, 500),
)
ACTIVE_USERS = Gauge(
    "app_active_users",
    "Simulated number of users currently active",
)
APP_INFO = Info("app", "Application build information")
APP_INFO.info({"version": APP_VERSION, "env": APP_ENV})

GRAFANA_URL = os.getenv("GRAFANA_URL", "http://192.168.1.32:3000").rstrip("/")
PROMETHEUS_URL = os.getenv("PROMETHEUS_URL", "http://192.168.1.32:9090").rstrip("/")

# "hue" tints the product card artwork in the web UI; "icon" picks its drawing.
PRODUCTS = [
    {"id": 1, "name": "Mechanical Keyboard", "price": 89.0, "category": "Peripherals",
     "tagline": "Hot-swap switches in an aluminium frame", "rating": 4.8, "reviews": 1204,
     "icon": "keyboard", "hue": 215},
    {"id": 2, "name": "Wireless Mouse", "price": 39.0, "category": "Peripherals",
     "tagline": "Silent clicks and a 70-day battery", "rating": 4.6, "reviews": 892,
     "icon": "mouse", "hue": 262},
    {"id": 3, "name": "27\" 4K Monitor", "price": 329.0, "category": "Displays",
     "tagline": "IPS panel, 99% sRGB, USB-C with 65 W charging", "rating": 4.7, "reviews": 431,
     "icon": "monitor", "hue": 190},
    {"id": 4, "name": "Studio Headset", "price": 129.0, "category": "Audio",
     "tagline": "Active noise cancelling, 40-hour battery", "rating": 4.5, "reviews": 667,
     "icon": "headset", "hue": 330},
    {"id": 5, "name": "HD Webcam", "price": 69.0, "category": "Video",
     "tagline": "1080p at 60 fps with auto light correction", "rating": 4.3, "reviews": 318,
     "icon": "webcam", "hue": 28},
    {"id": 6, "name": "Desk Speakers", "price": 149.0, "category": "Audio",
     "tagline": "2.0 stereo with Bluetooth 5.3", "rating": 4.4, "reviews": 254,
     "icon": "speaker", "hue": 150},
]
PRODUCTS_BY_ID = {p["id"]: p for p in PRODUCTS}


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
    # Use the route template (e.g. /api/products/<int:pid>) to keep label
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
# Routes
# ---------------------------------------------------------------------------
@app.get("/")
def index():
    return render_template(
        "index.html",
        version=APP_VERSION,
        env=APP_ENV,
        grafana_url=GRAFANA_URL,
        prometheus_url=PROMETHEUS_URL,
    )


@app.get("/api")
def api_index():
    return jsonify(
        app="demo-shop",
        version=APP_VERSION,
        endpoints=[
            "GET / (web UI)",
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
    time.sleep(random.uniform(0.005, 0.05))
    return jsonify(PRODUCTS)


@app.get("/api/products/<int:pid>")
def get_product(pid):
    time.sleep(random.uniform(0.005, 0.03))
    for p in PRODUCTS:
        if p["id"] == pid:
            return jsonify(p)
    return jsonify(error="not found"), 404


@app.post("/api/orders")
def create_order():
    """Place an order.

    Body (optional): {"items": [{"id": 1, "qty": 2}, ...]} as sent by the web UI.
    With no body (e.g. from loadgen.py) a random single-item order is placed.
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
        items.append((random.choice(PRODUCTS), random.randint(1, 3)))

    time.sleep(random.uniform(0.05, 0.3))
    # ~5% of orders fail, e.g. a payment provider error.
    if random.random() < 0.05:
        ORDERS.labels("failed").inc()
        return jsonify(error="Payment declined by the provider. Please try again."), 502

    total = round(sum(p["price"] * q for p, q in items), 2)
    ORDERS.labels("success").inc()
    REVENUE.inc(total)
    ORDER_VALUE.observe(total)
    return jsonify(
        order_id=f"DS-{uuid.uuid4().hex[:8].upper()}",
        items=[{"id": p["id"], "name": p["name"], "qty": q, "price": p["price"]} for p, q in items],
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
# Background simulation of active users (so the gauge moves)
# ---------------------------------------------------------------------------
def _simulate_active_users():
    users = 20
    while True:
        users = max(0, users + random.randint(-3, 4))
        users = min(users, 200)
        ACTIVE_USERS.set(users)
        time.sleep(5)


threading.Thread(target=_simulate_active_users, daemon=True).start()


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.getenv("PORT", "8000")))
