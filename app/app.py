"""
Demo Shop API - a small web app instrumented for Prometheus.

Exposes business + HTTP metrics at /metrics so Prometheus (192.168.1.32:9090)
can scrape them and Grafana (192.168.1.32:3000) can chart them.
"""
import os
import random
import threading
import time

from flask import Flask, Response, g, jsonify, request
from prometheus_client import (
    CONTENT_TYPE_LATEST,
    Counter,
    Gauge,
    Histogram,
    Info,
    generate_latest,
)

APP_VERSION = os.getenv("APP_VERSION", "1.0.0")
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

PRODUCTS = [
    {"id": 1, "name": "Keyboard", "price": 49.0},
    {"id": 2, "name": "Mouse", "price": 19.0},
    {"id": 3, "name": "Monitor", "price": 189.0},
    {"id": 4, "name": "Headset", "price": 79.0},
]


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
    return jsonify(
        app="demo-shop",
        version=APP_VERSION,
        endpoints=[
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
    time.sleep(random.uniform(0.05, 0.3))
    # ~5% of orders fail, e.g. a payment provider error.
    if random.random() < 0.05:
        ORDERS.labels("failed").inc()
        return jsonify(error="payment declined"), 502
    product = random.choice(PRODUCTS)
    qty = random.randint(1, 3)
    total = product["price"] * qty
    ORDERS.labels("success").inc()
    REVENUE.inc(total)
    ORDER_VALUE.observe(total)
    return jsonify(product=product["name"], qty=qty, total=total), 201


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
