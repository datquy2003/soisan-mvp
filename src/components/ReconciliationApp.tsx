"use client";

import React, {
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import {
  BarChart3,
  AlertOctagon,
  AlertTriangle,
  Package,
  FileSpreadsheet,
  Layers,
  Table2,
  TableProperties,
  Lock,
  Save,
  CheckCircle2,
  ArrowLeft,
  ArrowRight,
  X,
} from "lucide-react";
import {
  filterOrdersByDateRange,
  formatVnd,
  reconcileOrders,
} from "@/lib/reconcile/engine";
import {
  canAccessPlanFeature,
  getMultiFileLimits,
  PLANS,
} from "@/lib/payments/vietqr";
import {
  getCurrentProfile,
  getShopSkuCosts,
  listShops,
  peekCachedProfile,
  peekCachedShops,
  saveAuditSession,
  updateShopCustomColumnMap,
  upsertShopSkuCosts,
} from "@/lib/db/audit-service";
import {
  applySavedShopColumnMap,
  getMapperSummary,
  serializeShopColumnMap,
} from "@/lib/parsers/column-mapper-helpers";
import {
  filterSupportedSpreadsheetFiles,
  isSupportedSpreadsheetFileName,
} from "@/lib/parsers/multi-file-helpers";
import {
  buildGuardedHistoryState,
  getRouteDisplayName,
  hasUnsavedHistorySentinel,
  shouldGuardMultiFileWork,
  shouldInterceptAnchorClick,
  type MultiFileGuardState,
  type PendingLeaveAction,
} from "@/lib/navigation/unsaved-guard";
import {
  DEFAULT_CLAIM_WINDOW_DAYS,
  type ClaimWindowDays,
} from "@/lib/reconcile/claim-deadline";
import type { ShopRecord, UserProfile } from "@/lib/db/types";
import type {
  ColumnMapping,
  DateFilterConfig,
  NormalizedOrder,
  ParsedSheetPreview,
  Platform,
  ReconciledOrder,
  UnsettledCrossCheckResult,
} from "@/lib/reconcile/types";
import type { MultiFileMergePayload } from "@/components/MultiFileWorkbench";
import { AppHeader } from "@/components/AppHeader";
import { useLocale } from "@/components/LocaleProvider";
import { dispatchNavStart } from "@/lib/ui/navigation-progress";
import { useInitialHeaderSnapshot } from "@/components/InitialHeaderProvider";
import { UploadPanel } from "@/components/UploadPanel";
import { DateFilterBar } from "@/components/DateFilterBar";
import { ShopSelectorDropdown } from "@/components/ShopSelectorDropdown";

const RedFlagsTab = dynamic(
  () => import("@/components/RedFlagsTab").then((m) => m.RedFlagsTab),
  {
    loading: () => (
      <div className="min-h-[320px] animate-pulse rounded-2xl bg-slate-200/70" />
    ),
  }
);

const SkuTab = dynamic(
  () => import("@/components/SkuTab").then((m) => m.SkuTab),
  {
    loading: () => (
      <div className="min-h-[320px] animate-pulse rounded-2xl bg-slate-200/70" />
    ),
  }
);

const TaxExportTab = dynamic(
  () => import("@/components/TaxExportTab").then((m) => m.TaxExportTab),
  {
    loading: () => (
      <div className="min-h-[320px] animate-pulse rounded-2xl bg-slate-200/70" />
    ),
  }
);

// Lazy-load heavy chart & modal chunks so "/" initial paint stays ultra-fast (<200kB)
const CashflowTab = dynamic(
  () => import("@/components/CashflowTab").then((m) => m.CashflowTab),
  {
    loading: () => (
      <div className="space-y-4 animate-pulse">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 rounded-2xl bg-slate-200/70" />
          ))}
        </div>
        <div className="h-72 rounded-2xl bg-slate-200/70" />
      </div>
    ),
  }
);

const ColumnMapperModal = dynamic(() =>
  import("@/components/ColumnMapperModal").then((m) => m.ColumnMapperModal)
);

const MultiFileWorkbench = dynamic(
  () =>
    import("@/components/MultiFileWorkbench").then(
      (m) => m.MultiFileWorkbench
    ),
  { ssr: false }
);

const OrderDetailDrawer = dynamic(() =>
  import("@/components/OrderDetailDrawer").then((m) => m.OrderDetailDrawer)
);

const AccountantLedgerTab = dynamic(
  () =>
    import("@/components/AccountantLedgerTab").then(
      (m) => m.AccountantLedgerTab
    ),
  {
    ssr: false,
    loading: () => (
      <div className="space-y-4 animate-pulse">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-20 rounded-xl bg-slate-200/70" />
          ))}
        </div>
        <div className="h-96 rounded-2xl bg-slate-200/70" />
      </div>
    ),
  }
);

type ActiveTab = "cashflow" | "flags" | "skus" | "tax" | "ledger";
type CommonParserMod = typeof import("@/lib/parsers/common");
type UnsettledMod = typeof import("@/lib/reconcile/unsettled-checker");

const SKU_STORAGE_KEY = "soisan_sku_costs_v1";

const DEFAULT_DATE_FILTER: DateFilterConfig = {
  field: "settlementDate",
  preset: "all",
  fromDate: "",
  toDate: "",
};

