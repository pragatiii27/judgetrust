import * as React from "react";
import { cn } from "@/lib/utils";

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => (
    <input
      ref={ref}
      className={cn(
        "flex h-10 w-full rounded-lg border border-border bg-surface px-3 transition-colors hover:border-fg-muted/40 py-2 text-sm placeholder:text-fg-muted/70 disabled:opacity-50 aria-[invalid=true]:border-error",
        className,
      )}
      {...props}
    />
  ),
);
Input.displayName = "Input";
