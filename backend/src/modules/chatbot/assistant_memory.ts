import { Injectable } from '@nestjs/common';

/*
 * Short conversation memory for one chat session: the last few questions and answers, kept in
 * this server's memory only, for 30 minutes after the last message. It is never written to the
 * database (`assistant_turns` keeps facts about a turn, never its text). A session belongs to the
 * person who started it: the key is the user id plus the session id the app made up, so another
 * person sending the same session id gets an empty memory.
 *
 * With more than one backend instance a person may land on another instance and start with an
 * empty memory; the apps also send the recent messages, so the conversation still makes sense.
 */

export interface MemoryMessage {
  role: 'user' | 'assistant';
  content: string;
}

export const MEMORY_TTL_MS = 30 * 60_000;
export const MEMORY_MAX_MESSAGES = 12;
const MAX_SESSIONS = 5_000;

@Injectable()
export class AssistantMemory {
  private readonly sessions = new Map<string, { messages: MemoryMessage[]; expiresAt: number }>();
  /** Replaced by tests. */
  now: () => number = () => Date.now();

  private key(userId: string, sessionId: string): string {
    return `${userId}:${sessionId}`;
  }

  recall(userId: string, sessionId: string): MemoryMessage[] {
    const key = this.key(userId, sessionId);
    const entry = this.sessions.get(key);
    if (!entry) return [];
    if (entry.expiresAt <= this.now()) {
      this.sessions.delete(key);
      return [];
    }
    return [...entry.messages];
  }

  remember(userId: string, sessionId: string, messages: readonly MemoryMessage[]): void {
    const key = this.key(userId, sessionId);
    const kept = [...this.recall(userId, sessionId), ...messages]
      .map((message) => ({ role: message.role, content: message.content.slice(0, 2000) }))
      .slice(-MEMORY_MAX_MESSAGES);
    // Re-inserting moves the session to the end, so the oldest one is dropped first
    this.sessions.delete(key);
    this.sessions.set(key, { messages: kept, expiresAt: this.now() + MEMORY_TTL_MS });
    while (this.sessions.size > MAX_SESSIONS) {
      const oldest = this.sessions.keys().next().value;
      if (oldest === undefined) break;
      this.sessions.delete(oldest);
    }
  }

  forget(userId: string, sessionId: string): void {
    this.sessions.delete(this.key(userId, sessionId));
  }

  /** Sessions in memory, for tests. */
  size(): number {
    return this.sessions.size;
  }
}
