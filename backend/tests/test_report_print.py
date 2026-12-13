"""Reports print cleanly to PDF, and the page footer can't be used to inject markup."""

from app.reports.builder import Doc, _css_str


def test_print_ready_html():
    d = Doc('Q&A: "run" </style><script>x</script>')
    d.h2("Results")
    d.p("text")
    h = d.html()
    assert "@page" in h and "counter(pages)" in h and "@media print" in h
    # Reports are shared as files, so they never contain script. Printing is done by the app.
    assert "<script" not in h.lower() and "onclick" not in h.lower() and h.count("</style>") == 1
    assert _css_str("a: b") == "a\\00003a  b"  # the escape ends at its own space; the real space stays


def test_report_headers_allow_only_self_framing_and_no_script(logged_in):
    c = logged_in
    from tests.conftest import wait_for_run

    vid = next(d for d in c.post("/api/datasets/samples").json() if "Question" in d["name"])["latest"]["id"]
    run = c.post(
        "/api/evaluations",
        json={
            "name": "R",
            "target_model": "tiny-target:1b",
            "judge_model": "tiny-judge:1b",
            "dataset_version_id": vid,
            "criteria": ["correctness"],
            "execution": {"max_retries": 0, "timeout_s": 10, "max_cases": 2},
        },
    ).json()
    wait_for_run(c, run["id"], {"completed"})
    h = c.get(f"/api/runs/{run['id']}/report.html?inline=true").headers
    assert h["x-frame-options"] == "SAMEORIGIN" and "default-src 'none'" in h["content-security-policy"]
    assert "script-src" not in h["content-security-policy"]  # so scripts fall back to 'none'
    assert c.get("/api/health").headers["x-frame-options"] == "DENY"  # everything else: no framing at all
