import { describe, expect, it } from "vitest";
import { UserNotification } from "./notification.model";
import { notificationTarget } from "./notification-target";

const id = "2588a34c-49b3-4dd6-9058-94aff24d0edc";
const item: UserNotification = {
  id: "n1", title: "Test", message: "Test", category: "PROPERTY", read: false,
  createdAt: "2026-12-14T00:00:00Z", readAt: null, entityId: id, eventType: "VIEWING_REQUESTED",
};
describe("notification target", () => {
  it.each(["OWNER", "STAFF"])("routes manager %s to exact viewing", role => {
    expect(notificationTarget(item, role)).toBe(`/viewings/manage?viewingId=${id}`);
    expect(notificationTarget({...item, eventType:"VIEWING_CANCELLED"}, role)).toBe(`/viewings/manage?viewingId=${id}`);
  });
  it.each(["CUSTOMER", "TENANT"])("routes viewing results for %s", role => {
    for (const eventType of ["VIEWING_CONFIRMED", "VIEWING_COMPLETED", "VIEWING_NO_SHOW", "VIEWING_CANCELLED"]) {
      expect(notificationTarget({...item,eventType}, role)).toBe(`/viewings/my?viewingId=${id}`);
    }
    expect(notificationTarget(item, role)).toBeNull();
  });
  it("rejects legacy rows, wrong roles, arbitrary targets and unrelated categories", () => {
    expect(notificationTarget({...item,entityId:null}, "OWNER")).toBeNull();
    expect(notificationTarget({...item,entityId:"https://example.org"}, "OWNER")).toBeNull();
    expect(notificationTarget({...item,eventType:"VIEWING_CONFIRMED"}, "OWNER")).toBeNull();
    expect(notificationTarget({...item,category:"BILLING"}, "OWNER")).toBeNull();
    expect(notificationTarget(item, null)).toBeNull();
  });
});
