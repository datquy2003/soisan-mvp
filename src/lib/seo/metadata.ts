import type { Metadata } from "next";
import { SUPPORT_EMAIL } from "@/lib/site-config";
import { PLANS } from "@/lib/payments/vietqr";

/**
 * Curated Vietnamese e-commerce seller search terms covering brand variations,
 * platform reconciliation queries, and accounting workflows.
 */
export const SEO_KEYWORDS: string[] = [
  "SoiSàn",
  "soi sàn",
  "soisan",
  "soisan.io.vn",
  "đối soát excel",
  "đối soát shopee",
  "đối soát tiktok shop",
  "đối soát tiktokshop",
  "đối soát doanh thu",
  "đối soát doanh thu shopee",
  "đối soát doanh thu tiktok",
  "đối soát doanh thu tiktok shop",
  "phần mềm đối soát sàn thương mại điện tử",
  "đối soát file quyết toán shopee",
  "đối soát file quyết toán tiktok shop",
  "tính lãi lỗ shopee",
  "tính lãi lỗ tiktok shop",
  "soi thất thoát phí sàn",
  "đơn hoàn chưa hoàn phí shopee",
  "đơn giam tiền shopee",
  "tính giá hòa vốn sku",
  "bảng kê thuế shopee tiktok",
  "kế toán sàn thương mại điện tử",
];

export function buildRootMetadata(siteUrl: string): Metadata {
  const cleanSiteUrl = siteUrl.replace(/\/+$/, "");
  const defaultTitle =
    "SoiSàn — Đối soát Excel doanh thu Shopee & TikTok Shop trong 30 giây";
  const defaultDescription =
    "SoiSàn (soisan.io.vn) là công cụ đối soát Excel doanh thu Shopee & TikTok Shop miễn phí trên trình duyệt: phát hiện đơn bán lỗ, đơn hoàn sót phí, lệch cước vận chuyển, đơn giam tiền >15 ngày, tính lãi lỗ theo SKU và xuất bảng kê thuế chuẩn kế toán.";

  return {
    metadataBase: new URL(cleanSiteUrl),
    applicationName: "SoiSàn",
    title: {
      default: defaultTitle,
      template: "%s — SoiSàn",
    },
    description: defaultDescription,
    keywords: SEO_KEYWORDS,
    authors: [{ name: "SoiSàn", url: cleanSiteUrl }],
    creator: "SoiSàn",
    publisher: "SoiSàn",
    alternates: {
      canonical: "/",
    },
    robots: {
      index: true,
      follow: true,
      googleBot: {
        index: true,
        follow: true,
        "max-snippet": -1,
        "max-image-preview": "large",
        "max-video-preview": -1,
      },
    },
    openGraph: {
      type: "website",
      locale: "vi_VN",
      url: cleanSiteUrl,
      siteName: "SoiSàn",
      title: defaultTitle,
      description: defaultDescription,
      images: [
        {
          url: "/soisan-logo.png",
          width: 512,
          height: 512,
          alt: "SoiSàn — Đối soát Excel doanh thu Shopee & TikTok Shop",
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: defaultTitle,
      description: defaultDescription,
      images: ["/soisan-logo.png"],
    },
  };
}

/**
 * Builds schema.org JSON-LD graph (WebSite + Organization + SoftwareApplication)
 * so Google Search accurately indexes brand aliases ("SoiSàn", "Soi Sàn", "SoiSan")
 * and e-commerce reconciliation capabilities.
 */
export function buildStructuredDataJsonLd(siteUrl: string) {
  const cleanSiteUrl = siteUrl.replace(/\/+$/, "");

  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebSite",
        "@id": `${cleanSiteUrl}/#website`,
        url: cleanSiteUrl,
        name: "SoiSàn",
        alternateName: ["Soi Sàn", "SoiSan", "soisan.io.vn"],
        inLanguage: "vi-VN",
        description:
          "Công cụ đối soát Excel doanh thu Shopee và TikTok Shop giúp chủ shop phát hiện thất thoát phí sàn, đơn lỗ, đơn hoàn sót phí và tổng hợp thuế.",
      },
      {
        "@type": "Organization",
        "@id": `${cleanSiteUrl}/#organization`,
        name: "SoiSàn",
        alternateName: ["Soi Sàn", "SoiSan"],
        url: cleanSiteUrl,
        email: SUPPORT_EMAIL,
        logo: {
          "@type": "ImageObject",
          url: `${cleanSiteUrl}/soisan-logo.png`,
        },
      },
      {
        "@type": "SoftwareApplication",
        "@id": `${cleanSiteUrl}/#software`,
        name: "SoiSàn — Đối soát Excel doanh thu Shopee & TikTok Shop",
        alternateName: ["Soi Sàn", "SoiSan"],
        url: cleanSiteUrl,
        applicationCategory: "BusinessApplication",
        operatingSystem: "Web",
        inLanguage: "vi-VN",
        description:
          "Phần mềm đối soát Excel quyết toán doanh thu Shopee và TikTok Shop ngay trên trình duyệt: 7 luật Cờ Đỏ phát hiện thất thoát, kiểm tra đơn giam tiền >15 ngày, tính lãi lỗ & giá hòa vốn SKU, xuất Excel 4 Sheet kế toán.",
        featureList: [
          "Đối soát Excel doanh thu Shopee & TikTok Shop 100% trên trình duyệt",
          "7 luật Cờ Đỏ phát hiện đơn lỗ, lệch tiền sàn trả, đơn hoàn sót phí và lệch cước ship",
          "Kiểm tra đơn đã giao >15 ngày chưa được sàn giải ngân",
          "Tính lãi lỗ theo mã SKU và máy tính điểm hòa vốn định giá bán",
          "Xuất báo cáo Excel 4 Sheet chuẩn kế toán & bảng kê thuế 1.5%",
          "Gộp nhiều file đối soát lọc trùng mã đơn và chạy hàng loạt nhiều gian hàng",
        ],
        offers: [
          {
            "@type": "Offer",
            name: "Gói Miễn phí (Free)",
            price: "0",
            priceCurrency: "VND",
            url: `${cleanSiteUrl}/pricing`,
          },
          {
            "@type": "Offer",
            name: "Gói Chủ Shop (Pro)",
            price: String(PLANS.pro.priceVnd),
            priceCurrency: "VND",
            url: `${cleanSiteUrl}/pricing`,
          },
          {
            "@type": "Offer",
            name: "Gói Kế toán / Agency",
            price: String(PLANS.agency.priceVnd),
            priceCurrency: "VND",
            url: `${cleanSiteUrl}/pricing`,
          },
        ],
        publisher: {
          "@id": `${cleanSiteUrl}/#organization`,
        },
      },
    ],
  };
}

/**
 * Serializes JSON-LD safely for inline <script type="application/ld+json"> tags,
 * escaping HTML-significant characters to prevent script breakout.
 */
export function serializeJsonLdSafe(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026");
}
