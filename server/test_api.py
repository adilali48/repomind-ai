"""Integration tests. Use an empty disposable PostgreSQL database."""
import os
import unittest
from uuid import uuid4
from psycopg.conninfo import make_conninfo
from unittest.mock import patch
from urllib.parse import parse_qs, urlparse

from fastapi.testclient import TestClient
from server import app as api

ORIGIN = "https://test.example"
HEADERS = {"Origin": ORIGIN, "X-RepoMind": "1"}
CHAT = "/api/chat?repo=example/shop&revision=" + "a"*40
BODY = [{"question":"Where?","answer":"Here [1]","refs":["shop.py:1–2"]}]


@unittest.skipUnless(os.getenv("TEST_DATABASE_URL"), "Requires disposable PostgreSQL")
class HostedTests(unittest.TestCase):
    def setUp(self):
        source = os.environ["TEST_DATABASE_URL"]
        schema = "rmtest_" + uuid4().hex
        with api.psycopg.connect(source) as db:
            db.execute("CREATE SCHEMA " + schema)

        def cleanup():
            with api.psycopg.connect(source) as db:
                db.execute("DROP SCHEMA " + schema + " CASCADE")

        self.addCleanup(cleanup)
        settings = patch.dict(os.environ, DATABASE_URL=make_conninfo(source, options="-c search_path="+schema),
            PUBLIC_URL=ORIGIN, GITHUB_CLIENT_ID="test", GITHUB_CLIENT_SECRET="mock",
            LLM_URL="https://example.test/chat", LLM_MODEL="test", LLM_USER_IDS="11", LLM_API_KEY="mock")
        settings.start()
        self.addCleanup(settings.stop)
        self.client = TestClient(api.app, base_url=ORIGIN, follow_redirects=False)
        self.client.__enter__()
        self.addCleanup(self.client.__exit__, None, None, None)


    def login(self, uid=11):
        link = self.client.get("/auth/github")
        params = parse_qs(urlparse(link.headers["location"]).query)
        self.assertEqual(params["code_challenge_method"], ["S256"])
        with patch("server.app.httpx.Client") as factory:
            remote = factory.return_value.__enter__.return_value
            remote.post.return_value.raise_for_status.return_value.json.return_value = {"access_token":"mock"}
            remote.get.return_value.raise_for_status.return_value.json.return_value = {"id":uid,"login":"example"}
            response = self.client.get("/auth/callback", params={"code":"mock","state":params["state"][0]})
            self.assertEqual(response.status_code,303)
        self.assertEqual(self.client.get("/api/me").json()["id"],uid)

    def test_login_guards(self):
        self.assertEqual(self.client.get("/auth/callback?state=wrong&code=x").status_code,400)
        self.assertEqual(self.client.get(CHAT).status_code,401)
        self.login()
        self.assertEqual(self.client.post(CHAT,json=BODY).status_code,403)
        self.assertEqual(self.client.post("/api/logout",headers=HEADERS,json={}).status_code,200)
        self.assertEqual(self.client.get(CHAT).status_code,401)

    def test_history_isolation_and_delete(self):
        self.login()
        self.assertEqual(self.client.post(CHAT,headers=HEADERS,json=BODY).status_code,200)
        self.assertEqual(self.client.get(CHAT).json(),BODY)
        self.assertEqual(self.client.get(CHAT.replace("shop","other")).json(),[])
        self.assertEqual(self.client.get(CHAT[:-1]+"b").json(),[])
        self.login(22)
        self.assertEqual(self.client.get(CHAT).json(),[])
        self.client.delete(CHAT,headers=HEADERS)
        self.login()
        self.assertEqual(self.client.get(CHAT).json(),BODY)
        self.client.delete(CHAT,headers=HEADERS)
        self.assertEqual(self.client.get(CHAT).json(),[])

    def test_limits(self):
        self.login()
        self.assertEqual(self.client.post(CHAT,headers=HEADERS,json=BODY*26).status_code,422)
        self.assertEqual(self.client.post(CHAT,headers=HEADERS,json=["x"*160000]).status_code,413)
        with api.connect() as db:
            db.execute("UPDATE rm_sessions SET expires=now()")
        self.assertEqual(self.client.get(CHAT).status_code,401)

    def test_hosted_answer(self):
        def ask():
            return self.client.post("/api/answer",headers=HEADERS,
                json={"question":"Which file?","context":"","sources":["shop.py"]})
        self.login(22)
        self.assertEqual(ask().status_code,403)
        self.login()
        with patch("server.app.httpx.post") as remote:
            for text,status in [("Missing",502),("No [2]",502),("Here [1]",200)]:
                remote.return_value.raise_for_status.return_value.json.return_value = {
                    "choices":[{"message":{"content":text}}]}
                self.assertEqual(ask().status_code,status)
            with api.connect() as db:
                db.execute("UPDATE rm_usage SET used=20")
            self.assertEqual(ask().status_code,429)
            self.assertEqual(remote.call_count,3)
