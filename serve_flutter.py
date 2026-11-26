"""
Flutter Web Dev Server
Serves Flutter web builds with the correct headers needed for:
- Cross-Origin Isolation (Skwasm / multithreading)
- Proper MIME types for .wasm, .js, .mjs
- SPA routing (all unknown paths → index.html)
"""
import sys
import os
from http.server import HTTPServer, SimpleHTTPRequestHandler


class FlutterHandler(SimpleHTTPRequestHandler):
    def end_headers(self):
        # Required for Flutter Skwasm multithreading
        self.send_header("Cross-Origin-Opener-Policy", "same-origin")
        self.send_header("Cross-Origin-Embedder-Policy", "require-corp")
        # Cache control
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def guess_type(self, path):
        # Proper MIME types
        if path.endswith(".wasm"):
            return "application/wasm"
        if path.endswith(".mjs"):
            return "text/javascript"
        return super().guess_type(path)

    def do_GET(self):
        # SPA routing: serve index.html for any path that isn't a real file
        full_path = os.path.join(self.directory, self.path.lstrip("/").split("?")[0])
        if not os.path.exists(full_path) or os.path.isdir(full_path):
            self.path = "/index.html"
        return super().do_GET()

    def log_message(self, format, *args):
        pass  # Suppress noisy access logs


def serve(port, directory):
    os.chdir(directory)
    handler = FlutterHandler
    handler.directory = directory
    server = HTTPServer(("127.0.0.1", port), handler)
    print(f"Serving {directory} on http://localhost:{port}")
    server.serve_forever()


if __name__ == "__main__":
    port = int(sys.argv[1])
    directory = sys.argv[2]
    serve(port, directory)
