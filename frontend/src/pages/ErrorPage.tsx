import { isRouteErrorResponse, useRouteError } from "react-router-dom";
import { Button } from "@/components/ui/button";

/** Shown when a page crashes while rendering. Details stay in the console. */
export function ErrorPage() {
  const err = useRouteError();
  console.error(err);
  const message = isRouteErrorResponse(err) ? `${err.status} ${err.statusText}` : "Something went wrong on this page.";
  return (
    <div className="flex h-full min-h-[50vh] flex-col items-center justify-center gap-3 p-6 text-center">
      <h1 className="jt-display text-4xl">{message}</h1>
      <p className="max-w-md text-sm text-fg-muted">
        The error was logged to the browser console. Reloading usually helps; if it keeps happening, please
        report it with the console output.
      </p>
      <Button variant="outline" onClick={() => window.location.reload()}>
        Reload
      </Button>
    </div>
  );
}
