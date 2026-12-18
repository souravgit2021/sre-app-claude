# Demo Shop - Prometheus + Grafana monitoring app

A small Flask API that exposes HTTP and business metrics at `/metrics`, ready to be scraped by
Prometheus (`192.168.1.32:9090`) and charted in Grafana (`192.168.1.32:3000`).

Open `http://192.168.1.32:8000` for the web UI:
- **Shop**: a product catalog with category filters, search and a cart. Checkout places a real order
  (`app_orders_total`, `app_revenue_dollars_total`).
- **Live metrics**: requests/sec, error rate, latency, orders, revenue and active users, read from the
  app's own `/metrics` every 2 seconds.
- **Traffic lab**: buttons that fire request bursts, orders, slow requests, 500s and 404s, so you can
  watch them land in Grafana.
- Links to the Grafana dashboard and Prometheus. Light and dark themes.

```
app/
  app.py                 Flask app + Prometheus instrumentation
  templates/index.html   Web UI page
  static/style.css       Web UI styles
  static/app.js          Web UI logic (cart, live metrics, traffic lab)
  requirements.txt
  Dockerfile
docker-compose.yml       Run the app on port 8000 with Docker
deploy/demo-shop.service systemd unit (run without Docker)
scripts/loadgen.py       Traffic generator (stdlib only)
prometheus/
  scrape-config.yml      Job to add to prometheus.yml
  demo-shop-alerts.yml   Alert rules
grafana/
  demo-shop-dashboard.json  Importable dashboard
```

## Quick start (on 192.168.1.32)

```bash
docker compose up -d --build            # app on :8000
curl http://192.168.1.32:8000/metrics   # check metrics
python3 scripts/loadgen.py              # generate traffic (Ctrl+C to stop)
```

Then add `prometheus/scrape-config.yml` to Prometheus, and import
`grafana/demo-shop-dashboard.json` in Grafana. The full step-by-step procedure is in the SOP.

## Metrics exposed

| Metric | Type | Labels | Meaning |
|---|---|---|---|
| `http_requests_total` | counter | method, endpoint, status | Requests handled |
| `http_request_duration_seconds` | histogram | method, endpoint | Request latency |
| `http_requests_in_progress` | gauge | - | Requests being served now |
| `app_orders_total` | counter | status (success/failed) | Orders placed |
| `app_revenue_dollars_total` | counter | - | Revenue from successful orders |
| `app_order_value_dollars` | histogram | - | Order value distribution |
| `app_active_users` | gauge | - | Simulated active users |
| `app_info` | info | version, env | Build information |
| `process_*`, `python_*` | various | - | CPU, memory, GC (default collectors) |

## Endpoints

`GET /` (web UI), `GET /api` (endpoint list), `GET /health`, `GET /api/products`, `GET /api/products/<id>`, `POST /api/orders`
(optional body `{"items":[{"id":1,"qty":2}]}`; ~5% fail with 502), `GET /api/slow` (0.5-2.5 s), `GET /api/error` (always 500), `GET /metrics`.
