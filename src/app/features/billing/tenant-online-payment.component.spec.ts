import { provideHttpClient } from "@angular/common/http";
import { HttpTestingController, provideHttpClientTesting } from "@angular/common/http/testing";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Invoice, OnlinePaymentTransaction } from "./billing.models";
import { TenantInvoicesComponent } from "./tenant-invoices.component";
import { PAYMENT_QR_RENDERER, TenantOnlinePaymentComponent } from "./tenant-online-payment.component";

const renderQr = vi.fn<(payload: string, options: unknown) => Promise<string>>();

const qrImage = "data:image/png;base64,fixture";
const qrPayload = "synthetic-payment-qr-fixture";

const path = "/api/payments/transactions";
const invoice: Invoice = {
  id: "11111111-1111-4111-8111-111111111111", propertyId: "property", roomId: "room",
  contractId: "contract", tenantUserId: "tenant", billingPeriod: "2026-12", status: "PARTIALLY_PAID",
  issueDate: "2026-12-01", dueDate: "2026-12-10", originalDueDate: "2026-12-06",
  totalAmount: 1000000, paidAmount: 250000, outstandingAmount: 750000,
  createdBy: "owner", createdAt: "2026-12-01", lines: [],
};
const tx: OnlinePaymentTransaction = {
  id: "22222222-2222-4222-8222-222222222222", invoiceId: invoice.id, amount: invoice.outstandingAmount,
  currency: "VND", provider: "PAYOS", status: "PENDING",
  checkoutUrl: "https://pay.payos.vn/web/fixture", billingApplied: false,
};
const statusPath = path + "/" + tx.id;

