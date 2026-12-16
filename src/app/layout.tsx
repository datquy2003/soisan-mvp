import type { Metadata } from "next";
import { SessionLifecycleGuard } from "@/components/SessionLifecycleGuard";
import { buildThemeInitScript } from "@/lib/theme/theme-manager";
import "./globals.css";

export const metadata: Metadata = {
  title: "SoiSàn — Đối soát Excel Shopee & TikTok Shop trong 30 giây",
  description:
    "Công cụ Micro-SaaS giúp chủ shop Shopee và TikTok Shop Việt Nam phát hiện đơn bán lỗ, thất thoát phí hoàn, lệch cước vận chuyển và tổng hợp thuế sàn khấu trừ.",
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
