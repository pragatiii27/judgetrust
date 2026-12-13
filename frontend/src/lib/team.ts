import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, qs } from "@/lib/api";
import { useWorkspaceStore } from "@/stores/workspace";

export interface Person {
  id: string;
  email: string;
  display_name: string;
}

export interface Team {
  workspace: { id: string; name: string };
  role: "owner" | "labeller";
  owner: Person;
  members: (Person & { member_id: string; role: string; added_at: string })[];
}

export interface Membership {
  workspace_id: string;
  name: string;
  owner: string;
  role: string;
}

export interface AuditEvent {
  id: string;
  at: string;
  user_email: string;
  action: string;
  action_label: string;
  target_type: string;
  target_id: string;
  summary: string;
  via: "web" | "token";
}

export interface Proportion {
  value: number | null;
  ci: [number, number] | null;
  k: number;
  n: number;
}

export interface TeamAgreement {
  labellers: { id: string; name: string; labels: number }[];
  pairs: {
    a: { id: string; name: string };
    b: { id: string; name: string };
    n: number;
    agreement: Proportion;
    kappa: number | null;
    a_only_fail: number;
    b_only_fail: number;
  }[];
  overlap_items: number;
  human_agreement: Proportion;
  human_kappa: number | null;
  judge_agreement_same_items: Proportion;
  verdict: "insufficient" | "judge_like_humans" | "judge_below_humans" | "judge_above_humans";
  min_n: number;
}

export const teamKeys = {
  team: (ws: string | null) => ["team", ws] as const,
  memberships: ["team", "memberships"] as const,
  audit: (ws: string | null, action: string) => ["audit", ws, action] as const,
};

/** The workspace the app is showing, and your role in it. */
export function useTeam() {
  const ws = useWorkspaceStore((s) => s.active?.id ?? null);
  return useQuery({ queryKey: teamKeys.team(ws), queryFn: () => api.get<Team>("/api/team") });
}

export function useIsLabeller() {
  return useTeam().data?.role === "labeller";
}

export function useMemberships() {
  return useQuery({ queryKey: teamKeys.memberships, queryFn: () => api.get<Membership[]>("/api/team/memberships") });
}

export function useAddMember() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (email: string) => api.post<Team>("/api/team/members", { email }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["team"] });
      qc.invalidateQueries({ queryKey: ["audit"] });
    },
  });
}

export function useRemoveMember() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (memberId: string) => api.delete<void>(`/api/team/members/${memberId}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["team"] });
      qc.invalidateQueries({ queryKey: ["audit"] });
    },
  });
}

/** Switch the whole app to another workspace (null = your own). Clears cached data from the old one. */
export function useSwitchWorkspace() {
  const qc = useQueryClient();
  const setActive = useWorkspaceStore((s) => s.setActive);
  return (ws: { id: string; name: string } | null) => {
    setActive(ws);
    qc.removeQueries({ predicate: (q) => q.queryKey[0] !== "me" && q.queryKey[1] !== "memberships" });
    qc.invalidateQueries();
  };
}

export function useTeamAgreement(scope: { judge_model?: string; criterion?: string; run_id?: string }) {
  const ws = useWorkspaceStore((s) => s.active?.id ?? null);
  return useQuery({
    queryKey: ["reliability", "team", ws, scope],
    queryFn: () => api.get<TeamAgreement>(`/api/reliability/team${qs(scope)}`),
  });
}
