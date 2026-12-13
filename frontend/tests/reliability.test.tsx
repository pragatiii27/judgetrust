import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { QueueState, ReliabilityMetrics, ScopeOption } from "@/lib/reliability";
import { mockApi, renderAt, workspaceDefaults } from "./utils";

const SCOPES: ScopeOption[] = [
  {
    judge_model: "llama3.2:1b",
    judged: 10,
    labeled: 3,
    criteria: [{ id: "correctness", name: "Correctness", description: "Is it right?", judged: 10, labeled: 3 }],
  },
];

const ITEM = {
  test_case_id: "c1",
  criterion: { id: "correctness", name: "Correctness", description: "Does the response answer the question correctly?" },
  run_id: "r1",
  run_label: "QA check · run #1",
  case_idx: 4,
  prompt: "What is 15% of 80?",
  expected: "12",
  context: null,
  response: "15% of 80 is 10.",
  is_recheck: false,
};

const QUEUE: QueueState = { item: ITEM, remaining: 7, labeled: 3, total: 10 };

const proportion = (k: number, n: number) => ({ value: n ? k / n : null, ci: n ? ([0.1, 0.9] as [number, number]) : null, k, n });

function metrics(state: "insufficient" | "adequate"): ReliabilityMetrics {
  return {
    scope: { judge_model: "llama3.2:1b", criterion: null, run_id: null },
    positive_class: "fail",
    include_unblinded: false,
    counts: { labeled: 60, human_uncertain: 2, judge_undecided: 1, unblinded_excluded: 3, used: 54 },
    confusion: { tp: 10, fp: 4, fn: 6, tn: 34, n: 54 },
    evidence: { state, reasons: state === "insufficient" ? ["Only 3 cases you labeled 'fail'; at least 5 of each are needed."] : [], human_fail: 16, human_pass: 38 },
    metrics: {
      agreement: proportion(44, 54),
      precision: proportion(10, 14),
      recall: proportion(10, 16),
      specificity: proportion(34, 38),
      npv: proportion(34, 40),
      false_pass_rate: proportion(6, 16),
      false_fail_rate: proportion(4, 38),
      f1: { value: 0.667, ci: [0.48, 0.8] },
    },
    kappa: { value: 0.53, ci: [0.29, 0.77], se: 0.12, pabak: 0.63, prevalence_index: -0.44, bias_index: -0.04, notes: [] },
    leniency: {
      false_passes: 6,
      false_fails: 4,
      direction: "lenient",
      mcnemar_p: 0.75,
      significant: false,
      human_fail_rate: proportion(16, 54),
      judge_fail_rate: proportion(14, 54),
    },
    judge_undecided: proportion(1, 56),
    by_criterion: [],
    calibration: { available: false, source: "none", reason: "Only self-reported judge confidence is recorded so far." },
    length: { tp: { n: 10, median_chars: 120 }, fp: { n: 4, median_chars: 80 }, fn: { n: 6, median_chars: 410 }, tn: { n: 34, median_chars: 150 } },
    self_judging: { self: proportion(0, 0), other: proportion(44, 54) },
  };
}

function setup(over: (url: string, init?: RequestInit) => { status: number; body?: unknown } | null = () => null) {
  const calls: { url: string; method: string; body: unknown }[] = [];
  mockApi((url, init) => {
    calls.push({ url, method: init?.method ?? "GET", body: init?.body ? JSON.parse(init.body as string) : null });
    const o = over(url, init);
    if (o) return o;
    if (url.endsWith("/api/reliability/scopes")) return { status: 200, body: SCOPES };
    if (url.includes("/api/reliability/queue")) return { status: 200, body: QUEUE };
    if (url.endsWith("/api/reliability/reveal")) return { status: 200, body: { verdict: "pass", rationale: "Looks fine to me.", confidence: 0.9, confidence_source: "self_reported", model: "llama3.2:1b" } };
    if (url.endsWith("/api/reliability/annotations") && init?.method === "POST") {
      const b = JSON.parse(init.body as string);
      return {
        status: 201,
        body: {
          annotation: { id: "a1", test_case_id: "c1", criterion: "correctness", verdict: b.verdict, notes: b.notes, blinded: true, is_recheck: false, created_at: "", updated_at: "" },
          judge: { verdict: "pass", rationale: "Looks fine to me.", confidence: 0.9, confidence_source: "self_reported", model: "llama3.2:1b" },
          agreed: b.verdict === "pass",
          first_label: null,
        },
      };
    }
    if (url.includes("/api/reliability/metrics")) return { status: 200, body: metrics("adequate") };
    if (url.includes("/api/reliability/disagreements")) return { status: 200, body: [] };
    return workspaceDefaults(url) ?? { status: 404, body: {} };
  });
  return calls;
}

