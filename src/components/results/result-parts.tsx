import * as React from "react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export function ResultSection({
  title,
  description,
  icon: Icon,
  children,
  className,
}: {
  title: string;
  description?: string;
  icon?: React.ElementType;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <Card className={cn("rounded-2xl border-border/80 shadow-[var(--shadow-md)]", className)}>
      <CardHeader className="pb-4">
        <div className="flex items-start gap-3">
          {Icon ? (
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-primary/10 bg-primary-soft text-primary">
              <Icon className="size-4" aria-hidden />
            </span>
          ) : null}
          <div className="min-w-0">
            <CardTitle>{title}</CardTitle>
            {description ? <CardDescription className="mt-1">{description}</CardDescription> : null}
          </div>
        </div>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

export function ChipList({
  items,
  variant = "secondary",
  emptyText = "None found.",
}: {
  items: string[];
  variant?: "secondary" | "success" | "destructive" | "accent" | "warning" | "outline";
  emptyText?: string;
}) {
  if (items.length === 0) {
    return <p className="text-sm text-muted-foreground">{emptyText}</p>;
  }
  return (
    <ul className="flex flex-wrap gap-2">
      {items.map((item) => (
        <li key={item}>
          <Badge variant={variant} className="px-2.5 py-1 text-[13px] font-normal">
            {item}
          </Badge>
        </li>
      ))}
    </ul>
  );
}

export function BulletList({
  items,
  tone = "blue",
  emptyText = "None found.",
}: {
  items: string[];
  tone?: "blue" | "green" | "amber" | "red" | "purple";
  emptyText?: string;
}) {
  if (items.length === 0) {
    return <p className="text-sm text-muted-foreground">{emptyText}</p>;
  }
  const dot: Record<string, string> = {
    blue: "bg-blue-500",
    green: "bg-emerald-500",
    amber: "bg-amber-500",
    red: "bg-red-500",
    purple: "bg-purple-500",
  };
  return (
    <ul className="space-y-2.5">
      {items.map((item, index) => (
        <li key={`${index}-${item}`} className="flex items-start gap-2.5 text-sm leading-relaxed">
          <span className={cn("mt-[7px] size-1.5 shrink-0 rounded-full", dot[tone])} />
          <span>{item}</span>
        </li>
      ))}
    </ul>
  );
}

const priorityStyles: Record<string, string> = {
  high: "border-destructive/15 bg-destructive-bg text-destructive-text",
  medium: "border-warning/20 bg-warning-bg text-warning-text",
  low: "border-primary/15 bg-primary-soft text-primary",
};

export function PriorityBadge({ priority }: { priority: "high" | "medium" | "low" }) {
  return (
    <span
      className={cn(
        "inline-flex rounded-md border px-2 py-0.5 text-[11px] font-semibold tracking-wide uppercase",
        priorityStyles[priority],
      )}
    >
      {priority}
    </span>
  );
}

export type SuggestionItem = {
  title: string;
  detail: string;
  priority: "high" | "medium" | "low";
};

/** Numbered list of suggestions with a priority badge. */
export function SuggestionList({
  items,
  emptyText,
}: {
  items: SuggestionItem[];
  emptyText: string;
}) {
  if (items.length === 0) {
    return <p className="text-sm text-muted-foreground">{emptyText}</p>;
  }
  return (
    <ol className="space-y-3">
      {items.map((item, index) => (
        <li
          key={`${index}-${item.title}`}
          className="rounded-xl border border-border/80 bg-[#fbfcff] p-4"
        >
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-md bg-navy-900 text-[11px] font-semibold text-white tabular-nums">
              {index + 1}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm leading-snug font-semibold text-navy-900">{item.title}</p>
                <PriorityBadge priority={item.priority} />
              </div>
              <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                {item.detail}
              </p>
            </div>
          </div>
        </li>
      ))}
    </ol>
  );
}
