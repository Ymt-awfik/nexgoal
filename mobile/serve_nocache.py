"""
No-cache static server for the built Flutter web app.

Plain `python -m http.server` sends no Cache-Control headers, so browsers
heuristically cache the large main.dart.js bundle and keep serving a stale
build even after a rebuild + refresh. This server forces every response to be
revalidated, so a normal page refresh always picks up the latest build.

Usage (from the mobile/build/web directory):
    python ../../mobile/serve_nocache.py 5555
or simply run it with the web root as CWD:
    python serve_nocache.py 5555
"""
import sys
import http.server
import socketserver

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 5555


class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        # Never let the browser reuse a cached asset without revalidating.
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
        self.send_header("Pragma", "no-cache")
        self.send_header("Expires", "0")
        super().end_headers()


class SingleTCPServer(socketserver.TCPServer):
    # NOTE: do NOT set allow_reuse_address on Windows — there it lets a second
    # server bind the SAME port, so two servers end up fighting over requests
    # (blank / flaky page loads). Leaving it off makes a duplicate bind fail
    # loudly instead, which is what we want.
    allow_reuse_address = False


if __name__ == "__main__":
    try:
        httpd = SingleTCPServer(("0.0.0.0", PORT), NoCacheHandler)
    except OSError:
        print(f"ERROR: port {PORT} is already in use. Run STOP.bat first, "
              f"then start again.")
        raise SystemExit(1)
    with httpd:
        print(f"NexGoal mobile (no-cache) serving on http://localhost:{PORT}")
        httpd.serve_forever()
