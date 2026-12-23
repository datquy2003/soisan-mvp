import type { Metadata } from "next";
import { ReconciliationApp } from "@/components/ReconciliationApp";

export const metadata: Metadata = {
  alternates: {
    canonical: "/",
  },
};

export default function HomePage() {
  return <ReconciliationApp />;
}
