/** Keep the same retry key across reloads when the response to a financial write is uncertain. */
export class PendingMoneyRequest<T extends object> {
  private readonly storageKey: string;
  private current: (T & { idempotencyKey: string }) | null;
  constructor(scope: string) {
    this.storageKey = "rental-pending-money:" + scope;
    try {
      this.current = JSON.parse(
        sessionStorage.getItem(this.storageKey) || "null",
      );
      if (this.current && typeof this.current.idempotencyKey !== "string")
        this.current = null;
    } catch {
      this.current = null;
    }
  }
  pending() {
    return this.current;
  }
  prepare(body: T): T & { idempotencyKey: string } {
    if (this.current) {
      const { idempotencyKey, ...old } = this.current;
      if (JSON.stringify(old) !== JSON.stringify(body))
        throw new Error(
          "Yêu cầu thu tiền trước chưa được xác nhận. Giữ nguyên thông tin để gửi lại hoặc tra cứu phiếu trước khi lập khoản mới.",
        );
      return this.current;
    }
    const request = { ...body, idempotencyKey: crypto.randomUUID() };
    // Persist before sending. If storage is unavailable, no money request is sent.
    sessionStorage.setItem(this.storageKey, JSON.stringify(request));
    this.current = request;
    return request;
  }
  complete() {
    sessionStorage.removeItem(this.storageKey);
    this.current = null;
  }
}
