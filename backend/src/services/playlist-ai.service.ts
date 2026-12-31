import { generateWithGemini } from "./gemini.js";
import { query } from "../config/database.js";
import { config } from "../config/index.js";
import { connectRedis, redis } from "../config/redis.js";
import { sha256 } from "../utils/crypto.utils.js";
import type { PlaylistSuggestDto } from "../validators/playlist-ai.validator.js";

export interface CandidateTrack {
  id: string;
  title: string;
  artist: string;
  genre: string;
  mood: string;
  energy: number;
  duration: string;
}

export interface SuggestedSlot {
  timeRange: string;
  label: string;
  mood: string;
  reason: string;
  tracks: CandidateTrack[];
}

export interface PlaylistSuggestResult {
  summary: string;
  model: string | null;
  source: "gemini" | "rule-fallback";
  catalogSource: "postgresql" | "demo-catalog";
  cached: boolean;
  slots: SuggestedSlot[];
}

const DEMO_CANDIDATE_TRACKS: CandidateTrack[] = [
  {
    id: "morning-window",
    title: "Morning by the Window",
    artist: "Melo Collective",
    genre: "Acoustic",
    mood: "Tươi sáng",
    energy: 3,
    duration: "3:24",
  },
  {
    id: "slow-pour",
    title: "Slow Pour",
    artist: "An Nhiên",
    genre: "Lo-fi",
    mood: "Thư giãn",
    energy: 2,
    duration: "2:58",
  },
  {
    id: "little-balcony",
    title: "Little Balcony",
    artist: "The Paper Cups",
    genre: "Indie",
    mood: "Ấm áp",
    energy: 3,
    duration: "3:41",
  },
  {
    id: "quiet-conversations",
    title: "Quiet Conversations",
    artist: "Mai & Friends",
    genre: "Jazz",
    mood: "Tinh tế",
    energy: 2,
    duration: "4:06",
  },
  {
    id: "after-the-rain",
    title: "After the Rain",
    artist: "Dịu Dàng",
    genre: "Piano",
    mood: "Nhẹ nhàng",
    energy: 1,
    duration: "3:18",
  },
  {
    id: "city-lights",
    title: "City Lights, Soft Nights",
    artist: "Luma",
    genre: "Lounge",
    mood: "Hiện đại",
    energy: 3,
    duration: "3:35",
  },
  {
    id: "golden-hour",
    title: "Golden Hour Service",
    artist: "Melo Collective",
    genre: "Soul",
    mood: "Rộn ràng",
    energy: 4,
    duration: "2:47",
  },
  {
    id: "soft-closing",
    title: "Soft Closing",
    artist: "An Nhiên",
    genre: "Ambient",
    mood: "Tĩnh tại",
    energy: 1,
    duration: "4:12",
  },
  {
    id: "table-for-two",
    title: "Table for Two",
    artist: "Blue Lantern",
    genre: "Bossa",
    mood: "Lãng mạn",
    energy: 2,
    duration: "3:52",
  },
  {
    id: "easy-sunday",
    title: "Easy Sunday",
    artist: "The Paper Cups",
    genre: "Acoustic",
    mood: "Dễ chịu",
    energy: 3,
    duration: "3:09",
  },
];

interface TrackCandidateRow {
  slug: string;
  id: string;
  title: string;
  duration_seconds: number;
  energy: number | null;
  mood: string | null;
  artist_name: string | null;
  genre_name: string | null;
}

function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

function moodFromEnergy(energy: number): string {
  if (energy <= 1) return "Tĩnh tại";
  if (energy === 2) return "Thư giãn";
  if (energy === 3) return "Ấm áp";
  if (energy === 4) return "Tươi sáng";
  return "Năng lượng";
}

function formatHour(hour: number): string {
  return `${String(Math.min(24, Math.max(0, hour))).padStart(2, "0")}:00`;
}

