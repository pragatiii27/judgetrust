import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";

export function NotFoundPage({ inApp = false }: { inApp?: boolean }) {
  return (
    <div className="flex h-full min-h-[50vh] flex-col items-center justify-center gap-3 p-6 text-center">
      <p className="font-mono text-sm text-fg-muted">404</p>
      <h1 className="jt-display text-4xl">Page not found</h1>
      <Button asChild variant="outline">
        <Link to={inApp ? "/app" : "/"}>{inApp ? "Back to Overview" : "Go home"}</Link>
      </Button>
    </div>
  );
}
