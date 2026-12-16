import { cn } from "@/lib/utils";

export function scoreTone(score: number): {
  label: string;
  text: string;
  stroke: string;
  bg: string;
} {
  if (score >= 80) {
    return {
      label: "Strong",
      text: "text-emerald-600",
      stroke: "#059669",
      bg: "bg-emerald-50 text-emerald-700",
    };
  }
  if (score >= 60) {
    return {
      label: "Good",
      text: "text-blue-600",
      stroke: "#2563eb",
      bg: "bg-blue-50 text-blue-700",
    };
  }
  if (score >= 40) {
    return {
      label: "Needs work",
      text: "text-amber-600",
      stroke: "#d97706",
      bg: "bg-amber-50 text-amber-700",
    };
  }
  return {
    label: "Critical",
    text: "text-red-600",
    stroke: "#dc2626",
    bg: "bg-red-50 text-red-700",
  };
}

export function ScoreGauge({
  score,
  label,
  size = 132,
  className,
}: {
  score: number;
  label?: string;
  size?: number;
  className?: string;
}) {
  const safe = Math.max(0, Math.min(100, Math.round(score)));
  const radius = 54;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (safe / 100) * circumference;
  const tone = scoreTone(safe);

  return (
    <div
      className={cn("relative inline-flex shrink-0 items-center justify-center", className)}
      style={{ width: size, height: size }}
      role="img"
      aria-label={`${label ?? "Score"}: ${safe} out of 100`}
    >
      <svg viewBox="0 0 128 128" className="size-full -rotate-90">
        <circle cx="64" cy="64" r={radius} fill="none" stroke="#e8edf5" strokeWidth="11" />
        <circle
          cx="64"
          cy="64"
          r={radius}
          fill="none"
          stroke={tone.stroke}
          strokeWidth="11"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className={cn("text-3xl font-bold tracking-tight", tone.text)}>{safe}</span>
        <span className="text-[11px] font-medium text-muted-foreground">
          {label ?? "out of 100"}
        </span>
      </div>
    </div>
  );
}
