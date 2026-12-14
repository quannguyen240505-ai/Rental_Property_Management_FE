import { NgTemplateOutlet } from "@angular/common";
import { HttpErrorResponse } from "@angular/common/http";
import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  afterRenderEffect,
  computed,
  effect,
  inject,
  input,
  signal,
  viewChild,
} from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { Subject, TimeoutError, finalize, map, takeUntil, tap } from "rxjs";

import { AuthService } from "../../core/auth/auth.service";
import { AiChatDocument, AiChatMessage } from "./ai-assistant.models";
import { AiAssistantService } from "./ai-assistant.service";
import { AiMarkdownComponent } from "./ai-markdown.component";

interface ChatFailure {
  readonly message: string;
  readonly retryQuestion: string | null;
}

const ERROR_MESSAGES: Partial<Record<number, string>> = {
  0: "Không thể kết nối với trợ lý. Hãy kiểm tra kết nối mạng rồi thử lại.",
  400: "Câu hỏi chưa hợp lệ. Hãy kiểm tra nội dung hoặc rút ngắn câu hỏi.",
  401: "Phiên đăng nhập đã hết hạn.",
  413: "Câu hỏi quá dài. Hãy rút ngắn nội dung rồi gửi lại.",
  429: "Trợ lý đang bận. Bạn có thể thử lại sau.",
  503: "Trợ lý tạm thời không khả dụng. Bạn có thể thử lại sau.",
  504: "Trợ lý phản hồi quá lâu. Bạn có thể thử lại.",
};
const GENERIC_ERROR = "Không thể nhận câu trả lời. Bạn có thể thử lại.";
const ROLE_SUGGESTIONS: Readonly<Record<string, readonly string[]>> = {
  CUSTOMER: [
    "Tôi muốn tìm phòng trọ thì bắt đầu từ đâu?",
    "Thuê phòng cần chuẩn bị những gì?",
    "Tiền Wi-Fi mỗi tháng bao nhiêu?",
    "Làm thế nào để đặt lịch xem phòng?",
  ],
  TENANT: [
    "Tôi có được cho bạn bè ở lại qua đêm không?",
    "Nếu phòng bị hỏng thiết bị thì liên hệ ai?",
    "Tiền điện, nước được tính như thế nào?",
    "Nếu muốn trả phòng trước hạn thì cần làm gì?",
  ],
  STAFF: [
    "Tôi cần làm gì khi khách đến xem phòng?",
    "Làm thế nào để ghi nhận tiền cọc?",
    "Tôi cần hỗ trợ người thuê như thế nào?",
  ],
  OWNER: [
    "Làm thế nào để quản lý bảng giá?",
    "Quy trình lập hợp đồng thuê như thế nào?",
    "Cần làm gì khi người thuê trả phòng?",
  ],
};
type DownloadStatus = "loading" | "error";

@Component({
  selector: "app-ai-assistant",
  standalone: true,
  imports: [NgTemplateOutlet, AiMarkdownComponent],
  templateUrl: "./ai-assistant.component.html",
  styleUrl: "./ai-assistant.component.css",
})
export class AiAssistantComponent {
  private readonly api = inject(AiAssistantService);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly launcher =
    viewChild<ElementRef<HTMLButtonElement>>("launcher");
  private readonly questionInput =
    viewChild<ElementRef<HTMLTextAreaElement>>("questionInput");
  private readonly transcript =
    viewChild<ElementRef<HTMLElement>>("transcript");
  private readonly conversationReset = new Subject<void>();
  private composing = false;

  readonly sessionId = input.required<number>();

  protected readonly maxQuestionLength = 1_000;
  protected readonly suggestions = computed(
    () => ROLE_SUGGESTIONS[this.auth.role() ?? ""] ?? [],
  );
  protected readonly isOpen = signal(false);
  protected readonly messages = signal<AiChatMessage[]>([]);
  protected readonly draft = signal("");
  protected readonly loading = signal(false);
  protected readonly failure = signal<ChatFailure | null>(null);
  protected readonly downloads = signal<ReadonlyMap<string, DownloadStatus>>(
    new Map(),
  );
  protected readonly questionLength = computed(
    () => this.draft().trim().length,
  );
  protected readonly overLimit = computed(
    () => this.questionLength() > this.maxQuestionLength,
  );
  protected readonly canSend = computed(
    () => !this.loading() && this.questionLength() > 0 && !this.overLimit(),
  );

  constructor() {
    afterRenderEffect({
      mixedReadWrite: () => {
        const transcript = this.transcript()?.nativeElement;
        if (!transcript) return;

        // Status rows can change height without adding a message.
        this.loading();
        this.failure();
        transcript.scrollTop = this.messages().length
          ? transcript.scrollHeight
          : 0;
      },
    });

    effect((onCleanup) => {
      const host = this.host.nativeElement;
      const viewport = host.ownerDocument.defaultView?.visualViewport;
      if (!this.isOpen() || !viewport) return;
      const layout = host.ownerDocument.documentElement;

      // The visible viewport can shrink or shift with a mobile keyboard or zoom.
      const fitViewport = () => {
        const bottom = Math.max(
          0,
          layout.clientHeight - viewport.offsetTop - viewport.height,
        );
        const right = Math.max(
          0,
          layout.clientWidth - viewport.offsetLeft - viewport.width,
        );
        host.style.setProperty(
          "--assistant-viewport-height",
          `${viewport.height}px`,
        );
        host.style.setProperty(
          "--assistant-viewport-width",
          `${viewport.width}px`,
        );
        host.style.setProperty("--assistant-viewport-bottom", `${bottom}px`);
        host.style.setProperty("--assistant-viewport-right", `${right}px`);
      };
      fitViewport();
      viewport.addEventListener("resize", fitViewport);
      viewport.addEventListener("scroll", fitViewport);
      onCleanup(() => {
        viewport.removeEventListener("resize", fitViewport);
        viewport.removeEventListener("scroll", fitViewport);
        host.style.removeProperty("--assistant-viewport-height");
        host.style.removeProperty("--assistant-viewport-width");
        host.style.removeProperty("--assistant-viewport-bottom");
        host.style.removeProperty("--assistant-viewport-right");
      });
    });
  }

