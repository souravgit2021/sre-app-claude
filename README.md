<p align="center"><img src="app/static/logo.svg" alt="InstaKart, Shop in a flash" width="280"></p>

# InstaKart - a demo store monitored with Prometheus + Grafana

InstaKart is a demo online store. A Flask app serves both the store and its metrics at `/metrics`.
Prometheus (`192.168.1.32:9090`) scrapes the metrics and Grafana (`192.168.1.32:3000`) charts them.
Orders, payments and deliveries are simulated.

Open `http://192.168.1.32:8000`:
- **Home**: a brand-blue hero band with category tiles, a 4-slide offer carousel, deal spotlights,
  "Deals of the Day" with a live countdown, promo cards and product rows.
- **Search and categories** (`/search?q=`, `/category/<slug>`): filters for price, rating and
  discount, plus sort options. Every search is counted in `app_searches_total`.
- **Product pages** (`/product/<id>`): offers, a delivery-date check by pincode, highlights, and
  Add to cart / Buy now. Every view is counted in `app_product_views_total`.
- **Cart** (`/cart`): change quantities, watch the free-delivery progress bar and see the price
  breakdown. *Place order* calls `POST /api/orders`, which updates `app_orders_total` and
  `app_revenue_rupees_total`.
- **Live Ops** (`/monitor`): live requests/sec chart and KPIs, read from `/metrics` every 2 seconds.
  It also has a traffic lab with buttons for page bursts, orders, slow requests, 500s and 404s.

```
app/
  app.py                    Flask app, catalog, Prometheus instrumentation
  templates/                Jinja pages: home, listing, product, cart, monitor, 404 (+ base, macros)
  static/style.css          Styles (no build step, no CDN)
  static/fonts/             Plus Jakarta Sans, bundled (SIL Open Font License, see OFL.txt)
  static/app.js             Store logic: cart, fly-to-cart, search suggestions, carousel, countdown, pincode check
  static/monitor.js         Live Ops: metrics polling, sparkline, traffic lab
  static/icons.svg          Product illustrations and UI icons (SVG sprite)
  static/logo.svg           Logo (logo-mark.svg = square icon / favicon)
  requirements.txt
  Dockerfile
docker-compose.yml          Run the app on port 8000 with Docker
deploy/instakart.service    systemd unit (run without Docker)
scripts/loadgen.py          Traffic generator (stdlib only)
prometheus/
  scrape-config.yml         Job "instakart" to add to prometheus.yml
  instakart-alerts.yml      Alert rules
grafana/
  instakart-dashboard.json  Importable dashboard (uid instakart-app)
```

## Quick start (on 192.168.1.32)

```bash
docker compose up -d --build            # store on :8000
curl http://192.168.1.32:8000/metrics   # check metrics
python3 scripts/loadgen.py              # generate traffic (Ctrl+C to stop)
```

Then add `prometheus/scrape-config.yml` to Prometheus and import `grafana/instakart-dashboard.json`
in Grafana. The SOP has the full procedure, including how to upgrade from the old Demo Shop.

## Metrics exposed

| Metric | Type | Labels | Meaning |
|---|---|---|---|
| `http_requests_total` | counter | method, endpoint, status | Requests handled |
| `http_request_duration_seconds` | histogram | method, endpoint | Request latency |
| `http_requests_in_progress` | gauge | - | Requests being served now |
| `app_orders_total` | counter | status (success/failed) | Orders placed |
| `app_revenue_rupees_total` | counter | - | Revenue from successful orders (INR) |
| `app_order_value_rupees` | histogram | - | Order value distribution (INR) |
| `app_product_views_total` | counter | category | Product pages viewed |
| `app_searches_total` | counter | result (hit/no_results) | Store searches |
| `app_active_users` | gauge | - | Simulated active shoppers |
| `app_info` | info | version, env | Build information |
| `process_*`, `python_*` | various | - | CPU, memory, GC (default collectors) |

## Endpoints

Pages: `GET /`, `/search`, `/category/<slug>`, `/product/<id>`, `/cart`, `/monitor`.

API: `GET /api` (endpoint list), `GET /health`, `GET /api/products`, `GET /api/products/<id>`,
`POST /api/orders` (optional body `{"items":[{"id":1,"qty":2}]}`; about 5% fail with 502),
`GET /api/slow` (0.5-2.5 s), `GET /api/error` (always 500), `GET /metrics`.
