import { Injectable, Logger } from '@nestjs/common';
import { ApiException } from '../../common/errors/api-exception';

/*
 * AI providers behind the assistant. A provider turns a conversation and the tools the person may
 * use into the next message (text, or tool calls). Keys and models never live here: they come
 * from Settings > Integrations > AI assistant (or the environment), read per request.
 *
 * Adding another provider later: implement `AssistantProvider`, register it in
 * `AssistantProviderRegistry`, and add its key to ASSISTANT_PROVIDER_KEYS in
 * system-settings/integrations_admin_manage.service.ts so the administrator can choose it.
 * `development` is not a provider: it is the built-in deterministic assistant used when no AI
 * service is connected (assistant_development.ts).
 */

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_call_id?: string;
  tool_calls?: Array<{
    id: string;
    type: 'function';
    function: { name: string; arguments: string };
  }>;
}

export interface CompletionResult {
  message: ChatMessage;
  promptTokens?: number;
  completionTokens?: number;
}

export interface ProviderRequest {
  apiKey: string;
  model: string;
  messages: ChatMessage[];
  tools: Array<{
    type: 'function';
    function: { name: string; description: string; parameters: object };
  }>;
}

export interface AssistantProvider {
  /** The value of the "provider" setting, e.g. "groq". */
  readonly key: string;
  /** Whether `stream` sends the answer as it is written. */
  readonly supportsStreaming: boolean;
  complete(request: ProviderRequest): Promise<CompletionResult>;
  /** Like `complete`, calling `onText` with each piece of the written answer as it arrives. */
  stream?(request: ProviderRequest, onText: (text: string) => void): Promise<CompletionResult>;
}

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
const GROQ_TIMEOUT_MS = 30_000;

const unreachable = () =>
  new ApiException(
    'SERVICE_UNAVAILABLE',
    'The assistant could not be reached. Try again in a moment.',
  );
const noAnswer = () =>
  new ApiException('SERVICE_UNAVAILABLE', 'The assistant gave no answer. Try again in a moment.');

/** Calls Groq's OpenAI-compatible chat API. Errors become sentences, never the provider's text. */
@Injectable()
export class GroqChatClient implements AssistantProvider {
  readonly key = 'groq';
  readonly supportsStreaming = true;
  private readonly logger = new Logger(GroqChatClient.name);

  /** Replaced by tests; the real network call otherwise. */
  fetchFn: typeof fetch = (input, init) => fetch(input, init);