describe("Judge Reliability Lab", () => {
  it("shows the item to label without any judge output", async () => {
    setup();
    renderAt("/app/reliability");
    expect(await screen.findByText("15% of 80 is 10.")).toBeInTheDocument();
    expect(screen.getByText(/3/, { selector: "span" })).toBeInTheDocument();
    expect(screen.queryByText("Looks fine to me.")).toBeNull();
    expect(screen.queryByText(/judge said/i)).toBeNull();
    expect(screen.getByText(/hidden until you submit/i)).toBeInTheDocument();
  });

  it("labels with the keyboard, then reveals the judge and the disagreement", async () => {
    const calls = setup();
    renderAt("/app/reliability");
    await screen.findByText("15% of 80 is 10.");
    await userEvent.type(screen.getByLabelText(/notes/i), "10 is wrong, should be 12");
    // Typing "2" in the notes must not submit.
    expect(calls.some((c) => c.method === "POST")).toBe(false);
    await userEvent.click(document.body);
    await userEvent.keyboard("2");
    const status = await screen.findByText(/you disagree/);
    expect(status).toBeInTheDocument();
    expect(screen.getByText("Looks fine to me.")).toBeInTheDocument();
    const post = calls.find((c) => c.method === "POST" && c.url.endsWith("/annotations"))!;
    expect(post.body).toEqual({ test_case_id: "c1", criterion: "correctness", verdict: "fail", notes: "10 is wrong, should be 12", selection: "random" });
  });

  it("warns that showing the judge first makes the label unblinded", async () => {
    const calls = setup();
    renderAt("/app/reliability");
    await userEvent.click(await screen.findByRole("button", { name: /show judge first/i }));
    expect(await screen.findByText(/Judge said: pass/)).toBeInTheDocument();
    expect(screen.getByText(/unblinded/)).toBeInTheDocument();
    expect(calls.some((c) => c.url.endsWith("/api/reliability/reveal"))).toBe(true);
  });

  it("hides metric values when evidence is insufficient but keeps the real counts", async () => {
    setup((url) => (url.includes("/api/reliability/metrics") ? { status: 200, body: metrics("insufficient") } : null));
    renderAt("/app/reliability?tab=metrics");
    expect(await screen.findByText("Insufficient evidence")).toBeInTheDocument();
    expect(screen.getByText(/Only 3 cases you labeled 'fail'/)).toBeInTheDocument();
    expect(screen.getByText(/Metrics are hidden/)).toBeInTheDocument();
    expect(screen.queryByText("False pass rate")).toBeNull();
    const matrix = screen.getByRole("table", { name: "Confusion matrix" });
    expect(within(matrix).getByText("6")).toBeInTheDocument();
  });

  it("shows metrics with intervals and sends the analysis options", async () => {
    const calls = setup();
    renderAt("/app/reliability?tab=metrics");
    expect(await screen.findByText("False pass rate")).toBeInTheDocument();
    expect(screen.getByText("37.5%")).toBeInTheDocument(); // 6/16
    expect(screen.getByText(/^Judge/, { selector: "p" })).toHaveTextContent("using 54 of 60 labels (2 you marked unsure, 1 the judge couldn't decide, 3 unblinded (left out))");
    expect(screen.getByText(/No clear lean/)).toBeInTheDocument();
    await userEvent.click(screen.getByLabelText(/include unblinded/i));
    await waitFor(() => expect(calls.some((c) => c.url.includes("include_unblinded=true"))).toBe(true));
    await userEvent.selectOptions(screen.getByLabelText("Calibration"), "token_probability");
    await waitFor(() => expect(calls.some((c) => c.url.includes("confidence=token_probability"))).toBe(true));
    await userEvent.click(screen.getByRole("button", { name: /false pass \(missed\)/i }));
    expect(await screen.findByText(/No disagreements here/)).toBeInTheDocument();
  });

  it("guides you to run an evaluation when nothing is judged yet", async () => {
    setup((url) => (url.endsWith("/api/reliability/scopes") ? { status: 200, body: [] } : null));
    renderAt("/app/reliability");
    expect(await screen.findByText("No judged cases yet")).toBeInTheDocument();
  });
});

describe("likely-mistakes-first labelling", () => {
  it("asks for the targeted order, shows why the item was picked, and tags the label", async () => {
    const calls = setup((url) =>
      url.includes("/api/reliability/queue") && url.includes("strategy=targeted")
        ? { status: 200, body: { ...QUEUE, strategy: "targeted", reason: "Two judges disagreed on this one.", flagged: 2 } }
        : null,
    );
    renderAt("/app/reliability");
    await userEvent.click(await screen.findByRole("radio", { name: /Likely mistakes first/ }));
    expect(await screen.findByText("Two judges disagreed on this one.")).toBeInTheDocument();
    expect(screen.getByText(/aren't a fair sample/)).toBeInTheDocument();
    await userEvent.keyboard("2");
    await waitFor(() => expect(calls.some((c) => c.method === "POST" && (c.body as { selection?: string })?.selection === "targeted")).toBe(true));
  });
});
