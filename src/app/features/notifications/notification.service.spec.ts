import { provideHttpClient } from "@angular/common/http";
import { HttpTestingController, provideHttpClientTesting } from "@angular/common/http/testing";
import { signal } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AuthService } from "../../core/auth/auth.service";
import { UserNotification } from "./notification.model";
import { NotificationService } from "./notification.service";

const make = (id: string, read: boolean): UserNotification => ({
  id, title: "Thông báo thử", message: "Nội dung thử nghiệm", category: "SYSTEM", read,
  createdAt: "2026-12-14T00:00:00Z", readAt: read ? "2026-12-14T00:05:00Z" : null,
});
describe("NotificationService shared session-scoped inbox", () => {
  const session = signal<number | null>(1);
  let api: NotificationService;
  let http: HttpTestingController;
  beforeEach(() => {
    session.set(1);
    TestBed.configureTestingModule({providers:[provideHttpClient(),provideHttpClientTesting(),
      {provide:AuthService,useValue:{activeSessionId:session}}]});
    api=TestBed.inject(NotificationService); http=TestBed.inject(HttpTestingController);
  });
  afterEach(() => {http.verify();TestBed.resetTestingModule();});
  function seed() { api.getMine().subscribe(); http.expectOne("/api/notifications/me").flush([make("n1",false),make("n2",true),make("n3",false)]); }
  it("counts unread notifications from the server", () => {seed();expect(api.unreadCount()).toBe(2);});
  it("updates all views once even when PATCH is repeated", () => {
    seed();
    for(let i=0;i<2;i++) {
      api.markAsRead("n1").subscribe(); const req=http.expectOne("/api/notifications/n1/read");
      expect(req.request.method).toBe("PATCH");expect(req.request.body).toEqual({});req.flush(make("n1",true));
      expect(api.unreadCount()).toBe(1);
    }
    expect(api.items()[0].read).toBe(true);
  });
  it("does not decrement on a failed read", () => {
    seed();api.markAsRead("n1").subscribe({error:()=>{}});
    http.expectOne("/api/notifications/n1/read").flush(null,{status:500,statusText:"Error"});
    expect(api.unreadCount()).toBe(2);
  });
  it("ignores an old poll received after a successful read", () => {
    seed();api.getMine().subscribe();const old=http.expectOne("/api/notifications/me");
    api.markAsRead("n1").subscribe();http.expectOne("/api/notifications/n1/read").flush(make("n1",true));
    old.flush([make("n1",false),make("n3",false)]);
    expect(api.unreadCount()).toBe(1);expect(api.items()[0].read).toBe(true);
  });
  it("ignores out-of-order fetches", () => {
    api.getMine().subscribe();const old=http.expectOne("/api/notifications/me");
    api.getMine().subscribe();http.expectOne("/api/notifications/me").flush([make("new",false)]);
    old.flush([make("old",false)]);expect(api.items()[0].id).toBe("new");
  });
  it("drops old session data and late responses after a switch", () => {
    seed();api.getMine().subscribe();const old=http.expectOne("/api/notifications/me");
    session.set(2);expect(api.items()).toEqual([]);expect(api.unreadCount()).toBe(0);
    old.flush([make("private-old",false)]);expect(api.items()).toEqual([]);
    api.getMine().subscribe();http.expectOne("/api/notifications/me").flush([make("current",false)]);
    expect(api.items()[0].id).toBe("current");
  });
  it("marks the full inbox read with one request and fences stale polling", () => {
    seed(); api.getMine().subscribe(); const old = http.expectOne("/api/notifications/me");
    api.markAllAsRead().subscribe();
    expect(api.markingAll()).toBe(true);
    const req = http.expectOne("/api/notifications/me/read-all");
    expect(req.request.method).toBe("PATCH"); expect(req.request.body).toEqual({});
    api.markAllAsRead().subscribe(); http.expectNone("/api/notifications/me/read-all");
    req.flush([make("n1",true),make("n2",true),make("n3",true)]);
    old.flush([make("n1",false),make("n2",true),make("n3",false)]);
    expect(api.unreadCount()).toBe(0); expect(api.items().every(i => i.read)).toBe(true);
    expect(api.markingAll()).toBe(false);
  });
  it("preserves badge on failed bulk read", () => {
    seed(); api.markAllAsRead().subscribe({error:()=>{}});
    http.expectOne("/api/notifications/me/read-all").flush(null,{status:503,statusText:"Unavailable"});
    expect(api.unreadCount()).toBe(2); expect(api.markingAll()).toBe(false);
  });
  it("ignores old bulk response after switching accounts", () => {
    seed(); api.markAllAsRead().subscribe(); const pending=http.expectOne("/api/notifications/me/read-all");
    session.set(2); expect(api.markingAll()).toBe(false);
    api.getMine().subscribe(); http.expectOne("/api/notifications/me").flush([make("current",false)]);
    pending.flush([make("old-private",true)]);
    expect(api.items()[0].id).toBe("current"); expect(api.unreadCount()).toBe(1);
  });
  it("keeps a concurrent unread notification returned by the server", () => {
    seed(); api.markAllAsRead().subscribe();
    http.expectOne("/api/notifications/me/read-all").flush([make("new",false),make("n1",true),make("n2",true),make("n3",true)]);
    expect(api.unreadCount()).toBe(1); expect(api.items()[0].id).toBe("new");
  });
  it("clears state and invalidates in-flight responses", () => {
    seed();api.getMine().subscribe();const old=http.expectOne("/api/notifications/me");
    api.clearUnreadCount();old.flush([make("stale",false)]);expect(api.items()).toEqual([]);
  });
});
