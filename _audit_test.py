"""End-to-end functional audit against the running backend (localhost:5000).
Registers a fake user, logs in, and exercises public + authenticated endpoints.
Prints a PASS/FAIL table. No external deps (urllib only)."""
import json, urllib.request, urllib.error, time

BASE = "http://localhost:5000/api"
results = []

def call(method, path, body=None, token=None, expect=200):
    url = BASE + path
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, method=method)
    req.add_header("Content-Type", "application/json")
    if token:
        req.add_header("Authorization", "Bearer " + token)
    t0 = time.time()
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            code = r.status
            payload = r.read().decode()
    except urllib.error.HTTPError as e:
        code = e.code
        payload = e.read().decode()
    except Exception as e:
        results.append((f"{method} {path}", "ERR", 0, str(e)[:60]))
        return None, 0
    ms = int((time.time() - t0) * 1000)
    ok = "PASS" if code == expect else f"FAIL(exp {expect})"
    # short note
    note = ""
    try:
        j = json.loads(payload)
        d = j.get("data", j)
        if isinstance(d, dict):
            if "articles" in d: note = f"{len(d['articles'])} articles"
            elif "predictions" in d: note = f"{len(d['predictions'])} preds"
            elif "leagues" in d: note = f"{len(d['leagues'])} leagues"
            elif "headline" in d: note = f"acc={d['headline'].get('high_confidence_accuracy')}"
            elif "token" in d: note = "token received"
            elif "user" in d: note = f"user={d['user'].get('email','?')}"
            elif "subscription_tier" in d: note = f"tier={d['subscription_tier']}"
        elif isinstance(d, list): note = f"{len(d)} items"
    except Exception:
        note = payload[:50]
    results.append((f"{method} {path}", ok, ms, note))
    try:
        return json.loads(payload), code
    except Exception:
        return None, code

ts = int(time.time())
email = f"audit_{ts}@example.com"
pw = "Audit@12345"

print("="*78)
print("  NexGoal — Live Functional Audit (fake user)")
print("="*78)

# Public endpoints
call("GET", "/leagues?supported=true")
call("GET", "/news")
call("GET", "/ai/picks")
call("GET", "/matches/live")
call("GET", "/standings/39")
call("GET", "/ai/predict/league/39/upcoming")
call("GET", "/predictions/recent-form")

# Auth journey
reg, _ = call("POST", "/auth/register",
              {"email": email, "password": pw, "full_name": "Audit Tester"}, expect=201)
token = None
if reg:
    d = reg.get("data", reg)
    token = d.get("token")

login, _ = call("POST", "/auth/login", {"email": email, "password": pw})
if not token and login:
    token = login.get("data", login).get("token")

# Authenticated endpoints
call("GET", "/auth/profile", token=token)
call("PUT", "/auth/subscription", {"tier": "free"}, token=token)  # downgrade allowed here
call("GET", "/auth/profile", token=token)
call("GET", "/favorites", token=token)
call("GET", "/predictions/recent-form", token=token)
call("GET", "/notifications", token=token)

# Negative tests (security + payment/feature gates working as designed)
call("GET", "/auth/profile", expect=401)                       # no token -> 401
call("POST", "/auth/login", {"email": email, "password": "wrong"}, expect=401)
call("GET", "/ai/predict/league/9999/upcoming", expect=403)    # unsupported league guard
call("GET", "/ai/models/performance", expect=401)              # protected route rejects no-token
call("PUT", "/auth/subscription", {"tier": "club"}, token=token, expect=402)  # paid tier -> checkout required

print(f"\n{'Endpoint':<46}{'Result':<14}{'ms':>6}  note")
print("-"*78)
for name, ok, ms, note in results:
    print(f"{name:<46}{ok:<14}{ms:>6}  {note}")
n_pass = sum(1 for _,o,_,_ in results if o == "PASS")
print("-"*78)
print(f"  {n_pass}/{len(results)} passed")
