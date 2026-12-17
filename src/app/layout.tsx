import type { Metadata } from "next";
import { SessionLifecycleGuard } from "@/components/SessionLifecycleGuard";
import { buildThemeInitScript } from "@/lib/theme/theme-manager";
import "./globals.css";

const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL || "https://soisan-mvp.vercel.app"
).replace(/\/+$/, "");

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: "SoiSàn — Đối soát Excel Shopee & TikTok Shop trong 30 giây",
  description:
    "Công cụ Micro-SaaS giúp chủ shop Shopee và TikTok Shop Việt Nam phát hiện đơn bán lỗ, thất thoát phí hoàn, lệch cước vận chuyển và tổng hợp thuế sàn khấu trừ.",
  openGraph: {
    type: "website",
    locale: "vi_VN",
    url: SITE_URL,
    siteName: "SoiSàn",
    title: "SoiSàn — Đối soát Excel Shopee & TikTok Shop trong 30 giây",
    description:
      "Phát hiện đơn bán lỗ, đơn hoàn chưa hoàn phí, đơn giam tiền >15 ngày và xuất bảng kê chuẩn kế toán chỉ trong 30 giây.",
    images: [{ url: "/soisan-logo.png", alt: "SoiSàn" }],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="vi" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{ __html: buildThemeInitScript() }}
        />
      </head>
      <body className="min-h-screen bg-slate-50 text-slate-900">
        <SessionLifecycleGuard />
        {children}
      </body>
    </html>
  );
}
