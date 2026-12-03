import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import type {
  AuditSessionRecord,
  BillingCycleMonths,
  PaidPlanCode,
  SavedOrderRecord,
  ShopRecord,
  SubscriptionRecord,
  TicketStatus,
  UserProfile,
} from "@/lib/db/types";
import type {
  ColumnMapping,
  Platform,
  ReconciliationResult,
} from "@/lib/reconcile/types";
import {
  type ActiveProProrationContext,
  calculateCyclePrice,
  canAccessPlanFeature,
  computeSubscriptionWindow,
  evaluatePlanExpiry,
  generatePaymentRef,
  PLANS,
} from "@/lib/payments/vietqr";

const LOCAL_SHOPS_KEY = "soisan_local_shops_v1";
const LOCAL_SESSIONS_KEY = "soisan_local_sessions_v1";
const LOCAL_ORDERS_PREFIX = "soisan_local_orders_v1_";
const LOCAL_SKU_PREFIX = "soisan_local_sku_v1_";
const LOCAL_PROFILE_KEY = "soisan_local_profile_v1";

function safeReadJson<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function safeWriteJson(key: string, value: unknown): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota errors
  }
}

function randomId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `id_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

export function getStorageMode(): "supabase" | "local_demo" {
  return isSupabaseConfigured() ? "supabase" : "local_demo";
}

export async function getCurrentProfile(): Promise<UserProfile | null> {
  const supabase = getSupabaseBrowserClient();
  if (!supabase) {
    const localProf = safeReadJson<UserProfile>(LOCAL_PROFILE_KEY, {
      id: "local-demo-user",
      email: "demo@soisan.vn",
      fullName: "Chủ Shop Demo (Cục bộ)",
      role: "superadmin",
      isBanned: false,
      planTier: "free",
      monthlyOrderLimit: 100,
      agencyBrandName: "",
      planStartedAt: null,
      planExpiresAt: null,
      hasUsedFirstMonthPromo: false,
      createdAt: new Date().toISOString(),
    });

    const evalLocal = evaluatePlanExpiry({
      planTier: localProf.planTier,
      role: localProf.role,
      planExpiresAt: localProf.planExpiresAt,
    });

    if (evalLocal.isExpired) {
      const downgraded: UserProfile = {
        ...localProf,
        planTier: "free",
        monthlyOrderLimit: 100,
      };
      safeWriteJson(LOCAL_PROFILE_KEY, downgraded);
      return downgraded;
    }
    return localProf;
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const { data } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .single();

  if (!data) {
    return {
      id: user.id,
      email: user.email ?? "",
      fullName:
        (user.user_metadata?.full_name as string | undefined) ??
        (user.email?.split("@")[0] || "Chủ Shop"),
      role: "user",
      isBanned: false,
      planTier: "free",
      monthlyOrderLimit: 100,
      agencyBrandName: "",
      planStartedAt: null,
      planExpiresAt: null,
      hasUsedFirstMonthPromo: false,
      createdAt: user.created_at,
    };
  }

  const evalCloud = evaluatePlanExpiry({
    planTier: data.plan_tier,
    role: data.role ?? "user",
    planExpiresAt: data.plan_expires_at ?? null,
  });

  // Auto-sync DB if subscription expired to the second!
  if (evalCloud.isExpired && typeof window !== "undefined") {
    void fetch("/api/subscriptions/sync-expiry", { method: "POST" }).catch(
      () => undefined
    );
  }

  return {
    id: data.id,
    email: data.email,
    fullName: data.full_name ?? data.email.split("@")[0],
    role: data.role ?? "user",
    isBanned: Boolean(data.is_banned),
    planTier: evalCloud.effectiveTier,
    monthlyOrderLimit: evalCloud.isExpired ? 100 : data.monthly_order_limit,
    agencyBrandName: data.agency_brand_name ?? "",
    planStartedAt: data.plan_started_at ?? null,
    planExpiresAt: data.plan_expires_at ?? null,
    hasUsedFirstMonthPromo: Boolean(data.has_used_first_month_promo),
    createdAt: data.created_at,
  };
}

export async function updateAgencyBrandName(brandName: string): Promise<void> {
  const trimmed = brandName.trim();
  const profile = await getCurrentProfile();
  if (
    !canAccessPlanFeature(
      profile?.planTier,
      profile?.role,
      "canWhiteLabelExport"
    )
  ) {
    throw new Error(
      "Tính năng White-label thương hiệu chỉ dành cho gói Kế toán / Agency."
    );
  }

  const supabase = getSupabaseBrowserClient();
  if (!supabase) {
    const cur = await getCurrentProfile();
    if (cur) {
      safeWriteJson(LOCAL_PROFILE_KEY, { ...cur, agencyBrandName: trimmed });
    }
    return;
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("Bạn cần đăng nhập để lưu tên thương hiệu.");

  const { error } = await supabase
    .from("profiles")
    .update({ agency_brand_name: trimmed })
    .eq("id", user.id);

  if (error) {
    throw new Error(error.message);
  }
}

export async function signOutUser(): Promise<void> {
  const supabase = getSupabaseBrowserClient();
  if (supabase) {
    await supabase.auth.signOut();
  }
}

export async function listShops(): Promise<ShopRecord[]> {
  const supabase = getSupabaseBrowserClient();
  if (!supabase) {
    return safeReadJson<ShopRecord[]>(LOCAL_SHOPS_KEY, []);
  }

  const { data, error } = await supabase
    .from("shops")
    .select("*")
    .order("created_at", { ascending: false });

  if (error || !data) return [];
  return data.map((row) => ({
    id: row.id,
    userId: row.user_id,
    name: row.name,
    platform: row.platform,
    customColumnMap: (row.custom_column_map ?? {}) as Partial<ColumnMapping>,
    createdAt: row.created_at,
  }));
}

export async function createShop(
  name: string,
  platform: Platform
): Promise<ShopRecord> {
  const trimmed = name.trim();
  if (!trimmed) {
    throw new Error("Vui lòng nhập tên Shop.");
  }

  // Enforce maxShops tier quota (Free: 1, Pro: 3, Agency: 15)
  const [profile, existingShops] = await Promise.all([
    getCurrentProfile(),
    listShops(),
  ]);
  const tier = profile?.planTier ?? "free";
  const maxShops =
    profile?.role === "superadmin" ? 999 : PLANS[tier].maxShops;

  if (existingShops.length >= maxShops) {
    throw new Error(
      `Gói ${PLANS[tier].name} chỉ hỗ trợ tối đa ${maxShops} gian hàng. Vui lòng nâng cấp lên gói Pro (3 shop) hoặc Agency (15 shop) để thêm gian hàng mới.`
    );
  }

  const supabase = getSupabaseBrowserClient();
  if (!supabase) {
    const shops = safeReadJson<ShopRecord[]>(LOCAL_SHOPS_KEY, []);
    const created: ShopRecord = {
      id: randomId(),
      userId: "local-demo-user",
      name: trimmed,
      platform,
      customColumnMap: {},
      createdAt: new Date().toISOString(),
    };
    safeWriteJson(LOCAL_SHOPS_KEY, [created, ...shops]);
    return created;
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("Bạn cần đăng nhập để tạo Shop.");

  const { data, error } = await supabase
    .from("shops")
    .insert({
      user_id: user.id,
      name: trimmed,
      platform,
      custom_column_map: {},
    })
    .select()
    .single();

  if (error || !data) {
    throw new Error(error?.message ?? "Không thể tạo Shop mới.");
  }

  return {
    id: data.id,
    userId: data.user_id,
    name: data.name,
    platform: data.platform,
    customColumnMap: (data.custom_column_map ?? {}) as Partial<ColumnMapping>,
    createdAt: data.created_at,
  };
}

export async function deleteShop(shopId: string): Promise<void> {
  const supabase = getSupabaseBrowserClient();
  if (!supabase) {
    const shops = safeReadJson<ShopRecord[]>(LOCAL_SHOPS_KEY, []);
    safeWriteJson(
      LOCAL_SHOPS_KEY,
      shops.filter((s) => s.id !== shopId)
    );
    return;
  }
  await supabase.from("shops").delete().eq("id", shopId);
}

export async function getShopById(shopId: string): Promise<ShopRecord | null> {
  const supabase = getSupabaseBrowserClient();
  if (!supabase) {
    const shops = safeReadJson<ShopRecord[]>(LOCAL_SHOPS_KEY, []);
    return shops.find((s) => s.id === shopId) ?? null;
  }

  const { data, error } = await supabase
    .from("shops")
    .select("*")
    .eq("id", shopId)
    .single();

  if (error || !data) return null;
  return {
    id: data.id,
    userId: data.user_id,
    name: data.name,
    platform: data.platform,
    customColumnMap: (data.custom_column_map ?? {}) as Partial<ColumnMapping>,
    createdAt: data.created_at,
  };
}

export interface ShopSkuCostRow {
  skuCode: string;
  productName: string;
  costPrice: number;
  updatedAt: string;
}

export async function listShopSkuCostRows(
  shopId: string
): Promise<ShopSkuCostRow[]> {
  const supabase = getSupabaseBrowserClient();
  if (!supabase) {
    const map = safeReadJson<Record<string, number>>(
      `${LOCAL_SKU_PREFIX}${shopId}`,
      {}
    );
    const names = safeReadJson<Record<string, string>>(
      `${LOCAL_SKU_PREFIX}names_${shopId}`,
      {}
    );
    return Object.entries(map)
      .map(([skuCode, costPrice]) => ({
        skuCode,
        productName: names[skuCode] ?? skuCode,
        costPrice,
        updatedAt: new Date().toISOString(),
      }))
      .sort((a, b) => a.skuCode.localeCompare(b.skuCode));
  }

  const { data, error } = await supabase
    .from("sku_costs")
    .select("sku_code, product_name, cost_price, updated_at")
    .eq("shop_id", shopId)
    .order("sku_code", { ascending: true });

  if (error || !data) return [];
  return data.map((row) => ({
    skuCode: row.sku_code,
    productName: row.product_name ?? row.sku_code,
    costPrice: Number(row.cost_price),
    updatedAt: row.updated_at,
  }));
}

export async function deleteShopSkuCost(
  shopId: string,
  skuCode: string
): Promise<void> {
  const profile = await getCurrentProfile();
  if (
    !canAccessPlanFeature(
      profile?.planTier,
      profile?.role,
      "canSaveShopSkuCogs"
    )
  ) {
    throw new Error(
      "Quản lý Bảng giá vốn SKU riêng cho từng gian hàng là tính năng của gói Pro / Agency."
    );
  }

  const supabase = getSupabaseBrowserClient();
  if (!supabase) {
    const map = safeReadJson<Record<string, number>>(
      `${LOCAL_SKU_PREFIX}${shopId}`,
      {}
    );
    delete map[skuCode];
    safeWriteJson(`${LOCAL_SKU_PREFIX}${shopId}`, map);
    return;
  }

  await supabase
    .from("sku_costs")
    .delete()
    .eq("shop_id", shopId)
    .eq("sku_code", skuCode);
}

export async function getShopSkuCosts(
  shopId: string
): Promise<Record<string, number>> {
  const supabase = getSupabaseBrowserClient();
  if (!supabase) {
    return safeReadJson<Record<string, number>>(
      `${LOCAL_SKU_PREFIX}${shopId}`,
      {}
    );
  }

  const { data, error } = await supabase
    .from("sku_costs")
    .select("sku_code, cost_price")
    .eq("shop_id", shopId);

  if (error || !data) return {};
  const map: Record<string, number> = {};
  for (const row of data) {
    map[row.sku_code] = Number(row.cost_price);
  }
  return map;
}

export async function upsertShopSkuCosts(
  shopId: string,
  costs: Record<string, number>,
  productNames?: Record<string, string>
): Promise<void> {
  const profile = await getCurrentProfile();
  if (
    !canAccessPlanFeature(
      profile?.planTier,
      profile?.role,
      "canSaveShopSkuCogs"
    )
  ) {
    throw new Error(
      "Lưu Bảng giá vốn SKU riêng cho từng gian hàng là tính năng của gói Pro / Agency."
    );
  }

  const supabase = getSupabaseBrowserClient();
  if (!supabase) {
    const existing = safeReadJson<Record<string, number>>(
      `${LOCAL_SKU_PREFIX}${shopId}`,
      {}
    );
    safeWriteJson(`${LOCAL_SKU_PREFIX}${shopId}`, { ...existing, ...costs });
    if (productNames) {
      const existingNames = safeReadJson<Record<string, string>>(
        `${LOCAL_SKU_PREFIX}names_${shopId}`,
        {}
      );
      safeWriteJson(`${LOCAL_SKU_PREFIX}names_${shopId}`, {
        ...existingNames,
        ...productNames,
      });
    }
    return;
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;

  const entries = Object.entries(costs).map(([skuCode, costPrice]) => ({
    shop_id: shopId,
    user_id: user.id,
    sku_code: skuCode,
    product_name: productNames?.[skuCode] ?? skuCode,
    cost_price: costPrice,
    updated_at: new Date().toISOString(),
  }));

  if (entries.length === 0) return;
  await supabase
    .from("sku_costs")
    .upsert(entries, { onConflict: "shop_id,sku_code" });
}

export async function saveAuditSession(params: {
  shopId: string | null;
  shopName?: string;
  fileName: string;
  result: ReconciliationResult;
}): Promise<AuditSessionRecord> {
  const { shopId, shopName, fileName, result } = params;
  const { summary, orders } = result;

  // Enforce maxSavedSessions quota (Free: 2, Pro/Agency: unlimited)
  const [profile, existingSessions] = await Promise.all([
    getCurrentProfile(),
    listAuditSessions(),
  ]);
  const tier = profile?.planTier ?? "free";
  const maxSaved =
    profile?.role === "superadmin" ? 999999 : PLANS[tier].maxSavedSessions;
  if (existingSessions.length >= maxSaved) {
    throw new Error(
      `Gói ${PLANS[tier].name} chỉ lưu tối đa ${maxSaved} kỳ lịch sử đối soát. Vui lòng xóa kỳ cũ hoặc nâng cấp gói Pro để lưu không giới hạn.`
    );
  }

  const supabase = getSupabaseBrowserClient();

  if (!supabase) {
    const id = randomId();
    const record: AuditSessionRecord = {
      id,
      shopId,
      shopName,
      userId: "local-demo-user",
      platform: summary.platform,
      fileName,
      periodStart: summary.periodStart || null,
      periodEnd: summary.periodEnd || null,
      totalOrders: summary.totalOrders,
      completedOrders: summary.completedOrders,
      returnedOrders: summary.returnedOrders,
      totalGmv: summary.totalGmv,
      totalSellerVoucher: summary.totalSellerVoucher,
      totalFees: summary.totalPlatformFees,
      totalAffiliateFee: summary.totalAffiliateFee,
      totalShippingLoss: summary.totalShippingLoss,
      totalTaxWithheld: summary.totalTaxWithheld,
      totalNetPayout: summary.totalNetPayout,
      totalCogs: summary.totalCogs,
      adSpend: summary.adSpend,
      totalNetProfit: summary.totalNetProfit,
      flaggedOrdersCount: summary.flaggedOrdersCount,
      potentialLeakAmount: summary.potentialLeakAmount,
      createdAt: new Date().toISOString(),
    };

    const existing = safeReadJson<AuditSessionRecord[]>(LOCAL_SESSIONS_KEY, []);
    safeWriteJson(LOCAL_SESSIONS_KEY, [record, ...existing]);

    const savedOrders: SavedOrderRecord[] = orders.map((o) => ({
      id: randomId(),
      sessionId: id,
      orderId: o.orderId,
      skuCode: o.skuCode,
      productName: o.productName,
      quantity: o.quantity,
      orderStatus: o.orderStatus,
      rawStatus: o.rawStatus,
      orderDate: o.orderDate,
      settlementDate: o.settlementDate,
      gmv: o.gmv,
      sellerVoucher: o.sellerVoucher,
      platformFeeFixed: o.platformFeeFixed,
      platformFeePayment: o.platformFeePayment,
      platformFeeService: o.platformFeeService,
      platformFeeInfra: o.platformFeeInfra,
      totalPlatformFees: o.totalPlatformFees,
      affiliateFee: o.affiliateFee,
      shippingDiff: o.shippingDiff,
      taxWithheld: o.taxWithheld,
      netPayout: o.netPayout,
      cogs: o.totalCogs,
      netProfit: o.netProfit,
      flags: o.flags,
      estimatedLeakAmount: o.estimatedLeakAmount,
      ticketStatus: "open",
    }));
    safeWriteJson(`${LOCAL_ORDERS_PREFIX}${id}`, savedOrders);
    return record;
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("Vui lòng đăng nhập để lưu phiên đối soát lên Cloud.");

  const { data: sessionRow, error: sessionErr } = await supabase
    .from("audit_sessions")
    .insert({
      shop_id: shopId,
      user_id: user.id,
      platform: summary.platform,
      file_name: fileName,
      period_start: summary.periodStart || null,
      period_end: summary.periodEnd || null,
      total_orders: summary.totalOrders,
      completed_orders: summary.completedOrders,
      returned_orders: summary.returnedOrders,
      total_gmv: summary.totalGmv,
      total_seller_voucher: summary.totalSellerVoucher,
      total_fees: summary.totalPlatformFees,
      total_affiliate_fee: summary.totalAffiliateFee,
      total_shipping_loss: summary.totalShippingLoss,
      total_tax_withheld: summary.totalTaxWithheld,
      total_net_payout: summary.totalNetPayout,
      total_cogs: summary.totalCogs,
      ad_spend: summary.adSpend,
      total_net_profit: summary.totalNetProfit,
      flagged_orders_count: summary.flaggedOrdersCount,
      potential_leak_amount: summary.potentialLeakAmount,
    })
    .select()
    .single();

  if (sessionErr || !sessionRow) {
    throw new Error(sessionErr?.message ?? "Không thể lưu phiên đối soát.");
  }

  // Batch insert orders in chunks of 500 to keep payload well within Postgres limits
  const chunkSize = 500;
  for (let i = 0; i < orders.length; i += chunkSize) {
    const batch = orders.slice(i, i + chunkSize).map((o) => ({
      session_id: sessionRow.id,
      user_id: user.id,
      order_id: o.orderId,
      sku_code: o.skuCode,
      product_name: o.productName,
      quantity: o.quantity,
      order_status: o.orderStatus,
      raw_status: o.rawStatus,
      order_date: o.orderDate || null,
      settlement_date: o.settlementDate || null,
      gmv: o.gmv,
      seller_voucher: o.sellerVoucher,
      platform_fee_fixed: o.platformFeeFixed,
      platform_fee_payment: o.platformFeePayment,
      platform_fee_service: o.platformFeeService,
      platform_fee_infra: o.platformFeeInfra,
      total_platform_fees: o.totalPlatformFees,
      affiliate_fee: o.affiliateFee,
      shipping_diff: o.shippingDiff,
      tax_withheld: o.taxWithheld,
      net_payout: o.netPayout,
      cogs: o.totalCogs,
      net_profit: o.netProfit,
      flags: o.flags,
      estimated_leak_amount: o.estimatedLeakAmount,
      ticket_status: "open",
    }));

    const { error: orderErr } = await supabase
      .from("reconciled_orders")
      .insert(batch);
    if (orderErr) {
      throw new Error(`Lỗi lưu chi tiết đơn hàng: ${orderErr.message}`);
    }
  }

  return {
    id: sessionRow.id,
    shopId: sessionRow.shop_id,
    shopName,
    userId: sessionRow.user_id,
    platform: sessionRow.platform,
    fileName: sessionRow.file_name,
    periodStart: sessionRow.period_start,
    periodEnd: sessionRow.period_end,
    totalOrders: sessionRow.total_orders,
    completedOrders: sessionRow.completed_orders,
    returnedOrders: sessionRow.returned_orders,
    totalGmv: Number(sessionRow.total_gmv),
    totalSellerVoucher: Number(sessionRow.total_seller_voucher),
    totalFees: Number(sessionRow.total_fees),
    totalAffiliateFee: Number(sessionRow.total_affiliate_fee),
    totalShippingLoss: Number(sessionRow.total_shipping_loss),
    totalTaxWithheld: Number(sessionRow.total_tax_withheld),
    totalNetPayout: Number(sessionRow.total_net_payout),
    totalCogs: Number(sessionRow.total_cogs),
    adSpend: Number(sessionRow.ad_spend),
    totalNetProfit: Number(sessionRow.total_net_profit),
    flaggedOrdersCount: sessionRow.flagged_orders_count,
    potentialLeakAmount: Number(sessionRow.potential_leak_amount),
    createdAt: sessionRow.created_at,
  };
}

export async function listAuditSessions(): Promise<AuditSessionRecord[]> {
  const supabase = getSupabaseBrowserClient();
  if (!supabase) {
    return safeReadJson<AuditSessionRecord[]>(LOCAL_SESSIONS_KEY, []);
  }

  const { data, error } = await supabase
    .from("audit_sessions")
    .select("*, shops(name)")
    .order("created_at", { ascending: false })
    .limit(50);

  if (error || !data) return [];

  return data.map((row) => {
    const shopJoin = row.shops as { name?: string } | null;
    return {
      id: row.id,
      shopId: row.shop_id,
      shopName: shopJoin?.name,
      userId: row.user_id,
      platform: row.platform,
      fileName: row.file_name,
      periodStart: row.period_start,
      periodEnd: row.period_end,
      totalOrders: row.total_orders,
      completedOrders: row.completed_orders,
      returnedOrders: row.returned_orders,
      totalGmv: Number(row.total_gmv),
      totalSellerVoucher: Number(row.total_seller_voucher),
      totalFees: Number(row.total_fees),
      totalAffiliateFee: Number(row.total_affiliate_fee),
      totalShippingLoss: Number(row.total_shipping_loss),
      totalTaxWithheld: Number(row.total_tax_withheld),
      totalNetPayout: Number(row.total_net_payout),
      totalCogs: Number(row.total_cogs),
      adSpend: Number(row.ad_spend),
      totalNetProfit: Number(row.total_net_profit),
      flaggedOrdersCount: row.flagged_orders_count,
      potentialLeakAmount: Number(row.potential_leak_amount),
      createdAt: row.created_at,
    };
  });
}

export async function deleteAuditSession(sessionId: string): Promise<void> {
  const supabase = getSupabaseBrowserClient();
  if (!supabase) {
    const sessions = safeReadJson<AuditSessionRecord[]>(LOCAL_SESSIONS_KEY, []);
    safeWriteJson(
      LOCAL_SESSIONS_KEY,
      sessions.filter((s) => s.id !== sessionId)
    );
    if (typeof window !== "undefined") {
      window.localStorage.removeItem(`${LOCAL_ORDERS_PREFIX}${sessionId}`);
    }
    return;
  }

  await supabase.from("audit_sessions").delete().eq("id", sessionId);
}

export async function getAuditSessionDetail(sessionId: string): Promise<{
  session: AuditSessionRecord;
  orders: SavedOrderRecord[];
} | null> {
  const supabase = getSupabaseBrowserClient();
  if (!supabase) {
    const sessions = safeReadJson<AuditSessionRecord[]>(LOCAL_SESSIONS_KEY, []);
    const session = sessions.find((s) => s.id === sessionId);
    if (!session) return null;
    const orders = safeReadJson<SavedOrderRecord[]>(
      `${LOCAL_ORDERS_PREFIX}${sessionId}`,
      []
    );
    return { session, orders };
  }

  const { data: sessionRow, error: sErr } = await supabase
    .from("audit_sessions")
    .select("*, shops(name)")
    .eq("id", sessionId)
    .single();

  if (sErr || !sessionRow) return null;

  const { data: orderRows } = await supabase
    .from("reconciled_orders")
    .select("*")
    .eq("session_id", sessionId)
    .order("estimated_leak_amount", { ascending: false });

  const shopJoin = sessionRow.shops as { name?: string } | null;

  const session: AuditSessionRecord = {
    id: sessionRow.id,
    shopId: sessionRow.shop_id,
    shopName: shopJoin?.name,
    userId: sessionRow.user_id,
    platform: sessionRow.platform,
    fileName: sessionRow.file_name,
    periodStart: sessionRow.period_start,
    periodEnd: sessionRow.period_end,
    totalOrders: sessionRow.total_orders,
    completedOrders: sessionRow.completed_orders,
    returnedOrders: sessionRow.returned_orders,
    totalGmv: Number(sessionRow.total_gmv),
    totalSellerVoucher: Number(sessionRow.total_seller_voucher),
    totalFees: Number(sessionRow.total_fees),
    totalAffiliateFee: Number(sessionRow.total_affiliate_fee),
    totalShippingLoss: Number(sessionRow.total_shipping_loss),
    totalTaxWithheld: Number(sessionRow.total_tax_withheld),
    totalNetPayout: Number(sessionRow.total_net_payout),
    totalCogs: Number(sessionRow.total_cogs),
    adSpend: Number(sessionRow.ad_spend),
    totalNetProfit: Number(sessionRow.total_net_profit),
    flaggedOrdersCount: sessionRow.flagged_orders_count,
    potentialLeakAmount: Number(sessionRow.potential_leak_amount),
    createdAt: sessionRow.created_at,
  };

  const orders: SavedOrderRecord[] = (orderRows ?? []).map((r) => ({
    id: r.id,
    sessionId: r.session_id,
    orderId: r.order_id,
    skuCode: r.sku_code,
    productName: r.product_name ?? r.sku_code,
    quantity: r.quantity,
    orderStatus: r.order_status,
    rawStatus: r.raw_status ?? "Hoàn thành",
    orderDate: r.order_date ?? "",
    settlementDate: r.settlement_date ?? "",
    gmv: Number(r.gmv),
    sellerVoucher: Number(r.seller_voucher),
    platformFeeFixed: Number(r.platform_fee_fixed),
    platformFeePayment: Number(r.platform_fee_payment),
    platformFeeService: Number(r.platform_fee_service),
    platformFeeInfra: Number(r.platform_fee_infra),
    totalPlatformFees: Number(r.total_platform_fees),
    affiliateFee: Number(r.affiliate_fee),
    shippingDiff: Number(r.shipping_diff),
    taxWithheld: Number(r.tax_withheld),
    netPayout: Number(r.net_payout),
    cogs: Number(r.cogs),
    netProfit: Number(r.net_profit),
    flags: Array.isArray(r.flags) ? r.flags : [],
    estimatedLeakAmount: Number(r.estimated_leak_amount),
    ticketStatus: r.ticket_status ?? "open",
  }));

  return { session, orders };
}

export async function updateOrderTicketStatus(
  sessionId: string,
  orderRowId: string,
  ticketStatus: TicketStatus
): Promise<void> {
  const profile = await getCurrentProfile();
  if (
    !canAccessPlanFeature(
      profile?.planTier,
      profile?.role,
      "canTrackTicketStatus"
    )
  ) {
    throw new Error(
      "Theo dõi tiến độ Ticket hoàn tiền là tính năng của gói Pro / Agency."
    );
  }

  const supabase = getSupabaseBrowserClient();
  if (!supabase) {
    const orders = safeReadJson<SavedOrderRecord[]>(
      `${LOCAL_ORDERS_PREFIX}${sessionId}`,
      []
    );
    const updated = orders.map((o) =>
      o.id === orderRowId ? { ...o, ticketStatus } : o
    );
    safeWriteJson(`${LOCAL_ORDERS_PREFIX}${sessionId}`, updated);
    return;
  }

  await supabase
    .from("reconciled_orders")
    .update({ ticket_status: ticketStatus })
    .eq("id", orderRowId);
}

export async function fetchBillingPricingContext(): Promise<{
  eligibleForFirstMonthPromo: boolean;
  prorationCtx: ActiveProProrationContext | null;
}> {
  const supabase = getSupabaseBrowserClient();
  if (!supabase) {
    const prof = await getCurrentProfile();
    const prorationCtx: ActiveProProrationContext | null =
      prof?.planTier === "pro" && prof.planStartedAt && prof.planExpiresAt
        ? {
            currentTier: "pro",
            paidAmountVnd: PLANS.pro.priceVnd,
            startsAt: prof.planStartedAt,
            expiresAt: prof.planExpiresAt,
          }
        : null;
    return {
      eligibleForFirstMonthPromo: !prof?.hasUsedFirstMonthPromo,
      prorationCtx,
    };
  }

  try {
    const res = await fetch("/api/subscriptions/checkout", {
      cache: "no-store",
    });
    const data = (await res.json()) as {
      ok: boolean;
      eligibleForFirstMonthPromo?: boolean;
      prorationCtx?: ActiveProProrationContext | null;
    };
    return {
      eligibleForFirstMonthPromo: data.eligibleForFirstMonthPromo ?? false,
      prorationCtx: data.prorationCtx ?? null,
    };
  } catch {
    return { eligibleForFirstMonthPromo: false, prorationCtx: null };
  }
}

export async function fetchFirstMonthPromoEligibility(): Promise<boolean> {
  const ctx = await fetchBillingPricingContext();
  return ctx.eligibleForFirstMonthPromo;
}

export async function createPendingSubscription(
  planCode: PaidPlanCode,
  billingMonths: BillingCycleMonths = 1
): Promise<SubscriptionRecord> {
  const supabase = getSupabaseBrowserClient();

  if (!supabase) {
    const prof = await getCurrentProfile();
    const eligible = !prof?.hasUsedFirstMonthPromo;
    const quote = calculateCyclePrice(planCode, billingMonths, eligible);
    const paymentRef = generatePaymentRef(planCode);
    return {
      id: randomId(),
      userId: "local-demo-user",
      planCode,
      billingMonths,
      originalAmountVnd: quote.originalTotalVnd,
      discountPct: quote.discountPct,
      isFirstMonthPromo: quote.isFirstMonthPromo,
      status: "pending",
      amountVnd: quote.finalTotalVnd,
      paymentRef,
      startsAt: null,
      endsAt: null,
      createdAt: new Date().toISOString(),
    };
  }

  const res = await fetch("/api/subscriptions/checkout", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ planCode, billingMonths }),
  });

  const payload = (await res.json()) as {
    ok: boolean;
    subscription?: SubscriptionRecord;
    error?: string;
  };

  if (!res.ok || !payload.ok || !payload.subscription) {
    throw new Error(payload.error ?? "Không thể tạo giao dịch nâng cấp.");
  }

  return payload.subscription;
}

export async function checkSubscriptionStatus(
  paymentRef: string
): Promise<"pending" | "active" | "expired" | "cancelled"> {
  const supabase = getSupabaseBrowserClient();
  if (!supabase) return "pending";

  const { data } = await supabase
    .from("subscriptions")
    .select("status")
    .eq("payment_ref", paymentRef)
    .single();

  return (data?.status as "pending" | "active" | "expired" | "cancelled") ?? "pending";
}

export function simulateLocalProUpgrade(
  planCode: PaidPlanCode,
  billingMonths: BillingCycleMonths = 1
): UserProfile {
  const current = safeReadJson<UserProfile>(LOCAL_PROFILE_KEY, {
    id: "local-demo-user",
    email: "demo@soisan.vn",
    fullName: "Chủ Shop Demo (Cục bộ)",
    role: "superadmin",
    isBanned: false,
    planTier: "free",
    monthlyOrderLimit: 100,
    agencyBrandName: "",
    planStartedAt: null,
    planExpiresAt: null,
    hasUsedFirstMonthPromo: false,
    createdAt: new Date().toISOString(),
  });

  const now = new Date();
  const window = computeSubscriptionWindow({
    now,
    currentTier: current.planTier,
    currentStartedAt: current.planStartedAt,
    currentExpiresAt: current.planExpiresAt,
    incomingTier: planCode,
    billingMonths,
  });

  const upgraded: UserProfile = {
    ...current,
    planTier: planCode,
    monthlyOrderLimit: 999999,
    planStartedAt: window.startsAt.toISOString(),
    planExpiresAt: window.endsAt.toISOString(),
    hasUsedFirstMonthPromo: true,
  };
  safeWriteJson(LOCAL_PROFILE_KEY, upgraded);
  return upgraded;
}
