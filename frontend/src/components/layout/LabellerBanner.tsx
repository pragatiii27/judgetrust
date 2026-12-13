import { Users } from "lucide-react";
import { Link } from "react-router-dom";
import { useIsLabeller, useSwitchWorkspace, useTeam } from "@/lib/team";

/** Shown while you work in someone else's workspace, so it's always clear whose data this is. */
export function LabellerBanner() {
  const { data: team } = useTeam();
  const labeller = useIsLabeller();
  const switchTo = useSwitchWorkspace();
  if (!labeller || !team) return null;
  return (
    <div role="status" className="mx-auto mt-3 flex max-w-[1480px] flex-wrap items-center gap-x-3 gap-y-1 px-3 text-sm sm:px-5">
      <div className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl border border-accent/40 bg-accent/10 px-4 py-2.5">
        <Users className="size-4 shrink-0 text-accent-text" aria-hidden="true" />
        <span>
          You're a labeller in <strong>{team.workspace.name}</strong>. You can see everything and label in the{" "}
          <Link to="/app/reliability" className="underline underline-offset-2">
            Judge Reliability Lab
          </Link>
          ; nothing else can be changed from here.
        </span>
        <button
          type="button"
          onClick={() => switchTo(null)}
          className="ml-auto rounded-full border border-border px-3 py-1 text-xs hover:bg-surface-2"
        >
          Back to your workspace
        </button>
      </div>
    </div>
  );
}
