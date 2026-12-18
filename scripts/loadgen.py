"""
Traffic generator for the InstaKart store (Python standard library only).

Usage:
    python3 loadgen.py                         # hits http://192.168.1.32:8000
    python3 loadgen.py http://localhost:8000 5 # custom URL, 5 requests/second
Stop with Ctrl+C.
"""
import random
import sys
import time
import urllib.error
import urllib.request

BASE = sys.argv[1].rstrip("/") if len(sys.argv) > 1 else "http://192.168.1.32:8000"
RPS = float(sys.argv[2]) if len(sys.argv) > 2 else 5.0

SEARCHES = ["phone", "shoes", "headphones", "laptop", "kettle", "nova", "watch", "serum",
            "hoverboard", "drone"]  # the last two find nothing -> app_searches_total{result="no_results"}
CATEGORIES = ["mobiles", "electronics", "fashion", "home", "appliances", "beauty", "sports"]

# (weight, method, path)
ROUTES = [
    (12, "GET", "/"),
    (12, "GET", "/search?q={term}"),
    (10, "GET", "/category/{cat}"),
    (25, "GET", "/product/{id}"),
    (4, "GET", "/cart"),
    (8, "GET", "/api/products"),
    (14, "POST", "/api/orders"),
    (4, "GET", "/api/slow"),
    (3, "GET", "/api/error"),
    (5, "GET", "/health"),
    (2, "GET", "/does-not-exist"),
]
WEIGHTS = [r[0] for r in ROUTES]


def hit():
    _, method, path = random.choices(ROUTES, weights=WEIGHTS)[0]
    path = (path.replace("{id}", str(random.randint(1, 26)))  # 25 and 26 -> 404
                .replace("{term}", random.choice(SEARCHES))
                .replace("{cat}", random.choice(CATEGORIES)))
    req = urllib.request.Request(BASE + path, method=method, data=b"" if method == "POST" else None)
    try:
        with urllib.request.urlopen(req, timeout=10) as r:
            return r.status, method, path
    except urllib.error.HTTPError as e:
        return e.code, method, path
    except Exception as e:  # connection refused, timeout...
        return f"ERR {e}", method, path


def main():
    print(f"Sending ~{RPS} req/s to {BASE}  (Ctrl+C to stop)")
    sent = 0
    try:
        while True:
            status, method, path = hit()
            sent += 1
            if sent % 50 == 0 or not str(status).startswith(("2", "4", "5")):
                print(f"[{sent}] {method} {path} -> {status}")
            time.sleep(random.expovariate(RPS))
    except KeyboardInterrupt:
        print(f"\nStopped after {sent} requests.")


if __name__ == "__main__":
    main()
