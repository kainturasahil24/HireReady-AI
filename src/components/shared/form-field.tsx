import * as React from "react";
import { cn } from "@/lib/utils";

/** One labelled form control with optional hint and error messages. */
export function FormField({
  id,
  label,
  hint,
  optional,
  error,
  children,
  className,
}: {
  id: string;
  label: string;
  hint?: React.ReactNode;
  optional?: boolean;
  error?: string[];
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <label htmlFor={id} className="text-sm font-medium text-foreground">
          {label}
          {optional ? (
            <span className="ml-1.5 text-xs font-normal text-muted-foreground">optional</span>
          ) : null}
        </label>
        {hint ? <span className="text-xs text-muted-foreground">{hint}</span> : null}
      </div>
      {children}
      {error && error.length > 0 ? (
        <p role="alert" className="text-xs font-medium text-destructive">
          {error[0]}
        </p>
      ) : null}
    </div>
  );
}
