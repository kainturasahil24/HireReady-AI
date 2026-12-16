import type { Metadata } from "next";
import { ResultDetail } from "@/components/features/result-detail";

export const metadata: Metadata = {
  title: "Result",
  description: "View a saved HireReady AI result.",
};

export default async function ResultDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <ResultDetail id={id} />;
}
