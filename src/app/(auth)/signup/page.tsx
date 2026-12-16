import type { Metadata } from "next";
import { AuthForm } from "@/components/auth/auth-form";

export const metadata: Metadata = {
  title: "Create account",
  description: "Create a free HireReady AI account.",
};

export default function SignupPage() {
  return <AuthForm mode="signup" />;
}
