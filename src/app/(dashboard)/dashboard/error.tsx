"use client";

import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function DashboardError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="flex min-h-[50vh] flex-col items-center justify-center text-center">
      <div className="flex size-12 items-center justify-center rounded-2xl bg-red-50 text-red-600">
        <RotateCcw className="size-6" aria-hidden />
      </div>
      <h1 className="mt-4 text-xl font-bold text-navy-900">This section hit an error</h1>
      <p className="mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">
        Something went wrong while rendering this page. Press the button to try again.
      </p>
      {error.digest ? (
        <p className="mt-2 font-mono text-[11px] text-muted-foreground">Reference: {error.digest}</p>
      ) : null}
      <Button className="mt-5" variant="accent" onClick={() => reset()}>
        <RotateCcw aria-hidden />
        Try again
      </Button>
    </div>
  );
}
