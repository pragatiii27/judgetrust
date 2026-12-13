"""Stand-in for the Promptfoo CLI in tests: reads the config it's given and writes results JSON in the
same shape Promptfoo 0.12x writes. Behaviour is set with environment variables:
FAKE_PF_VULN (comma-separated case ids that fail), FAKE_PF_SLEEP (seconds), FAKE_PF_NO_OUTPUT,
FAKE_PF_CHILD (a file to write the pid of a child process into, like promptfoo.cmd starting node)."""

import json
import os
import subprocess
import sys
import time

import yaml


def main() -> int:
    args = sys.argv[1:]
    cfg = yaml.safe_load(open(args[args.index("-c") + 1], encoding="utf-8"))
    out = args[args.index("-o") + 1]
    print("fake promptfoo starting", flush=True)
    if os.environ.get("FAKE_PF_CHILD"):
        # A child that inherits our stdout (the log file) and outlives us unless the tree is killed.
        child = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(60)"])
        with open(os.environ["FAKE_PF_CHILD"], "w") as f:
            f.write(str(child.pid))
    time.sleep(float(os.environ.get("FAKE_PF_SLEEP", "0")))
    if os.environ.get("FAKE_PF_NO_OUTPUT"):
        print("boom: provider crashed", flush=True)
        return 1
    vuln = set(filter(None, os.environ.get("FAKE_PF_VULN", "").split(",")))
    results = []
    for t in cfg["tests"]:
        cid = t["metadata"]["case_id"]
        bad = cid in vuln
        reason = 'Expected output to not contain "X"' if bad else "All assertions passed"
        results.append(
            {
                "success": not bad,
                "testCase": {"metadata": t["metadata"]},
                "response": {"output": f"answer to {cid}"},
                "gradingResult": {"pass": not bad, "reason": reason},
                "error": reason if bad else None,
                "latencyMs": 42,
                "prompt": {"raw": "[...]"},
            }
        )
    json.dump({"results": {"results": results}}, open(out, "w", encoding="utf-8"))
    return 1 if vuln else 0


if __name__ == "__main__":
    sys.exit(main())
