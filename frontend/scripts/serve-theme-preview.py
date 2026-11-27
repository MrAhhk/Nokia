"""Quiet localhost-only static host for the theme browser verification script."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
class Handler(SimpleHTTPRequestHandler):
    def log_message(self, format, *args):
        pass
ThreadingHTTPServer(('127.0.0.1', 4210), partial(Handler, directory='build')).serve_forever()
