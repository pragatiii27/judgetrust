import { Component, type ReactNode, Suspense, lazy, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { PageHeader } from "@/components/data/PageHeader";
import { RunStatusBadge } from "@/components/data/StatusBadge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CiBar } from "@/features/evaluations/run/MetricsTab";
import { type StrategyResult, type StudyResults, useStudy } from "@/lib/adaptive";
import { ApiError } from "@/lib/api";
import { formatPct } from "@/lib/format";
import { cn } from "@/lib/utils";
import { hasWebGL } from "@/components/three/webgl";
import { NotFoundPage } from "@/pages/NotFoundPage";
import { useThemeStore } from "@/stores/theme";

const FailureGraph3D = lazy(() => import("@/components/three/FailureGraph3D"));

class Graph3DBoundary extends Component<{ onError: () => void; children: ReactNode }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(err: unknown) {
    console.warn("3D graph failed, showing 2D:", err);
    this.props.onError();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

// Distinct, colour-blind-friendly hues for the three strategies, plus a dash pattern so they don't rely on colour.
const STYLE: Record<string, { color: string; dash: string }> = {
  fixed: { color: "var(--color-fg-muted)", dash: "6 4" },
  random: { color: "var(--color-cyan)", dash: "2 3" },
  adaptive: { color: "var(--color-accent)", dash: "" },
};

export function AdaptivePage() {
  const { studyId = "" } = useParams();
  const { data: r, isLoading, error } = useStudy(studyId);
  const [graphFor, setGraphFor] = useState<string>("adaptive");
  if (error instanceof ApiError && error.status === 404) return <NotFoundPage inApp />;
  if (isLoading || !r)
    return (
      <div className="mx-auto max-w-7xl px-4 pb-16 pt-8 sm:px-8">
        <div className="h-60 animate-pulse rounded-lg bg-surface" aria-busy="true" />
      </div>
    );
  const graphStrategy = r.strategies.find((s) => s.strategy === graphFor) ?? r.strategies[r.strategies.length - 1];

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 pb-16 pt-8 sm:px-8">
      <PageHeader
        title={r.name}
        description={`${r.target_model} judged by ${r.judge_model}${r.generator_model ? ` · rewrites by ${r.generator_model}` : ""} · seeds from ${r.dataset} · rounds of ${r.round_size} · seed ${r.seed}`}
      />

      <Card>
        <CardHeader>
          <CardTitle>Strategies</CardTitle>
          <CardDescription>
            Failures are judge verdicts until you check them.{" "}
            <Link to={`/app/reliability?judge=${encodeURIComponent(r.judge_model)}`} className="text-accent-text hover:underline">
              Label them blind
            </Link>{" "}
            to see how many are real. A strategy that chases the judge's mistakes finds "failures" a human rejects.
          </CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full text-sm" aria-label="Strategy results">
            <thead className="text-left text-xs text-fg-muted">
              <tr>
                <th className="py-2 pr-4 font-medium">Strategy</th>
                <th className="py-2 pr-4 font-medium">Calls</th>
                <th className="py-2 pr-4 font-medium">Failures (judge)</th>
                <th className="w-1/4 py-2 pr-4 font-medium">Failure rate</th>
                <th className="py-2 pr-4 font-medium">Distinct items</th>
                <th className="py-2 font-medium">You confirmed / rejected / unchecked</th>
              </tr>
            </thead>
            <tbody>
              {r.strategies.map((s) => (
                <tr key={s.strategy} className="border-t border-border">
                  <td className="py-2 pr-4">
                    <Link to={`/app/runs/${s.run.id}`} className="font-medium capitalize hover:text-accent-text">
                      {s.strategy}
                    </Link>{" "}
                    <RunStatusBadge status={s.run.status} />
                  </td>
                  <td className="py-2 pr-4 font-mono">
                    {s.calls}/{s.budget}
                    {!!s.generator_calls && (
                      <span className="block font-sans text-xs text-fg-muted" title="Calls to the generator model. Not part of the budget.">
                        +{s.generator_calls} generator · {s.rewrites ?? 0} rewrites used
                        {s.rewrites_rejected ? `, ${s.rewrites_rejected} rejected` : ""}
                      </span>
                    )}
                  </td>
                  <td className="py-2 pr-4 font-mono">{s.failures}</td>
                  <td className="py-2 pr-4">
                    <span className="font-mono">{formatPct(s.failure_rate.value)}</span>
                    {s.failure_rate.ci && s.failure_rate.value != null && <CiBar lo={s.failure_rate.ci[0]} hi={s.failure_rate.ci[1]} p={s.failure_rate.value} className="mt-1" />}
                  </td>
                  <td className="py-2 pr-4 font-mono">{s.distinct_items_failed}</td>
                  <td className="py-2 font-mono">
                    <span className="text-success">{s.human.confirmed}</span> / <span className="text-error">{s.human.rejected}</span> / <span className="text-fg-muted">{s.human.unlabeled}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Discovery over time</CardTitle>
            <CardDescription>Cumulative failures found as calls are spent.</CardDescription>
          </CardHeader>
          <CardContent>
            <DiscoveryChart r={r} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Which mutations found failures</CardTitle>
          </CardHeader>
          <CardContent>
            <MutationTable r={r} />
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle>Failure graph</CardTitle>
            <CardDescription>Each node is a case. Lines connect a case to the mutation made from it. Rows are rounds.</CardDescription>
          </div>
          <div role="radiogroup" aria-label="Strategy for the graph" className="inline-flex rounded-md border border-border p-0.5 text-sm">
            {r.strategies.map((s) => (
              <button
                key={s.strategy}
                type="button"
                role="radio"
                aria-checked={graphStrategy.strategy === s.strategy}
                onClick={() => setGraphFor(s.strategy)}
                className={cn("rounded px-3 py-1 capitalize", graphStrategy.strategy === s.strategy ? "bg-surface-2 font-medium" : "text-fg-muted")}
              >
                {s.strategy}
              </button>
            ))}
          </div>
        </CardHeader>
        <CardContent>
          <FailureGraph s={graphStrategy} />
        </CardContent>
      </Card>
    </div>
  );
}

function DiscoveryChart({ r }: { r: StudyResults }) {
  const W = 520;
  const H = 220;
  const pad = { l: 34, r: 10, t: 10, b: 26 };
  const maxX = Math.max(1, ...r.strategies.map((s) => s.budget));
  const maxY = Math.max(1, ...r.strategies.map((s) => s.failures));
  const x = (v: number) => pad.l + (v / maxX) * (W - pad.l - pad.r);
  const y = (v: number) => H - pad.b - (v / maxY) * (H - pad.t - pad.b);
  const ticksY = Array.from(new Set([0, Math.round(maxY / 2), maxY]));
  return (
    <figure>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Cumulative failures per strategy">
        {ticksY.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke="var(--color-border)" />
            <text x={pad.l - 6} y={y(t) + 4} textAnchor="end" fontSize="10" fill="var(--color-fg-muted)">
              {t}
            </text>
          </g>
        ))}
        <text x={W / 2} y={H - 4} textAnchor="middle" fontSize="10" fill="var(--color-fg-muted)">
          target calls
        </text>
        {r.strategies.map((s) => {
          const pts = [{ call: 0, failures: 0 }, ...s.curve];
          return (
            <polyline
              key={s.strategy}
              fill="none"
              stroke={STYLE[s.strategy].color}
              strokeWidth={2}
              strokeDasharray={STYLE[s.strategy].dash}
              points={pts.map((p) => `${x(p.call)},${y(p.failures)}`).join(" ")}
            />
          );
        })}
      </svg>
      <figcaption className="mt-2 flex flex-wrap gap-4 text-xs">
        {r.strategies.map((s) => (
          <span key={s.strategy} className="inline-flex items-center gap-1.5">
            <svg width="22" height="6" aria-hidden="true">
              <line x1="0" x2="22" y1="3" y2="3" stroke={STYLE[s.strategy].color} strokeWidth="2" strokeDasharray={STYLE[s.strategy].dash} />
            </svg>
            <span className="capitalize">{s.strategy}</span>: {s.failures} in {s.calls} calls
          </span>
        ))}
      </figcaption>
    </figure>
  );
}

function MutationTable({ r }: { r: StudyResults }) {
  const rows = useMemo(() => {
    const names = new Map(r.mutations.map((m) => [m.id, m]));
    const keys = Array.from(new Set(r.strategies.flatMap((s) => s.by_mutation.map((m) => m.mutation))));
    return keys.map((k) => ({ id: k, name: names.get(k)?.name ?? "Original item", description: names.get(k)?.description ?? "Dataset item, unchanged." }));
  }, [r]);
  return (
    <table className="w-full text-sm">
      <thead className="text-left text-xs text-fg-muted">
        <tr>
          <th className="py-1.5 pr-3 font-medium">Mutation</th>
          {r.strategies.map((s) => (
            <th key={s.strategy} className="py-1.5 pr-3 font-medium capitalize">
              {s.strategy}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((m) => (
          <tr key={m.id} className="border-t border-border">
            <td className="py-1.5 pr-3" title={m.description}>
              {m.name}
            </td>
            {r.strategies.map((s) => {
              const b = s.by_mutation.find((x) => x.mutation === m.id);
              return (
                <td key={s.strategy} className="py-1.5 pr-3 font-mono text-xs">
                  {b ? `${b.failures}/${b.tries}` : "—"}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function FailureGraph({ s }: { s: StrategyResult }) {
  const [hover, setHover] = useState<string | null>(null);
  const quality = useThemeStore((st) => st.render3d);
  const [view, setView] = useState<"2d" | "3d">("2d");
  const [failed3d, setFailed3d] = useState(false);
  // 3D is an extra: offered only with WebGL and when 3D isn't turned off in Settings.
  const can3d = quality !== "off" && !failed3d && hasWebGL();
  const show3d = can3d && view === "3d";
  const { nodes, edges } = s.graph;
  const rounds = Math.max(1, ...nodes.map((n) => n.round + 1));
  const perRound = new Map<number, typeof nodes>();
  for (const n of nodes) perRound.set(n.round, [...(perRound.get(n.round) ?? []), n]);
  const widest = Math.max(1, ...Array.from(perRound.values()).map((v) => v.length));
  const W = Math.max(960, widest * 48);
  const H = rounds * 70 + 20;
  const pos = new Map<string, { x: number; y: number }>();
  for (const [round, list] of perRound) list.forEach((n, i) => pos.set(n.id, { x: ((i + 0.5) / list.length) * W, y: 30 + round * 70 }));
  const fill = (v: string | null) => (v === "fail" ? "var(--color-error)" : v === "pass" ? "var(--color-success)" : "var(--color-fg-muted)");
  const hovered = nodes.find((n) => n.id === hover);
  if (!nodes.length) return <p className="text-sm text-fg-muted">No cases yet.</p>;
  return (
    <div>
      {can3d && (
        <div role="radiogroup" aria-label="Graph view" className="mb-3 inline-flex rounded-md border border-border p-0.5 text-sm">
          {(["2d", "3d"] as const).map((v) => (
            <button
              key={v}
              type="button"
              role="radio"
              aria-checked={view === v}
              onClick={() => setView(v)}
              className={cn("rounded px-3 py-1 uppercase", view === v ? "bg-surface-2 font-medium" : "text-fg-muted")}
            >
              {v}
            </button>
          ))}
        </div>
      )}
      {show3d ? (
        <>
          <div className="relative h-[420px] rounded-md border border-border" role="img" aria-label={`3D failure graph for the ${s.strategy} strategy: ${s.failures} failures among ${nodes.length} cases. Rounds go from top to bottom; each column is one dataset item and its mutations.`}>
            <Graph3DBoundary onError={() => setFailed3d(true)}>
              <Suspense fallback={<div className="h-full animate-pulse bg-surface" aria-busy="true" />}>
                <FailureGraph3D nodes={nodes} edges={edges} hoverId={hover} onHover={setHover} quality={quality} onContextLost={() => setFailed3d(true)} />
              </Suspense>
            </Graph3DBoundary>
            <p className="pointer-events-none absolute bottom-2 left-3 text-xs text-fg-muted">Drag to rotate · scroll to zoom · rounds run top to bottom</p>
          </div>
          {/* The canvas can't be reached by keyboard or screen reader, so list the cases too. */}
          <ul className="sr-only">
            {nodes.map((n) => (
              <li key={n.id}>
                <button type="button" onFocus={() => setHover(n.id)} onClick={() => setHover(n.id)}>
                  Case {n.idx + 1}: {n.verdict ?? "pending"}
                  {n.mutation ? `, ${n.mutation}` : ""}
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : (
      <div className="overflow-x-auto">
        <svg viewBox={`0 0 ${W} ${H}`} style={{ minWidth: W }} className="w-full" role="img" aria-label={`Failure graph for the ${s.strategy} strategy: ${s.failures} failures among ${nodes.length} cases`}>
          {edges.map((e) => {
            const a = pos.get(e.from);
            const b = pos.get(e.to);
            return a && b ? <line key={`${e.from}-${e.to}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="var(--color-border)" strokeWidth={1.5} /> : null;
          })}
          {nodes.map((n) => {
            const p = pos.get(n.id)!;
            return (
              <g key={n.id} onMouseEnter={() => setHover(n.id)} onFocus={() => setHover(n.id)} tabIndex={0} role="img" aria-label={`Case ${n.idx + 1}: ${n.verdict ?? "pending"}${n.mutation ? `, ${n.mutation}` : ""}`}>
                <circle cx={p.x} cy={p.y} r={hover === n.id ? 11 : 8} fill={fill(n.verdict)} stroke={n.human === "confirmed" ? "var(--color-fg)" : n.human === "rejected" ? "var(--color-warning)" : "none"} strokeWidth={2.5} />
              </g>
            );
          })}
        </svg>
      </div>
      )}
      <div className="mt-2 flex flex-wrap gap-4 text-xs text-fg-muted">
        <span className="text-error">● fail</span>
        <span className="text-success">● pass</span>
        <span>● undecided</span>
        <span>ring: you confirmed (dark) or rejected (amber) the failure</span>
      </div>
      <div className="mt-3 min-h-16 rounded-md border border-border p-3 text-sm" aria-live="polite">
        {hovered ? (
          <>
            <p className="text-xs text-fg-muted">
              Case {hovered.idx + 1} · round {hovered.round + 1} · {hovered.mutation ?? "original item"} · {hovered.verdict ?? "pending"}
              {hovered.human && hovered.verdict === "fail" && ` · ${hovered.human}`}
            </p>
            <p className="mt-1 whitespace-pre-wrap">{hovered.prompt}</p>
            <Link to={`/app/runs/${s.run.id}?tab=cases&case=${hovered.id}`} className="text-xs text-accent-text hover:underline">
              Open case
            </Link>
          </>
        ) : (
          <p className="text-fg-muted">Point at or tab to a node to see the case.</p>
        )}
      </div>
    </div>
  );
}
