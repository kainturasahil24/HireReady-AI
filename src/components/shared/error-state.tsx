"use client";

import { RotateCcw } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

export function ErrorState({
  title = "Something went wrong",
  message,
  code,
  onRetry,
  retryLabel = "Try again",
  className,
}: {
  title?: string;
  message: string;
  code?: string;
  onRetry?: () => void;
  retryLabel?: string;
  className?: string;
}) {
  return (
    <Alert
      variant="destructive"
      title={title}
      className={className}
      action={
        onRetry ? (
          <Button variant="outline" size="sm" onClick={onRetry}>
            <RotateCcw aria-hidden />
            {retryLabel}
          </Button>
        ) : undefined
      }
    >
      <p className="leading-relaxed">{message}</p>
      {code ? (
        <p className="mt-1 font-mono text-[11px] tracking-wide opacity-70">Code: {code}</p>
      ) : null}
    </Alert>
  );
}
