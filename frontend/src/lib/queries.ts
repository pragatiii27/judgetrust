import { QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api } from "./api";
import { useWorkspaceStore } from "@/stores/workspace";
import type { AppSettings, OllamaStatus, User } from "./types";

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (count, err) => !(err instanceof ApiError && err.status === 401) && count < 2,
      refetchOnWindowFocus: false,
    },
  },
});

export const keys = {
  me: ["auth", "me"] as const,
  ollama: ["models", "status"] as const,
  settings: ["settings"] as const,
};

export function useMe() {
  return useQuery({
    queryKey: keys.me,
    queryFn: async () => {
      try {
        return await api.get<User>("/api/auth/me");
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return null; // logged out is a normal state
        throw e;
      }
    },
    staleTime: 60_000,
  });
}

export function useLogin() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { email: string; password: string }) => api.post<User>("/api/auth/login", body),
    onSuccess: (user) => {
      useWorkspaceStore.getState().setActive(null); // always start in your own workspace
      qc.setQueryData(keys.me, user);
    },
  });
}

export function useSignup() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { email: string; display_name: string; password: string }) =>
      api.post<User>("/api/auth/signup", body),
    onSuccess: (user) => qc.setQueryData(keys.me, user),
  });
}

export function useLogout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<void>("/api/auth/logout"),
    onSettled: () => {
      useWorkspaceStore.getState().setActive(null);
      qc.clear();
      qc.setQueryData(keys.me, null);
    },
  });
}

/** Live Ollama check. Polls every 30 s while the workspace is open. */
export function useOllamaStatus(enabled = true) {
  return useQuery({
    queryKey: keys.ollama,
    queryFn: () => api.get<OllamaStatus>("/api/models/status"),
    refetchInterval: 30_000,
    enabled,
  });
}

export function useAppSettings(enabled = true) {
  return useQuery({ queryKey: keys.settings, queryFn: () => api.get<AppSettings>("/api/settings"), enabled });
}

export function useUpdateSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: Partial<AppSettings>) => api.patch<AppSettings>("/api/settings", patch),
    onSuccess: (s) => qc.setQueryData(keys.settings, s),
  });
}

/** Public server settings the login and sign-up pages need (no login required). */
export function useAuthConfig() {
  return useQuery({
    queryKey: ["auth", "config"],
    queryFn: () => api.get<{ signup: boolean }>("/api/auth/config"),
    staleTime: 60_000,
  });
}
