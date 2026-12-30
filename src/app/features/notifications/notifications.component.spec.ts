import { provideHttpClient } from "@angular/common/http";
import { HttpTestingController, provideHttpClientTesting } from "@angular/common/http/testing";
import { signal } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { provideRouter } from "@angular/router";
import { afterEach, describe, expect, it } from "vitest";
import { AuthService } from "../../core/auth/auth.service";
import { UserNotification } from "./notification.model";
import { NotificationsComponent } from "./notifications.component";

describe("Pricing publication notification in tenant inbox", () => {
  afterEach(() => TestBed.resetTestingModule());

  it("renders the effective date returned by the REST endpoint and marks the notice read", () => {
    const session = signal<number | null>(1);
    TestBed.configureTestingModule({
      imports: [NotificationsComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), {
        provide: AuthService,
        useValue: { activeSessionId: session, role: () => "TENANT" },
      }],
    });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(NotificationsComponent);
    const notice: UserNotification = {
      id: "pricing-1", title: "Thay đổi bảng giá dịch vụ",
      message: "Bảng giá phiên bản 2 thay đổi từ ngày 2027-01-01. Đơn giá áp dụng theo kỳ thanh toán của hợp đồng.",
      category: "PROPERTY", eventType: "PRICING_POLICY_CHANGED",
      entityId: "2588a34c-49b3-4dd6-9058-94aff24d0edc", read: false,
      createdAt: "2026-12-18T10:00:00Z", readAt: null,
    };
    fixture.detectChanges();
    http.expectOne({ method: "GET", url: "/api/notifications/me" }).flush([notice]);
    fixture.detectChanges();
    const rendered = fixture.nativeElement.querySelector(".message");
    expect(rendered?.textContent).toContain(notice.title);
    expect(rendered?.textContent).toContain("2027-01-01");
    expect(fixture.componentInstance.unreadCount()).toBe(1);

    fixture.componentInstance.markRead(notice);
    http.expectOne({ method: "PATCH", url: "/api/notifications/pricing-1/read" })
      .flush({ ...notice, read: true, readAt: "2026-12-18T10:01:00Z" });
    fixture.detectChanges();
    expect(fixture.componentInstance.unreadCount()).toBe(0);
    expect(fixture.nativeElement.querySelector(".message")?.textContent).toContain("2027-01-01");
    http.verify();
  });
});