export function ReconciliationApp() {
  const router = useRouter();
  const initialHeader = useInitialHeaderSnapshot();
  const { locale, isEn, t } = useLocale();
  const [selectedPlatform, setSelectedPlatform] = useState<Platform>("shopee");
  const [rawBuffer, setRawBuffer] = useState<Uint8Array | null>(null);
  const [preview, setPreview] = useState<ParsedSheetPreview | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping | null>(null);
  const [parserMod, setParserMod] = useState<CommonParserMod | null>(null);
  const [unsettledMod, setUnsettledMod] = useState<UnsettledMod | null>(null);
  const [showMapper, setShowMapper] = useState(false);
  const [claimWindowDays, setClaimWindowDays] = useState<ClaimWindowDays>(
    DEFAULT_CLAIM_WINDOW_DAYS
  );
  const [pendingUnvalidatedFile, setPendingUnvalidatedFile] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Multi-file merge & staging state (Pro: 12 merge / 5 batch; Agency: 12 merge / 15 batch)
  const [stagedMultiFiles, setStagedMultiFiles] = useState<File[]>([]);
  const [stagedUnsupportedNotice, setStagedUnsupportedNotice] = useState<
    string | null
  >(null);
  const [mergedOrdersOverride, setMergedOrdersOverride] = useState<
    NormalizedOrder[] | null
  >(null);
  const [mergeMeta, setMergeMeta] = useState<{
    fileCount: number;
    fileNames: string[];
    skippedFiles: Array<{ fileName: string; reason: string }>;
    duplicateRowsSkipped: number;
    totalInputRows: number;
  } | null>(null);
  const [multiFileNotice, setMultiFileNotice] = useState<{
    message: string;
    showUpgradeLink?: boolean;
  } | null>(null);
  const [movedOrderNotice, setMovedOrderNotice] = useState<string | null>(null);

  // Optional Order Report (.xlsx / .csv) for Unsettled & >15d Held cross-check (Free for ALL tiers)
  const [orderReportBuffer, setOrderReportBuffer] = useState<Uint8Array | null>(
    null
  );
  const [orderReportName, setOrderReportName] = useState<string | null>(null);
  const [orderReportError, setOrderReportError] = useState<string | null>(null);

  // v2.0 Date Filter & Slide-Over Order Drawer state
  const [dateFilter, setDateFilter] =
    useState<DateFilterConfig>(DEFAULT_DATE_FILTER);
  const [selectedOrder, setSelectedOrder] = useState<ReconciledOrder | null>(
    null
  );

  const [activeTab, setActiveTab] = useState<ActiveTab>("cashflow");
  const [adSpend, setAdSpend] = useState<number>(0);
  const [highFeeThresholdPct, setHighFeeThresholdPct] = useState<number>(30);
  const [skuCosts, setSkuCosts] = useState<Record<string, number>>({});

  // Hydrate immediately in 0ms from SWR cache when switching back from other tabs!
  const [profile, setProfile] = useState<UserProfile | null>(() =>
    peekCachedProfile()
  );
  const [profileLoaded, setProfileLoaded] = useState<boolean>(
    () => peekCachedProfile() !== null
  );
  const [shops, setShops] = useState<ShopRecord[]>(
    () => peekCachedShops() ?? []
  );
  const [shopsLoaded, setShopsLoaded] = useState<boolean>(
    () => peekCachedShops() !== null
  );
  const [selectedShopId, setSelectedShopId] = useState<string>("");
  const [saving, setSaving] = useState(false);
  const [savedSessionId, setSavedSessionId] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [showLeaveConfirm, setShowLeaveConfirm] = useState(false);
  const [pendingLeaveAction, setPendingLeaveAction] =
    useState<PendingLeaveAction | null>(null);
  const [multiFileGuard, setMultiFileGuard] =
    useState<MultiFileGuardState | null>(null);
  const historyGuardPushedRef = useRef(false);
  const allowNextPopExitRef = useRef(false);
  const [savedBackNotice, setSavedBackNotice] = useState<string | null>(null);
  const [signedOutBanner, setSignedOutBanner] = useState<
    "manual" | "session_ended" | null
  >(null);

  useEffect(() => {
    let active = true;
    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.get("signedOut") === "1") {
      setSignedOutBanner("manual");
      window.history.replaceState(null, "", "/");
      window.setTimeout(() => {
        if (active) setSignedOutBanner(null);
      }, 5000);
    } else if (urlParams.get("sessionEnded") === "1") {
      setSignedOutBanner("session_ended");
      window.history.replaceState(null, "", "/");
      window.setTimeout(() => {
        if (active) setSignedOutBanner(null);
      }, 7000);
    }
    const initialShopId = urlParams.get("shopId") ?? "";
    const initialPlatform = urlParams.get("platform");
    if (initialPlatform === "shopee" || initialPlatform === "tiktok") {
      setSelectedPlatform(initialPlatform);
    }

    void Promise.all([getCurrentProfile(), listShops()]).then(([p, s]) => {
      if (!active) return;
      setProfile(p);
      setProfileLoaded(true);
      setShops(s);
      setShopsLoaded(true);
      if (initialShopId && s.some((shop) => shop.id === initialShopId)) {
        setSelectedShopId(initialShopId);
      }
    });

    try {
      const saved = window.localStorage.getItem(SKU_STORAGE_KEY);
      if (saved) {
        setSkuCosts(JSON.parse(saved) as Record<string, number>);
      }
    } catch {
      // Ignore storage errors
    }
    return () => {
      active = false;
    };
  }, []);

  // Sync profile live if plan expires to the second or profile is edited in /profile
  useEffect(() => {
    const onUpdated = (event: Event) => {
      const next = (event as CustomEvent<UserProfile | null>).detail ?? null;
      setProfile(next);
    };
    window.addEventListener("soisan-profile-updated", onUpdated);
    return () =>
      window.removeEventListener("soisan-profile-updated", onUpdated);
  }, []);

  // Load shop-specific SKU costs when user switches shop
  useEffect(() => {
    if (!selectedShopId) return;
    let active = true;
    void getShopSkuCosts(selectedShopId).then((shopCosts) => {
      if (active && Object.keys(shopCosts).length > 0) {
        setSkuCosts((prev) => ({ ...prev, ...shopCosts }));
      }
    });
    return () => {
      active = false;
    };
  }, [selectedShopId]);

  const skuSyncTimerRef = useRef<number | null>(null);
  const pendingSkuSyncRef = useRef<{
    costs: Record<string, number>;
    shopId: string;
    canCloudSync: boolean;
  } | null>(null);

  const flushSkuPersist = () => {
    if (skuSyncTimerRef.current !== null) {
      window.clearTimeout(skuSyncTimerRef.current);
      skuSyncTimerRef.current = null;
    }
    const pending = pendingSkuSyncRef.current;
    if (!pending) return;
    pendingSkuSyncRef.current = null;
    try {
      window.localStorage.setItem(SKU_STORAGE_KEY, JSON.stringify(pending.costs));
    } catch {
      // Ignore storage errors
    }
    if (pending.shopId && pending.canCloudSync) {
      void upsertShopSkuCosts(pending.shopId, pending.costs);
    }
  };

  useEffect(() => {
    return () => {
      flushSkuPersist();
    };
  }, []);

  const persistSkuCosts = (next: Record<string, number>) => {
    setSkuCosts(next);
    pendingSkuSyncRef.current = {
      costs: next,
      shopId: selectedShopId,
      canCloudSync: canAccessPlanFeature(
        profile?.planTier,
        profile?.role,
        "canSaveShopSkuCogs"
      ),
    };
    if (skuSyncTimerRef.current !== null) {
      window.clearTimeout(skuSyncTimerRef.current);
    }
    skuSyncTimerRef.current = window.setTimeout(() => {
      flushSkuPersist();
    }, 400);
  };

  const loadWorkbookBytes = async (
    bytes: Uint8Array,
    fileName: string,
    platformHint: Platform,
    sampleCostsToInject?: Record<string, number>
  ) => {
    try {
      setErrorMessage(null);
      setSavedSessionId(null);
      setSaveError(null);
      setShowLeaveConfirm(false);
      setSavedBackNotice(null);
      setMovedOrderNotice(null);
      setMergedOrdersOverride(null);
      setMergeMeta(null);
      setStagedMultiFiles([]);
      setStagedUnsupportedNotice(null);
      setDateFilter(DEFAULT_DATE_FILTER);
      setSelectedOrder(null);

      const commonMod = parserMod ?? (await import("@/lib/parsers/common"));
      const parsed = commonMod.parseExcelWorkbook(
        bytes,
        fileName,
        platformHint
      );
      if (parsed.rawRows.length === 0) {
        setErrorMessage(t.errors.emptyExcelFile);
        return;
      }

      const activeShop = shops.find((s) => s.id === selectedShopId) ?? null;
      const { mapping: resolvedMapping } = applySavedShopColumnMap(
        parsed.suggestedMapping,
        activeShop?.customColumnMap,
        parsed.headers
      );

      setParserMod(commonMod);
      setRawBuffer(bytes);
      setPreview(parsed);
      setSelectedPlatform(parsed.detectedPlatform);
      setMapping(resolvedMapping);
      setActiveTab("cashflow");

      if (sampleCostsToInject) {
        persistSkuCosts({ ...skuCosts, ...sampleCostsToInject });
        setAdSpend(250000);
      }

      const initialSummary = getMapperSummary(resolvedMapping);
      setPendingUnvalidatedFile(!initialSummary.isValid);
      setShowMapper(!initialSummary.isValid);
    } catch (err) {
      setErrorMessage(
        isEn
          ? `Unable to read Excel file: ${err instanceof Error ? err.message : "Invalid format"}`
          : `Không thể đọc file Excel: ${err instanceof Error ? err.message : "Định dạng không hợp lệ"}`
      );
    }
  };

  const handleFileSelected = async (file: File, platform: Platform) => {
    setMultiFileNotice(null);
    if (!isSupportedSpreadsheetFileName(file.name)) {
      setErrorMessage(
        isEn
          ? `File format "${file.name}" is not supported. Please choose an Excel/CSV file (.xlsx, .xls, .csv) exported from Seller Center.`
          : `Định dạng file "${file.name}" không được hỗ trợ. Vui lòng chọn file Excel/CSV (.xlsx, .xls, .csv) xuất từ sàn.`
      );
      return;
    }
    const buffer = await file.arrayBuffer();
    await loadWorkbookBytes(new Uint8Array(buffer), file.name, platform);
  };

  const effectiveTierForUi =
    profile?.planTier ?? (!profileLoaded ? initialHeader?.t : undefined);
  const effectiveRoleForUi =
    profile?.role ?? (!profileLoaded ? initialHeader?.r : undefined);

  const multiFileLimits = useMemo(
    () => getMultiFileLimits(effectiveTierForUi, effectiveRoleForUi),
    [effectiveTierForUi, effectiveRoleForUi]
  );

  const handleMultipleFilesSelected = async (
    incomingFiles: File[],
    platform: Platform
  ) => {
    setErrorMessage(null);
    setMultiFileNotice(null);

    const { supported, unsupportedNames } =
      filterSupportedSpreadsheetFiles(incomingFiles);

    if (supported.length === 0) {
      setErrorMessage(t.errors.unsupportedFileFormat);
      return;
    }

    if (supported.length === 1) {
      await handleFileSelected(supported[0], platform);
      if (unsupportedNames.length > 0) {
        setMultiFileNotice({
          message: isEn
            ? `Skipped ${unsupportedNames.length} unsupported file(s) (${unsupportedNames.slice(0, 2).join(", ")}).`
            : `Đã bỏ qua ${unsupportedNames.length} file không phải Excel/CSV (${unsupportedNames.slice(0, 2).join(", ")}).`,
        });
      }
      return;
    }

    // Free users: immediately audit the first file + show a clear upgrade prompt
    if (!multiFileLimits.canMultiFile) {
      await handleFileSelected(supported[0], platform);
      setMultiFileNotice({
        message: isEn
          ? `You selected ${supported.length} files. Free plan supports 1 file/run — opened the first file ("${supported[0].name}"). Upgrade to Pro or Agency to merge up to ${PLANS.pro.maxMergeFiles} files or batch-run multiple shops.`
          : `Bạn vừa chọn ${supported.length} file. Gói Miễn phí chỉ hỗ trợ đối soát 1 file/lần — hệ thống đã mở file đầu tiên ("${supported[0].name}"). Nâng cấp Pro hoặc Agency để gộp tối đa ${PLANS.pro.maxMergeFiles} file hoặc chạy hàng loạt nhiều shop.`,
        showUpgradeLink: true,
      });
      return;
    }

    setStagedUnsupportedNotice(
      unsupportedNames.length > 0
        ? isEn
          ? `Skipped ${unsupportedNames.length} unsupported file(s) (only .xlsx, .xls, .csv): ${unsupportedNames.slice(0, 3).join(", ")}`
          : `Đã bỏ qua ${unsupportedNames.length} file không hỗ trợ (chỉ nhận .xlsx, .xls, .csv): ${unsupportedNames.slice(0, 3).join(", ")}`
        : null
    );
    setStagedMultiFiles(supported);
  };

  const handleMergeComplete = (payload: MultiFileMergePayload) => {
    const emptyMapping: ColumnMapping = {
      orderId: null,
      skuCode: null,
      productName: null,
      quantity: null,
      orderDate: null,
      completedDate: null,
      settlementDate: null,
      orderStatus: null,
      gmv: null,
      sellerVoucher: null,
      sellerCoinCashback: null,
      returnFee: null,
      platformSubsidy: null,
      platformFeeFixed: null,
      platformFeePayment: null,
      platformFeeService: null,
      platformFeeInfra: null,
      affiliateFee: null,
      shippingDiff: null,
      taxWithheld: null,
      netPayout: null,
    };

    setErrorMessage(null);
    setSavedSessionId(null);
    setSaveError(null);
    setShowLeaveConfirm(false);
    setPendingUnvalidatedFile(false);
    setShowMapper(false);
    setSavedBackNotice(null);
    setMultiFileNotice(null);
    setDateFilter(DEFAULT_DATE_FILTER);
    setSelectedOrder(null);
    setRawBuffer(null);
    setMapping(emptyMapping);
    setSelectedPlatform(payload.platform);
    setSelectedShopId(payload.shopId);
    setMergedOrdersOverride(payload.orders);
    setMergeMeta({
      fileCount: payload.fileNames.length,
      fileNames: payload.fileNames,
      skippedFiles: payload.skippedFiles,
      duplicateRowsSkipped: payload.duplicateRowsSkipped,
      totalInputRows: payload.totalInputRows,
    });
    setPreview({
      fileName: payload.fileName,
      sheetName: "Merged",
      allSheetNames: ["Merged"],
      detectedPlatform: payload.platform,
      headerRowIndex: 0,
      headers: payload.headers,
      rawRows: payload.rawRows,
      suggestedMapping: emptyMapping,
    });
    setStagedMultiFiles([]);
    setStagedUnsupportedNotice(null);
    setActiveTab("cashflow");
  };

  const handleOrderReportFile = async (file: File | null) => {
    if (!file) {
      setOrderReportBuffer(null);
      setOrderReportName(null);
      setOrderReportError(null);
      return;
    }
    if (!isSupportedSpreadsheetFileName(file.name)) {
      const msg = isEn
        ? `Order Report "${file.name}" format is not supported (only .xlsx, .xls, .csv).`
        : `Định dạng File Đơn hàng "${file.name}" không được hỗ trợ (chỉ nhận .xlsx, .xls, .csv).`;
      setOrderReportError(msg);
      if (!preview) {
        setErrorMessage(msg);
      }
      return;
    }
    try {
      const [buffer, checkerMod] = await Promise.all([
        file.arrayBuffer(),
        unsettledMod
          ? Promise.resolve(unsettledMod)
          : import("@/lib/reconcile/unsettled-checker"),
      ]);
      const bytes = new Uint8Array(buffer);
      // Eagerly validate Order Report before replacing any active state so corrupt/invalid files show a clear error!
      checkerMod.analyzeUnsettledOrders({
        orderReportData: bytes,
        fileName: file.name,
        settledOrderIds: new Set(allNormalizedOrders.map((o) => o.orderId)),
        platform: selectedPlatform,
        locale,
      });
      setUnsettledMod(checkerMod);
      setOrderReportBuffer(bytes);
      setOrderReportName(file.name);
      setOrderReportError(null);
      setErrorMessage(null);
    } catch (err) {
      const msg = isEn
        ? `Unable to read Order Report "${file.name}": ${err instanceof Error ? err.message : "Invalid format"}`
        : `Không thể đọc File Đơn hàng "${file.name}": ${err instanceof Error ? err.message : "Định dạng không hợp lệ"}`;
      setOrderReportError(msg);
      if (!preview) {
        setErrorMessage(msg);
      }
    }
  };

  const handleLoadSample = async (platform: Platform) => {
    const [genMod, checkerMod] = await Promise.all([
      import("@/lib/samples/generator"),
      unsettledMod
        ? Promise.resolve(unsettledMod)
        : import("@/lib/reconcile/unsettled-checker"),
    ]);

    const bytes =
      platform === "shopee"
        ? genMod.generateShopeeSampleWorkbookBytes(true)
        : genMod.generateTikTokSampleWorkbookBytes(true);
    const fileName =
      platform === "shopee"
        ? "Mau_DoanhThu_Shopee_VN_Thang11.xlsx"
        : "Mau_Settlement_TikTokShop_VN_Thang11.xlsx";

    const sampleOrderBytes = genMod.generateSampleOrderReportBytes(platform);
    const sampleOrderName =
      platform === "shopee"
        ? "Mau_DanhSach_DonHang_Shopee_VN.xlsx"
        : "Mau_OrderList_TikTokShop_VN.xlsx";
    setUnsettledMod(checkerMod);
    setOrderReportBuffer(sampleOrderBytes);
    setOrderReportName(sampleOrderName);

    await loadWorkbookBytes(
      bytes,
      fileName,
      platform,
      genMod.SAMPLE_SKU_COSTS
    );
  };

  const handleChangeSheet = async (sheetName: string) => {
    if (!rawBuffer || !preview) return;
    const commonMod = parserMod ?? (await import("@/lib/parsers/common"));
    setParserMod(commonMod);
    const reparsed = commonMod.parseExcelWorkbook(
      rawBuffer,
      preview.fileName,
      selectedPlatform,
      sheetName
    );
    const activeShop = shops.find((s) => s.id === selectedShopId) ?? null;
    const { mapping: resolvedMapping } = applySavedShopColumnMap(
      reparsed.suggestedMapping,
      activeShop?.customColumnMap,
      reparsed.headers
    );
    setPreview(reparsed);
    setMapping(resolvedMapping);
    setSavedSessionId(null);
  };

  const isPaidPlan =
    profile?.role === "superadmin" ||
    profile?.planTier === "pro" ||
    profile?.planTier === "agency";

  const freeOrderCap = isPaidPlan ? null : PLANS.free.monthlyOrderLimit;

  const whiteLabelBrand =
    profile?.role === "superadmin" || profile?.planTier === "agency"
      ? profile?.agencyBrandName
      : undefined;

  const allNormalizedOrders = useMemo(() => {
    if (mergedOrdersOverride) return mergedOrdersOverride;
    if (!preview || !mapping || !parserMod) return [];
    return parserMod.extractNormalizedOrders(
      preview.rawRows,
      mapping,
      selectedPlatform
    );
  }, [mergedOrdersOverride, preview, mapping, parserMod, selectedPlatform]);

  const deferredAdSpend = useDeferredValue(adSpend);
  const deferredHighFeeThresholdPct = useDeferredValue(highFeeThresholdPct);
  const deferredSkuCosts = useDeferredValue(skuCosts);

  // Full period result (used when saving session to Cloud & reused directly when preset === "all"!)
  const fullResult = useMemo(() => {
    if (!preview) return null;
    if (!mergedOrdersOverride && (!mapping || !parserMod)) return null;
    return reconcileOrders(allNormalizedOrders, {
      platform: selectedPlatform,
      highFeeRatioThreshold: deferredHighFeeThresholdPct / 100,
      adSpend: deferredAdSpend,
      skuCosts: deferredSkuCosts,
      guestRowLimit: freeOrderCap,
      dateField: dateFilter.field,
      locale,
    });
  }, [
    preview,
    mergedOrdersOverride,
    mapping,
    parserMod,
    allNormalizedOrders,
    selectedPlatform,
    deferredHighFeeThresholdPct,
    deferredAdSpend,
    deferredSkuCosts,
    freeOrderCap,
    dateFilter.field,
    locale,
  ]);

  // Active view result: zero duplicate work when viewing full period or empty custom range!
  const result = useMemo(() => {
    if (!preview || !fullResult) return null;
    if (!mergedOrdersOverride && (!mapping || !parserMod)) return null;
    if (
      dateFilter.preset === "all" ||
      (dateFilter.preset === "custom" &&
        !dateFilter.fromDate &&
        !dateFilter.toDate)
    ) {
      return fullResult;
    }
    const guestCap = freeOrderCap;
    const cappedOrders =
      guestCap !== null && allNormalizedOrders.length > guestCap
        ? allNormalizedOrders.slice(0, guestCap)
        : allNormalizedOrders;
    const dateFiltered = filterOrdersByDateRange(cappedOrders, dateFilter);
    const computed = reconcileOrders(dateFiltered, {
      platform: selectedPlatform,
      highFeeRatioThreshold: deferredHighFeeThresholdPct / 100,
      adSpend: deferredAdSpend,
      skuCosts: deferredSkuCosts,
      guestRowLimit: null,
      dateField: dateFilter.field,
      locale,
    });
    if (guestCap !== null && allNormalizedOrders.length > guestCap) {
      return {
        ...computed,
        summary: {
          ...computed.summary,
          truncatedByGuestLimit: true,
          originalRowCount: allNormalizedOrders.length,
        },
      };
    }
    return computed;
  }, [
    preview,
    mergedOrdersOverride,
    mapping,
    parserMod,
    fullResult,
    allNormalizedOrders,
    selectedPlatform,
    deferredHighFeeThresholdPct,
    deferredAdSpend,
    deferredSkuCosts,
    freeOrderCap,
    dateFilter,
    locale,
  ]);

  const settlementReferenceDate = useMemo(() => {
    let maxDate = "";
    for (const o of allNormalizedOrders) {
      const d = o.settlementDate || o.orderDate;
      if (d && d > maxDate) maxDate = d;
    }
    return maxDate || undefined;
  }, [allNormalizedOrders]);

  const isDateFiltered =
    dateFilter.preset !== "all" &&
    (dateFilter.preset !== "custom" ||
      Boolean(dateFilter.fromDate || dateFilter.toDate));

  // Feature #4: Cross-check optional Order Report against ALL settled Order IDs in the file
  const unsettledResult = useMemo<UnsettledCrossCheckResult | null>(() => {
    if (
      !orderReportBuffer ||
      !orderReportName ||
      !unsettledMod ||
      allNormalizedOrders.length === 0
    ) {
      return null;
    }
    try {
      const settledIds = new Set(allNormalizedOrders.map((o) => o.orderId));
      return unsettledMod.analyzeUnsettledOrders({
        orderReportData: orderReportBuffer,
        fileName: orderReportName,
        settledOrderIds: settledIds,
        platform: selectedPlatform,
        referenceDateIso: settlementReferenceDate,
        locale,
      });
    } catch {
      return null;
    }
  }, [
    orderReportBuffer,
    orderReportName,
    unsettledMod,
    allNormalizedOrders,
    selectedPlatform,
    settlementReferenceDate,
    locale,
  ]);

  const handleUpdateSkuCost = (skuCode: string, cost: number | null) => {
    const next = { ...skuCosts };
    if (cost === null) {
      delete next[skuCode];
    } else {
      next[skuCode] = cost;
    }
    persistSkuCosts(next);
  };

  const handleSaveSession = async (): Promise<boolean> => {
    if (!preview || !fullResult) return false;
    if (fullResult.summary.totalOrders === 0) {
      setSaveError(t.reconcile.zeroOrdersSaveError);
      return false;
    }
    flushSkuPersist();
    setSaving(true);
    setSaveError(null);
    try {
      const selectedShop = shops.find((s) => s.id === selectedShopId);
      const saved = await saveAuditSession({
        shopId: selectedShop?.id ?? null,
        shopName: selectedShop?.name,
        fileName: preview.fileName,
        result: fullResult,
      });
      // Sync SKU costs & product names into the selected shop automatically (Pro/Agency)
      if (
        selectedShop &&
        canAccessPlanFeature(
          profile?.planTier,
          profile?.role,
          "canSaveShopSkuCogs"
        )
      ) {
        const shopCostsToSync: Record<string, number> = {};
        const productNamesToSync: Record<string, string> = {};
        for (const sku of fullResult.skuSummaries) {
          productNamesToSync[sku.skuCode] = sku.productName;
          if (sku.cogsUnit !== null) {
            shopCostsToSync[sku.skuCode] = sku.cogsUnit;
          }
        }
        if (Object.keys(shopCostsToSync).length > 0) {
          await upsertShopSkuCosts(
            selectedShop.id,
            shopCostsToSync,
            productNamesToSync
          );
        }
      }
      setSavedSessionId(saved.id);
      return true;
    } catch (err) {
      setSaveError(
        err instanceof Error ? err.message : "Không thể lưu phiên đối soát."
      );
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    flushSkuPersist();
    setPreview(null);
    setMapping(null);
    setRawBuffer(null);
    setPendingUnvalidatedFile(false);
    setShowMapper(false);
    setMergedOrdersOverride(null);
    setMergeMeta(null);
    setStagedMultiFiles([]);
    setStagedUnsupportedNotice(null);
    setMultiFileNotice(null);
    setOrderReportBuffer(null);
    setOrderReportName(null);
    setOrderReportError(null);
    setDateFilter(DEFAULT_DATE_FILTER);
    setSelectedOrder(null);
    setErrorMessage(null);
    setAdSpend(0);
    setSavedSessionId(null);
    setSaveError(null);
    setShowLeaveConfirm(false);
    setPendingLeaveAction(null);
    setMultiFileGuard(null);
  };

  const handleMoveCurrentFileToOrderReport = async () => {
    if (!rawBuffer || !preview) return;
    const movedBuffer = rawBuffer;
    const movedName = preview.fileName;
    const checkerMod =
      unsettledMod ?? (await import("@/lib/reconcile/unsettled-checker"));
    setUnsettledMod(checkerMod);
    setShowMapper(false);
    handleReset();
    setOrderReportBuffer(movedBuffer);
    setOrderReportName(movedName);
      setMovedOrderNotice(
        isEn
          ? `Moved "${movedName}" to the Order Report slot (Catch >15d held payouts). Now drop your Revenue / Settlement file below!`
          : `Đã chuyển "${movedName}" sang ô File Đơn hàng (Bắt đơn giam tiền >15 ngày). Giờ bạn hãy thả File Doanh thu / Quyết toán vào khung bên dưới!`
      );
  };

  const hasUnsavedSingleSession = Boolean(
    preview && !pendingUnvalidatedFile && fullResult && !savedSessionId
  );
  const hasActiveMultiFileWork = Boolean(
    stagedMultiFiles.length > 0 && shouldGuardMultiFileWork(multiFileGuard)
  );
  const needsLeaveGuard = hasUnsavedSingleSession || hasActiveMultiFileWork;

  const pendingTargetLabel =
    pendingLeaveAction?.kind === "navigate"
      ? getRouteDisplayName(pendingLeaveAction.href, locale)
      : pendingLeaveAction?.kind === "browser-back"
        ? isEn
          ? "previous page"
          : "trang trước"
        : isEn
          ? "Audit Home"
          : "trang soi file";

  const pushHistorySentinelIfNeeded = () => {
    if (typeof window === "undefined" || historyGuardPushedRef.current) return;
    window.history.pushState(
      buildGuardedHistoryState(window.history.state),
      "",
      window.location.href
    );
    historyGuardPushedRef.current = true;
  };

  const clearMultiFileState = () => {
    setStagedMultiFiles([]);
    setStagedUnsupportedNotice(null);
    setMultiFileGuard(null);
    setShowLeaveConfirm(false);
    setPendingLeaveAction(null);
  };

  const handleCancelMultiFile = () => {
    if (hasActiveMultiFileWork) {
      setPendingLeaveAction({ kind: "reset" });
      setShowLeaveConfirm(true);
      return;
    }
    clearMultiFileState();
  };

  const dismissLeaveConfirm = () => {
    if (saving) return;
    setShowLeaveConfirm(false);
    setPendingLeaveAction(null);
    if (needsLeaveGuard) {
      pushHistorySentinelIfNeeded();
    }
  };

  const handleRequestBack = () => {
    if (!preview) return;
    if (hasUnsavedSingleSession) {
      setPendingLeaveAction({ kind: "reset" });
      setShowLeaveConfirm(true);
      return;
    }
    handleReset();
  };

  const handleAttemptNavigate = (href: string): boolean => {
    if (!needsLeaveGuard) return true;
    setPendingLeaveAction(
      href === "/" ? { kind: "reset" } : { kind: "navigate", href }
    );
    setShowLeaveConfirm(true);
    return false;
  };

  const handleConfirmLeaveWithoutSaving = () => {
    const action = pendingLeaveAction;
    if (action?.kind === "navigate") {
      // Avoid racing history.back() cleanup with router.push()
      historyGuardPushedRef.current = false;
      handleReset();
      dispatchNavStart(action.href);
      router.push(action.href);
      return;
    }

    if (action?.kind === "browser-back") {
      handleReset();
      allowNextPopExitRef.current = true;
      window.history.back();
      return;
    }

    handleReset();
  };

  const handleSaveAndLeave = async () => {
    const fileLabel = preview?.fileName ?? "phiên đối soát";
    const action = pendingLeaveAction;
    const ok = await handleSaveSession();
    if (ok) {
      if (action?.kind === "navigate") {
        historyGuardPushedRef.current = false;
        handleReset();
        dispatchNavStart(action.href);
        router.push(action.href);
        return;
      }
      if (action?.kind === "browser-back") {
        handleReset();
        allowNextPopExitRef.current = true;
        window.history.back();
        return;
      }
      handleReset();
      setSavedBackNotice(
        isEn
          ? `Saved "${fileLabel}" to your Reconciliation History!`
          : `Đã lưu phiên "${fileLabel}" vào Lịch sử đối soát thành công!`
      );
      window.setTimeout(() => setSavedBackNotice(null), 5000);
    } else {
      setShowLeaveConfirm(false);
      setPendingLeaveAction(null);
    }
  };

  useEffect(() => {
    if (!showLeaveConfirm) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !saving) {
        setShowLeaveConfirm(false);
        setPendingLeaveAction(null);
        if (needsLeaveGuard) {
          pushHistorySentinelIfNeeded();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showLeaveConfirm, saving, needsLeaveGuard]);

  useEffect(() => {
    if (!needsLeaveGuard) {
      if (
        historyGuardPushedRef.current &&
        typeof window !== "undefined" &&
        hasUnsavedHistorySentinel(window.history.state)
      ) {
        allowNextPopExitRef.current = true;
        historyGuardPushedRef.current = false;
        window.history.back();
      } else {
        historyGuardPushedRef.current = false;
      }
      return;
    }

    pushHistorySentinelIfNeeded();

    const handlePopState = () => {
      if (allowNextPopExitRef.current) {
        allowNextPopExitRef.current = false;
        return;
      }
      historyGuardPushedRef.current = false;
      setPendingLeaveAction({ kind: "browser-back" });
      setShowLeaveConfirm(true);
    };

    const handleDocumentClick = (e: MouseEvent) => {
      const targetEl =
        e.target instanceof Element
          ? e.target
          : e.target instanceof Node
            ? e.target.parentElement
            : null;
      const anchor = targetEl?.closest("a[href]");
      if (!(anchor instanceof HTMLAnchorElement)) return;
      if (anchor.closest('[data-header-nav-guarded="true"]')) return;

      const interceptHref = shouldInterceptAnchorClick({
        href: anchor.getAttribute("href"),
        target: anchor.getAttribute("target"),
        hasDownloadAttr: anchor.hasAttribute("download"),
        defaultPrevented: e.defaultPrevented,
        button: e.button,
        metaKey: e.metaKey,
        ctrlKey: e.ctrlKey,
        shiftKey: e.shiftKey,
        altKey: e.altKey,
        currentOrigin: window.location.origin,
      });

      if (!interceptHref) return;

      e.preventDefault();
      e.stopPropagation();
      setPendingLeaveAction(
        interceptHref === "/"
          ? { kind: "reset" }
          : { kind: "navigate", href: interceptHref }
      );
      setShowLeaveConfirm(true);
    };

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };

    window.addEventListener("popstate", handlePopState);
    document.addEventListener("click", handleDocumentClick, true);
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => {
      window.removeEventListener("popstate", handlePopState);
      document.removeEventListener("click", handleDocumentClick, true);
      window.removeEventListener("beforeunload", handleBeforeUnload);
    };
  }, [needsLeaveGuard]);

  const headerActions =
    preview && !mergeMeta && !pendingUnvalidatedFile ? (
      <button
        type="button"
        onClick={() => setShowMapper(true)}
        aria-label={t.reconcile.editColumnsAria}
        title={t.reconcile.editColumnsTitle}
        className="inline-flex min-h-[36px] min-w-[36px] shrink-0 items-center justify-center gap-1.5 rounded-lg border border-indigo-300 bg-indigo-50 px-2 py-1.5 text-xs font-bold text-indigo-700 shadow-2xs transition hover:border-indigo-400 hover:bg-indigo-100 sm:min-h-0 sm:min-w-0 sm:px-3"
      >
        <Table2 className="h-3.5 w-3.5 shrink-0" />
        <span className="hidden sm:inline">{t.reconcile.editColumns}</span>
      </button>
    ) : null;

  const totalActionableFlagsBadge = result
    ? result.summary.flaggedOrdersCount +
      (unsettledResult?.overdueHeldCount ?? 0)
    : 0;

  return (
    <div data-soisan-route="/" className="min-h-screen bg-slate-50 pb-16">
      <AppHeader
        rightSlot={headerActions}
        onHomeClick={
          preview && !pendingUnvalidatedFile
            ? handleRequestBack
            : stagedMultiFiles.length > 0
              ? handleCancelMultiFile
              : undefined
        }
        onBeforeNavigate={needsLeaveGuard ? handleAttemptNavigate : undefined}
      />

      {movedOrderNotice && !preview && (
        <div className="mx-auto max-w-3xl px-4 pt-4">
          <div className="flex items-center justify-between gap-3 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-xs font-bold text-indigo-950 shadow-xs">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-indigo-600" />
              <span>{movedOrderNotice}</span>
            </div>
              <button
                type="button"
                onClick={() => setMovedOrderNotice(null)}
                className="rounded-lg px-2 py-0.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100"
              >
                {t.common.close}
              </button>
            </div>
          </div>
        )}

      {savedBackNotice && (
        <div className="mx-auto max-w-4xl px-4 pt-4">
          <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-xs font-bold text-emerald-900 shadow-xs">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              <span>{savedBackNotice}</span>
            </div>
            <div className="flex items-center gap-2">
              <Link
                href="/dashboard"
                prefetch={false}
                className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-700"
              >
                {isEn ? "View History" : "Xem lịch sử"}
              </Link>
              <button
                type="button"
                onClick={() => setSavedBackNotice(null)}
                className="rounded-lg px-2 py-0.5 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100"
              >
                {t.common.close}
              </button>
            </div>
          </div>
        </div>
      )}

      {signedOutBanner && (
        <div className="mx-auto max-w-4xl px-4 pt-4">
          <div
            className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs font-bold shadow-xs ${
              signedOutBanner === "manual"
                ? "border-emerald-300 bg-emerald-50 text-emerald-900"
                : "border-amber-300 bg-amber-50 text-amber-900"
            }`}
          >
            <div className="flex items-center gap-2">
              <CheckCircle2
                className={`h-4 w-4 shrink-0 ${
                  signedOutBanner === "manual"
                    ? "text-emerald-600"
                    : "text-amber-600"
                }`}
              />
              <span>
                {signedOutBanner === "manual"
                  ? isEn
                    ? "Signed out safely & cleared all session data from this browser."
                    : "Đã đăng xuất an toàn & làm mới sạch toàn bộ phiên làm việc — dữ liệu tài khoản trước đã được xóa khỏi trình duyệt!"
                  : isEn
                    ? "Your previous session closed automatically when you left the browser. Sign in again to sync with Cloud."
                    : "Phiên đăng nhập trước đã tự động đóng khi bạn thoát trang hoặc tắt trình duyệt. Hãy đăng nhập lại nếu bạn muốn đồng bộ Cloud."}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setSignedOutBanner(null)}
              className={`rounded-lg px-2 py-0.5 text-[11px] font-semibold ${
                signedOutBanner === "manual"
                  ? "text-emerald-700 hover:bg-emerald-100"
                  : "text-amber-800 hover:bg-amber-100"
              }`}
            >
              {t.common.close}
            </button>
          </div>
        </div>
      )}

      {stagedMultiFiles.length > 0 ? (
        <MultiFileWorkbench
          initialFiles={stagedMultiFiles}
          initialPlatform={selectedPlatform}
          shops={shops}
          initialShopId={selectedShopId}
          limits={multiFileLimits}
          isProTier={
            profile?.role !== "superadmin" && profile?.planTier === "pro"
          }
          unsupportedNotice={stagedUnsupportedNotice}
          onGuardStateChange={setMultiFileGuard}
          onCancel={handleCancelMultiFile}
          onMergeComplete={handleMergeComplete}
          onOpenSingleFile={(file, platform, shopId) => {
            setSelectedShopId(shopId);
            setSelectedPlatform(platform);
            setStagedMultiFiles([]);
            setStagedUnsupportedNotice(null);
            void handleFileSelected(file, platform);
          }}
        />
      ) : !preview || pendingUnvalidatedFile || !result || !fullResult ? (
        <UploadPanel
          selectedPlatform={selectedPlatform}
          onSelectPlatform={setSelectedPlatform}
          shops={shops}
          selectedShopId={selectedShopId}
          onSelectShopId={(nextId) => {
            setSelectedShopId(nextId);
            const found = shops.find((s) => s.id === nextId);
            if (found) setSelectedPlatform(found.platform);
          }}
          isLoggedIn={Boolean(profile || (!profileLoaded && initialHeader))}
          shopsLoading={
            Boolean(initialHeader) && !shopsLoaded && shops.length === 0
          }
          canMultiFile={multiFileLimits.canMultiFile}
          maxMergeFiles={multiFileLimits.maxMergeFiles}
          maxBatchFiles={multiFileLimits.maxBatchFiles}
          onFileSelected={(file, platform) =>
            void handleFileSelected(file, platform)
          }
          onMultipleFilesSelected={(files, platform) =>
            void handleMultipleFilesSelected(files, platform)
          }
          onOrderReportSelected={(file) => void handleOrderReportFile(file)}
          stagedOrderReportName={orderReportName}
          onLoadSample={(p) => void handleLoadSample(p)}
          errorMessage={errorMessage}
        />
      ) : (
        <main className="mx-auto max-w-7xl overflow-x-clip px-4 pt-4 sm:px-6">
          {/* Unified Single-Row Workspace Toolbar (Back + File Metadata + Shop + Save CTA) */}
          <div className="mb-3 flex flex-col justify-between gap-2.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs shadow-2xs lg:flex-row lg:items-center">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={handleRequestBack}
                className="group inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 transition hover:border-slate-900 hover:bg-slate-900 hover:text-white sm:min-h-0 sm:px-2.5"
              >
                <ArrowLeft className="h-3.5 w-3.5 transition group-hover:-translate-x-0.5" />
                <span>{t.reconcile.backToUpload}</span>
              </button>

              {!mergeMeta && (
                <button
                  type="button"
                  onClick={() => setShowMapper(true)}
                  className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-lg border border-indigo-300 bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-700 shadow-2xs transition hover:border-indigo-400 hover:bg-indigo-100 sm:hidden"
                >
                  <Table2 className="h-3.5 w-3.5 shrink-0" />
                  <span>{t.reconcile.editColumns}</span>
                </button>
              )}

              <span className="hidden h-4 w-px bg-slate-200 sm:inline-block" />

              <span
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-bold ${
                  selectedPlatform === "shopee"
                    ? "border-orange-200 bg-orange-50 text-orange-700"
                    : "border-slate-200 bg-slate-100 text-slate-800"
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    selectedPlatform === "shopee"
                      ? "bg-orange-500"
                      : "bg-slate-900"
                  }`}
                />
                {selectedPlatform === "shopee" ? "Shopee" : "TikTok Shop"}
              </span>

              <span
                title={
                  mergeMeta
                    ? `${isEn ? "Merged" : "Đã gộp"} ${mergeMeta.fileCount} ${t.common.filesUnit}: ${mergeMeta.fileNames.join(", ")}`
                    : preview.fileName
                }
                className="max-w-[210px] truncate font-bold text-slate-900 sm:max-w-[280px]"
              >
                {preview.fileName}
              </span>

              {mergeMeta && (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-800">
                  <Layers className="h-3 w-3" />
                  {isEn ? "Merged" : "Gộp"} {mergeMeta.fileCount}{" "}
                  {t.common.filesUnit}
                  {mergeMeta.duplicateRowsSkipped > 0
                    ? isEn
                      ? ` • Deduped ${mergeMeta.duplicateRowsSkipped} rows`
                      : ` • Lọc ${mergeMeta.duplicateRowsSkipped} dòng trùng`
                    : ""}
                </span>
              )}

              <span className="hidden text-slate-300 sm:inline">•</span>
              <span className="text-[11px] text-slate-500">
                {result.summary.periodStart || "N/A"} →{" "}
                {result.summary.periodEnd || "N/A"}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {shops.length > 0 && (
                <ShopSelectorDropdown
                  shops={shops}
                  selectedShopId={selectedShopId}
                  onSelect={(nextId) => setSelectedShopId(nextId)}
                  emptyLabel={t.upload.sharedDefault}
                  ariaLabel={t.upload.selectShopAria}
                  compact
                />
              )}

              {savedSessionId ? (
                <Link
                  href={`/audit/${savedSessionId}`}
                  prefetch={false}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-700 hover:bg-emerald-100 sm:min-h-0"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {t.reconcile.savedTrackTicket}
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              ) : (
                <div className="flex items-center gap-2">
                  <span className="hidden items-center gap-1 text-[11px] font-medium text-amber-700 sm:inline-flex">
                    <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                    {t.reconcile.unsavedDot}
                  </span>
                  <button
                    type="button"
                    disabled={saving || fullResult.summary.totalOrders === 0}
                    title={
                      fullResult.summary.totalOrders === 0
                        ? t.reconcile.zeroOrdersSaveError
                        : undefined
                    }
                    onClick={() => void handleSaveSession()}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-bold text-white shadow-2xs transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-0"
                  >
                    <Save className="h-3.5 w-3.5" />
                    {saving ? t.reconcile.savingSession : t.reconcile.saveSession}
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Slim Date Range Filter */}
          <DateFilterBar
            filter={dateFilter}
            onChange={setDateFilter}
            filteredCount={result.summary.totalOrders}
            totalCount={fullResult.summary.totalOrders}
          />

          {multiFileNotice && (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-950">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                <span>{multiFileNotice.message}</span>
              </div>
              <div className="flex items-center gap-2">
                {multiFileNotice.showUpgradeLink && (
                  <Link
                    href="/pricing"
                    prefetch={false}
                    className="rounded-lg bg-slate-900 px-3 py-1 text-[11px] font-bold text-white hover:bg-slate-800"
                  >
                    {isEn ? "View Pro / Agency Plans" : "Xem gói Pro / Agency"}
                  </Link>
                )}
                <button
                  type="button"
                  onClick={() => setMultiFileNotice(null)}
                  className="rounded-lg px-2 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-100"
                >
                  {t.common.close}
                </button>
              </div>
            </div>
          )}

          {mergeMeta && mergeMeta.skippedFiles.length > 0 && (
            <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-950">
              <p className="font-bold">
                {isEn
                  ? `Merged ${mergeMeta.fileCount} files • Skipped ${mergeMeta.skippedFiles.length} invalid file(s):`
                  : `Đã gộp thành công ${mergeMeta.fileCount} file • Bỏ qua ${mergeMeta.skippedFiles.length} file không hợp lệ:`}
              </p>
              <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-[11px] text-amber-900">
                {mergeMeta.skippedFiles.map((s, idx) => (
                  <li key={`${s.fileName}-${idx}`}>
                    <strong>{s.fileName}:</strong> {s.reason}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {saveError && (
            <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-700">
              {saveError}{" "}
              <Link href="/login" prefetch={false} className="font-bold underline">
                {t.common.loginNow}
              </Link>
            </div>
          )}

          {result.summary.truncatedByGuestLimit && (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
              <div className="flex items-center gap-2">
                <Lock className="h-4 w-4 text-amber-600" />
                <span>
                  {isEn ? (
                    <>
                      Free plan is auditing the first{" "}
                      <strong>
                        {fullResult.summary.totalOrders} /{" "}
                        {result.summary.originalRowCount}
                      </strong>{" "}
                      orders. Upgrade to{" "}
                      <strong>
                        Pro ({formatVnd(PLANS.pro.priceVnd, locale)}/mo)
                      </strong>{" "}
                      to unlock unlimited orders.
                    </>
                  ) : (
                    <>
                      Gói miễn phí đang đối soát{" "}
                      <strong>
                        {fullResult.summary.totalOrders} /{" "}
                        {result.summary.originalRowCount}
                      </strong>{" "}
                      đơn đầu tiên. Nâng cấp gói{" "}
                      <strong>
                        Pro ({formatVnd(PLANS.pro.priceVnd, locale)}/tháng)
                      </strong>{" "}
                      để mở khóa không giới hạn số đơn.
                    </>
                  )}
                </span>
              </div>
              <Link
                href="/pricing"
                prefetch={false}
                className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-800"
              >
                {t.common.upgradePro}
              </Link>
            </div>
          )}

          {/* Clean 5-Tab Navigation */}
          <div className="mb-5 flex gap-1 overflow-x-auto border-b border-slate-200">
            {(() => {
              const losingSkuCount = result.skuSummaries.filter(
                (s) => s.isLosingMoney
              ).length;
              const missingCogsCount = result.summary.missingCogsSkuCount;
              return [
                {
                  id: "cashflow" as const,
                  label: t.tabs.tab1,
                  icon: BarChart3,
                },
                {
                  id: "skus" as const,
                  label: t.tabs.tab2,
                  icon: Package,
                  extraBadges: [
                    ...(missingCogsCount > 0
                      ? [
                          {
                            text: `${missingCogsCount} ${t.tabs.missingBadge}`,
                            tone: "amber" as const,
                            title: isEn
                              ? `${missingCogsCount} SKU(s) missing COGS`
                              : `${missingCogsCount} SKU chưa nhập giá vốn`,
                          },
                        ]
                      : []),
                    ...(losingSkuCount > 0
                      ? [
                          {
                            text: `${losingSkuCount} ${t.tabs.losingBadge}`,
                            tone: "rose" as const,
                            title: isEn
                              ? `${losingSkuCount} losing SKU(s)`
                              : `${losingSkuCount} SKU đang bán lỗ`,
                          },
                        ]
                      : []),
                  ],
                },
                {
                  id: "flags" as const,
                  label: t.tabs.tab3,
                  icon: AlertOctagon,
                  badge: totalActionableFlagsBadge,
                  badgeTone: "rose",
                },
                {
                  id: "ledger" as const,
                  label: t.tabs.tab4,
                  icon: TableProperties,
                  badge: result.summary.payoutMismatchCount,
                  badgeTone: "rose",
                },
                {
                  id: "tax" as const,
                  label: t.tabs.tab5,
                  icon: FileSpreadsheet,
                },
              ].map((tab) => {
                const Icon = tab.icon;
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3.5 py-2.5 text-xs font-bold transition ${
                      isActive
                        ? "border-slate-900 text-slate-900"
                        : "border-transparent text-slate-500 hover:text-slate-800"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{tab.label}</span>
                    {"extraBadges" in tab &&
                      tab.extraBadges &&
                      tab.extraBadges.map((b) => (
                        <span
                          key={b.text}
                          title={b.title}
                          className={`rounded-full px-1.5 py-0.5 text-[10px] font-extrabold ${
                            b.tone === "rose"
                              ? "bg-rose-100 text-rose-700"
                              : "bg-amber-100 text-amber-800"
                          }`}
                        >
                          {b.text}
                        </span>
                      ))}
                    {typeof tab.badge === "number" && tab.badge > 0 && (
                      <span
                        className={`rounded-full px-1.5 py-0.5 text-[10px] font-extrabold ${
                          tab.badgeTone === "rose"
                            ? "bg-rose-100 text-rose-700"
                            : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        {tab.badge}
                      </span>
                    )}
                  </button>
                );
              });
            })()}
          </div>

          <div key={activeTab} className="soisan-tab-enter">
            {activeTab === "cashflow" && (
              <CashflowTab
                summary={result.summary}
                reportTitle={
                  shops.find((s) => s.id === selectedShopId)?.name ||
                  preview.fileName
                }
                skuSummaries={result.skuSummaries}
                dailyTrends={result.dailyTrends}
                adjustmentOrders={result.adjustmentOrders}
                dateField={dateFilter.field}
                isDateFiltered={isDateFiltered}
                unsettledResult={unsettledResult}
                orderReportError={orderReportError}
                onDismissOrderReportError={() => setOrderReportError(null)}
                onAttachOrderReport={(f) => void handleOrderReportFile(f)}
                onSelectOrder={setSelectedOrder}
                adSpend={adSpend}
                onChangeAdSpend={setAdSpend}
                highFeeThresholdPct={highFeeThresholdPct}
                onChangeHighFeeThresholdPct={setHighFeeThresholdPct}
                onJumpToFlags={() => setActiveTab("flags")}
                onJumpToSkus={() => setActiveTab("skus")}
              />
            )}
            {activeTab === "flags" && (
              <RedFlagsTab
                platform={selectedPlatform}
                flaggedOrders={result.flaggedOrders}
                adjustmentOrders={result.adjustmentOrders}
                unsettledResult={unsettledResult}
                onSelectOrder={setSelectedOrder}
                claimWindowDays={claimWindowDays}
                onChangeClaimWindowDays={setClaimWindowDays}
                missingCogsSkuCount={result.summary.missingCogsSkuCount}
                onJumpToSkus={() => setActiveTab("skus")}
              />
            )}
            {activeTab === "skus" && (
              <SkuTab
                skuSummaries={result.skuSummaries}
                skuCosts={skuCosts}
                onUpdateSkuCost={handleUpdateSkuCost}
                onBulkMergeSkuCosts={persistSkuCosts}
              />
            )}
            {activeTab === "tax" && (
              <TaxExportTab
                result={result}
                canExportExcel={canAccessPlanFeature(
                  profile?.planTier,
                  profile?.role,
                  "canExportAccountantExcel"
                )}
                canWhiteLabel={canAccessPlanFeature(
                  profile?.planTier,
                  profile?.role,
                  "canWhiteLabelExport"
                )}
                whiteLabelBrand={whiteLabelBrand}
                onSelectOrder={setSelectedOrder}
              />
            )}
            {activeTab === "ledger" && (
              <AccountantLedgerTab
                platform={selectedPlatform}
                orders={result.orders}
                adSpend={result.summary.adSpend}
                canExportExcel={canAccessPlanFeature(
                  profile?.planTier,
                  profile?.role,
                  "canExportAccountantExcel"
                )}
                whiteLabelBrand={whiteLabelBrand}
                onSelectOrder={setSelectedOrder}
              />
            )}
          </div>
        </main>
      )}

      {/* Slide-Over Order Financial Breakdown Drawer (Feature #1) */}
      {selectedOrder && (
        <OrderDetailDrawer
          order={selectedOrder}
          platform={selectedPlatform}
          claimWindowDays={claimWindowDays}
          onClose={() => setSelectedOrder(null)}
        />
      )}

      {showMapper && preview && mapping && (
        <ColumnMapperModal
          preview={preview}
          mapping={mapping}
          onApplyMapping={(nextMapping) => {
            setMapping(nextMapping);
            setPendingUnvalidatedFile(false);
          }}
          onChangeSheet={(s) => void handleChangeSheet(s)}
          onChooseAnotherFile={() => {
            setShowMapper(false);
            handleReset();
          }}
          mustResolveBeforeClosing={pendingUnvalidatedFile}
          onMoveToOrderReport={
            rawBuffer
              ? () => {
                  void handleMoveCurrentFileToOrderReport();
                }
              : undefined
          }
          selectedShopName={
            shops.find((s) => s.id === selectedShopId)?.name ?? null
          }
          onSaveShopTemplate={
            selectedShopId
              ? async (nextMapping) => {
                  const serialized = serializeShopColumnMap(nextMapping);
                  await updateShopCustomColumnMap(selectedShopId, serialized);
                  setShops((prev) =>
                    prev.map((s) =>
                      s.id === selectedShopId
                        ? { ...s, customColumnMap: serialized }
                        : s
                    )
                  );
                }
              : undefined
          }
          onClose={() => setShowMapper(false)}
        />
      )}

      {/* Unsaved Session / Active Multi-File Leave Confirmation Popup */}
      {showLeaveConfirm &&
        (hasUnsavedSingleSession || hasActiveMultiFileWork) && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="unsaved-session-dialog-title"
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-xs"
            onClick={dismissLeaveConfirm}
          >
            <div
              className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3 border-b border-amber-100 bg-amber-50/70 px-5 py-4">
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
                    <AlertTriangle className="h-5 w-5" />
                  </div>
                  <div>
                    <h2
                      id="unsaved-session-dialog-title"
                      className="text-sm font-extrabold text-slate-900"
                    >
                      {hasActiveMultiFileWork && !hasUnsavedSingleSession
                        ? multiFileGuard?.isProcessing
                          ? isEn
                            ? "Batch processing is still running!"
                            : "Đang xử lý hàng loạt chưa xong!"
                          : isEn
                            ? "You have queued files not yet processed!"
                            : "Bạn đang có file trong hàng đợi chưa xử lý!"
                        : t.reconcile.leaveModalTitle}
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-600">
                      {hasActiveMultiFileWork && !hasUnsavedSingleSession
                        ? pendingLeaveAction?.kind === "navigate"
                          ? isEn
                            ? `Active processing will stop if you switch to ${pendingTargetLabel} right now.`
                            : `Tiến trình đang chạy sẽ dừng nếu chuyển sang ${pendingTargetLabel} ngay lúc này.`
                          : pendingLeaveAction?.kind === "browser-back"
                            ? isEn
                              ? "Active processing will stop if you go back right now."
                              : "Tiến trình đang chạy sẽ dừng nếu quay lại trang trước ngay lúc này."
                            : isEn
                              ? "Your staged file list will be cleared if you leave now."
                              : "Danh sách file đang chọn sẽ mất nếu quay lại ngay lúc này."
                        : pendingLeaveAction?.kind === "navigate"
                          ? isEn
                            ? `Current audit results will be lost if you navigate to ${pendingTargetLabel} now.`
                            : `Dữ liệu đang xem sẽ mất nếu chuyển sang ${pendingTargetLabel} ngay lúc này.`
                          : pendingLeaveAction?.kind === "browser-back"
                            ? isEn
                              ? "Current audit results will be lost if you go back now."
                              : "Dữ liệu đang xem sẽ mất nếu quay lại trang trước ngay lúc này."
                            : isEn
                              ? "Current audit results will be lost if you return now."
                              : "Dữ liệu đang xem sẽ mất nếu quay lại ngay lúc này."}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={saving}
                  onClick={dismissLeaveConfirm}
                  className="rounded-lg p-1 text-slate-400 hover:bg-amber-100/70 hover:text-slate-700 disabled:opacity-50"
                  aria-label={t.common.close}
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="space-y-3 px-5 py-4 text-xs text-slate-700">
                {hasActiveMultiFileWork && !hasUnsavedSingleSession && multiFileGuard ? (
                  <>
                    <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
                      <div className="font-bold text-slate-900">
                        {multiFileGuard.mode === "batch"
                          ? isEn
                            ? "Multi-Shop Batch Mode"
                            : "Chế độ chạy hàng loạt nhiều shop (Batch)"
                          : isEn
                            ? "Multi-File Merge Mode (Single Shop)"
                            : "Chế độ gộp nhiều file cùng 1 shop"}
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-500">
                        {multiFileGuard.mode === "batch" ? (
                          <>
                            {isEn ? "Saved:" : "Đã lưu:"}{" "}
                            <strong className="text-emerald-700">
                              {multiFileGuard.savedCount}/{multiFileGuard.totalFiles}
                            </strong>{" "}
                            {t.common.filesUnit} • {isEn ? "Remaining:" : "Còn lại:"}{" "}
                            <strong className="text-slate-800">
                              {multiFileGuard.unsavedCount}
                            </strong>{" "}
                            {t.common.filesUnit}
                          </>
                        ) : (
                          <>
                            {isEn ? "Queued" : "Đang xếp hàng"}{" "}
                            <strong>{multiFileGuard.totalFiles}</strong>{" "}
                            {isEn
                              ? "files waiting to merge & reconcile"
                              : "file chờ gộp & đối soát"}
                          </>
                        )}
                      </div>
                    </div>

                    <p className="leading-relaxed text-slate-600">
                      {pendingLeaveAction?.kind === "navigate" ? (
                        isEn ? (
                          <>
                            Are you sure you want to{" "}
                            {multiFileGuard.isProcessing
                              ? "stop processing and leave for "
                              : "leave for "}
                            <strong>{pendingTargetLabel}</strong>?
                          </>
                        ) : (
                          <>
                            Bạn có chắc chắn muốn{" "}
                            {multiFileGuard.isProcessing
                              ? "dừng tiến trình và rời đi sang "
                              : "rời đi để chuyển sang "}
                            <strong>{pendingTargetLabel}</strong> không?
                          </>
                        )
                      ) : pendingLeaveAction?.kind === "browser-back" ? (
                        isEn ? (
                          <>
                            Are you sure you want to{" "}
                            {multiFileGuard.isProcessing
                              ? "stop processing and go back"
                              : "go back to the previous page"}
                            ?
                          </>
                        ) : (
                          <>
                            Bạn có chắc chắn muốn{" "}
                            {multiFileGuard.isProcessing
                              ? "dừng tiến trình và quay lại trang trước"
                              : "quay lại trang trước"}{" "}
                            không?
                          </>
                        )
                      ) : isEn ? (
                        <>
                          Are you sure you want to{" "}
                          <strong>cancel the queue and return to Upload</strong>?
                        </>
                      ) : (
                        <>
                          Bạn có chắc chắn muốn{" "}
                          <strong>hủy hàng đợi và quay lại trang soi file</strong>{" "}
                          không?
                        </>
                      )}
                    </p>

                    {multiFileGuard.savedCount > 0 && (
                      <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] text-emerald-800">
                        {isEn ? (
                          <>
                            {multiFileGuard.savedCount} completed file(s) are
                            already saved safely in{" "}
                            <strong>History &amp; Shops</strong>. You can inspect
                            each report via <strong>Open Report (new tab)</strong>{" "}
                            without interrupting remaining files.
                          </>
                        ) : (
                          <>
                            {multiFileGuard.savedCount} file đã hoàn tất trước đó
                            đã được lưu an toàn trong mục{" "}
                            <strong>Lịch sử &amp; Shop</strong>. Bạn có thể xem
                            báo cáo chi tiết từng file bằng nút{" "}
                            <strong>Mở báo cáo (tab mới)</strong> mà không làm
                            gián đoạn các file còn lại.
                          </>
                        )}
                      </p>
                    )}
                  </>
                ) : (
                  preview &&
                  fullResult && (
                    <>
                      <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
                        <div className="font-bold text-slate-900 truncate">
                          {preview.fileName}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          {selectedPlatform === "shopee"
                            ? "Shopee VN"
                            : "TikTok Shop VN"}{" "}
                          • <strong>{fullResult.summary.totalOrders}</strong>{" "}
                          {t.common.ordersUnit} •{" "}
                          {isEn ? "Net payout:" : "Thực nhận:"}{" "}
                          <strong className="text-slate-800">
                            {formatVnd(fullResult.summary.totalNetPayout, locale)}
                          </strong>
                        </div>
                      </div>

                      <p className="leading-relaxed text-slate-600">
                        {pendingLeaveAction?.kind === "navigate" ? (
                          isEn ? (
                            <>
                              You haven&apos;t clicked{" "}
                              <strong>Save Session</strong> yet. Leave for{" "}
                              <strong>{pendingTargetLabel}</strong> anyway?
                            </>
                          ) : (
                            <>
                              Bạn chưa nhấn <strong>Lưu phiên đối soát</strong>.
                              Bạn có chắc chắn muốn rời đi để chuyển sang{" "}
                              <strong>{pendingTargetLabel}</strong> không?
                            </>
                          )
                        ) : pendingLeaveAction?.kind === "browser-back" ? (
                          isEn ? (
                            <>
                              You haven&apos;t clicked{" "}
                              <strong>Save Session</strong> yet. Go back anyway?
                            </>
                          ) : (
                            <>
                              Bạn chưa nhấn <strong>Lưu phiên đối soát</strong>.
                              Bạn có chắc chắn muốn{" "}
                              <strong>quay lại trang trước</strong> không?
                            </>
                          )
                        ) : isEn ? (
                          <>
                            You haven&apos;t clicked <strong>Save Session</strong>{" "}
                            yet. Return to <strong>Audit Home</strong> anyway?
                          </>
                        ) : (
                          <>
                            Bạn chưa nhấn <strong>Lưu phiên đối soát</strong>.
                            Bạn có chắc chắn muốn{" "}
                            <strong>tiếp tục quay lại trang soi file</strong>{" "}
                            không?
                          </>
                        )}
                      </p>

                      {!profile && (
                        <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-500">
                          {isEn ? (
                            <>
                              Tip: To save history and track claim tickets, choose{" "}
                              <strong>Stay</strong> and sign in before saving.
                            </>
                          ) : (
                            <>
                              Mẹo: Nếu muốn lưu lịch sử đối soát để xem lại &amp;
                              theo dõi Ticket, hãy chọn{" "}
                              <strong>Không, ở lại</strong> rồi đăng nhập tài
                              khoản trước khi lưu.
                            </>
                          )}
                        </p>
                      )}
                    </>
                  )
                )}
              </div>

              <div className="flex flex-col-reverse gap-2 border-t border-slate-100 bg-slate-50/80 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-end">
                <button
                  type="button"
                  disabled={saving}
                  onClick={dismissLeaveConfirm}
                  className="inline-flex items-center justify-center rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-100 disabled:opacity-50"
                >
                  {t.reconcile.stayHere}
                </button>

                {hasUnsavedSingleSession &&
                  profile &&
                  fullResult &&
                  fullResult.summary.totalOrders > 0 && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleSaveAndLeave()}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-700 disabled:opacity-50"
                    >
                      <Save className="h-3.5 w-3.5" />
                      {saving
                        ? t.reconcile.savingSession
                        : t.reconcile.saveAndLeave}
                    </button>
                  )}

                <button
                  type="button"
                  disabled={saving}
                  onClick={handleConfirmLeaveWithoutSaving}
                  className="inline-flex items-center justify-center rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-rose-700 disabled:opacity-50"
                >
                  {hasActiveMultiFileWork &&
                  !hasUnsavedSingleSession &&
                  multiFileGuard?.isProcessing
                    ? isEn
                      ? "Stop & Leave"
                      : "Dừng & Rời đi"
                    : t.reconcile.leaveWithoutSaving}
                </button>
              </div>
            </div>
          </div>
        )}
    </div>
  );
}
