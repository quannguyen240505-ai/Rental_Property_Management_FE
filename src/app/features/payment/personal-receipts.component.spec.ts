import { signal } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { provideRouter, Router, UrlTree } from "@angular/router";
import { provideHttpClient, withInterceptors } from "@angular/common/http";
import { HttpTestingController, provideHttpClientTesting } from "@angular/common/http/testing";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { of, Subject, throwError } from "rxjs";
import { AuthService } from "../../core/auth/auth.service";
import { authInterceptor } from "../../core/auth/auth.interceptor";
import { PersonalReceiptsComponent } from "./personal-receipts.component";
import { ViewingService } from "../viewing/viewing.service";
import { customerReceiptGuard } from "./payment.guard";
import { CustomerReceipt, PaymentService } from "./payment.service";

const receipt: CustomerReceipt = {
  receipt: {
    id: "old-receipt",
    receiptReference: "DC-before-promotion",
    receiptCode: "DC-before-promotion",
    holdId: "hold",
    roomId: "room",
    propertyId: "property",
    customerId: "same-user",
    amount: 1250000,
    paymentMethod: "CASH",
    status: "OWNER_VERIFIED",
    createdAt: "2026-12-28T02:15:00",
  },
  customerConfirmed: false,
};

describe("Personal receipt role guard", () => {
  it.each(["CUSTOMER", "TENANT", "OWNER", "STAFF", "UNRECOGNIZED", null])(
    "enforces personal read access for %s",
    (role) => {
      TestBed.configureTestingModule({
        providers: [
          provideRouter([]),
          {
            provide: AuthService,
            useValue: { role: () => role, isAuthenticated: () => role !== null },
          },
        ],
      });
      const result = TestBed.runInInjectionContext(() => customerReceiptGuard({} as never, {} as never));
      if (role === "CUSTOMER" || role === "TENANT") expect(result).toBe(true);
      else
        expect(TestBed.inject(Router).serializeUrl(result as UrlTree)).toBe(
          role === null ? "/login" : "/profile",
        );
    },
  );
  it("rejects a stale TENANT role without an authenticated session", () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {
          provide: AuthService,
          useValue: { role: () => "TENANT", isAuthenticated: () => false },
        },
      ],
    });
    const result = TestBed.runInInjectionContext(() => customerReceiptGuard({} as never, {} as never));
    expect(TestBed.inject(Router).serializeUrl(result as UrlTree)).toBe("/login");
  });
});