describe("Tenant online payment", () => {
  let http: HttpTestingController;

  beforeEach(() => {
    vi.useFakeTimers();
    renderQr.mockReset();
    renderQr.mockResolvedValue(qrImage);
    sessionStorage.clear();
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: PAYMENT_QR_RENDERER, useValue: renderQr }],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify({ ignoreCancelled: true });
    TestBed.resetTestingModule();
    sessionStorage.clear();
    history.replaceState(null, "", "/");
    vi.useRealTimers();
  });

  function render(value = invoice) {
    const fixture = TestBed.createComponent(TenantOnlinePaymentComponent);
    fixture.componentRef.setInput("invoice", value);
    fixture.detectChanges();
    return fixture;
  }

  function content(fixture: ComponentFixture<unknown>): string {
    fixture.detectChanges();
    return fixture.nativeElement.textContent;
  }

  function submit(fixture: ComponentFixture<TenantOnlinePaymentComponent>) {
    fixture.componentInstance.start();
    return http.expectOne({ method: "POST", url: path });
  }

  it.each(["DRAFT", "CANCELLED", "PAID"] as const)("hides checkout for %s", status => {
    const fixture = render({ ...invoice, status });
    expect(fixture.nativeElement.querySelector("button")).toBeNull();
    fixture.componentInstance.start();
    http.expectNone(path);
  });

  it("hides checkout for zero outstanding balance", () => {
    expect(render({ ...invoice, outstandingAmount: 0 }).nativeElement.querySelector("button")).toBeNull();
  });

  it("sends the entire partial balance and serializes double-click and network retry", () => {
    const fixture = render();
    expect(content(fixture)).toContain("750.000");
    const request = submit(fixture);
    fixture.componentInstance.start();
    fixture.componentInstance.retry();
    http.expectNone(path);
    expect(request.request.body).toEqual({ invoiceId: invoice.id, amount: 750000 });
    const key = request.request.headers.get("Idempotency-Key");
    expect(key).toMatch(/^[0-9a-f-]{36}$/);
    request.error(new ProgressEvent("error"));
    expect(content(fixture)).toContain("Chưa xác định");
    fixture.componentInstance.retry();
    const retry = http.expectOne({ method: "POST", url: path });
    expect(retry.request.headers.get("Idempotency-Key")).toBe(key);
    expect(retry.request.body).toEqual(request.request.body);
    retry.flush(tx);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector("a").getAttribute("href")).toBe(tx.checkoutUrl);
  });

  it("keeps the checkout link when a provider QR payload is present", () => {
    const fixture = render();
    submit(fixture).flush({ ...tx, qrPayload: "fixture-qr-payload" });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector("a").getAttribute("href")).toBe(tx.checkoutUrl);
    expect(fixture.nativeElement.textContent).not.toContain("fixture-qr-payload");
    http.expectNone(() => true);
  });

  async function settleQr(
    fixture: ComponentFixture<TenantOnlinePaymentComponent>
  ) {
    fixture.detectChanges();
    await Promise.resolve();
    await Promise.resolve();
    fixture.detectChanges();
  }

  it("renders the verified QR payload locally", async () => {
    const fixture = render();

    submit(fixture).flush({ ...tx, qrPayload });

    await settleQr(fixture);

    expect(renderQr).toHaveBeenCalledWith(
      qrPayload,
      expect.objectContaining({
        width: 240,
        margin: 4,
        errorCorrectionLevel: "M",
      }),
    );

    const img = fixture.nativeElement.querySelector(
      ".payment-qr img"
    );

    expect(img).not.toBeNull();
    expect(img.getAttribute("src")).toBe(qrImage);

    expect(
      fixture.nativeElement.querySelector("a").getAttribute("href")
    ).toBe(tx.checkoutUrl);

    http.expectNone(() => true);
  });

  it.each([null, "", "   "])(
    "does not render a missing QR payload: %s",
    async payload => {
      const fixture = render();

      submit(fixture).flush({
        ...tx,
        qrPayload: payload,
      });

      await settleQr(fixture);

      expect(renderQr).not.toHaveBeenCalled();
      expect(
        fixture.nativeElement.querySelector(".payment-qr img")
      ).toBeNull();

      http.expectNone({ method: "POST", url: path });
    },
  );

  it.each(["SUCCESS", "FAILED", "CANCELLED", "TIMEOUT"] as const)(
    "does not render QR for %s",
    async status => {
      const fixture = render();

      submit(fixture).flush({
        ...tx,
        status,
        qrPayload,
      });

      await settleQr(fixture);

      expect(renderQr).not.toHaveBeenCalled();
      expect(
        fixture.nativeElement.querySelector(".payment-qr img")
      ).toBeNull();
    },
  );

  it("removes the QR when the provider no longer supplies it", async () => {
    const fixture = render();

    submit(fixture).flush({ ...tx, qrPayload });
    await settleQr(fixture);

    expect(fixture.componentInstance.qrImageUrl()).toBe(qrImage);

    vi.advanceTimersByTime(3000);

    http.expectOne(statusPath).flush({
      ...tx,
      qrPayload: null,
    });

    await settleQr(fixture);

    expect(fixture.componentInstance.qrImageUrl()).toBeNull();
    expect(
      fixture.nativeElement.querySelector(".payment-qr img")
    ).toBeNull();

    http.expectNone({ method: "POST", url: path });
  });

  it("removes the QR when the invoice balance changes", async () => {
    const fixture = render();

    submit(fixture).flush({ ...tx, qrPayload });
    await settleQr(fixture);

    expect(fixture.componentInstance.qrImageUrl()).toBe(qrImage);

    fixture.componentRef.setInput("invoice", {
      ...invoice,
      outstandingAmount: 500000,
    });

    await settleQr(fixture);

    expect(fixture.componentInstance.qrImageUrl()).toBeNull();
    expect(
      fixture.nativeElement.querySelector(".payment-qr img")
    ).toBeNull();
  });

  it("keeps the HTTPS fallback when QR generation fails", async () => {
    renderQr.mockRejectedValueOnce(
      new Error("Synthetic renderer failure")
    );

    const fixture = render();

    submit(fixture).flush({ ...tx, qrPayload });
    await settleQr(fixture);

    expect(fixture.componentInstance.qrImageUrl()).toBeNull();

    expect(
      fixture.nativeElement.querySelector("a").getAttribute("href")
    ).toBe(tx.checkoutUrl);

    http.expectNone({ method: "POST", url: path });
  });

  it("discards an asynchronous QR result after payment succeeds", async () => {
    let finish!: (url: string) => void;

    renderQr.mockReturnValueOnce(
      new Promise<string>(resolve => {
        finish = resolve;
      })
    );

    const fixture = render();

    submit(fixture).flush({ ...tx, qrPayload });
    fixture.detectChanges();

    expect(renderQr).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(3000);

    http.expectOne(statusPath).flush({
      ...tx,
      status: "SUCCESS",
      qrPayload: null,
      billingApplied: false,
    });

    fixture.detectChanges();

    finish(qrImage);

    await settleQr(fixture);

    expect(fixture.componentInstance.qrImageUrl()).toBeNull();
    expect(
      fixture.nativeElement.querySelector(".payment-qr img")
    ).toBeNull();
  });

  it("restores a saved ID with GET, rejects an unsafe URL and ignores return query values", () => {
    const first = render();
    submit(first).flush({ ...tx, checkoutUrl: null, qrPayload: null });
    expect(content(first)).toContain("Đang chờ đối soát");
    first.destroy();
    history.replaceState(null, "", "/tenant/invoices?status=PAID&code=00&success=true");
    const restored = render();
    vi.advanceTimersByTime(0);
    http.expectOne({ method: "GET", url: statusPath }).flush({ ...tx, checkoutUrl: "javascript:alert(1)" });
    expect(content(restored)).toContain("Đang chờ đối soát");
    expect(restored.nativeElement.querySelector("a")).toBeNull();
    expect(content(restored)).not.toContain("Thanh toán hoàn tất");
    http.expectNone({ method: "POST", url: path });
  });

  it("recovers an unknown POST after refresh by replaying the same key on explicit retry", () => {
    const first = render();
    const request = submit(first);
    const key = request.request.headers.get("Idempotency-Key");
    first.destroy();
    expect(request.cancelled).toBe(true);
    const restored = render();
    http.expectNone(path);
    restored.componentInstance.retry();
    const retry = http.expectOne({ method: "POST", url: path });
    expect(retry.request.headers.get("Idempotency-Key")).toBe(key);
    retry.flush({ ...tx, checkoutUrl: null, status: "TIMEOUT" });
    expect(content(restored)).toContain("Đang chờ đối soát");
    restored.componentInstance.start();
    http.expectNone(path);
  });

  it("replays a timed-out POST without changing its key or amount", () => {
    const fixture = render();
    const original = submit(fixture);
    const key = original.request.headers.get("Idempotency-Key");
    vi.advanceTimersByTime(12000);
    expect(original.cancelled).toBe(true);
    expect(content(fixture)).toContain("Chưa xác định");
    http.expectNone(path);
    fixture.componentInstance.retry();
    const retry = http.expectOne(path);
    expect(retry.request.headers.get("Idempotency-Key")).toBe(key);
    expect(retry.request.body).toEqual(original.request.body);
    retry.flush(tx);
  });

  it("reopens a saved invoice even when it is outside the first page", () => {
    const first = render();
    submit(first).flush(tx);
    first.destroy();
    const restored = TestBed.createComponent(TenantInvoicesComponent);
    restored.detectChanges();
    http.expectOne(req => req.url === "/api/invoices/me").flush({
      content: [], page: 0, totalElements: 21, totalPages: 2, size: 20,
    });
    http.expectOne("/api/debts/me").flush({});
    http.expectOne("/api/invoices/" + invoice.id).flush(invoice);
    restored.detectChanges();
    http.expectOne("/api/invoices/" + invoice.id + "/payment-history").flush([]);
    http.expectOne("/api/invoices/" + invoice.id + "/payment-extensions/details").flush({ history: [] });
    vi.advanceTimersByTime(0);
    http.expectOne(statusPath).flush(tx);
    expect(restored.componentInstance.selected()?.id).toBe(invoice.id);
    http.expectNone({ method: "POST", url: path });
  });

  it("limits polling and cancels request and timer on destruction", () => {
    const fixture = render();
    submit(fixture).flush(tx);
    for (let i = 0; i < 20; i++) {
      vi.advanceTimersByTime(3000);
      http.expectOne(statusPath).flush(tx);
    }
    vi.advanceTimersByTime(30000);
    http.expectNone(statusPath);
    expect(content(fixture)).toContain("Đã dừng kiểm tra tự động");
    fixture.componentInstance.retry();
    vi.advanceTimersByTime(0);
    const pending = http.expectOne(statusPath);
    fixture.destroy();
    expect(pending.cancelled).toBe(true);
    vi.advanceTimersByTime(30000);
    http.expectNone(statusPath);
  });

  it.each([
    [409, "Hóa đơn đã thay đổi"], [503, "Thanh toán online chưa khả dụng"],
  ] as const)("shows HTTP %s and retains the request key", (status, message) => {
    const fixture = render();
    const request = submit(fixture);
    const key = request.request.headers.get("Idempotency-Key");
    request.flush({}, { status, statusText: "Fixture error" });
    expect(content(fixture)).toContain(message);
    fixture.componentInstance.retry();
    const retry = http.expectOne(path);
    expect(retry.request.headers.get("Idempotency-Key")).toBe(key);
    retry.flush(tx);
  });

  it.each([["FAILED", "thất bại"], ["CANCELLED", "đã hủy"]] as const)(
    "displays %s and stops polling", (status, label) => {
      const fixture = render();
      submit(fixture).flush({ ...tx, status, qrPayload: "stale-fixture-qr" });
      expect(content(fixture)).toContain(label);
      expect(fixture.nativeElement.querySelector("a")).toBeNull();
      vi.advanceTimersByTime(30000);
      http.expectNone(statusPath);
    },
  );

  it("refreshes the invoice and history only after Billing confirms application", () => {
    const fixture = TestBed.createComponent(TenantInvoicesComponent);
    fixture.detectChanges();
    http.expectOne(req => req.url === "/api/invoices/me").flush({
      content: [invoice], page: 0, totalElements: 1, totalPages: 1, size: 20,
    });
    http.expectOne("/api/debts/me").flush({});
    fixture.componentInstance.selected.set(invoice);
    fixture.detectChanges();
    http.expectOne("/api/invoices/" + invoice.id + "/payment-history").flush([]);
    const extension = http.match(req => req.url.includes("/payment-extensions"));
    extension.forEach(request => request.flush({ history: [] }));
    const button = Array.from(fixture.nativeElement.querySelectorAll("button") as NodeListOf<HTMLButtonElement>)
      .find(element => element.textContent?.includes("Thanh toán online"));
    expect(button).toBeDefined();
    button!.click();
    http.expectOne(path).flush({ ...tx, status: "SUCCESS" });
    expect(content(fixture)).toContain("đang cập nhật công nợ");
    expect(fixture.componentInstance.selected()?.outstandingAmount).toBe(750000);
    http.expectNone("/api/invoices/" + invoice.id);
    vi.advanceTimersByTime(3000);
    http.expectOne(statusPath).flush({ ...tx, status: "SUCCESS", billingApplied: true });
    http.expectOne("/api/invoices/" + invoice.id).flush({
      ...invoice, status: "PAID", paidAmount: 1000000, outstandingAmount: 0,
    });
    expect(content(fixture)).toContain("Thanh toán hoàn tất");
    expect(fixture.componentInstance.selected()?.outstandingAmount).toBe(0);
    expect(fixture.componentInstance.selected()?.dueDate).toBe(invoice.dueDate);
    expect(fixture.componentInstance.selected()?.originalDueDate).toBe(invoice.originalDueDate);
    http.expectOne("/api/invoices/" + invoice.id + "/payment-history").flush([]);
    http.expectOne("/api/debts/me").flush({});
    http.match(req => req.url.includes("/payment-extensions")).forEach(request => request.flush({ history: [] }));
    vi.advanceTimersByTime(30000);
    http.expectNone(statusPath);
  });
});
