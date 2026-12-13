import { Loader2 } from "lucide-react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { useMe } from "@/lib/queries";

function FullScreenLoader() {
  return (
    <div className="flex h-full items-center justify-center text-fg-muted" role="status">
      <Loader2 className="size-5 animate-spin" aria-hidden="true" />
      <span className="sr-only">Loading</span>
    </div>
  );
}

function BackendDown({ message, retry }: { message: string; retry: () => void }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
      <p className="font-medium">Can't reach the backend</p>
      <p className="max-w-md text-sm text-fg-muted">{message}</p>
      <Button variant="outline" onClick={retry}>
        Try again
      </Button>
    </div>
  );
}

export function RequireAuth() {
  const { data: user, isLoading, error, refetch } = useMe();
  const location = useLocation();
  if (isLoading) return <FullScreenLoader />;
  if (error) return <BackendDown message={error.message} retry={() => refetch()} />;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname)}`} replace />;
  return <Outlet />;
}

export function RedirectIfAuthed() {
  const { data: user, isLoading } = useMe();
  if (isLoading) return <FullScreenLoader />;
  if (user) return <Navigate to="/app" replace />;
  return <Outlet />;
}
