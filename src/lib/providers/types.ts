export interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | Array<{ type: string; text?: string; [key: string]: unknown }>;
  name?: string;
  tool_call_id?: string;
  tool_calls?: unknown[];
}

export interface OpenAIChatRequest {
  model: string;
  messages: ChatMessage[];
  temperature?: number;
  max_tokens?: number;
  max_completion_tokens?: number;
  top_p?: number;
  stream?: boolean;
  stop?: string | string[];
  [key: string]: unknown;
}

export interface ProxyExecutionResult {
  statusCode: number;
  responseJson?: unknown;
  stream?: ReadableStream<Uint8Array>;
  headers?: Record<string, string>;
  usagePromise: Promise<{
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
    responseText: string;
    firstTokenAt?: number;
    errorMessage?: string;
  }>;
}

export interface ProviderAdapter {
  readonly name: string;
  executeChatCompletion(params: {
    apiKey: string;
    baseUrl?: string | null;
    model: string;
    body: OpenAIChatRequest;
  }): Promise<ProxyExecutionResult>;
}
