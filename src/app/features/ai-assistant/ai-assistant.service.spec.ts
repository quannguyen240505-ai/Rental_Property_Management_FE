import { provideHttpClient } from "@angular/common/http";
import {
  HttpTestingController,
  provideHttpClientTesting,
} from "@angular/common/http/testing";
import { TestBed } from "@angular/core/testing";
import { TimeoutError, firstValueFrom } from "rxjs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AiAssistantService } from "./ai-assistant.service";

describe("AiAssistantService", () => {
  const endpoint = "/api/ai/chat";
  const question = "Hóa đơn sau khi phát hành có trạng thái gì?";
  let service: AiAssistantService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(AiAssistantService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    vi.useRealTimers();
  });

  it("chỉ gửi question dưới dạng JSON và nhận phản hồi kèm nguồn", async () => {
    const response = {
      answer: "Hóa đơn chuyển từ DRAFT sang ISSUED.",
      sources: [
        {
          title: "Hóa đơn, thanh toán và thu cọc",
          source: "billing-and-payment.md",
          chunkId: "rental-rag:billing-and-payment:001",
          score: 0.9222,
          content: "Chủ trọ kiểm tra hóa đơn trước khi phát hành.",
        },
      ],
    };
    const pending = firstValueFrom(service.ask(question));
    const request = http.expectOne({ method: "POST", url: endpoint });
    expect(request.request.body).toEqual({ question });
    expect(request.request.detectContentTypeHeader()).toBe("application/json");
    request.flush(response);

    await expect(pending).resolves.toEqual(response);
  });

  it("dùng tên nguồn làm tham số của route tải tệp cố định", async () => {
    const name = "https://example.invalid/pricing-and-fees.md?key=value&other=1";
    const pending = firstValueFrom(service.downloadDocument(name));
    const request = http.expectOne((req) => req.url === "/api/ai/documents");
    expect(request.request.method).toBe("GET");
    expect(request.request.params.keys()).toEqual(["name"]);
    expect(request.request.params.get("name")).toBe(name);
    expect(request.request.responseType).toBe("blob");
    const file = new Blob(["# Bảng giá"]);
    request.flush(file);
    await expect(pending).resolves.toBe(file);
  });

  it("nhận phản hồi với danh sách nguồn rỗng", async () => {
    const response = { answer: "Tôi chưa có đủ thông tin.", sources: [] };
    const pending = firstValueFrom(service.ask(question));
    http.expectOne(endpoint).flush(response);
    await expect(pending).resolves.toEqual(response);
  });

  it("trả lỗi HTTP gốc cho caller", async () => {
    const pending = firstValueFrom(service.ask(question));
    http
      .expectOne(endpoint)
      .flush(
        { code: "AI_BUSY" },
        { status: 429, statusText: "Too Many Requests" },
      );
    await expect(pending).rejects.toMatchObject({
      status: 429,
      error: { code: "AI_BUSY" },
    });
    http.expectNone(endpoint);
  });

  it("chờ qua mốc 35 giây, hủy ở 45 giây và cho phép caller xử lý timeout", () => {
    vi.useFakeTimers();
    const onError = vi.fn();
    service.ask(question).subscribe({ error: onError });
    const request = http.expectOne(endpoint);

    vi.advanceTimersByTime(35_000);
    expect(onError).not.toHaveBeenCalled();
    expect(request.cancelled).toBe(false);
    vi.advanceTimersByTime(10_000);
    expect(onError).toHaveBeenCalledExactlyOnceWith(expect.any(TimeoutError));
    expect(request.cancelled).toBe(true);
    http.expectNone(endpoint);
  });
});
