"use client";

import { ListeningReport } from "./ListeningReport";
import { useEffect, useState } from "react";
import { apiUrl, authFetch } from "@/services/auth";
import {
  duration,
  request,
  roles,
  type Catalog,
  type Member,
  type Playlist,
  type Track,
  type Save,
} from "./catalog";
import { Confirm, PlaylistEditor, StaffEditor, TrackEditor } from "./Editors";

const icons = {
  music:
    "M9 18V5l12-3v13M9 9l12-3M9 18a3.5 3 0 1 1-7 0 3.5 3 0 1 1 7 0M21 15a3.5 3 0 1 1-7 0 3.5 3 0 1 1 7 0",
  list: "M3 5h17M3 11h10M3 17h7M20 17V10l2 1M20 17a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
  chart: "M4 20V12M12 20V4M20 20V8",
  team: "M10 12a4 4 0 1 0 0-8 4 4 0 1 0 0 8M2 21a8 6 0 0 1 16 0M17 4q6 4 0 8M19 15q3 1 3 6",
  trash: "M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7",
  pen: "M15 5l4 4M4 16L17 3q1-1 2 0l2 2q1 1 0 2L8 20l-5 1z",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6",
  play: "M8 5l11 7-11 7z",
  time: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2",
  refresh: "M20 10a8 8 0 1 0-1 7M20 4v6h-6",
};
function Icon({ name }: { name: keyof typeof icons }) {
  return (
    <svg
      width="19"
      height="19"
      viewBox="0 0 24 24"
      fill={name === "play" ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d={icons[name]} />
    </svg>
  );
}
const sections = {
  music: "Kho nhạc",
  list: "Danh sách phát",
  chart: "Thống kê",
  team: "Phân quyền",
  trash: "Thùng rác",
};
type Tab = keyof typeof sections;
type Modal =
  | { kind: "music"; track?: Track }
  | { kind: "list"; list?: Playlist }
  | { kind: "team"; member?: Member }
  | { kind: "confirm"; message: string; submit: () => Promise<void> };

function Stats({ data }: { data: Catalog }) {
  const tracks = data.tracks.filter((t) => !t.deletedAt);
  const genres = new Map<string, number>();
  for (const t of tracks)
    genres.set(t.genre ?? "Khác", (genres.get(t.genre ?? "Khác") ?? 0) + 1);
  const days = Array.from({ length: 7 }, (_, i) => {
    const date = new Date();
    date.setDate(date.getDate() + i - 6);
    return {
      label: date.toLocaleDateString("vi-VN", {
        day: "2-digit",
        month: "2-digit",
      }),
      plays:
        data.history.find(
          (h) =>
            new Date(h.day + "T00:00:00").toDateString() ===
            date.toDateString(),
        )?.plays ?? 0,
    };
  });
  return (
    <div className="ad-reports">
      <section>
        <h2>Lượt phát trong 7 ngày</h2>
        <p>Từ trình phát web và lịch sử tại địa điểm</p>
        <div className="ad-chart">
          {days.map((d) => (
            <div key={d.label}>
              <b>{d.plays}</b>
              <i
                style={{
                  height: Math.max(
                    2,
                    (150 * d.plays) / Math.max(1, ...days.map((d) => d.plays)),
                  ),
                }}
              />
              <small>{d.label}</small>
            </div>
          ))}
        </div>
      </section>
      <section>
        <h2>Phân bố thể loại</h2>
        {!tracks.length && <p>Chưa có dữ liệu.</p>}
        {[...genres]
          .sort((a, b) => b[1] - a[1])
          .map(([name, n]) => (
            <div className="ad-meter" key={name}>
              <span>{name}</span>
              <meter min={0} max={tracks.length} value={n} />
              <b>{n}</b>
            </div>
          ))}
      </section>
      <section>
        <h2>Nghe nhiều nhất</h2>
        {tracks.some((t) => t.plays) ? (
          tracks
            .filter((t) => t.plays)
            .sort((a, b) => b.plays - a.plays)
            .slice(0, 10)
            .map((t) => (
              <div className="ad-meter" key={t.id}>
                <span>
                  {t.title} · {t.artist}
                </span>
                <b>{t.plays} lượt</b>
              </div>
            ))
        ) : (
          <p>Chưa ghi nhận lượt phát nào.</p>
        )}
      </section>
    </div>
  );
}

function Preview({ track, close }: { track: Track; close: () => void }) {
  const [src, setSrc] = useState("");
  const [error, setError] = useState(false);
  useEffect(() => {
    let disposed = false,
      url = "";
    const path = track.audioUrl!;
    if (path.startsWith("http")) {
      setSrc(path);
      return;
    }
    void authFetch(path.replace("/catalog/", "/admin/"))
      .then(async (res) => {
        if (!res.ok) throw Error();
        const blob = await res.blob();
        if (!disposed) {
          url = URL.createObjectURL(blob);
          setSrc(url);
        }
      })
      .catch(() => setError(true));
    return () => {
      disposed = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [track]);
  return (
    <div className="ad-preview">
      <strong>{track.title}</strong>
      {error ? (
        "Không phát được tệp này."
      ) : src ? (
        <audio controls autoPlay src={src} onError={() => setError(true)} />
      ) : (
        "Đang tải…"
      )}
      <button onClick={close} aria-label="Dừng nghe thử">
        ×
      </button>
    </div>
  );
}

export function CatalogAdmin() {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    setDark(localStorage.getItem("melobiz-admin-theme") === "dark");
  }, []);
  function toggleTheme() {
    localStorage.setItem("melobiz-admin-theme", dark ? "light" : "dark");
    setDark(!dark);
  }
  const [data, setData] = useState<Catalog>();
  const [error, setError] = useState("");
  const [tab, setTab] = useState<Tab>("music");
  const [modal, open] = useState<Modal>();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("");
  const [page, setPage] = useState(0);
  const [playing, play] = useState<Track>();
  const [notice, notify] = useState("");
  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState("");
  async function syncR2(quiet = false) {
    setSyncing(true);
    setSyncError("");
    try {
      const result = await request("/admin/sync-r2", "POST", {});

      if (!(await load()) || (quiet && !result.added)) return;
      notify(
        result.added
          ? "Đã thêm " + result.added + " bản nháp từ R2."
          : "Kho nhạc đã cập nhật.",
      );
    } catch (e) {
      setSyncError((e as Error).message);
    } finally {
      setSyncing(false);
    }
  }
  async function load() {
    try {
      const catalog: Catalog = await request("/admin");
      setData(catalog);
      setError("");
      return catalog;
    } catch (e) {
      setError((e as Error).message);
      setData(undefined);
      play(undefined);
      open(undefined);
    }
  }
  useEffect(() => {
    let cancelled = false;
    void load().then((catalog) => {
      if (
        !cancelled &&
        catalog?.mediaStorage === "r2" &&
        ["admin", "editor"].includes(catalog.role)
      )
        void syncR2(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  useEffect(() => {
    if (notice) {
      const timer = setTimeout(() => notify(""), 3200);
      return () => clearTimeout(timer);
    }
  }, [notice]);
  const save: Save = async (path, method, body) => {
    if (
      path === "/staff" &&
      modal?.kind === "team" &&
      !modal.member &&
      data?.staff.some((m) => m.email === (body as Member).email.toLowerCase())
    ) {
      throw new Error("Tài khoản đã có quyền. Chọn Đổi quyền để cập nhật.");
    }
    await request("/admin" + path, method, body);
    open(undefined);
    play(undefined);
    notify("Đã lưu thay đổi.");
    await load();
  };
  function confirm(message: string, submit: () => Promise<void>) {
    open({ kind: "confirm", message, submit });
  }
  function switchTo(key: Tab) {
    setTab(key);
    setQuery("");
    setFilter("");
    setPage(0);
    play(undefined);
  }
  if (!data)
    return (
      <main className="ad-root ad-gate">
        <section>
          <h1>MeloBiz · Quản trị</h1>
          <p>{error || "Đang kiểm tra quyền truy cập…"}</p>
          {error && (
            <>
              <a href="/dang-nhap">Đăng nhập</a> ·{" "}
              <a href="/app">Về trình phát</a>
            </>
          )}
        </section>
      </main>
    );
  const artist = data.role === "artist";
  const editable = !artist && data.role !== "viewer";
  const scanOnReload =
    tab === "music" && editable && data.mediaStorage === "r2";
  const tracks = data.tracks.filter((t) => !t.deletedAt);
  const trash = tab === "trash";
  const matches = (text: string) =>
    text.toLowerCase().includes(query.toLowerCase().trim());
  const results = data.tracks.filter(
    (t) =>
      Boolean(t.deletedAt) === trash &&
      matches([t.title, t.artist, t.genre, t.mood].join(" ")) &&
      (!filter || t.active === (filter === "live")),
  );
  const lists = data.playlists.filter((l) =>
    matches(l.name + " " + l.description),
  );
  const team = data.staff.filter((s) =>
    matches(s.email + " " + (s.name ?? "")),
  );
  const count =
    tab === "team"
      ? team.length
      : tab === "list"
        ? lists.length
        : results.length;
  const current = Math.min(page, Math.max(0, Math.ceil(count / 10) - 1));
  const start = current * 10;
  const active = tracks.filter((t) => t.active).length;
  const total = tracks.reduce((n, t) => n + t.durationSeconds, 0);
  const cards = [
    ["music", "Tổng số bài hát", tracks.length],
    ["play", "Đã công khai", active],
    ["list", "Danh sách phát", data.playlists.length],
    [
      "time",
      "Thời lượng",
      Math.floor(total / 3600) +
        "h " +
        Math.floor((total % 3600) / 60) +
        "m " +
        (total % 60) +
        "s",
    ],
  ] as const;
  const close = () => open(undefined);
  const canAdd =
    (artist && tab === "music") ||
    (editable && (tab === "music" || tab === "list" || tab === "team"));
  return (
    <main className="ad-root" data-theme={dark ? "dark" : "light"}>
      <aside>
        <a className="ad-logo" href="/app">
          <span>
            {[12, 23, 16, 25, 10].map((h) => (
              <i key={h} style={{ height: h }} />
            ))}
          </span>
          Melo<em>Biz</em>
        </a>
        <small>QUẢN TRỊ</small>
        <nav>
          {(Object.keys(sections) as Tab[])
            .filter((k) =>
              artist
                ? ["music", "chart"].includes(k)
                : k !== "team" || data.role === "admin",
            )
            .map((k) => (
              <button
                key={k}
                aria-current={tab === k ? "page" : undefined}
                onClick={() => switchTo(k)}
              >
                <Icon name={k} />
                {sections[k]}
              </button>
            ))}
        </nav>
        <a className="ad-profile" href="/tai-khoan">
          <b>{data.email[0].toUpperCase()}</b>
          <div>
            {roles[data.role]}
            <small>{data.email}</small>
          </div>
        </a>
      </aside>
      <div className="ad-content">
        <div className="ad-bar">
          <span>
            Quản trị <i>/</i> {sections[tab]}
          </span>
          <div className="ad-row">
            <button
              onClick={toggleTheme}
              aria-label="Đổi giao diện"
              aria-pressed={dark}
            >
              {dark ? "☀ Sáng" : "☾ Tối"}
            </button>
            <a href="/app">Trình phát ↗</a>
          </div>
        </div>
        <div className="ad-wrap">
          <div className="ad-title">
            <h1>{sections[tab]}</h1>
            {canAdd && (
              <button
                className="ad-primary"
                onClick={() => open({ kind: tab })}
              >
                <b>＋</b>
                {tab === "music"
                  ? "Thêm bài hát"
                  : tab === "list"
                    ? "Tạo danh sách"
                    : "Cấp quyền"}
              </button>
            )}
          </div>
          {scanOnReload && (
            <div className="ad-r2">
              <button disabled={syncing} onClick={() => void syncR2()}>
                <Icon name="refresh" />{" "}
                {syncing ? "Đang quét R2…" : "Đồng bộ từ R2"}
              </button>
              <small role="status">
                {syncError ||
                  "Khi mở hoặc tải lại kho nhạc, bài mới từ R2 sẽ được thêm vào bản nháp."}
              </small>
            </div>
          )}
          {(tab === "music" || tab === "chart") && (
            <div className="ad-cards">
              {cards
                .filter(([icon]) => !artist || icon !== "list")
                .map(([icon, title, n]) => (
                  <article key={title}>
                    <span>
                      <Icon name={icon} />
                    </span>
                    <small>{title}</small>
                    <strong>{n}</strong>
                  </article>
                ))}
            </div>
          )}
          {tab === "team" && (
            <p>
              Nghệ sĩ chỉ thấy bài hát của mình. Thu hồi quyền vẫn giữ tài khoản
              MeloBiz của nhân viên.
            </p>
          )}
          {trash && (
            <p>
              Bài đã xóa được giữ lại cùng lịch sử phát. Khôi phục sẽ đưa bài về
              bản nháp.
            </p>
          )}
          {tab === "chart" ? (
            <>
              <ListeningReport tracks={tracks} />
              {!artist && <Stats data={data} />}
            </>
          ) : (
            <section className="ad-panel">
              <div className="ad-tools">
                <label>
                  <Icon name="search" />
                  <input
                    type="search"
                    aria-label="Tìm kiếm"
                    placeholder={
                      tab === "team"
                        ? "Tìm tên, email…"
                        : tab === "list"
                          ? "Tìm danh sách phát…"
                          : "Tìm bài hát, nghệ sĩ, thể loại…"
                    }
                    value={query}
                    onChange={(e) => {
                      setQuery(e.target.value);
                      setPage(0);
                    }}
                  />
                </label>
                {tab === "music" && (
                  <select
                    aria-label="Trạng thái"
                    value={filter}
                    onChange={(e) => {
                      setFilter(e.target.value);
                      setPage(0);
                    }}
                  >
                    <option value="">Tất cả trạng thái</option>
                    <option value="live">Công khai</option>
                    <option value="hidden">Bản nháp</option>
                  </select>
                )}
                <button
                  aria-label="Tải lại"
                  title="Tải lại"
                  disabled={syncing}
                  onClick={() => void (scanOnReload ? syncR2() : load())}
                >
                  <Icon name="refresh" />
                </button>
              </div>
              {count === 0 ? (
                <div className="ad-empty">
                  <span>
                    <Icon name={tab} />
                  </span>
                  <h2>
                    {query || filter
                      ? "Không tìm thấy kết quả"
                      : trash
                        ? "Thùng rác trống"
                        : tab === "list"
                          ? "Chưa có danh sách phát"
                          : "Chưa có bài hát"}
                  </h2>
                  <p>
                    {query || filter
                      ? "Thử đổi từ khóa hoặc bộ lọc."
                      : tab === "music" && editable
                        ? "Thêm tệp âm thanh hoặc đường dẫn nhạc đầu tiên."
                        : ""}
                  </p>
                </div>
              ) : (
                <div className="ad-table" data-view={tab}>
                  <table>
                    <thead>
                      <tr>
                        {(tab === "team"
                          ? ["Nhân viên", "Quyền", "Tài khoản"]
                          : tab === "list"
                            ? ["Tên danh sách phát", "Số bài", "Trạng thái"]
                            : [
                                "Bài hát",
                                "Thể loại",
                                "Thời lượng",
                                "BPM",
                                "Trạng thái",
                              ]
                        ).map((h) => (
                          <th key={h}>{h}</th>
                        ))}
                        {editable && <th>Thao tác</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {tab === "team"
                        ? team.slice(start, start + 10).map((m) => (
                            <tr key={m.email}>
                              <td>
                                <strong>{m.name || m.email}</strong>
                                {m.name && <small>{m.email}</small>}
                              </td>
                              <td>
                                {m.locked ? "Quản trị chính" : roles[m.role]}
                              </td>
                              <td>{m.name ? "Đã đăng ký" : "Chờ đăng ký"}</td>
                              <td>
                                {!m.locked && m.email !== data.email && (
                                  <div className="ad-row">
                                    <button
                                      onClick={() =>
                                        open({ kind: "team", member: m })
                                      }
                                    >
                                      Đổi quyền
                                    </button>
                                    <button
                                      onClick={() =>
                                        confirm(
                                          "Thu hồi quyền quản trị kho nhạc của " +
                                            m.email +
                                            "?",
                                          () =>
                                            save("/staff", "PUT", {
                                              email: m.email,
                                              role: null,
                                            }),
                                        )
                                      }
                                    >
                                      Thu hồi
                                    </button>
                                  </div>
                                )}
                              </td>
                            </tr>
                          ))
                        : tab === "list"
                          ? lists.slice(start, start + 10).map((l) => (
                              <tr key={l.id}>
                                <td>
                                  <strong>{l.name}</strong>
                                  <small>{l.mood}</small>
                                </td>
                                <td>{l.trackIds.length}</td>
                                <td>
                                  <span
                                    className={
                                      l.public ? "ad-live" : "ad-draft"
                                    }
                                  >
                                    {l.public ? "Công khai" : "Bản nháp"}
                                  </span>
                                </td>
                                {editable && (
                                  <td>
                                    <div className="ad-row">
                                      <button
                                        onClick={() =>
                                          open({ kind: "list", list: l })
                                        }
                                      >
                                        Sửa
                                      </button>
                                      <button
                                        onClick={() =>
                                          confirm(
                                            "Xóa danh sách phát “" +
                                              l.name +
                                              "”? Các bài hát vẫn được giữ.",
                                            () =>
                                              save(
                                                "/playlists/" + l.id,
                                                "DELETE",
                                              ),
                                          )
                                        }
                                      >
                                        Xóa
                                      </button>
                                    </div>
                                  </td>
                                )}
                              </tr>
                            ))
                          : results.slice(start, start + 10).map((t) => (
                              <tr key={t.id}>
                                <td>
                                  <div className="ad-song">
                                    <button
                                      className="ad-cover"
                                      aria-label={"Nghe thử " + t.title}
                                      title="Nghe thử"
                                      disabled={!t.audioUrl}
                                      onClick={() =>
                                        play(
                                          playing?.id === t.id ? undefined : t,
                                        )
                                      }
                                    >
                                      {t.artworkUrl && (
                                        <img
                                          src={
                                            t.artworkUrl.startsWith(
                                              "/catalog/covers/",
                                            )
                                              ? apiUrl +
                                                t.artworkUrl.replace(
                                                  "/catalog/",
                                                  "/admin/",
                                                )
                                              : t.artworkUrl
                                          }
                                          alt=""
                                        />
                                      )}
                                      {playing?.id === t.id ? (
                                        <b>■</b>
                                      ) : (
                                        <Icon name="play" />
                                      )}
                                    </button>
                                    <div>
                                      <strong>{t.title}</strong>
                                      <small>
                                        {t.artist || "Chưa chọn tác giả"}
                                      </small>
                                    </div>
                                  </div>
                                </td>
                                <td>
                                  {t.genre || "—"}
                                  <small>{t.mood}</small>
                                </td>
                                <td>{duration(t.durationSeconds)}</td>
                                <td>{t.bpm ?? "—"}</td>
                                <td>
                                  <span
                                    className={
                                      t.active ? "ad-live" : "ad-draft"
                                    }
                                  >
                                    {trash
                                      ? "Đã xóa"
                                      : t.active
                                        ? "Công khai"
                                        : "Bản nháp"}
                                  </span>
                                </td>
                                {editable && (
                                  <td>
                                    <div className="ad-row">
                                      {trash ? (
                                        <button
                                          onClick={() =>
                                            confirm(
                                              "Khôi phục “" +
                                                t.title +
                                                "” thành bản nháp?",
                                              () =>
                                                save(
                                                  "/tracks/" +
                                                    t.id +
                                                    "/restore",
                                                  "POST",
                                                ),
                                            )
                                          }
                                        >
                                          Khôi phục
                                        </button>
                                      ) : (
                                        <>
                                          <button
                                            title="Chỉnh sửa"
                                            aria-label={"Sửa " + t.title}
                                            onClick={() =>
                                              open({ kind: "music", track: t })
                                            }
                                          >
                                            <Icon name="pen" />
                                          </button>
                                          <button
                                            title="Xóa"
                                            aria-label={"Xóa " + t.title}
                                            onClick={() =>
                                              confirm(
                                                "Đưa “" +
                                                  t.title +
                                                  "” vào thùng rác? Bài sẽ ngừng hiển thị trên trình phát.",
                                                () =>
                                                  save(
                                                    "/tracks/" + t.id,
                                                    "DELETE",
                                                  ),
                                              )
                                            }
                                          >
                                            <Icon name="trash" />
                                          </button>
                                        </>
                                      )}
                                    </div>
                                  </td>
                                )}
                              </tr>
                            ))}
                    </tbody>
                  </table>
                </div>
              )}
              <div className="ad-pages">
                <small>
                  {count
                    ? start +
                      1 +
                      "–" +
                      Math.min(count, start + 10) +
                      " / " +
                      count
                    : "0 kết quả"}
                </small>
                <button
                  disabled={!current}
                  aria-label="Trang trước"
                  onClick={() => setPage(current - 1)}
                >
                  ‹
                </button>
                <button
                  disabled={start + 10 >= count}
                  aria-label="Trang sau"
                  onClick={() => setPage(current + 1)}
                >
                  ›
                </button>
              </div>
            </section>
          )}
          {playing && (
            <Preview
              key={playing.id}
              track={playing}
              close={() => play(undefined)}
            />
          )}
          {notice && (
            <div className="ad-toast" role="status">
              {notice}
            </div>
          )}
        </div>
      </div>
      {modal?.kind === "music" && (
        <TrackEditor
          artists={data.artists ?? []}
          isArtist={artist}
          covers={data.covers ?? []}
          storage={data.mediaStorage}
          track={modal.track}
          close={close}
          save={save}
        />
      )}
      {modal?.kind === "list" && (
        <PlaylistEditor
          list={modal.list}
          tracks={data.tracks}
          close={close}
          save={save}
        />
      )}
      {modal?.kind === "team" && (
        <StaffEditor member={modal.member} close={close} save={save} />
      )}
      {modal?.kind === "confirm" && (
        <Confirm message={modal.message} submit={modal.submit} close={close} />
      )}
    </main>
  );
}
