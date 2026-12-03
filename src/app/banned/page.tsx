"use client";

import React from "react";
import { useRouter } from "next/navigation";
import { Ban, LogOut } from "lucide-react";
import { signOutUser } from "@/lib/db/audit-service";

export default function BannedPage() {
  const router = useRouter();

  const handleLogout = async () => {
    await signOutUser();
    router.push("/login");
    router.refresh();
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
      <div className="w-full max-w-md rounded-2xl border border-rose-200 bg-white p-8 text-center shadow-sm">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-100 text-rose-600">
          <Ban className="h-7 w-7" />
        </div>
        <h1 className="text-xl font-extrabold text-slate-900">
          Tài khoản đang bị cấm sử dụng
        </h1>
        <p className="mt-2 text-xs leading-relaxed text-slate-600">
          Tài khoản của bạn hiện đang bị cấm sử dụng. Vui lòng liên hệ nhà cung cấp để được kiểm tra và hỗ trợ mở khóa.
        </p>
        <button
          type="button"
          onClick={() => void handleLogout()}
          className="mt-6 inline-flex items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-xs font-bold text-white hover:bg-slate-800"
        >
          <LogOut className="h-4 w-4" />
          Đăng xuất
        </button>
      </div>
    </div>
  );
}