  protected open(): void {
    this.isOpen.set(true);
    afterNextRender(
      { write: () => this.focusInput() },
      { injector: this.injector },
    );
  }

  protected close(): void {
    this.isOpen.set(false);
    this.composing = false;
    afterNextRender(
      {
        write: () =>
          this.launcher()?.nativeElement.focus({ preventScroll: true }),
      },
      { injector: this.injector },
    );
  }

  protected startNewConversation(): void {
    this.conversationReset.next();
    this.messages.set([]);
    this.downloads.set(new Map());
    this.draft.set("");
    this.failure.set(null);
    this.composing = false;
    this.focusInput();
  }

  protected beginComposition(): void {
    this.composing = true;
  }

  protected endComposition(value: string): void {
    this.composing = false;
    this.updateDraft(value);
  }

  protected updateDraft(value: string): void {
    if (!this.composing) this.draft.set(value);
  }

  protected onKeydown(event: KeyboardEvent): void {
    if (
      event.key !== "Enter" ||
      event.shiftKey ||
      event.isComposing ||
      this.composing ||
      event.keyCode === 229
    )
      return;

    event.preventDefault();
    this.sendQuestion(this.draft());
  }

  protected onSubmit(event: Event): void {
    event.preventDefault();
    this.sendQuestion(this.draft());
  }

  protected sendQuestion(rawQuestion: string): void {
    const question = rawQuestion.trim();
    if (
      !question ||
      question.length > this.maxQuestionLength ||
      !this.canRequest()
    )
      return;

    this.draft.set("");
    this.messages.update((messages) => [
      ...messages,
      { author: "user", text: question, sources: [] },
    ]);
    this.requestAnswer(question);
  }

  protected retry(): void {
    const question = this.failure()?.retryQuestion;
    if (question && this.canRequest()) this.requestAnswer(question);
  }

  protected downloadDocument(name: string): void {
    if (!this.isCurrentSession() || this.downloads().get(name) === "loading")
      return;

    this.setDownloadStatus(name, "loading");
    this.api
      .downloadDocument(name)
      .pipe(
        takeUntil(this.conversationReset),
        takeUntilDestroyed(this.destroyRef),
        tap((file) => {
          if (!this.isCurrentSession()) return;
          this.saveDocument(name, file);
          this.setDownloadStatus(name);
        }),
      )
      .subscribe({
        error: () => {
          if (this.isCurrentSession()) this.setDownloadStatus(name, "error");
        },
      });
  }

  private setDownloadStatus(name: string, status?: DownloadStatus): void {
    this.downloads.update((current) => {
      const downloads = new Map(current);
      if (status) downloads.set(name, status);
      else downloads.delete(name);
      return downloads;
    });
  }

  private saveDocument(name: string, file: Blob): void {
    const document = this.host.nativeElement.ownerDocument;
    const link = document.createElement("a");
    const url = URL.createObjectURL(file);
    link.href = url;
    link.download = name;
    link.hidden = true;
    try {
      document.body.append(link);
      link.click();
    } finally {
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1_000);
    }
  }

  private focusInput(): void {
    this.questionInput()?.nativeElement.focus({ preventScroll: true });
  }

  private canRequest(): boolean {
    return !this.loading() && !this.composing && this.isCurrentSession();
  }

  private isCurrentSession(): boolean {
    return this.auth.activeSessionId() === this.sessionId();
  }

  private requestAnswer(question: string): void {
    this.loading.set(true);
    this.failure.set(null);
    this.focusInput();

    this.api
      .ask(question)
      .pipe(
        map(({ answer, sources }): AiChatMessage => {
          const sourcesByFile = new Map<string, AiChatDocument>();
          for (const source of sources) {
            let document = sourcesByFile.get(source.source);
            if (!document) {
              document = {
                title: source.title,
                source: source.source,
                chunks: [],
              };
              sourcesByFile.set(source.source, document);
            }
            document.chunks.push(source);
          }
          return {
            author: "assistant",
            text: answer,
            sources: [...sourcesByFile.values()],
          };
        }),
        takeUntil(this.conversationReset),
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.loading.set(false)),
      )
      .subscribe({
        next: (message) => {
          if (this.isCurrentSession())
            this.messages.update((messages) => [...messages, message]);
        },
        error: (error: unknown) => {
          if (!this.isCurrentSession()) return;

          const status =
            error instanceof HttpErrorResponse
              ? error.status
              : error instanceof TimeoutError
                ? 504
                : 500;
          this.failure.set({
            message: ERROR_MESSAGES[status] ?? GENERIC_ERROR,
            retryQuestion:
              status === 400 || status === 401 || status === 413
                ? null
                : question,
          });
        },
      });
  }
}
