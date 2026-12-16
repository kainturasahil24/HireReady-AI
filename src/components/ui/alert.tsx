import * as React from "react";
import { AlertTriangle, CheckCircle2, Info, XCircle } from "lucide-react";
import { cn } from "@/lib/utils";

type AlertVariant = "info" | "destructive" | "warning" | "success";

const styles: Record<AlertVariant, string> = {
  info: "border-blue-200 bg-blue-50 text-blue-900 [&_svg]:text-blue-600",
  destructive: "border-red-200 bg-red-50 text-red-900 [&_svg]:text-red-600",
  warning: "border-amber-200 bg-amber-50 text-amber-900 [&_svg]:text-amber-600",
  success: "border-emerald-200 bg-emerald-50 text-emerald-900 [&_svg]:text-emerald-600",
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
