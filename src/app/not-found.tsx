import type { Metadata } from "next";
import { buildNoIndexMetadata } from "@/lib/seo/metadata";
import { NotFoundClient } from "@/components/NotFoundClient";

export const metadata: Metadata = buildNoIndexMetadata(
  "Không tìm thấy trang (404)"
);

export default function NotFoundPage() {
  return <NotFoundClient />;
}
