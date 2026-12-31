export interface ChatMessageHistoryItem {
  role: "user" | "assistant";
  content: string;
}

export interface ChatbotQueryDto {
  message: string;
  history: ChatMessageHistoryItem[];
}

export function validateChatRequest(body: unknown): ChatbotQueryDto | undefined {
  if (typeof body !== "object" || body === null) return undefined;
  const value = body as Record<string, unknown>;
  if (typeof value.message !== "string") return undefined;

  const message = value.message.trim();
  if (!message || message.length > 1000) return undefined;

  const rawHistory = Array.isArray(value.history) ? value.history : [];
  const history: ChatMessageHistoryItem[] = rawHistory
    .filter((item): item is Record<string, unknown> => {
      return (
        typeof item === "object" &&
        item !== null &&
        (item.role === "user" || item.role === "assistant") &&
        typeof item.content === "string" &&
        item.content.trim().length > 0
      );
    })
    .slice(-6)
    .map((item) => ({
      role: item.role as "user" | "assistant",
      content: (item.content as string).trim().slice(0, 600),
    }));

  return { message, history };
}
