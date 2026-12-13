"""Start the private PointPilot web app on Windows with py app.py."""
import argparse
import errno
import gzip
import json
import mimetypes
import socket
import threading
import webbrowser
from http.client import HTTPConnection, HTTPException
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit

from feeds import Feeds, ROOT, SOURCES
from locations import COUNTRY_ALIASES, COUNTRY_CONTINENTS
from search import Search

WEB = ROOT / "web"


class PointPilotServer(ThreadingHTTPServer):
    # Windows SO_REUSEADDR can let a second server take over the same port.
    allow_reuse_address = not hasattr(socket, "SO_EXCLUSIVEADDRUSE")

    def server_bind(self):
        if not self.allow_reuse_address:
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()


class Handler(BaseHTTPRequestHandler):
    def reply(self, content, mime, status=200):
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Content-Security-Policy", "default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'")
        self.send_header("Cache-Control", "no-store" if mime in ("application/json", "text/html") else "no-cache")
        if len(content) > 1024 and "gzip" in self.headers.get("Accept-Encoding", "") and not mime.startswith("image/"):
            content = gzip.compress(content, compresslevel=3)
            self.send_header("Content-Encoding", "gzip")
        self.send_header("Content-Length", str(len(content)))
        self.end_headers()
        self.wfile.write(content)

    def local(self):
        port = self.server.server_port
        return self.headers.get("Host") in {f"127.0.0.1:{port}", f"localhost:{port}"}

    def do_POST(self):
        if not self.local() or self.path != "/api/compare" or self.headers.get("X-PointPilot") != "compare":
            return self.send_error(403)
        try:
            size = int(self.headers.get("Content-Length", 0))
            if not 0 < size <= 2048:
                raise ValueError()
            request = json.loads(self.rfile.read(size))
            result = self.server.search.run(request)
        except (ValueError, KeyError, TypeError, AttributeError):
            return self.send_error(400)
        self.reply(json.dumps(result).encode(), "application/json")

    def do_GET(self):
        if not self.local():
            return self.send_error(403)
        path = urlsplit(self.path).path
        if path == "/api/data":
            state = self.server.feeds.snapshot(self.headers.get("X-Refresh") == "yes")
            state["feeds"] = {name: feed for name, feed in state["feeds"].items()
                              if name in ("calendar", "rates", "bonuses", "rooms") or name in SOURCES}
            state.pop("imports", None)
            state.pop("cash", None)
            state["countryAliases"] = COUNTRY_ALIASES
            state["countryContinents"] = COUNTRY_CONTINENTS
            return self.reply(json.dumps(state, separators=(",", ":")).encode(), "application/json")
        target = (WEB / (path[1:] or "index.html")).resolve()
        if not target.is_relative_to(WEB) or not target.is_file():
            return self.send_error(404)
        mime = {".js": "text/javascript", ".svg": "image/svg+xml"}.get(target.suffix) or mimetypes.guess_type(target.name)[0]
        self.reply(target.read_bytes(), mime or "application/octet-stream")


def pointpilot_running(port):
    """Identify the local app without opening an unrelated service on this port."""
    connection = HTTPConnection("127.0.0.1", port, timeout=1)
    try:
        connection.request("GET", "/mark.svg")
        response = connection.getresponse()
        icon = (WEB / "mark.svg").read_bytes()
        return response.status == 200 and response.read(len(icon) + 1) == icon
    except (OSError, HTTPException):
        return False
    finally:
        connection.close()


def main():
    args = argparse.ArgumentParser(description="PointPilot local reward explorer")
    args.add_argument("--port", type=int, default=8765)
    args.add_argument("--no-browser", action="store_true")
    args.add_argument("--offline", action="store_true", help="Use local reference data and unexpired browser results")
    args.add_argument("--reuse", action="store_true", help="Open the existing local PointPilot instance if it is running")
    options = args.parse_args()
    def open_existing():
        if not (options.reuse and not options.offline and pointpilot_running(options.port)):
            return False
        url = f"http://127.0.0.1:{options.port}/"
        print(f"PointPilot is already running at {url}", flush=True)
        if not options.no_browser:
            webbrowser.open(url)
        return True

    if open_existing():
        return
    try:
        server = PointPilotServer(("127.0.0.1", options.port), Handler)
    except OSError as exc:
        if exc.errno != errno.EADDRINUSE and getattr(exc, "winerror", None) not in (10013, 10048):
            raise
        if open_existing():
            return
        args.exit(1, f"Port {options.port} is in use. Choose a different port with --port.\n")
    with server:
        server.feeds = Feeds(options.offline)
        server.search = Search(server.feeds)
        server.feeds.snapshot()
        url = f"http://127.0.0.1:{server.server_port}/"
        print(f"PointPilot is running at {url}  (Ctrl+C to stop)", flush=True)
        if not options.no_browser:
            threading.Timer(.4, webbrowser.open, args=(url,)).start()
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
        finally:
            server.search.pool.shutdown(cancel_futures=True)
            server.feeds.pool.shutdown(cancel_futures=True)


if __name__ == "__main__":
    main()
