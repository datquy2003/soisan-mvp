import type { Metadata } from "next";
import React from "react";

export const metadata: Metadata = {
  title: "Hướng dẫn đối soát Excel doanh thu Shopee & TikTok Shop",
  description:
    "Hướng dẫn từng bước cách tải file quyết toán Shopee, TikTok Shop, cách đọc 7 luật Cờ Đỏ, soi đơn giam tiền >15 ngày, nhập giá vốn SKU và xuất Excel kế toán trên SoiSàn (Soi Sàn).",
  alternates: {
    canonical: "/guide",
  },
};

export default function GuideLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
