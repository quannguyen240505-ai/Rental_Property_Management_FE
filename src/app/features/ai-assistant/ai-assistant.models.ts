export interface AiChatRequest {
  readonly question: string;
}

export interface AiChatSource {
  readonly title: string;
  readonly source: string;
  readonly chunkId: string;
  readonly score: number;
  readonly content: string;
}

export interface AiChatResponse {
  readonly answer: string;
  readonly sources: readonly AiChatSource[];
}

export interface AiChatDocument {
  readonly title: string;
  readonly source: string;
  readonly chunks: AiChatSource[];
}

export interface AiChatMessage {
  readonly author: "user" | "assistant";
  readonly text: string;
  readonly sources: readonly AiChatDocument[];
}
