import type { Metadata } from "next";
import { LegalPage } from "@/components/LegalPage";

export const metadata: Metadata = { title: "Accessibility Statement" };

export default function Page() {
  return <LegalPage file="ACCESSIBILITY_STATEMENT.md" />;
}
