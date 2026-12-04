"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  FileSpreadsheet,
  LayoutDashboard,
  Crown,
  BookOpen,
  LogIn,
  LogOut,
  Cloud,
  HardDrive,
  Shield,
} from "lucide-react";
import {
  getCurrentProfile,
  getStorageMode,
  peekCachedProfile,
  signOutUser,
} from "@/lib/db/audit-service";
import type { UserProfile } from "@/lib/db/types";
import { PlanExpiryModal } from "@/components/PlanExpiryModal";

interface AppHeaderProps {
  rightSlot?: React.ReactNode;
}

export function AppHeader({ rightSlot }: AppHeaderProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [profile, setProfile] = useState<UserProfile | null>(() =>
    peekCachedProfile()
  );
  const [profileLoaded, setProfileLoaded] = useState<boolean>(
    () => peekCachedProfile() !== null
  );
  const mode = getStorageMode();

  useEffect(() => {
    let active = true;
    void getCurrentProfile().then((p) => {
      if (active) {
        setProfile(p);
        setProfileLoaded(true);
      }
    });
    return () => {
      active = false;
    };
  }, [pathname]);

  const handleSignOut = async () => {
    await signOutUser();
    setProfile(null);
    router.push("/");
    router.refresh();
  };

  const navItems = [
    { href: "/", label: "Soi file ngay", icon: FileSpreadsheet },
    { href: "/dashboard", label: "Lịch sử & Shop", icon: LayoutDashboard },
    { href: "/pricing", label: "Gói Pro", icon: Crown },
    { href: "/guide", label: "Hướng dẫn", icon: BookOpen },
    ...(profile?.role === "superadmin"
      ? [{ href: "/admin", label: "Quản trị", icon: Shield }]
      : []),
  ];

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-xs">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-6">
          <Link href="/" className="flex items-center gap-2 text-left">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-900 text-sm font-black text-white">
              SS
            </div>
            <div>
              <div className="flex items-center gap-1.5 text-sm font-extrabold tracking-tight text-slate-900">
                <span>SoiSàn</span>
                <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">
                  v2.0
                </span>
              </div>
              <div className="hidden text-[11px] text-slate-500 sm:block">
                Đối soát Shopee &amp; TikTok Shop VN
              </div>
            </div>
          </Link>

          <nav className="hidden items-center gap-1 md:flex">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active =
                item.href === "/"
                  ? pathname === "/"
                  : pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    active
                      ? "bg-slate-900 text-white"
                      : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="flex items-center gap-2">
          {rightSlot}

          <span
            title={
              mode === "supabase"
                ? "Đang kết nối Supabase Cloud (RLS bật)"
                : "Chưa cấu hình .env.local — dữ liệu lưu tạm trên trình duyệt"
            }
            className={`hidden items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium lg:inline-flex ${
              mode === "supabase"
                ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                : "border-slate-200 bg-slate-100 text-slate-600"
            }`}
          >
            {mode === "supabase" ? (
              <>
                <Cloud className="h-3 w-3" />
                Cloud Sync
              </>
            ) : (
              <>
                <HardDrive className="h-3 w-3" />
                Chế độ cục bộ
              </>
            )}
          </span>

          {!profileLoaded ? (
            <div className="h-7 w-28 animate-pulse rounded-lg bg-slate-200/80" />
          ) : profile ? (
            <div className="flex items-center gap-2">
              <Link
                href="/pricing"
                className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase ${
                  profile.planTier === "free"
                    ? "bg-slate-100 text-slate-600 hover:bg-slate-200"
                    : "bg-amber-100 text-amber-800 hover:bg-amber-200"
                }`}
              >
                {profile.planTier}
              </Link>
              <span className="hidden max-w-[130px] truncate text-xs font-semibold text-slate-700 sm:inline">
                {profile.fullName}
              </span>
              {mode === "supabase" && (
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  title="Đăng xuất"
                  className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                >
                  <LogOut className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          ) : (
            <Link
              href="/login"
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
            >
              <LogIn className="h-3.5 w-3.5" />
              Đăng nhập
            </Link>
          )}
        </div>
      </div>

      {/* Mobile Nav */}
      <div className="flex overflow-x-auto border-t border-slate-100 bg-white px-2 py-1.5 md:hidden">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active =
            item.href === "/"
              ? pathname === "/"
              : pathname.startsWith(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex shrink-0 flex-1 items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-semibold ${
                active ? "bg-slate-900 text-white" : "text-slate-600"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {item.label}
            </Link>
          );
        })}
      </div>

      {/* 24h Pre-Expiry Warning Strip & Popup */}
      <PlanExpiryModal profile={profile} />
    </header>
  );
}
