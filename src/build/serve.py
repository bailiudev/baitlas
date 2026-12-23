"""Serve the built site locally with room for parallel browser requests."""
from argparse import ArgumentParser
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer


class AtlasServer(ThreadingHTTPServer):
    # Some Python versions default to five pending connections. Chromium can
    # open six at once for the initial styles, data, scripts and images.
    request_queue_size = 64


if __name__ == "__main__":
    parser = ArgumentParser()
    parser.add_argument("port", type=int, nargs="?", default=8000)
    parser.add_argument("--bind", default="")
    args = parser.parse_args()
    handler = partial(SimpleHTTPRequestHandler, directory="dist")
    with AtlasServer((args.bind, args.port), handler) as server:
        print(f"Serving dist at http://{args.bind or '127.0.0.1'}:{args.port}/", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
