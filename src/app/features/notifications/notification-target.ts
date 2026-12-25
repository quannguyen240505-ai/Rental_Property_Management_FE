import { UserNotification } from "./notification.model";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MANAGER_EVENTS = new Set(["VIEWING_REQUESTED", "VIEWING_CANCELLED"]);
const CUSTOMER_EVENTS = new Set(["VIEWING_CONFIRMED", "VIEWING_COMPLETED", "VIEWING_NO_SHOW", "VIEWING_CANCELLED"]);

/** Only allow known local routes, never trust a URL or parse a title from notification text. */
export function notificationTarget(item: UserNotification, role: string | null): string | null {
  const id = item.entityId;
  if (item.category !== "PROPERTY" || !id || !UUID.test(id) || !item.eventType) return null;
  const suffix = `?viewingId=${encodeURIComponent(id)}`;
  if ((role === "OWNER" || role === "STAFF") && MANAGER_EVENTS.has(item.eventType)) {
    return `/viewings/manage${suffix}`;
  }
  if ((role === "CUSTOMER" || role === "TENANT") && CUSTOMER_EVENTS.has(item.eventType)) {
    return `/viewings/my${suffix}`;
  }
  return null;
}
