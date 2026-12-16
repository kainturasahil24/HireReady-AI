import { Alert } from "@/components/ui/alert";

/** Shown when the AI result came back but could not be stored. */
export function SaveNotice({ saved }: { saved: boolean }) {
  if (saved) return null;
  return (
    <Alert variant="warning" title="Result not saved">
      The result was generated, but database storage is not configured. Set
      <code className="mx-1 rounded bg-black/5 px-1 py-0.5 font-mono text-xs">DATABASE_URL</code>
      to keep your results in the Results page.
    </Alert>
  );
}
