"""Local server: `uv run python -m app.dev`, then `npm run dev` in web/. Data lives in memory only."""

from base64 import b64decode
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qsl

from app import auth, config
from app.main import handler

OWNER = "owner@example.com"
PORT = 8000


class LocalServer(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def _run(self) -> None:
        """Turn the HTTP request into the event that CloudFront and Lambda would give the handler."""
        path, _, query = self.path.partition("?")
        sent = self.rfile.read(int(self.headers.get("content-length") or 0))
        headers = {name.lower(): value for name, value in self.headers.items()}
        headers["x-app-host"] = headers.get("host", "")
        headers["x-app-ip"] = self.client_address[0]
        event = {
            "version": "2.0",
            "rawPath": path,
            "headers": headers,
            "queryStringParameters": dict(parse_qsl(query)),
            "cookies": [c for c in headers.pop("cookie", "").split("; ") if c],
            "requestContext": {"http": {"method": self.command}},
            "body": sent.decode(errors="replace"),
            "isBase64Encoded": False,
        }
        answer = handler(event)
        body = answer.get("body", "")
        payload = b64decode(body) if answer.get("isBase64Encoded") else body.encode()
        self.send_response(answer["statusCode"])
        for name, value in answer["headers"].items():
            self.send_header(name, value)
        for cookie in answer["cookies"]:
            self.send_header("set-cookie", cookie)
        if answer["statusCode"] != 204:
            self.send_header("content-length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    do_GET = do_POST = do_PUT = do_DELETE = _run

    def log_message(self, *args: object) -> None:
        """The handler already logs one line per request."""


def main() -> None:
    config.DEV = True
    config.use(owner_email=OWNER, gmail_user="kolla@example.com", gmail_password="")
    auth._create_user(OWNER)
    print(f"Kolla API on http://localhost:{PORT}. Sign in as {OWNER}; the code is printed here.", flush=True)
    ThreadingHTTPServer(("127.0.0.1", PORT), LocalServer).serve_forever()


if __name__ == "__main__":
    main()
