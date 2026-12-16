import type { Metadata } from "next";
import { Settings } from "lucide-react";
import { SettingsForm } from "@/components/features/settings-form";
import { PageHeader } from "@/components/shared/page-header";

export const metadata: Metadata = {
  title: "Settings",
  description: "Profile, preferences and system status.",
};

export default function SettingsPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        icon={Settings}
        title="Settings"
        description="Manage your profile, study preferences and see which server integrations are connected."
      />
      <SettingsForm />
    </div>
  );
}
