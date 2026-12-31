export interface PlaylistSuggestDto {
  prompt: string;
  businessType?: string;
  openHour: number;
  closeHour: number;
}

export function validatePlaylistSuggest(
  body: unknown,
): PlaylistSuggestDto | undefined {
  if (typeof body !== "object" || body === null) return undefined;
  const value = body as Record<string, unknown>;
  if (typeof value.prompt !== "string") return undefined;

  const prompt = value.prompt.trim();
  if (prompt.length < 5 || prompt.length > 600) return undefined;

  const rawOpen = Number(value.openHour ?? 7);
  const rawClose = Number(value.closeHour ?? 22);
  const openHour =
    Number.isInteger(rawOpen) && rawOpen >= 0 && rawOpen <= 22 ? rawOpen : 7;
  const closeHour =
    Number.isInteger(rawClose) && rawClose > openHour && rawClose <= 24
      ? rawClose
      : Math.min(24, Math.max(openHour + 4, 22));

  const businessType =
    typeof value.businessType === "string" && value.businessType.trim()
      ? value.businessType.trim().slice(0, 80)
      : undefined;

  return { prompt, businessType, openHour, closeHour };
}
