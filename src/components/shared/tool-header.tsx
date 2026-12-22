import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/** Compact navy page header used by the core AI tool pages. */
export function ToolHeader({
  title,
  description,
  icon: Icon,
  className,
}: {
  title: string;
  description: string;
  icon?: LucideIcon;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "relative overflow-hidden rounded-2xl bg-navy-950 px-6 py-6 text-white shadow-[var(--shadow-md)] sm:px-8 sm:py-7",
        className,
      )}
    >
      <div
        aria-hidden
        className="bg-grid-navy pointer-events-none absolute inset-0 opacity-50 [mask-image:linear-gradient(to_bottom_right,black,transparent_75%)]"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute -top-24 -right-16 size-72 rounded-full bg-blue-600/20 blur-3xl"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute -bottom-24 left-1/3 size-56 rounded-full bg-purple-600/15 blur-3xl"
      />
      <div className="relative flex flex-col gap-4 sm:flex-row sm:items-start">
        {Icon ? (
          <div className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.06] text-blue-300">
            <Icon className="size-5" aria-hidden />
          </div>
        ) : null}
        <div className="min-w-0">
          <h1 className="text-2xl leading-tight font-semibold tracking-[-0.025em] text-white sm:text-[1.875rem]">
            {title}
          </h1>
          <p className="mt-2 max-w-3xl text-sm leading-relaxed text-white/70 sm:text-[15px]">
            {description}
          </p>
        </div>
      </div>
    </section>
  );
}
