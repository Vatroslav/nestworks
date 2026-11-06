"""Serves the game locally without browser caching, so a reload never mixes old and new scripts."""

import sys
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


class NoCacheHandler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


port = int(sys.argv[1]) if len(sys.argv) > 1 else 8797
handler = partial(NoCacheHandler, directory=str(Path(__file__).parent))
ThreadingHTTPServer(("127.0.0.1", port), handler).serve_forever()
