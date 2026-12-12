import type { Metadata } from "next";
import { LegalPage } from "@/components/LegalPage";

export const metadata: Metadata = { title: "Refund Policy" };

export default function Page() {
  return <LegalPage file="REFUND_POLICY.md" />;
}
