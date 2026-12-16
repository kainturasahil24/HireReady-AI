import Link from "next/link";
import { cn } from "@/lib/utils";

export function Logo({
  variant = "dark",
  href = "/",
  className,
}: {
  /** "dark" = light text for navy backgrounds, "light" = dark text for light backgrounds. */
  variant?: "dark" | "light";
  href?: string;
  className?: string;
}) {
  return (
    <Link
      href={href}
      className={cn("group inline-flex items-center gap-2.5 rounded-lg", className)}
      aria-label="HireReady AI home"
    >
      <span className="relative flex size-9 items-center justify-center overflow-hidden rounded-xl bg-gradient-to-br from-blue-500 via-indigo-500 to-purple-600 shadow-md shadow-indigo-500/30">
        <svg viewBox="0 0 24 24" className="size-5 text-white" aria-hidden>
          <path
            fill="currentColor"
            d="M5 4a1 1 0 0 1 1-1h2v7h8V3h2a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1h-2v-7H8v7H6a1 1 0 0 1-1-1V4Zm7.2 8.1 1.6 1.6 3.3-3.4 1.1 1.1-3.4 3.5-1.4 1.4-2.7-2.7 1.5-1.5Z"
          />
        </svg>
      </span>
      <span className="flex flex-col leading-none">
        <span
          className={cn(
            "text-[1.05rem] font-bold tracking-tight",
            variant === "dark" ? "text-white" : "text-navy-900",
          )}
        >
          HireReady
          <span className="bg-gradient-to-r from-blue-500 to-purple-500 bg-clip-text text-transparent">
            {" "}
            AI
          </span>
        </span>
        <span
          className={cn(
            "mt-0.5 text-[10px] font-medium tracking-[0.16em] uppercase",
            variant === "dark" ? "text-white/55" : "text-muted-foreground",
          )}
        >
          Career prep platform
        </span>
      </span>
    </Link>
  );
}