describe("Personal receipt UI after CUSTOMER to TENANT promotion", () => {
  const role = signal<string | null>("CUSTOMER");
  const publicRooms = vi.fn();
  const confirmed: CustomerReceipt = { ...receipt, customerConfirmed: true };
  let api: {
    myReceipts: ReturnType<typeof vi.fn>;
    confirmCash: ReturnType<typeof vi.fn>;
    confirmTopupCash: ReturnType<typeof vi.fn>;
    availableCash: ReturnType<typeof vi.fn>;
    handovers: ReturnType<typeof vi.fn>;
    createHandover: ReturnType<typeof vi.fn>;
    reconcileHandover: ReturnType<typeof vi.fn>;
    receiptHistory: ReturnType<typeof vi.fn>;
  };
  beforeEach(() => {
    role.set("CUSTOMER");
    publicRooms.mockReset().mockReturnValue(of([]));
    api = {
      myReceipts: vi.fn().mockReturnValue(of([receipt])),
      confirmCash: vi.fn().mockReturnValue(of(receipt)),
      confirmTopupCash: vi.fn(),
      availableCash: vi.fn().mockReturnValue(of([])),
      handovers: vi.fn().mockReturnValue(of([])),
      createHandover: vi.fn(),
      reconcileHandover: vi.fn(),
      receiptHistory: vi.fn(),
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {
          provide: AuthService,
          useValue: {
            role,
            activeSessionId: () => 1,
            token: () => "receipt-session",
            userId: () => "same-user",
          },
        },
        { provide: PaymentService, useValue: api },
        { provide: ViewingService, useValue: { publicRooms } },
      ],
    });
  });
  function render() {
    const fixture = TestBed.createComponent(PersonalReceiptsComponent);
    fixture.detectChanges();
    const dialog = fixture.nativeElement.querySelector("dialog") as HTMLDialogElement;
    dialog.showModal = () => dialog.setAttribute("open", "");
    dialog.close = () => {
      dialog.removeAttribute("open");
      dialog.dispatchEvent(new Event("close"));
    };
    return fixture;
  }
  function open(root: HTMLElement): HTMLDialogElement {
    root.querySelector<HTMLButtonElement>(".confirm-action")!.click();
    return root.querySelector("dialog")!;
  }
  function acknowledge(dialog: HTMLDialogElement): void {
    const checkbox = dialog.querySelector<HTMLInputElement>("input[type=checkbox]")!;
    checkbox.checked = true;
    checkbox.dispatchEvent(new Event("change"));
  }
  function send(dialog: HTMLDialogElement) {
    dialog.querySelector("form")!.dispatchEvent(new Event("submit", { cancelable: true }));
  }
  it("keeps the old receipt after promotion and removes confirm without a write", () => {
    const fixture = render();
    expect(fixture.nativeElement.textContent).toContain("DC-before-promotion");
    expect(fixture.nativeElement.querySelector(".confirm-action")).not.toBeNull();
    role.set("TENANT");
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain("DC-before-promotion");
    expect(fixture.nativeElement.textContent).toContain("Chủ trọ đã xác minh");
    expect(fixture.nativeElement.querySelector(".confirm-action")).toBeNull();
    expect(fixture.nativeElement.querySelector('a[href="/payments/deposit-receipts"]')).toBeNull();
    fixture.componentInstance.openConfirmation(receipt.receipt.id);
    fixture.componentInstance.confirm(new Event("submit"));
    expect(api.myReceipts).toHaveBeenCalledTimes(2);
    for (const fn of [
      api.confirmCash,
      api.availableCash,
      api.handovers,
      api.createHandover,
      api.reconcileHandover,
      api.receiptHistory,
    ])
      expect(fn).not.toHaveBeenCalled();
  });
  it.each([
    ["REPORTED", "Đã ghi nhận"],
    ["CUSTOMER_CONFIRMED", "Khách đã xác nhận"],
    ["OWNER_VERIFIED", "Chủ trọ đã xác minh"],
    ["RECONCILED", "Đã đối soát"],
    ["TRANSFERRED", "Đã bàn giao"],
    ["CANCELLED", "Đã hủy"],
  ])("renders historical %s as read-only for TENANT", (status, label) => {
    role.set("TENANT");
    api.myReceipts.mockReturnValue(
      of([
        {
          ...receipt,
          customerConfirmed: status === "CUSTOMER_CONFIRMED",
          receipt: { ...receipt.receipt, status },
        },
      ]),
    );
    const fixture = render();
    expect(fixture.nativeElement.querySelector(".badge").textContent).toBe(label);
    expect(fixture.nativeElement.querySelector(".confirm-action")).toBeNull();
    fixture.componentInstance.openConfirmation("forged-receipt");
    fixture.componentInstance.confirm(new Event("submit"));
    expect(api.confirmCash).not.toHaveBeenCalled();
  });
  it("requires the checkbox before the CUSTOMER can acknowledge a verified cash receipt", () => {
    api.confirmCash.mockReturnValue(of(confirmed));
    api.myReceipts.mockReturnValueOnce(of([receipt])).mockReturnValueOnce(of([confirmed]));
    const fixture = render();
    const dialog = open(fixture.nativeElement);
    fixture.detectChanges();
    expect(dialog.open).toBe(true);
    expect(dialog.textContent).toContain("1.250.000");
    expect(dialog.textContent).toContain("Tiền mặt");
    expect(dialog.querySelector<HTMLButtonElement>("button[type=submit]")!.disabled).toBe(true);
    send(dialog);
    expect(api.confirmCash).not.toHaveBeenCalled();
    acknowledge(dialog);
    fixture.detectChanges();
    expect(dialog.querySelector<HTMLButtonElement>("button[type=submit]")!.disabled).toBe(false);
    send(dialog);
    fixture.detectChanges();
    expect(api.confirmCash).toHaveBeenCalledExactlyOnceWith("old-receipt");
    expect(api.myReceipts).toHaveBeenCalledTimes(2);
    expect(dialog.open).toBe(false);
    expect(fixture.nativeElement.querySelector(".confirm-action")).toBeNull();
    expect(fixture.nativeElement.querySelector(".badge").textContent).toBe("Chủ trọ đã xác minh");
    expect(fixture.nativeElement.querySelector(".cash-note").textContent).toContain(
      "Bạn đã xác nhận giao tiền mặt",
    );
  });
  it("confirms a top-up through its own action and reloads before owner verification", () => {
    const topup = { ...receipt, contractId: "contract", receipt: { ...receipt.receipt, status: "REPORTED" } };
    const result = { ...topup, customerConfirmed: true };
    api.confirmTopupCash.mockReturnValue(of(result));
    api.myReceipts.mockReturnValueOnce(of([topup])).mockReturnValueOnce(of([result]));
    const fixture = render();
    expect(fixture.nativeElement.textContent).toContain("Cọc bổ sung hợp đồng");
    const dialog = open(fixture.nativeElement);
    fixture.detectChanges();
    acknowledge(dialog);
    fixture.detectChanges();
    send(dialog);
    fixture.detectChanges();
    expect(api.confirmTopupCash).toHaveBeenCalledExactlyOnceWith("old-receipt");
    expect(api.confirmCash).not.toHaveBeenCalled();
    expect(fixture.nativeElement.textContent).toContain("Chờ chủ trọ xác minh");
  });
  it.each(["BANK_TRANSFER", "CANCELLED", "ALREADY_CONFIRMED"])(
    "keeps the existing CUSTOMER non-confirmable UI case %s",
    (kind) => {
      api.myReceipts.mockReturnValue(
        of([
          {
            ...receipt,
            customerConfirmed: kind === "ALREADY_CONFIRMED",
            receipt: {
              ...receipt.receipt,
              paymentMethod: kind === "BANK_TRANSFER" ? "BANK_TRANSFER" : "CASH",
              status: kind === "CANCELLED" ? "CANCELLED" : "REPORTED",
            },
          },
        ]),
      );
      const fixture = render();
      expect(fixture.nativeElement.querySelector(".confirm-action")).toBeNull();
      expect(api.confirmCash).not.toHaveBeenCalled();
    },
  );

  it("counts real receipt states and shows actionable receipts before history", () => {
    api.myReceipts.mockReturnValue(
      of([
        { ...receipt, customerConfirmed: true, receipt: { ...receipt.receipt, id: "paid" } },
        { ...receipt, receipt: { ...receipt.receipt, id: "needs-confirm", status: "REPORTED" } },
        {
          ...receipt,
          receipt: { ...receipt.receipt, id: "bank", paymentMethod: "BANK_TRANSFER", status: "REPORTED" },
        },
        {
          ...receipt,
          customerConfirmed: true,
          receipt: { ...receipt.receipt, id: "ack", status: "CUSTOMER_CONFIRMED" },
        },
      ]),
    );
    const fixture = render();
    expect(fixture.componentInstance.summary()).toEqual({ total: 4, pending: 1, verified: 1 });
    expect(fixture.nativeElement.querySelector("article").getAttribute("aria-labelledby")).toBe(
      "receipt-needs-confirm",
    );
    expect(fixture.nativeElement.querySelector("#receipt-history").textContent).toContain(
      "Lịch sử biên nhận",
    );
    expect(
      fixture.nativeElement.querySelector("#receipt-ack").closest("article").querySelector(".badge")
        .textContent,
    ).toBe("Khách đã xác nhận");
  });

  it("shows time in Vietnam and uses only matching public room and property data", () => {
    publicRooms.mockReturnValue(
      of([
        {
          id: "room",
          propertyId: "property",
          title: "Studio có ban công",
          propertyName: "Nhà trọ An Bình",
          code: "A101",
        },
        {
          id: "another",
          propertyId: "other",
          title: "Phòng bên ngoài",
          propertyName: "Khu khác",
          code: "C102",
        },
      ]),
    );
    const fixture = render();
    expect(fixture.nativeElement.querySelector("article h3").textContent).toContain("Studio có ban công");
    expect(fixture.nativeElement.querySelector("article").textContent).toContain("09:15");
    expect(fixture.nativeElement.querySelector("article").textContent).not.toContain("Phòng bên ngoài");
    expect(fixture.nativeElement.querySelector("article header").textContent).not.toContain(
      "DC-before-promotion",
    );
    expect(fixture.nativeElement.querySelector("article details").textContent).toContain(
      "DC-before-promotion",
    );
    expect(fixture.nativeElement.querySelector("article details").open).toBe(false);
  });

  it("keeps the receipt usable when public metadata is unavailable", () => {
    publicRooms.mockReturnValue(throwError(() => ({ status: 503 })));
    const fixture = render();
    expect(fixture.nativeElement.querySelector("article h3").textContent.trim()).toBe("Biên nhận tiền cọc");
    expect(fixture.nativeElement.querySelector(".confirm-action")).not.toBeNull();
  });

  it("resets the checkbox when the dialog is closed and reopened", () => {
    const fixture = render();
    const dialog = open(fixture.nativeElement);
    fixture.detectChanges();
    acknowledge(dialog);
    fixture.componentInstance.dismiss();
    fixture.detectChanges();
    expect(dialog.open).toBe(false);
    open(fixture.nativeElement);
    fixture.detectChanges();
    expect(dialog.querySelector<HTMLInputElement>("input")!.checked).toBe(false);
    expect(api.confirmCash).not.toHaveBeenCalled();
  });

  it("blocks repeat submissions and ignores a stale read after the server confirms payment", () => {
    const pending = new Subject<CustomerReceipt>();
    api.confirmCash.mockReturnValue(pending);
    const fixture = render();
    const dialog = open(fixture.nativeElement);
    fixture.detectChanges();
    acknowledge(dialog);
    send(dialog);
    send(dialog);
    const escape = new Event("cancel", { cancelable: true });
    dialog.dispatchEvent(escape);
    expect(escape.defaultPrevented).toBe(true);
    expect(api.confirmCash).toHaveBeenCalledTimes(1);
    pending.next(confirmed);
    pending.complete();
    fixture.detectChanges();
    expect(fixture.componentInstance.receipts()[0].customerConfirmed).toBe(true);
    expect(fixture.nativeElement.querySelector(".confirm-action")).toBeNull();
  });

  it("checks server state after a lost response before permitting another confirmation", () => {
    api.confirmCash.mockReturnValue(throwError(() => ({ status: 0 })));
    api.myReceipts.mockReturnValueOnce(of([receipt])).mockReturnValueOnce(of([confirmed]));
    const fixture = render();
    const dialog = open(fixture.nativeElement);
    fixture.detectChanges();
    acknowledge(dialog);
    send(dialog);
    fixture.detectChanges();
    expect(dialog.open).toBe(false);
    expect(fixture.nativeElement.textContent).toContain("đã ghi nhận xác nhận giao tiền mặt");
    expect(api.confirmCash).toHaveBeenCalledTimes(1);
    expect(api.myReceipts).toHaveBeenCalledTimes(2);
  });

  it("reports a conflict and stops offering confirmation after the receipt is cancelled", () => {
    api.confirmCash.mockReturnValue(throwError(() => ({ status: 409 })));
    api.myReceipts
      .mockReturnValueOnce(of([receipt]))
      .mockReturnValueOnce(of([{ ...receipt, receipt: { ...receipt.receipt, status: "CANCELLED" } }]));
    const fixture = render();
    const dialog = open(fixture.nativeElement);
    fixture.detectChanges();
    acknowledge(dialog);
    send(dialog);
    fixture.detectChanges();
    expect(dialog.textContent).toContain("Biên nhận đã đổi trạng thái");
    expect(dialog.querySelector<HTMLButtonElement>("button[type=submit]")!.disabled).toBe(true);
    expect(fixture.nativeElement.querySelector(".confirm-action")).toBeNull();
    send(dialog);
    expect(api.confirmCash).toHaveBeenCalledTimes(1);
  });

  it("shows a load failure and uses a read-only retry to render the empty state", () => {
    api.myReceipts.mockReturnValueOnce(throwError(() => ({ status: 503 }))).mockReturnValueOnce(of([]));
    const fixture = render();
    expect(fixture.nativeElement.querySelector("[role=alert]").textContent).toContain("Không tải được");
    fixture.nativeElement.querySelector(".empty button").click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector(".empty h2").textContent).toBe("Chưa có biên nhận tiền cọc");
    expect(api.myReceipts).toHaveBeenCalledTimes(2);
    expect(api.confirmCash).not.toHaveBeenCalled();
  });

  it("keeps statistics unknown while the first request is pending", () => {
    const pending = new Subject<CustomerReceipt[]>();
    api.myReceipts.mockReturnValue(pending);
    const fixture = render();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector(".skeleton")).not.toBeNull();
    expect(Array.from(root.querySelectorAll(".metric strong"), (element) => element.textContent)).toEqual([
      "—",
      "—",
      "—",
    ]);
    pending.next([receipt]);
    pending.complete();
    fixture.detectChanges();
    expect(root.querySelector(".skeleton")).toBeNull();
    expect(root.querySelector("article")).not.toBeNull();
  });
});

describe("Personal receipt HTTP identity boundary", () => {
  let http: HttpTestingController;
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        {
          provide: AuthService,
          useValue: {
            token: () => "fresh-tenant-token",
            role: () => "TENANT",
            userId: () => "untrusted-local-id",
          },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());
  it("loads only /me using bearer without client ownership IDs or mutations", () => {
    TestBed.inject(PaymentService)
      .myReceipts()
      .subscribe((rows) => expect(rows).toEqual([receipt]));
    const request = http.expectOne("/api/deposit-receipts/me?includeTopups=true");
    expect(request.request.method).toBe("GET");
    expect(request.request.params.keys()).toEqual(["includeTopups"]);
    expect(request.request.body).toBeNull();
    expect(request.request.headers.get("Authorization")).toBe("Bearer fresh-tenant-token");
    expect(request.request.headers.has("X-User-Id")).toBe(false);
    request.flush([receipt]);
  });
});
