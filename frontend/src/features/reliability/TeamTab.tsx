import { Users } from "lucide-react";
import { Link } from "react-router-dom";
import { EmptyState } from "@/components/data/EmptyState";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CiBar } from "@/features/evaluations/run/MetricsTab";
import { formatPct } from "@/lib/format";
import type { ReliabilityScope } from "@/lib/reliability";
import { type Proportion, useTeam, useTeamAgreement } from "@/lib/team";

const VERDICT: Record<string, { title: string; text: string }> = {
  insufficient: {
    title: "Not enough shared labels yet",
    text: "Two people need to label the same items (at least 20 shared answers) before this comparison means anything.",
  },
  judge_like_humans: {
    title: "The judge agrees with people about as often as people agree with each other",
    text: "Its intervals overlap the human ones. On these items, it's about as reliable as a second person.",
  },
  judge_below_humans: {
    title: "The judge agrees with people less often than people agree with each other",
    text: "There's room to improve it: a better judge model, rubric or prompt. The Disagreements tab shows where it goes wrong.",
  },
  judge_above_humans: {
    title: "The judge agrees with people more often than people agree with each other",
    text: "Unusual. Often the labellers are reading the criteria differently. Agree on what pass and fail mean, then label again.",
  },
};

function Rate({ label, p, note }: { label: string; p: Proportion; note: string }) {
  return (
    <div>
      <p className="text-sm text-fg-muted">{label}</p>
      <p className="mt-1 tabular text-3xl font-light tracking-tight">{formatPct(p.value, 1)}</p>
      {p.ci && p.value != null ? (
        <>
          <CiBar lo={p.ci[0]} hi={p.ci[1]} p={p.value} className="mt-2" />
          <p className="mt-1 text-xs text-fg-muted">
            95% CI {formatPct(p.ci[0], 1)}–{formatPct(p.ci[1], 1)} · {p.k} of {p.n} {note}
          </p>
        </>
      ) : (
        <p className="mt-1 text-xs text-fg-muted">No shared labels yet.</p>
      )}
    </div>
  );
}

/** Human-vs-human agreement: the ceiling the judge is measured against. */
export function TeamTab({ scope, startOverlap }: { scope: ReliabilityScope; startOverlap: () => void }) {
  const { data: team } = useTeam();
  const { data: t, isLoading } = useTeamAgreement(scope);
  if (isLoading || !t) return <div className="h-60 animate-pulse rounded-lg bg-surface" aria-busy="true" />;
  const soloOwner = team?.role === "owner" && team.members.length === 0;

  if (t.labellers.length < 2) {
    return (
      <EmptyState
        icon={Users}
        title="Needs a second person"
        action={
          soloOwner ? (
            <Button asChild>
              <Link to="/app/settings">Add a labeller</Link>
            </Button>
          ) : (
            <Button onClick={startOverlap}>Label teammates' items</Button>
          )
        }
      >
        How often do two careful people agree on these answers? That's the most you can expect from a judge. Add a labeller in
        Settings; they label the same items blind, and this tab compares you.
      </EmptyState>
    );
  }
  const v = VERDICT[t.verdict];
  return (
    <div className="space-y-5">
      <Card>
        <CardHeader>
          <CardTitle>{v.title}</CardTitle>
          <CardDescription>{v.text}</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-6 sm:grid-cols-2">
          <Rate label="People agree with each other" p={t.human_agreement} note="shared answers" />
          <Rate label="The judge agrees with people (same items)" p={t.judge_agreement_same_items} note="labels" />
          <p className="text-xs text-fg-muted sm:col-span-2">
            Based on {t.overlap_items} item(s) labelled by two or more people. Only blind, fair-sample pass/fail labels count.
            {t.human_kappa != null && ` Kappa between people: ${t.human_kappa.toFixed(2)}.`}
          </p>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Each pair of labellers</CardTitle>
          <CardDescription>Where two people split, someone read the criterion differently. Worth talking through.</CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs text-fg-muted">
              <tr>
                <th scope="col" className="py-2 pr-4 font-medium">People</th>
                <th scope="col" className="py-2 pr-4 font-medium">Shared</th>
                <th scope="col" className="py-2 pr-4 font-medium">Agree</th>
                <th scope="col" className="py-2 pr-4 font-medium">Kappa</th>
                <th scope="col" className="py-2 font-medium">Split</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {t.pairs.map((p) => (
                <tr key={`${p.a.id}-${p.b.id}`}>
                  <td className="py-2 pr-4">
                    {p.a.name} &amp; {p.b.name}
                  </td>
                  <td className="py-2 pr-4 tabular">{p.n}</td>
                  <td className="py-2 pr-4 tabular">
                    {formatPct(p.agreement.value, 1)}
                    {p.agreement.ci && (
                      <span className="text-xs text-fg-muted">
                        {" "}
                        ({formatPct(p.agreement.ci[0], 0)}–{formatPct(p.agreement.ci[1], 0)})
                      </span>
                    )}
                  </td>
                  <td className="py-2 pr-4 tabular">{p.kappa == null ? "—" : p.kappa.toFixed(2)}</td>
                  <td className="py-2 text-fg-muted">
                    only {p.a.name} said fail: {p.a_only_fail} · only {p.b.name} said fail: {p.b_only_fail}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-3 text-xs text-fg-muted">
            Labelled so far: {t.labellers.map((l) => `${l.name} ${l.labels}`).join(" · ")}.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