  private async send(request: ProviderRequest, stream: boolean): Promise<Response> {
    let response: Response;
    try {
      response = await this.fetchFn(GROQ_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${request.apiKey}` },
        body: JSON.stringify({
          model: request.model,
          messages: request.messages,
          temperature: 0.2,
          max_tokens: 700,
          ...(stream ? { stream: true } : {}),
          ...(request.tools.length > 0 ? { tools: request.tools, tool_choice: 'auto' } : {}),
        }),
        signal: AbortSignal.timeout(GROQ_TIMEOUT_MS),
      });
    } catch {
      throw unreachable();
    }
    if (!response.ok) await this.logFailure(response);
    // 413: the request is larger than what is left of the tokens-per-minute limit, so it is busy too
    if (response.status === 429 || response.status === 413)
      throw new ApiException('RATE_LIMITED', 'The assistant is busy. Try again in a moment.');
    if (response.status === 401 || response.status === 403) {
      throw new ApiException(
        'SERVICE_UNAVAILABLE',
        'The assistant is not set up correctly. Please tell the administrator.',
      );
    }
    if (!response.ok)
      throw new ApiException(
        'SERVICE_UNAVAILABLE',
        'The assistant could not answer. Try again in a moment.',
      );
    return response;
  }

  /**
   * The person only ever sees our own sentence; the server log gets Groq's status and error, so
   * an administrator can tell a used-up limit from a bad key or a malformed tool call.
   */
  private async logFailure(response: Response): Promise<void> {
    // Logging never changes what the person is told, so nothing here may throw
    try {
      const body = (await response
        .clone()
        .json()
        .catch(() => ({}))) as { error?: { type?: string; code?: string; message?: string } };
      this.logger.warn(
        {
          status: response.status,
          type: body.error?.type,
          code: body.error?.code,
          message: body.error?.message?.slice(0, 300),
          retryAfter: response.headers?.get('retry-after') ?? undefined,
        },
        'Groq did not answer',
      );
    } catch {
      this.logger.warn({ status: response.status }, 'Groq did not answer');
    }
  }

  async complete(request: ProviderRequest): Promise<CompletionResult> {
    const response = await this.send(request, false);
    const body = (await response.json().catch(() => ({}))) as {
      choices?: Array<{ message?: ChatMessage }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    const message = body.choices?.[0]?.message;
    if (!message) throw noAnswer();
    return withUsage({ message }, body.usage);
  }

  /**
   * Server-sent events, OpenAI style: `data: {choices:[{delta:{content|tool_calls}}]}` lines and
   * `data: [DONE]`. Text pieces go to `onText` while no tool call has started in this round.
   */
  async stream(
    request: ProviderRequest,
    onText: (text: string) => void,
  ): Promise<CompletionResult> {
    const response = await this.send(request, true);
    const reader = response.body?.getReader();
    if (!reader) throw noAnswer();
    const decoder = new TextDecoder();
    let buffered = '';
    let content = '';
    let usage: { prompt_tokens?: number; completion_tokens?: number } | undefined;
    const calls: Array<{ id: string; name: string; arguments: string }> = [];
    let finished = false;

    const handle = (line: string) => {
      if (!line.startsWith('data:')) return;
      const data = line.slice(5).trim();
      if (data === '[DONE]') {
        finished = true;
        return;
      }
      let chunk: {
        choices?: Array<{
          delta?: {
            content?: string | null;
            tool_calls?: Array<{
              index?: number;
              id?: string;
              function?: { name?: string; arguments?: string };
            }>;
          };
        }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number };
        x_groq?: { usage?: { prompt_tokens?: number; completion_tokens?: number } };
      };
      try {
        chunk = JSON.parse(data) as typeof chunk;
      } catch {
        return;
      }
      usage = chunk.usage ?? chunk.x_groq?.usage ?? usage;
      const delta = chunk.choices?.[0]?.delta;
      if (!delta) return;
      for (const part of delta.tool_calls ?? []) {
        const index = part.index ?? calls.length;
        const call = (calls[index] ??= { id: '', name: '', arguments: '' });
        if (part.id) call.id = part.id;
        if (part.function?.name) call.name += part.function.name;
        if (part.function?.arguments) call.arguments += part.function.arguments;
      }
      if (delta.content) {
        content += delta.content;
        if (calls.length === 0) onText(delta.content);
      }
    };

    try {
      while (!finished) {
        const { value, done } = await reader.read();
        if (done) break;
        buffered += decoder.decode(value, { stream: true });
        let newline = buffered.indexOf('\n');
        while (newline >= 0) {
          handle(buffered.slice(0, newline).trim());
          buffered = buffered.slice(newline + 1);
          newline = buffered.indexOf('\n');
        }
      }
      if (buffered.trim()) handle(buffered.trim());
    } catch {
      throw unreachable();
    }
    const toolCalls = calls
      .filter((call) => call.name)
      .map((call, index) => ({
        id: call.id || `call_${index}`,
        type: 'function' as const,
        function: { name: call.name, arguments: call.arguments },
      }));
    if (!content && toolCalls.length === 0) throw noAnswer();
    return withUsage(
      {
        message: {
          role: 'assistant',
          content: content || null,
          ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {}),
        },
      },
      usage,
    );
  }
}

function withUsage(
  result: { message: ChatMessage },
  usage: { prompt_tokens?: number; completion_tokens?: number } | undefined,
): CompletionResult {
  return {
    ...result,
    ...(usage?.prompt_tokens !== undefined ? { promptTokens: usage.prompt_tokens } : {}),
    ...(usage?.completion_tokens !== undefined
      ? { completionTokens: usage.completion_tokens }
      : {}),
  };
}

/** The AI providers the administrator can choose. */
@Injectable()
export class AssistantProviderRegistry {
  private readonly providers = new Map<string, AssistantProvider>();

  constructor(groq: GroqChatClient) {
    this.register(groq);
  }

  register(provider: AssistantProvider): void {
    if (provider.key === 'development') throw new Error('"development" is the built-in assistant');
    this.providers.set(provider.key, provider);
  }

  get(key: string): AssistantProvider | undefined {
    return this.providers.get(key);
  }

  keys(): string[] {
    return [...this.providers.keys()];
  }
}
