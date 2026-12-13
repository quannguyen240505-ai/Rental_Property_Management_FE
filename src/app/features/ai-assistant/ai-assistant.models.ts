export interface AiChatRequest {
  readonly question: string;
}

export interface AiChatSource {
  readonly title: string;
  readonly source: string;
  readonly chunkId: string;
  readonly score: number;
}

export interface AiChatResponse {
  readonly answer: string;
  readonly sources: readonly AiChatSource[];
}

export interface AiChatMessage {
  readonly author: "user" | "assistant";
  readonly text: string;
  readonly sources: readonly AiChatSource[];
}
