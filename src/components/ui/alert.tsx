import * as React from "react";
import { AlertTriangle, CheckCircle2, Info, XCircle } from "lucide-react";
import { cn } from "@/lib/utils";

type AlertVariant = "info" | "destructive" | "warning" | "success";

const styles: Record<AlertVariant, string> = {
  info: "border-primary/15 bg-primary-soft text-navy-900 [&_svg]:text-primary",
  destructive:
    "border-destructive/15 bg-destructive-bg text-navy-900 [&_svg]:text-destructive-text",
  warning: "border-warning/20 bg-warning-bg text-navy-900 [&_svg]:text-warning-text",
  success: "border-success/15 bg-success-bg text-navy-900 [&_svg]:text-success-text",
};

const icons: Record<AlertVariant, React.ElementType> = {
  info: Info,
  destructive: XCircle,
  warning: AlertTriangle,
  success: CheckCircle2,
};

export function Alert({
  className,
  variant = "info",
  title,
  children,
  action,
  ...props
}: React.ComponentProps<"div"> & {
  variant?: AlertVariant;
  title?: React.ReactNode;
  action?: React.ReactNode;
}) {
  const Icon = icons[variant];
  return (
    <div
      role={variant === "destructive" ? "alert" : "status"}
      className={cn(
        "flex items-start gap-3 rounded-xl border px-4 py-3 text-sm [&_svg]:mt-0.5 [&_svg]:size-4 [&_svg]:shrink-0",
        styles[variant],
        className,
      )}
      {...props}
    >
      <Icon aria-hidden />
      <div className="min-w-0 flex-1 space-y-1">
        {title ? <p className="font-semibold">{title}</p> : null}
        {children ? <div className="leading-relaxed opacity-90">{children}</div> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
