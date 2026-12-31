"use client";

import { FormEvent, useState } from "react";
import type { MusicTrack } from "@/data/music";
import { apiUrl } from "@/services/auth";

interface SuggestedTrack {
  id: string;
  title: string;
  artist: string;
  genre: string;
  mood: string;
  energy: number;
  duration: string;
}

interface SuggestedSlot {
  timeRange: string;
  label: string;
  mood: string;
  reason: string;
  tracks: SuggestedTrack[];
}

interface ScheduleResponse {
  summary: string;
  model: string | null;
  source: "gemini" | "rule-fallback";
  catalogSource: "postgresql" | "demo-catalog";
  cached: boolean;
  slots: SuggestedSlot[];
}

const examples = [
  "Quán cà phê specialty 30m², sáng khách làm laptop, chiều đông bạn trẻ, tối nhẹ nhàng",
  "Nhà hàng món Việt ấm cúng phục vụ gia đình và cặp đôi buổi tối",
  "Spa & massage thiên nhiên cần âm thanh tĩnh tại giúp khách ngủ sâu",
];

export function AiPlaylistPlanner({
  allTracks,
  onPlayTrack,
}: {
  allTracks: MusicTrack[];
  onPlayTrack: (track: MusicTrack) => void;
}) {
  const [prompt, setPrompt] = useState(examples[0]);
  const [businessType, setBusinessType] = useState("Quán cà phê");
  const [openHour, setOpenHour] = useState(7);
  const [closeHour, setCloseHour] = useState(22);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<ScheduleResponse | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError("");

    try {
      const response = await fetch(`${apiUrl}/ai/schedule-suggest`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt,
          businessType,
          openHour,
          closeHour,
        }),
      });
      const payload = (await response.json()) as {
        success?: boolean;
        message?: string;
        data?: ScheduleResponse;
      };
      if (!response.ok || !payload.success || !payload.data) {
        throw new Error(
          payload.message ?? "Không thể tạo lịch phát.",
        );
      }
      setResult(payload.data);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  function handlePlaySuggested(suggested: SuggestedTrack) {
    const matched = allTracks.find((item) => item.id === suggested.id);
    if (matched) {
      onPlayTrack(matched);
      return;
    }
    onPlayTrack({
      id: suggested.id,
      title: suggested.title,
      artist: suggested.artist,
      duration: suggested.duration,
      genre: suggested.genre,
      mood: suggested.mood,
      cover: "linear-gradient(145deg, #dca568, #76533e)",
    });
  }

  return (
    <section className="ai-planner">
      <div className="app-section-head">
        <div>
          <span>MELOBIZ · LỊCH PHÁT</span>
          <h2>Lên playlist & lịch phát tự động</h2>
        </div>
      </div>

      <form className="ai-planner-form" onSubmit={handleSubmit}>
        <label className="account-field">
          <span>Mô tả không gian của bạn</span>
          <textarea
            onChange={(event) => setPrompt(event.target.value)}
            placeholder="Ví dụ: Quán cà phê nhỏ nhiều cây xanh, sáng yên tĩnh làm việc, tối ấm áp..."
            required
            rows={3}
            value={prompt}
          />
        </label>

        <div className="ai-planner-examples">
          {examples.map((sample) => (
            <button
              key={sample}
              onClick={() => setPrompt(sample)}
              type="button"
            >
              {sample.slice(0, 42)}…
            </button>
          ))}
        </div>

        <div className="ai-planner-row">
          <label className="account-field">
            <span>Loại hình</span>
            <input
              onChange={(event) => setBusinessType(event.target.value)}
              value={businessType}
            />
          </label>
          <label className="account-field">
            <span>Giờ mở cửa</span>
            <input
              max={22}
              min={0}
              onChange={(event) => setOpenHour(Number(event.target.value))}
              type="number"
              value={openHour}
            />
          </label>
          <label className="account-field">
            <span>Giờ đóng cửa</span>
            <input
              max={24}
              min={1}
              onChange={(event) => setCloseHour(Number(event.target.value))}
              type="number"
              value={closeHour}
            />
          </label>
        </div>

        <button
          className="account-primary-btn"
          disabled={loading}
          type="submit"
        >
          {loading ? "Đang sắp xếp lịch..." : "✦ Tạo lịch phát"}
        </button>

        {error && <div className="player-account-message error">{error}</div>}
      </form>

      {result && (
        <div className="ai-planner-result">
          <div className="ai-planner-meta">
            <p>{result.summary}</p>
            <div>
              <span className={`account-badge${result.source === "gemini" ? " ok" : ""}`}>
                {result.source === "gemini"
                  ? `${result.model}`
                  : "Lịch dự phòng theo quy tắc"}
              </span>
              <span className="account-badge">
                Kho: {result.catalogSource === "postgresql" ? "PostgreSQL" : "Demo"}
              </span>
              {result.cached && <span className="account-badge">Redis Cache</span>}
            </div>
          </div>

          <div className="ai-slot-grid">
            {result.slots.map((slot) => (
              <article className="ai-slot-card" key={`${slot.timeRange}-${slot.label}`}>
                <div className="ai-slot-head">
                  <time>{slot.timeRange}</time>
                  <span>{slot.mood}</span>
                </div>
                <h3>{slot.label}</h3>
                <p>{slot.reason}</p>
                <div className="ai-slot-tracks">
                  {slot.tracks.map((track) => (
                    <button
                      key={track.id}
                      onClick={() => handlePlaySuggested(track)}
                      type="button"
                    >
                      <span>▶</span>
                      <div>
                        <strong>{track.title}</strong>
                        <small>
                          {track.artist} · {track.genre} · năng lượng{" "}
                          {track.energy}/5
                        </small>
                      </div>
                      <small>{track.duration}</small>
                    </button>
                  ))}
                </div>
              </article>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
