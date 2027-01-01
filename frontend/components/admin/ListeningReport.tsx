import { useEffect, useState } from "react";
import { request, type Track } from "./catalog";
type Day = { day: string; plays: number; seconds: number };
function time(n: number) {
  return [Math.floor(n / 3600), Math.floor(n / 60) % 60, n % 60]
    .map((v) => String(v).padStart(2, "0"))
    .join(":");
}
function date(s: string) {
  return s.slice(5).split("-").reverse().join("/");
}
export function ListeningReport({ tracks }: { tracks: Track[] }) {
  const [track, select] = useState("");
  const [days, period] = useState("7");
  const [metric, choose] = useState<"plays" | "seconds">("plays");
  const [points, show] = useState<Day[]>([]);
  const [error, fail] = useState("");
  const [hover, setHover] = useState<number>();
  useEffect(() => {
    let cancelled = false;
    show([]);
    fail("");
    setHover(undefined);
    request("/admin/stats?days=" + days + "&track=" + track)
      .then((rows) => {
        if (!cancelled) show(rows);
      })
      .catch((e) => {
        if (!cancelled) fail(e.message);
      });
    return () => {
      cancelled = true;
    };
  }, [track, days]);
  const selected = tracks.filter((t) => !track || t.id === track);
  const max = Math.max(1, ...points.map((p) => p[metric]));
  const focus = points[hover ?? points.length - 1];
  return (
    <section className="ad-insights">
      <div className="ad-filter">
        <h2>Hiệu suất bài hát</h2>
        <select
          aria-label="Bài hát thống kê"
          value={track}
          onChange={(e) => select(e.target.value)}
        >
          <option value="">Tất cả bài hát</option>
          {tracks.map((t) => (
            <option key={t.id} value={t.id}>
              {t.title} {t.artist ? "· " + t.artist : ""}
            </option>
          ))}
        </select>
        <select
          aria-label="Khoảng thời gian"
          value={days}
          onChange={(e) => period(e.target.value)}
        >
          {[7, 30, 90].map((n) => (
            <option key={n} value={n}>
              {n} ngày qua
            </option>
          ))}
        </select>
      </div>
      <p>
        Từ trước đến nay ·{" "}
        {selected.reduce((sum, t) => sum + t.plays, 0).toLocaleString("vi-VN")}{" "}
        lượt nghe ·{" "}
        {time(selected.reduce((sum, t) => sum + (t.listenedSeconds ?? 0), 0))}
      </p>
      {error ? (
        <p role="alert">{error}</p>
      ) : !focus ? (
        <p>Đang tải thống kê…</p>
      ) : (
        <>
          <div className="ad-metrics">
            {(["plays", "seconds"] as const).map((k) => {
              const n = points.reduce((sum, p) => sum + p[k], 0);
              return (
                <button
                  key={k}
                  aria-pressed={k === metric}
                  onClick={() => choose(k)}
                >
                  <span>
                    {k === "plays"
                      ? "Lượt nghe"
                      : "Thời gian nghe · giờ:phút:giây"}
                  </span>
                  <strong>
                    {k === "plays" ? n.toLocaleString("vi-VN") : time(n)}
                  </strong>
                </button>
              );
            })}
          </div>
          <p>
            {date(focus.day)} · {focus.plays} lượt nghe · {time(focus.seconds)}
          </p>
          <div className="ad-bars">
            {points.map((p, i) => (
              <button
                key={p.day}
                onMouseEnter={() => setHover(i)}
                onClick={() => setHover(i)}
                onFocus={() => setHover(i)}
                aria-label={
                  p.day + " · " + p.plays + " lượt nghe · " + time(p.seconds)
                }
              >
                <i
                  style={{ height: Math.max(1, (100 * p[metric]) / max) + "%" }}
                />
              </button>
            ))}
          </div>
          <div className="ad-axis">
            <span>{date(points[0].day)}</span>
            <span>{date(points[Math.floor(points.length / 2)].day)}</span>
            <span>{date(points[points.length - 1].day)}</span>
          </div>
          <small>
            Thời gian nghe chỉ tính những phiên có dữ liệu thời lượng.
          </small>
        </>
      )}
    </section>
  );
}
