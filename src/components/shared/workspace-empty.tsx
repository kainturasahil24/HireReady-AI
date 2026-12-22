import type { LucideIcon } from "lucide-react";

/** Calm empty workspace used on the core AI tool pages before a result exists. */
export function WorkspaceEmpty({
  icon: Icon,
  title,
  description,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
}) {
  return (
    <div className="relative flex min-h-[280px] flex-col items-center justify-center overflow-hidden rounded-2xl border border-border/80 bg-card px-6 py-12 text-center shadow-[var(--shadow-md)] sm:min-h-[340px] sm:py-14">
      <div
        aria-hidden
        className="bg-dots pointer-events-none absolute inset-0 opacity-40 [mask-image:radial-gradient(ellipse_at_center,black,transparent_72%)]"
      />
      <div className="relative flex size-14 items-center justify-center rounded-2xl border border-blue-400/20 bg-navy-950 text-blue-300 shadow-[var(--shadow-md)]">
        <Icon className="size-6" aria-hidden />
      </div>
      <h2 className="relative mt-5 max-w-md text-lg leading-snug font-semibold tracking-[-0.01em] text-navy-900">
        {title}
      </h2>
      <p className="relative mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">
        {description}
      </p>
    </div>
  );
}
