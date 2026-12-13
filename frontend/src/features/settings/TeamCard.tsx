import { useMutation, useQueryClient } from "@tanstack/react-query";
import { UserMinus, Users } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { useAddMember, useRemoveMember, useSwitchWorkspace, useTeam } from "@/lib/team";

/** Labellers: other accounts on this JudgeTrust who label the same items, so human-vs-human
 *  agreement can be measured. They can read the workspace and label; they can't change anything else. */
export function TeamCard() {
  const { data: team } = useTeam();
  const add = useAddMember();
  const remove = useRemoveMember();
  const [email, setEmail] = useState("");
  const qc = useQueryClient();
  const switchTo = useSwitchWorkspace();
  const leave = useMutation({
    mutationFn: (id: string) => api.post<void>(`/api/team/leave/${id}`),
    onSuccess: () => {
      switchTo(null);
      qc.invalidateQueries({ queryKey: ["team"] });
    },
  });
  if (!team) return null;
  const owner = team.role === "owner";

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Users className="size-4 text-accent-text" aria-hidden="true" /> Team labelling
        </CardTitle>
        <CardDescription>
          {owner
            ? "Add other people to label the same items. Each person labels blind, and the Reliability Lab's Team tab shows how often two people agree. That's the ceiling a judge can be compared to. Labellers can see this workspace and label; they can't run, change or delete anything."
            : `You're a labeller in ${team.workspace.name}, owned by ${team.owner.display_name}. Your labels are your own.`}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {owner ? (
          <>
            <form
              className="flex flex-wrap items-end gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                add.mutate(email, { onSuccess: () => setEmail("") });
              }}
            >
              <label className="grid gap-1">
                <span className="text-xs text-fg-muted">Their account email</span>
                <Input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="teammate@example.com"
                  className="h-9 w-72"
                  required
                />
              </label>
              <Button type="submit" size="sm" disabled={add.isPending}>
                Add labeller
              </Button>
            </form>
            <p className="text-xs text-fg-muted">
              They need an account on this JudgeTrust first (they sign up on its login page). Then they pick your workspace
              from their account menu.
            </p>
            {add.isError && <p className="text-error">{(add.error as Error).message}</p>}
            {team.members.length ? (
              <ul className="divide-y divide-border">
                {team.members.map((m) => (
                  <li key={m.member_id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5">
                    <span className="font-medium">{m.display_name}</span>
                    <span className="font-mono text-xs text-fg-muted">{m.email}</span>
                    <span className="text-xs text-fg-muted">added {formatDateTime(m.added_at)}</span>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="ml-auto"
                      disabled={remove.isPending}
                      onClick={() => remove.mutate(m.member_id)}
                    >
                      <UserMinus /> Remove{" "}
                      <span className="sr-only">{m.display_name}</span>
                    </Button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-fg-muted">No labellers yet. Their labels stay when you remove them.</p>
            )}
          </>
        ) : (
          <Button size="sm" variant="outline" disabled={leave.isPending} onClick={() => leave.mutate(team.workspace.id)}>
            Leave {team.workspace.name}
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
