"""Cross-site request protection.

Session cookies are SameSite=Lax, which blocks other websites, but browsers treat every port on
localhost as the same "site". So a page served by some other local dev server could still send a
request with your JudgeTrust cookie. This check closes that gap: a browser request that changes data
(or opens the live-events socket) must come from JudgeTrust's own origin or an allowed one.
Requests without an Origin header (curl, scripts, the CLI) aren't browsers and are let through.
"""

import json
from collections.abc import Iterable
from urllib.parse import urlsplit

from starlette.types import ASGIApp, Receive, Scope, Send

UNSAFE = {"POST", "PUT", "PATCH", "DELETE"}
# Added to every HTTP response: no MIME sniffing, no framing, no referrer leaks.
SECURITY_HEADERS = [
    (b"x-content-type-options", b"nosniff"),
    (b"x-frame-options", b"DENY"),
    (b"referrer-policy", b"no-referrer"),
]

REPORT_HEADERS = [
    (b"x-content-type-options", b"nosniff"),
    (b"x-frame-options", b"SAMEORIGIN"),
    (b"referrer-policy", b"no-referrer"),
    (
        b"content-security-policy",
        b"default-src 'none'; style-src 'unsafe-inline'; img-src data:; "
        b"frame-ancestors 'self'; base-uri 'none'",
    ),
]


def origin_allowed(origin: str | None, host: str | None, allowed: Iterable[str]) -> bool:
    if not origin:
        return True
    if origin == "null":
        return False
    if origin in set(allowed):
        return True
    return bool(host) and urlsplit(origin).netloc.lower() == host.lower()


class OriginCheck:
    def __init__(self, app: ASGIApp, allowed: list[str]):
        self.app = app
        self.allowed = allowed

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] in ("http", "websocket"):
            unsafe = scope["type"] == "websocket" or scope.get("method") in UNSAFE
            if unsafe:
                headers = {k.decode("latin-1"): v.decode("latin-1") for k, v in scope.get("headers", [])}
                if not origin_allowed(headers.get("origin"), headers.get("host"), self.allowed):
                    if scope["type"] == "websocket":
                        await send({"type": "websocket.close", "code": 4403})
                        return
                    body = json.dumps(
                        {
                            "error": {
                                "code": "bad_origin",
                                "message": "Request blocked: it came from another website.",
                                "details": None,
                            }
                        }
                    ).encode()
                    await send(
                        {
                            "type": "http.response.start",
                            "status": 403,
                            "headers": [(b"content-type", b"application/json")],
                        }
                    )
                    await send({"type": "http.response.body", "body": body})
                    return
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        # Reports may be framed by JudgeTrust itself (that's how "PDF" prints them), never by other sites,
        # and a strict policy guarantees nothing in a report can run, even if escaping ever failed.
        is_report = scope.get("path", "").endswith("/report.html")
        extra = REPORT_HEADERS if is_report else SECURITY_HEADERS

        async def send_with_headers(message):
            if message["type"] == "http.response.start":
                message = {**message, "headers": [*message.get("headers", []), *extra]}
            await send(message)

        await self.app(scope, receive, send_with_headers)
