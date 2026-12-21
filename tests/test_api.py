import os
os.environ["DATABASE_URL"] = "sqlite:///test_meditrace.db"

from fastapi.testclient import TestClient
from app import main

main.run_agent = lambda name, text: f"fake answer from {name}"


def test_full_flow():
    with TestClient(main.app) as c:
        email = "a@b.com"
        r = c.post("/register", json={"email": email, "password": "secret123"})
        assert r.status_code in (200, 400)
        r = c.post("/login", json={"email": email, "password": "secret123"})
        assert r.status_code == 200
        h = {"Authorization": f"Bearer {r.json()['token']}"}
        assert len(c.get("/agents", headers=h).json()) == 5
        r = c.post("/agents/symptom_explainer", json={"text": "headache"}, headers=h)
        assert r.json()["answer"] == "fake answer from symptom_explainer"
        assert c.get("/history", headers=h).json()[0]["question"] == "headache"
        assert c.post("/login", json={"email": email, "password": "wrong"}).status_code == 401
        assert c.get("/agents").status_code in (401, 403)
