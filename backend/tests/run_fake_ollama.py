"""Starts the Ollama test double as a real HTTP server, for browser end-to-end tests only.

python -m tests.run_fake_ollama --port 11435 --delay 0.3
"""

import argparse

import uvicorn

from tests.fake_ollama import FakeOllama


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--port", type=int, default=11435)
    p.add_argument(
        "--delay", type=float, default=0.0, help="seconds per model call, to make progress visible"
    )
    a = p.parse_args()
    fake = FakeOllama(delay_s=a.delay, answers={"hexagon": "A hexagon has 6 sides."})

    def judge(msg: str):
        if "CRITERION: Correctness" in msg and "hexagon" not in msg:
            return {
                "rationale": "The answer does not match the reference.",
                "verdict": "fail",
                "confidence": 0.7,
            }
        return {"rationale": "Consistent with the reference.", "verdict": "pass", "confidence": 0.9}

    fake.judge_rule = judge
    uvicorn.run(fake.app(), host="127.0.0.1", port=a.port, log_level="warning")


if __name__ == "__main__":
    main()