async function loadCandidateTracks(): Promise<{
  tracks: CandidateTrack[];
  catalogSource: "postgresql" | "demo-catalog";
}> {
  const result = await query<TrackCandidateRow>(
    `
      SELECT
        t.id,
        t.slug,
        t.title,
        t.duration_seconds,
        t.energy, t.metadata->>'mood' AS mood,
        (
          SELECT a.name
          FROM track_artists ta
          JOIN artists a ON a.id = ta.artist_id
          WHERE ta.track_id = t.id
          ORDER BY ta.sort_order ASC
          LIMIT 1
        ) AS artist_name,
        (
          SELECT g.name
          FROM track_genres tg
          JOIN genres g ON g.id = tg.genre_id
          WHERE tg.track_id = t.id
          LIMIT 1
        ) AS genre_name
      FROM tracks t
      WHERE t.is_active = true
      ORDER BY t.energy ASC NULLS LAST, t.published_at DESC NULLS LAST
      LIMIT 80
    `,
  );

  if (result.rows.length > 0) {
    return {
      catalogSource: "postgresql",
      tracks: result.rows.map((row) => {
        const energy = row.energy ?? 3;
        return {
          id: row.slug || row.id,
          title: row.title,
          artist: row.artist_name ?? "Melo Collective",
          genre: row.genre_name ?? "Ambient",
          mood: row.mood || moodFromEnergy(energy),
          energy,
          duration: formatDuration(row.duration_seconds),
        };
      }),
    };
  }

  return {
    catalogSource: "demo-catalog",
    tracks: DEMO_CANDIDATE_TRACKS,
  };
}

function timedSlots(input: PlaylistSuggestDto, slots: SuggestedSlot[]) {
  const span = input.closeHour - input.openHour;
  const count = Math.min(slots.length, span);
  const boundary = (i: number) =>
    formatHour(input.openHour + Math.round((span * i) / count));
  return slots.slice(0, count).map((slot, i) => ({
    ...slot,
    timeRange: `${boundary(i)} - ${boundary(i + 1)}`,
  }));
}

function buildFallbackSchedule(
  input: PlaylistSuggestDto,
  candidates: CandidateTrack[],
): { summary: string; slots: SuggestedSlot[] } {
  const span = Math.max(4, input.closeHour - input.openHour);
  const s1End = input.openHour + Math.round(span * 0.3);
  const s2End = input.openHour + Math.round(span * 0.65);

  const sortedByEnergy = [...candidates].sort((a, b) => a.energy - b.energy);
  const calm = sortedByEnergy.filter((t) => t.energy <= 2);
  const mid = sortedByEnergy.filter((t) => t.energy === 3);
  const upbeat = sortedByEnergy.filter((t) => t.energy >= 4);

  const pick = (pool: CandidateTrack[], count: number) =>
    (pool.length >= count ? pool : candidates).slice(0, count);

  return {
    summary: `Lịch phát gợi ý cho "${input.prompt}" từ ${formatHour(input.openHour)} đến ${formatHour(input.closeHour)} (chế độ dự phòng).`,
    slots: [
      {
        timeRange: `${formatHour(input.openHour)} - ${formatHour(s1End)}`,
        label: "Mở cửa nhẹ nhàng",
        mood: "Tươi sáng & Dịu",
        reason:
          "Bắt đầu ngày mới với nhịp êm, dễ tạo thiện cảm cho khách đầu giờ.",
        tracks: pick([...mid, ...calm], 3),
      },
      {
        timeRange: `${formatHour(s1End)} - ${formatHour(s2End)}`,
        label: "Giữa ngày ổn định",
        mood: "Ấm áp & Tập trung",
        reason: "Giữ năng lượng vừa phải, phù hợp trò chuyện và làm việc.",
        tracks: pick([...upbeat, ...mid], 3),
      },
      {
        timeRange: `${formatHour(s2End)} - ${formatHour(input.closeHour)}`,
        label: "Chiều tối & Đóng cửa",
        mood: "Tinh tế & Thư giãn",
        reason:
          "Hạ dần năng lượng cuối ngày để không gian trở nên ấm cúng và sâu lắng.",
        tracks: pick(calm.length ? calm : sortedByEnergy, 3),
      },
    ],
  };
}

