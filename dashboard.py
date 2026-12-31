"""Build an offline RepoMind dashboard or serve the local assistant."""

import argparse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path

from ask import Assistant
from repomind import is_test

HERE = Path(__file__).resolve().parent


def render(bot, name, selected=None, live=False, include_context=False, demo=False):
    if not bot.graph:
        raise ValueError("No indexed Python modules in this directory")
    if selected is not None and selected not in bot.graph:
        raise ValueError("Choose an indexed path relative to the import root")
    counts = dict.fromkeys(bot.graph, 0)
    for deps in bot.graph.values():
        for p in deps:
            counts[p] += 1
    symbols = [dict(name=b.name, file=b.path, line=b.start, end=b.end,
                    calls=b.calls[:20]) for b in bot.items]
    if include_context:
        for symbol, block in zip(symbols, bot.items):
            symbol["context"] = block.body[:3000]
            symbol["contextTruncated"] = len(block.body) > 3000
    payload = dict(name=name, selected=selected or max(counts, key=counts.get),
                   imports={k: sorted(v) for k, v in bot.graph.items()},
                   tests=sorted(p for p in bot.graph if is_test(p)),
                   warnings=bot.warnings, symbols=symbols, live=live,
                   fileResults=json.loads((HERE / "ml/file_results.json").read_text()),
                   benchmark=json.loads((HERE / "ml/results.json").read_text()))
    if demo:
        payload["replay"] = json.loads((HERE / "web/history.json").read_text(encoding="utf8"))
    template = (HERE / "dashboard.html").read_text(encoding="utf8")
    for bundle in ("python", "parsers", "languages", "github", "search", "analysis", "tasks", "testgen", "docs", "quality", "risk", "chat", "cloud", "studio"):
        script = (HERE / "web" / (bundle + ".js")).read_text(encoding="utf8")
        template = template.replace("/* BUNDLE_" + bundle + " */", script)
    return template.replace("DASHBOARD_PAYLOAD", json.dumps(payload).replace("<", r"\u003c"))


def handler(bot, page, model):
    class Dashboard(BaseHTTPRequestHandler):
        def reply(self, body, mime):
            data = body.encode("utf8")
            self.send_response(200)
            self.send_header("Content-Type", mime + "; charset=utf-8")
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Frame-Options", "DENY")
            self.end_headers()
            self.wfile.write(data)

        def allowed(self):
            return self.headers.get("Host") == f"127.0.0.1:{self.server.server_port}"

        def do_GET(self):
            if self.path != "/" or not self.allowed():
                return self.send_error(404)
            self.reply(page, "text/html")

        def do_POST(self):
            if self.path != "/ask" or not self.allowed() or self.headers.get("X-RepoMind") != "1":
                return self.send_error(403)
            try:
                length = int(self.headers["Content-Length"])
                if not 0 < length <= 8192:
                    raise ValueError
                question = json.loads(self.rfile.read(length))["question"]
                if not isinstance(question, str) or not question.strip() or len(question) > 500:
                    raise ValueError
            except (KeyError, TypeError, ValueError):
                return self.send_error(400)
            self.reply(json.dumps(bot.ask(question, model)), "application/json")

    return Dashboard


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("--focus", help="Initial module relative to the import root")
    parser.add_argument("--out", type=Path, help="Write a new offline HTML file instead of serving")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--model", help="Use the optional local chat server in live mode")
    parser.add_argument("--include-context", action="store_true",
                        help="Include source excerpts in the report. Use only for publishable code.")
    args = parser.parse_args()
    try:
        root = args.root.resolve()
        bot = Assistant(root)
        page = render(bot, root.name, args.focus, not args.out, args.include_context,
                      demo=root == HERE and args.include_context)
        if args.out:
            if args.out.suffix.lower() != ".html" or args.model:
                parser.error("Use a new .html file without --model")
            with args.out.open("x", encoding="utf8") as output:
                output.write(page)
            return
        with ThreadingHTTPServer(("127.0.0.1", args.port), handler(bot, page, args.model)) as server:
            print(f"Open http://127.0.0.1:{server.server_port}/", flush=True)
            server.serve_forever()
    except (ValueError, OSError, OverflowError) as exc:
        parser.error(str(exc))
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
