import { HttpClient } from "@angular/common/http";
import { Injectable, inject } from "@angular/core";
import { Observable, timeout } from "rxjs";

import { AiChatRequest, AiChatResponse } from "./ai-assistant.models";

@Injectable({ providedIn: "root" })
export class AiAssistantService {
  private readonly http = inject(HttpClient);

  ask(question: string): Observable<AiChatResponse> {
    const body: AiChatRequest = { question };
    return this.http
      .post<AiChatResponse>("/api/ai/chat", body)
      .pipe(timeout({ first: 45_000 }));
  }
}
