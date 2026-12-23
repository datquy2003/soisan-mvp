import type { Metadata } from "next";
import { SUPPORT_EMAIL } from "@/lib/site-config";
import { PLANS } from "@/lib/payments/vietqr";

/**
 * Curated Vietnamese e-commerce seller search terms covering brand variations,
 * platform reconciliation queries, and accounting workflows.
 */
export const FACEBOOK_FANPAGE_URL = "https://www.facebook.com/soisan.io.vn";
export const TIKTOK_CHANNEL_URL = "https://www.tiktok.com/@soisan.io.vn";

export const SOCIAL_SAME_AS_URLS: string[] = [
  FACEBOOK_FANPAGE_URL,
  TIKTOK_CHANNEL_URL,
];

export const SEO_KEYWORDS: string[] = [
  "SoiSàn",
  "Soi Sàn",
  "soi sàn",
  "soi san",
  "SoiSan",
  "soisan",
  "soisan.io.vn",
  "soi san shopee",
  "soi san tiktok",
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

export interface HomeSeoFaqItem {
  question: string;
  answer: string;
}

/**
 * Single source of truth shared by both the visible homepage FAQ accordion
 * and the schema.org FAQPage JSON-LD so Googlebot indexes identical Q&A content.
 */
export const HOME_SEO_FAQS: HomeSeoFaqItem[] = [
  {
    question: "SoiSàn (Soi Sàn) là gì và hỗ trợ những sàn nào?",
    answer:
      "SoiSàn (Soi Sàn — soisan.io.vn) là công cụ đối soát file Excel/CSV quyết toán doanh thu cho nhà bán hàng và kế toán trên Shopee Việt Nam và TikTok Shop VN. Chỉ trong 30 giây, hệ thống tự động tách phí sàn, thuế khấu trừ hộ, bắt lỗi thất thoát và tính lãi/lỗ ròng theo từng mã SKU.",
  },
  {
    question: "SoiSàn bắt được những lỗi thất thoát nào từ sàn?",
    answer:
      "SoiSàn tự động quét 7 luật Cờ Đỏ gồm đơn âm tiền về ví, đơn hoàn hàng bị trừ sót phí sàn, lệch công thức sàn trả thiếu [17]-[18], lệch cước vận chuyển, đơn bán lỗ sau giá vốn, phí sàn + Affiliate vượt ngưỡng, và đối chiếu chéo file Đơn hàng để bắt đơn đã giao >15 ngày bị giam tiền chưa về ví.",
  },
  {
    question: "Thả file Excel doanh thu lên SoiSàn có an toàn và bị lộ dữ liệu không?",
    answer:
      "Hoàn toàn an toàn. SoiSàn xử lý đọc và phân tích file Excel/CSV 100% cục bộ trực tiếp trên trình duyệt máy bạn, không yêu cầu kết nối API tài khoản Seller Center và không tải file Excel gốc lên máy chủ.",
  },
  {
    question: "Chi phí sử dụng SoiSàn (Soi Sàn) như thế nào?",
    answer: `Bạn có thể dùng gói Miễn phí trọn đời (tối đa 50 đơn/lần, đủ 5 Tab báo cáo và bắt đơn giam tiền >15 ngày). Gói Chủ Shop (Pro) giá gốc ${PLANS.pro.priceVnd.toLocaleString("vi-VN")}đ/tháng (giảm 40% tháng đầu chỉ 47.000đ) và gói Kế toán / Agency giá gốc ${PLANS.agency.priceVnd.toLocaleString("vi-VN")}đ/tháng (giảm 40% tháng đầu chỉ 119.000đ).`,
  },
];

/**
 * Prevents search engines from indexing auth, dashboard, admin, or ephemeral gate pages
 * and avoids inheriting the homepage canonical URL.
 */
export function buildNoIndexMetadata(title: string): Metadata {
  return {
    title,
    robots: {
      index: false,
      follow: false,
      googleBot: {
        index: false,
        follow: false,
      },
    },
  };
}

export function buildRootMetadata(siteUrl: string): Metadata {
  const cleanSiteUrl = siteUrl.replace(/\/+$/, "");
  const defaultTitle =
    "SoiSàn (Soi Sàn) — Đối soát Excel Shopee & TikTok Shop trong 30 giây";
  const defaultDescription =
    "SoiSàn (Soi Sàn — soisan.io.vn) là công cụ đối soát Excel doanh thu Shopee & TikTok Shop miễn phí trên trình duyệt: bắt 7 lỗi Cờ Đỏ, đơn hoàn sót phí, lệch cước ship, đơn giam tiền >15 ngày, tính giá hòa vốn SKU và xuất Excel 4 Sheet kế toán.";

  return {
    metadataBase: new URL(cleanSiteUrl),
    applicationName: "SoiSàn (Soi Sàn)",
    title: {
      default: defaultTitle,
      template: "%s — SoiSàn (Soi Sàn)",
    },
    description: defaultDescription,
    keywords: SEO_KEYWORDS,
    authors: [{ name: "SoiSàn (Soi Sàn)", url: cleanSiteUrl }],
    creator: "SoiSàn",
    publisher: "SoiSàn",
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
      siteName: "SoiSàn (Soi Sàn)",
      title: defaultTitle,
      description: defaultDescription,
      images: [
        {
          url: "/og-banner.jpg",
          width: 1200,
          height: 630,
          alt: "SoiSàn (Soi Sàn) — Đối soát Excel doanh thu Shopee & TikTok Shop trong 30 giây",
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: defaultTitle,
      description: defaultDescription,
      images: ["/og-banner.jpg"],
    },
  };
}

/**
 * Builds schema.org JSON-LD graph (WebSite + Organization + SoftwareApplication + FAQPage)
 * so Google Search accurately indexes brand aliases ("SoiSàn", "Soi Sàn", "SoiSan", "Soi San")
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
        name: "SoiSàn (Soi Sàn)",
        alternateName: ["SoiSàn", "Soi Sàn", "SoiSan", "Soi San", "soisan.io.vn"],
        inLanguage: "vi-VN",
        description:
          "SoiSàn (Soi Sàn) — Công cụ đối soát Excel doanh thu Shopee và TikTok Shop giúp chủ shop phát hiện thất thoát phí sàn, đơn lỗ, đơn hoàn sót phí và tổng hợp thuế.",
      },
      {
        "@type": "Organization",
        "@id": `${cleanSiteUrl}/#organization`,
        name: "SoiSàn",
        alternateName: ["Soi Sàn", "SoiSan", "Soi San"],
        url: cleanSiteUrl,
        email: SUPPORT_EMAIL,
        sameAs: SOCIAL_SAME_AS_URLS,
        logo: {
          "@type": "ImageObject",
          url: `${cleanSiteUrl}/soisan-logo.png`,
        },
      },
      {
        "@type": "SoftwareApplication",
        "@id": `${cleanSiteUrl}/#software`,
        name: "SoiSàn (Soi Sàn) — Đối soát Excel doanh thu Shopee & TikTok Shop",
        alternateName: ["SoiSàn", "Soi Sàn", "SoiSan", "Soi San"],
        url: cleanSiteUrl,
        applicationCategory: "BusinessApplication",
        operatingSystem: "Web",
        inLanguage: "vi-VN",
        description:
          "Phần mềm SoiSàn (Soi Sàn) đối soát Excel quyết toán doanh thu Shopee và TikTok Shop ngay trên trình duyệt: 7 luật Cờ Đỏ phát hiện thất thoát, kiểm tra đơn giam tiền >15 ngày, tính lãi lỗ & giá hòa vốn SKU, xuất Excel 4 Sheet kế toán.",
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
      {
        "@type": "FAQPage",
        "@id": `${cleanSiteUrl}/#faq`,
        mainEntity: HOME_SEO_FAQS.map((item) => ({
          "@type": "Question",
          name: item.question,
          acceptedAnswer: {
            "@type": "Answer",
            text: item.answer,
          },
        })),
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