function buildPlaylistPrompt(
  input: PlaylistSuggestDto,
  candidates: CandidateTrack[],
): string {
  const tracks = candidates.map((t, i) => [
    i,
    t.genre,
    t.mood,
    t.energy,
    t.title,
  ]);
  return [
    "Chọn nhạc cho 3 giai đoạn mở cửa, giữa buổi, cuối buổi. Mỗi giai đoạn chọn 2-4 số thứ tự bài phù hợp. Ưu tiên thể loại và cảm xúc được yêu cầu.",
    JSON.stringify([
      input.businessType,
      input.prompt,
      input.openHour,
      input.closeHour,
    ]),
    "Kho nhạc [số thứ tự, thể loại, cảm xúc, năng lượng, tên]",
    JSON.stringify(tracks),
    'Chỉ trả JSON {"slots":[[0,1],[1,2],[2,3]]} dùng số thứ tự trong kho.',
  ].join("\n");
}

async function generateSchedule(
  input: PlaylistSuggestDto,
  candidates: CandidateTrack[],
): Promise<{ summary: string; slots: SuggestedSlot[] }> {
  const text = await generateWithGemini(
    buildPlaylistPrompt(input, candidates),
    {
      type: "object",
      required: ["slots"],
      properties: {
        slots: {
          type: "array",
          minItems: 3,
          maxItems: 3,
          items: {
            type: "array",
            minItems: Math.min(2, candidates.length),
            maxItems: 4,
            items: {
              type: "integer",
              minimum: 0,
              maximum: candidates.length - 1,
            },
          },
        },
      },
    },
  );
  const parsed = JSON.parse(text) as { slots?: unknown[] };
  if (!Array.isArray(parsed.slots) || parsed.slots.length !== 3)
    throw new Error("Gemini không trả đủ ba nhóm nhạc.");
  const slots = parsed.slots.map((ids, i) => {
    if (
      !Array.isArray(ids) ||
      ids.length > 4 ||
      ids.some((id) => !Number.isInteger(id) || !candidates[id])
    )
      throw new Error("Nhóm nhạc không hợp lệ.");
    const tracks = [...new Set(ids)].flatMap((id) =>
      Number.isInteger(id) && candidates[id] ? [candidates[id]!] : [],
    );
    if (!tracks.length) throw new Error("Không tìm thấy bài trong kho.");
    return {
      timeRange: "",
      label: ["Mở cửa", "Giữa buổi", "Cuối buổi"][i]!,
      mood: tracks[0]!.mood,
      reason:
        "Thể loại được chọn gồm " +
        [...new Set(tracks.map((t) => t.genre))].join(", ") +
        ".",
      tracks,
    };
  });
  return {
    summary: `Lịch nhạc từ ${formatHour(input.openHour)} đến ${formatHour(input.closeHour)} cho “${input.prompt}”.`,
    slots: timedSlots(input, slots),
  };
}

export async function suggestPlaylistSchedule(
  input: PlaylistSuggestDto,
): Promise<PlaylistSuggestResult> {
  const { tracks: candidates, catalogSource } = await loadCandidateTracks();
  const fallback = (): PlaylistSuggestResult => {
    const schedule = buildFallbackSchedule(input, candidates);
    return {
      summary: schedule.summary,
      model: null,
      source: "rule-fallback",
      catalogSource,
      cached: false,
      slots: timedSlots(input, schedule.slots),
    };
  };
  if (!config.geminiApiKey) return fallback();
  const cacheKey = `melobiz:ai:playlist:gemini:v1:${sha256(
    JSON.stringify({
      prompt: input.prompt.toLowerCase(),
      businessType: input.businessType ?? "",
      openHour: input.openHour,
      closeHour: input.closeHour,
      model: config.geminiModel,
      candidates,
    }),
  )}`;

  try {
    await connectRedis();
    const cached = await redis.get(cacheKey);
    if (cached) {
      const parsed = JSON.parse(cached) as PlaylistSuggestResult;
      return { ...parsed, cached: true };
    }
  } catch {
    // Redis tạm gián đoạn vẫn tiếp tục sinh lịch.
  }

  let result: PlaylistSuggestResult;

  try {
    const schedule = await generateSchedule(input, candidates);
    result = {
      summary: schedule.summary,
      model: config.geminiModel,
      source: "gemini",
      catalogSource,
      cached: false,
      slots: schedule.slots,
    };

    try {
      await connectRedis();
      await redis.set(cacheKey, JSON.stringify(result), { EX: 600 });
    } catch {
      // Bỏ qua lỗi cache.
    }
  } catch {
    console.warn("Gemini không trả lịch hợp lệ, dùng lịch theo quy tắc.");
    return fallback();
  }
  return result;
}
