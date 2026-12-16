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
    <Card className={className}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          {Icon ? <Icon className="size-[18px] text-primary" aria-hidden /> : null}
          {title}
        </CardTitle>
        {description ? <CardDescription>{description}</CardDescription> : null}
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
          <Badge variant={variant} className="px-3 py-1 text-[13px] font-normal">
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
  high: "bg-red-50 text-red-700",
  medium: "bg-amber-50 text-amber-700",
  low: "bg-blue-50 text-blue-700",
};

export function PriorityBadge({ priority }: { priority: "high" | "medium" | "low" }) {
  return (
    <span
      className={cn(
        "inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide",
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
        <li key={`${index}-${item.title}`} className="rounded-xl border border-border bg-card p-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="flex size-6 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">
              {index + 1}
            </span>
            <p className="text-sm font-semibold">{item.title}</p>
            <PriorityBadge priority={item.priority} />
          </div>
          <p className="mt-2 pl-8 text-sm leading-relaxed text-muted-foreground">
            {item.detail}
          </p>
        </li>
      ))}
    </ol>
  );
}
