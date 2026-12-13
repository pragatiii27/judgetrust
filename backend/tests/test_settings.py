def test_settings_defaults_and_patch(logged_in):
    r = logged_in.get("/api/settings")
    assert r.status_code == 200
    assert r.json()["theme"] == "dark"

    r = logged_in.patch("/api/settings", json={"theme": "dark", "render_3d": "low"})
    assert r.status_code == 200
    assert r.json()["theme"] == "dark"
    assert logged_in.get("/api/settings").json()["render_3d"] == "low"


def test_palette_default_and_patch(logged_in):
    assert logged_in.get("/api/settings").json()["palette"] == "nebula"
    r = logged_in.patch("/api/settings", json={"palette": "gold"})
    assert r.status_code == 200 and r.json()["palette"] == "gold"
    assert logged_in.patch("/api/settings", json={"palette": "rainbow"}).status_code == 422


def test_settings_rejects_unknown_values(logged_in):
    r = logged_in.patch("/api/settings", json={"theme": "neon"})
    assert r.status_code == 422


def test_settings_require_auth(client):
    assert client.get("/api/settings").status_code == 401


def test_health(client):
    assert client.get("/api/health").json() == {"status": "ok", "database": "ok"}


def test_timestamps_are_sent_as_utc(logged_in):
    """Naive timestamps would be read as local time by browsers (off by hours outside UTC)."""
    ds = logged_in.post("/api/datasets/samples").json()[0]
    assert ds["created_at"].endswith(("+00:00", "Z"))
