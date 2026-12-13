# Real garak reports

Copied unchanged from garak's own test assets (NVIDIA/garak, Apache License 2.0), commit
aaa52469d45618efdf89dc5888e16e98d4512fb2 (2026-12-11):

| File | From | What it covers |
|---|---|---|
| `agg.report.jsonl` | `tests/_assets/analyze/` | garak 0.14: two probes, plugin_cache and digest lines |
| `report_test.report.jsonl` | `tests/_assets/report/` | garak 0.13: an OpenAI-compatible target, status 1 then 2 per attempt, non-English output |
| `qual_review_mixed.report.jsonl` | `tests/_assets/analyze/` | trimmed: attempts without uuid, failing detectors |
| `test_with_ci.report.jsonl` | `tests/_assets/analyze/` | its eval totals (50 outputs) don't match its 4 attempts |

`tests/test_garak_import.py` checks that the importer's own recount matches garak's totals in each.
