import { provideHttpClient } from "@angular/common/http";
import {
  HttpTestingController,
  provideHttpClientTesting,
} from "@angular/common/http/testing";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AuthService } from "../../core/auth/auth.service";
import { AiAssistantComponent } from "./ai-assistant.component";

describe("AiAssistantComponent", () => {
  const endpoint = "/api/ai/chat";
  const launcher = 'button[aria-label="Mở trợ lý Rental"]';
  const close = 'button[aria-label="Đóng trợ lý Rental"]';
  const startNewConversation =
    'button[aria-label="Bắt đầu cuộc trò chuyện mới"]';
  const question = "Hóa đơn sau khi phát hành có trạng thái gì?";
  const answer = "Hóa đơn chuyển từ DRAFT sang ISSUED.";
  let fixture: ComponentFixture<AiAssistantComponent>;
  let host: HTMLElement;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [AiAssistantComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: { activeSessionId: () => 1 } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(AiAssistantComponent);
    fixture.componentRef.setInput("sessionId", 1);
    host = fixture.nativeElement;
    fixture.detectChanges();
  });

  afterEach(() => {
    http.verify();
    vi.useRealTimers();
  });

  function element<T extends HTMLElement = HTMLElement>(selector: string): T {
    const found = host.querySelector<T>(selector);
    if (!found) throw new Error(`Missing element "${selector}"`);
    return found;
  }

  function click(selector: string): void {
    element<HTMLButtonElement>(selector).click();
    fixture.detectChanges();
  }

  function typeQuestion(value: string): void {
    const field = element<HTMLTextAreaElement>("textarea");
    field.value = value;
    field.dispatchEvent(new Event("input", { bubbles: true }));
    fixture.detectChanges();
  }

  function submit(): void {
    element("form").dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true }),
    );
    fixture.detectChanges();
  }

  function pressEnter(options: KeyboardEventInit = {}): KeyboardEvent {
    const event = new KeyboardEvent("keydown", {
      key: "Enter",
      bubbles: true,
      cancelable: true,
      ...options,
    });
    element("textarea").dispatchEvent(event);
    fixture.detectChanges();
    return event;
  }

  function askQuestion(value = question): void {
    click(launcher);
    typeQuestion(value);
    click('button[type="submit"]');
  }

  it("mở, đóng và trả focus cho đúng nút", async () => {
    fixture.autoDetectChanges();
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(element(launcher).title).toBe("Mở trợ lý Rental");
    click(launcher);
    await fixture.whenStable();
    expect(element('[role="dialog"]').textContent).toContain("Trợ lý Rental");
    expect(document.activeElement).toBe(element("textarea"));

    click(close);
    await fixture.whenStable();
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(element(launcher));

    click(launcher);
    element("textarea").dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    fixture.detectChanges();
    await fixture.whenStable();
    expect(document.activeElement).toBe(element(launcher));
    http.expectNone(endpoint);
  });

  it("hiển thị lời chào và chỉ gửi câu hỏi gợi ý khi được chọn", () => {
    click(launcher);
    expect(host.textContent).toContain("Xin chào!");
    expect(
      Array.from(host.querySelectorAll(".suggestions button")).map((button) =>
        button.textContent?.trim(),
      ),
    ).toEqual([
      "Hóa đơn được phát hành như thế nào?",
      "Cần thông tin gì để lập hợp đồng thuê?",
      "Làm thế nào để đặt lịch xem phòng?",
      "Đăng ký tài khoản xong tôi đã là người thuê chưa?",
    ]);
    http.expectNone(endpoint);

    click(".suggestions button");
    const request = http.expectOne(endpoint);
    expect(request.request.body).toEqual({
      question: "Hóa đơn được phát hành như thế nào?",
    });
    request.flush({ answer, sources: [] });
  });

  it.each(["", "   \t\n "])("từ chối câu hỏi trống %j", (input) => {
    click(launcher);
    typeQuestion(input);
    expect(element<HTMLButtonElement>('button[type="submit"]').disabled).toBe(
      true,
    );
    expect(element(".character-count").textContent).toContain("0 / 1000");
    submit();
    pressEnter();
    http.expectNone(endpoint);
  });

  it("chặn câu hỏi 1001 ký tự và cho gửi đúng 1000 ký tự sau khi trim", () => {
    click(launcher);
    typeQuestion("á".repeat(1001));
    expect(element(".character-count").textContent).toContain("1001 / 1000");
    expect(element("textarea").getAttribute("aria-invalid")).toBe("true");
    expect(element<HTMLButtonElement>('button[type="submit"]').disabled).toBe(
      true,
    );
    submit();
    http.expectNone(endpoint);

    const maxLengthQuestion = "á".repeat(1000);
    typeQuestion(`  ${maxLengthQuestion}  `);
    expect(element(".character-count").textContent).toContain("1000 / 1000");
    click('button[type="submit"]');
    const request = http.expectOne(endpoint);
    expect(request.request.body).toEqual({ question: maxLengthQuestion });
    request.flush({ answer, sources: [] });
  });

  it("hiện câu hỏi đã trim, báo đang xử lý và chặn lượt gửi đồng thời", () => {
    askQuestion(`  ${question}  `);
    const request = http.expectOne(endpoint);
    expect(request.request.body).toEqual({ question });
    expect(element(".message--user .message-text").textContent).toBe(question);
    expect(element('[role="status"]').textContent).toContain(
      "Đang xử lý câu hỏi",
    );
    expect(element<HTMLTextAreaElement>("textarea").value).toBe("");

    typeQuestion("Câu hỏi tiếp theo");
    expect(element<HTMLButtonElement>('button[type="submit"]').disabled).toBe(
      true,
    );
    submit();
    pressEnter();
    http.expectNone(endpoint);

    request.flush({ answer, sources: [] });
    fixture.detectChanges();
    expect(element('[role="status"]').textContent?.trim()).toBe("");
    expect(element<HTMLButtonElement>('button[type="submit"]').disabled).toBe(
      false,
    );
    expect(element<HTMLTextAreaElement>("textarea").value).toBe(
      "Câu hỏi tiếp theo",
    );
    expect(host.querySelectorAll(".message--user").length).toBe(1);

    click('button[type="submit"]');
    const nextRequest = http.expectOne(endpoint);
    expect(nextRequest.request.body).toEqual({ question: "Câu hỏi tiếp theo" });
    nextRequest.flush({ answer, sources: [] });
  });

  it("giữ xuống dòng, gộp chunk cùng tệp và hiển thị tên tài liệu", () => {
    askQuestion();
    const source = {
      title: "Hóa đơn, thanh toán và thu cọc",
      source: "billing-and-payment.md",
      chunkId: "rental-rag:billing-and-payment:001",
      score: 0.9222,
    };
    const multiline = `${answer}\nSau đó người thuê có thể thanh toán.`;
    http.expectOne(endpoint).flush({
      answer: multiline,
      sources: [source, { ...source, chunkId: "second-chunk" }],
    });
    fixture.detectChanges();

    expect(
      element(".message:not(.message--user) .message-text").textContent,
    ).toBe(multiline);
    const display = element<HTMLDetailsElement>("details.references");
    expect(display.open).toBe(false);
    expect(display.querySelector("summary")?.textContent).toContain(
      "Tài liệu tham khảo (1)",
    );
    display.querySelector("summary")!.click();
    expect(display.open).toBe(true);
    expect(display.textContent).toContain(source.title);
    expect(display.textContent).toContain(source.source);
    expect(display.textContent).not.toContain(String(source.score));
    expect(display.querySelectorAll("li").length).toBe(1);
    expect(display.querySelector("a")).toBeNull();
  });

  it("hiển thị câu trả lời khi thiếu nguồn", () => {
    askQuestion();
    const insufficient =
      "Tôi chưa có đủ thông tin trong tài liệu để trả lời câu hỏi này.";
    http.expectOne(endpoint).flush({ answer: insufficient, sources: [] });
    fixture.detectChanges();
    expect(
      element(".message:not(.message--user) .message-text").textContent,
    ).toBe(insufficient);
    expect(host.querySelector(".references")).toBeNull();
  });

  it.each([
    [400, "Câu hỏi chưa hợp lệ", false],
    [413, "Câu hỏi quá dài", false],
    [429, "Trợ lý đang bận", true],
    [503, "Trợ lý tạm thời không khả dụng", true],
    [504, "Trợ lý phản hồi quá lâu", true],
    [500, "Không thể nhận câu trả lời", true],
  ])(
    "hiển thị lỗi HTTP %s và giải phóng trạng thái chờ",
    (status, message, canRetry) => {
      askQuestion();
      const body =
        status === 503
          ? {
              code: "AI_GENERATION_NOT_CONFIGURED",
              message: "internal-fixture",
            }
          : null;
      http.expectOne(endpoint).flush(body, { status, statusText: "Error" });
      fixture.detectChanges();
      expect(element('[role="alert"]').textContent).toContain(message);
      expect(host.textContent).not.toContain("internal-fixture");
      expect(host.textContent).not.toContain("AI_GENERATION_NOT_CONFIGURED");
      expect(!!host.querySelector(".failure button")).toBe(canRetry);
      expect(element('[role="status"]').textContent?.trim()).toBe("");
      typeQuestion("Câu hỏi khác");
      expect(element<HTMLButtonElement>('button[type="submit"]').disabled).toBe(
        false,
      );
      http.expectNone(endpoint);
    },
  );

  it("báo lỗi mạng và cho thử lại thủ công", () => {
    askQuestion();
    http.expectOne(endpoint).error(new ProgressEvent("error"));
    fixture.detectChanges();
    expect(element('[role="alert"]').textContent).toContain(
      "Không thể kết nối",
    );
    expect(element(".failure button").textContent).toContain("Thử lại");
    expect(element('[role="status"]').textContent?.trim()).toBe("");
    http.expectNone(endpoint);
  });

  it("báo lỗi timeout và thoát trạng thái chờ", () => {
    vi.useFakeTimers();
    askQuestion();
    const request = http.expectOne(endpoint);
    vi.advanceTimersByTime(45_000);
    fixture.detectChanges();
    expect(request.cancelled).toBe(true);
    expect(element('[role="alert"]').textContent).toContain(
      "Trợ lý phản hồi quá lâu",
    );
    expect(element('[role="status"]').textContent?.trim()).toBe("");
    http.expectNone(endpoint);
  });

  it("thử lại câu hỏi thất bại một lần và giữ bản nháp đang nhập", () => {
    askQuestion();
    http
      .expectOne(endpoint)
      .flush(null, { status: 429, statusText: "Too Many Requests" });
    fixture.detectChanges();
    typeQuestion("Một bản nháp khác");
    const retryButton = element<HTMLButtonElement>(".failure button");
    retryButton.click();
    retryButton.click();
    fixture.detectChanges();

    const retry = http.expectOne(endpoint);
    expect(retry.request.body).toEqual({ question });
    expect(host.querySelectorAll(".message--user").length).toBe(1);
    retry.flush({ answer, sources: [] });
    fixture.detectChanges();
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(element<HTMLTextAreaElement>("textarea").value).toBe(
      "Một bản nháp khác",
    );
    expect(host.querySelectorAll(".message").length).toBe(2);
  });

  it("giữ lịch sử khi đóng panel trong lúc đợi phản hồi", () => {
    askQuestion();
    const request = http.expectOne(endpoint);
    click(close);
    expect(request.cancelled).toBe(false);
    request.flush({ answer, sources: [] });

    click(launcher);
    expect(element('[role="log"]').textContent).toContain(question);
    expect(element('[role="log"]').textContent).toContain(answer);
    http.expectNone(endpoint);
  });

  it("bắt đầu cuộc trò chuyện mới, hủy request cũ và xóa bản nháp", () => {
    askQuestion();
    const pending = http.expectOne(endpoint);
    typeQuestion("Bản nháp");
    click(startNewConversation);
    expect(pending.cancelled).toBe(true);
    expect(host.querySelector(".message")).toBeNull();
    expect(host.textContent).toContain("Xin chào!");
    expect(element('[role="status"]').textContent?.trim()).toBe("");
    expect(element<HTMLTextAreaElement>("textarea").value).toBe("");
    http.expectNone(endpoint);

    typeQuestion("Câu hỏi trong cuộc trò chuyện mới");
    click('button[type="submit"]');
    const next = http.expectOne(endpoint);
    expect(next.request.body).toEqual({
      question: "Câu hỏi trong cuộc trò chuyện mới",
    });
    next.flush({ answer, sources: [] });
  });

  it("xóa cả lỗi và nút thử lại khi bắt đầu cuộc trò chuyện mới", () => {
    askQuestion();
    http
      .expectOne(endpoint)
      .flush(null, { status: 503, statusText: "Unavailable" });
    fixture.detectChanges();
    expect(host.querySelector(".failure button")).not.toBeNull();
    click(startNewConversation);
    expect(host.querySelector(".failure")).toBeNull();
    expect(host.querySelector(".message")).toBeNull();
    http.expectNone(endpoint);
  });

  it("hiển thị HTML, script và tên nguồn dưới dạng văn bản", () => {
    askQuestion();
    const markup = "<img src=x onerror=alert(1)>\n<script>alert(1)</script>";
    http.expectOne(endpoint).flush({
      answer: markup,
      sources: [
        {
          title: "<b>Nguồn</b>",
          source: "javascript:alert(1)",
          chunkId: "1",
          score: 1,
        },
      ],
    });
    fixture.detectChanges();
    const log = element('[role="log"]');
    expect(
      element(".message:not(.message--user) .message-text").textContent,
    ).toBe(markup);
    expect(element(".references").textContent).toContain("<b>Nguồn</b>");
    expect(log.querySelector("img, script, b, a")).toBeNull();
  });

  it("gửi bằng Enter, giữ Shift+Enter và bỏ qua Enter khi IME đang nhập", () => {
    click(launcher);
    const field = element<HTMLTextAreaElement>("textarea");
    typeQuestion(question);
    expect(pressEnter({ shiftKey: true }).defaultPrevented).toBe(false);
    expect(pressEnter({ isComposing: true }).defaultPrevented).toBe(false);
    field.dispatchEvent(
      new CompositionEvent("compositionstart", { bubbles: true }),
    );
    expect(pressEnter().defaultPrevented).toBe(false);
    http.expectNone(endpoint);

    typeQuestion(`${question}\nCần xác nhận thêm.`);
    field.dispatchEvent(
      new CompositionEvent("compositionend", { bubbles: true }),
    );
    expect(pressEnter().defaultPrevented).toBe(true);
    const request = http.expectOne(endpoint);
    expect(request.request.body).toEqual({
      question: `${question}\nCần xác nhận thêm.`,
    });
    request.flush({ answer, sources: [] });
  });
});
