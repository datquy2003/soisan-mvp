import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  SPREADSHEET_FILE_ACCEPT,
  triggerBlobDownload,
} from "./mobile-file-io";

describe("SPREADSHEET_FILE_ACCEPT", () => {
  it("includes extensions and MIME types required by iOS Files and Android pickers", () => {
    expect(SPREADSHEET_FILE_ACCEPT).toContain(".xlsx");
    expect(SPREADSHEET_FILE_ACCEPT).toContain(".xls");
    expect(SPREADSHEET_FILE_ACCEPT).toContain(".csv");
    expect(SPREADSHEET_FILE_ACCEPT).toContain(
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    expect(SPREADSHEET_FILE_ACCEPT).toContain("application/vnd.ms-excel");
    expect(SPREADSHEET_FILE_ACCEPT).toContain("text/csv");
  });
});

describe("triggerBlobDownload", () => {
  const originalDocument = globalThis.document;
  const originalWindow = globalThis.window;
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    globalThis.document = originalDocument;
    globalThis.window = originalWindow;
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
  });

  it("appends anchor to body, triggers download, and revokes Object URL asynchronously", () => {
    const appended: unknown[] = [];
    const removed: unknown[] = [];
    const clickSpy = vi.fn();

    const fakeAnchor = {
      href: "",
      download: "",
      rel: "",
      style: { display: "" },
      click: clickSpy,
      parentNode: {
        removeChild: (node: unknown) => removed.push(node),
      },
    };

    globalThis.document = {
      body: {
        appendChild: (node: unknown) => {
          appended.push(node);
          return node;
        },
      },
      createElement: () => fakeAnchor,
    } as unknown as Document;

    globalThis.window = globalThis as unknown as Window & typeof globalThis;

    URL.createObjectURL = vi.fn(() => "blob:https://soisan.vn/mock-id");
    const revokeSpy = vi.fn();
    URL.revokeObjectURL = revokeSpy;

    const blob = new Blob(["demo"], { type: "text/csv" });
    triggerBlobDownload(blob, "Mau_Shopee.xlsx", 5000);

    expect(appended).toHaveLength(1);
    expect(fakeAnchor.download).toBe("Mau_Shopee.xlsx");
    expect(fakeAnchor.rel).toBe("noopener");
    expect(fakeAnchor.style.display).toBe("none");
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(revokeSpy).not.toHaveBeenCalled();

    vi.advanceTimersByTime(5000);
    expect(removed).toHaveLength(1);
    expect(revokeSpy).toHaveBeenCalledWith("blob:https://soisan.vn/mock-id");
  });
});
