"use client";

import React, { createContext, useContext } from "react";
import type { HeaderSnapshotPayload } from "@/lib/security/auth-gates";

const InitialHeaderContext = createContext<HeaderSnapshotPayload | null>(null);

export function InitialHeaderProvider({
  initialHeader,
  children,
}: {
  initialHeader: HeaderSnapshotPayload | null;
  children: React.ReactNode;
}) {
  return (
    <InitialHeaderContext.Provider value={initialHeader}>
      {children}
    </InitialHeaderContext.Provider>
  );
}

export function useInitialHeaderSnapshot(): HeaderSnapshotPayload | null {
  return useContext(InitialHeaderContext);
}
