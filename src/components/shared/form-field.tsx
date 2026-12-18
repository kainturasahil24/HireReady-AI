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
  const hasError = Boolean(error && error.length > 0);
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = hasError ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined;

  const field = React.isValidElement(children)
    ? React.cloneElement(
        children as React.ReactElement<{ "aria-describedby"?: string }>,
        {
          "aria-describedby":
            [
              (children.props as { "aria-describedby"?: string })["aria-describedby"],
              describedBy,
            ]
              .filter(Boolean)
              .join(" ") || undefined,
        },
      )
    : children;

  return (
    <div className={cn("space-y-1.5", className)}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <label htmlFor={id} className="text-sm font-medium text-foreground">
          {label}
          {optional ? (
            <span className="ml-1.5 text-xs font-normal text-muted-foreground">optional</span>
          ) : null}
        </label>
        {hint ? (
          <span id={hintId} className="text-xs text-muted-foreground">
            {hint}
          </span>
        ) : null}
      </div>
      {field}
      {hasError ? (
        <p id={errorId} role="alert" className="text-xs font-medium text-destructive">
          {error?.[0]}
        </p>
      ) : null}
    </div>
  );
}
