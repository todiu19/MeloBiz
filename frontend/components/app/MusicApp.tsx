"use client";

import "@/styles/music-app.css";
import {
  ListEditor,
  listsApi,
  personalCard,
  type EditList,
} from "./PersonalLists";
import { useListening } from "./useListening";
import { useEffect, useMemo, useRef, useState } from "react";
import { AccountWorkspace } from "@/components/app/AccountWorkspace";
import { AiPlaylistPlanner } from "@/components/app/AiPlaylistPlanner";
import {
  musicPlaylists,
  musicTracks,
  type MusicPlaylist,
  type MusicTrack,
} from "@/data/music";
import { apiUrl, getCurrentUser, logout } from "@/services/auth";
import type { CurrentUser } from "@/types/auth";

type AppView =
  | "discover"
  | "ai-planner"
  | "tracks"
  | "playlists"
  | "artists"
  | "genres"
  | "moods"
  | "library"
  | "history";

const VALID_VIEWS = new Set<AppView>([
  "discover",
  "ai-planner",
  "tracks",
  "playlists",
  "artists",
  "genres",
  "moods",
  "library",
  "history",
]);

const LIKED_STORAGE_KEY = "melobiz_liked_tracks";
const SAVED_PLAYLISTS_KEY = "melobiz_saved_playlists";
const HISTORY_STORAGE_KEY = "melobiz_play_history";

const navigation: Array<{ id: AppView; icon: string; label: string }> = [
  { id: "discover", icon: "✦", label: "Khám phá" },
  { id: "ai-planner", icon: "◈", label: "Lên lịch bằng AI" },
  { id: "tracks", icon: "♫", label: "Bài hát" },
  { id: "playlists", icon: "▤", label: "Danh sách phát" },
  { id: "artists", icon: "◉", label: "Nghệ sĩ" },
  { id: "genres", icon: "⌁", label: "Thể loại" },
  { id: "moods", icon: "◡", label: "Tâm trạng" },
  { id: "library", icon: "▥", label: "Thư viện" },
  { id: "history", icon: "↶", label: "Lịch sử phát" },
];

const FALLBACK_COVERS = [
  "linear-gradient(145deg, #dca568, #76533e)",
  "linear-gradient(145deg, #849b87, #34453c)",
  "linear-gradient(145deg, #c77b61, #5e3440)",
  "linear-gradient(145deg, #bea56f, #514737)",
  "linear-gradient(145deg, #7e9eaf, #394d62)",
];

function parseDurationToSeconds(duration: string): number {
  const parts = duration.split(":").map(Number);
  if (parts.length !== 2 || parts.some(Number.isNaN)) return 210;
  return parts[0] * 60 + parts[1];
}

function formatTime(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function readStoredIds(key: string): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(key);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string")
      : [];
  } catch {
    return [];
  }
}

function Cover({
  value,
  label,
  small = false,
}: {
  value: string;
  label: string;
  small?: boolean;
}) {
  return (
    <span
      className={`music-cover${small ? " small" : ""}`}
      style={{ background: value }}
    >
      <i>♪</i>
      <b>{label.slice(0, 2).toUpperCase()}</b>
    </span>
  );
}

export function MusicApp({ page = "player" }: { page?: "player" | "account" }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [userLoading, setUserLoading] = useState(true);
  const [accountMessage, setAccountMessage] = useState("");
  const [tracks, setTracks] = useState<MusicTrack[]>(musicTracks);
  const [playlists, setPlaylists] = useState<MusicPlaylist[]>(musicPlaylists);

  const [view, setView] = useState<AppView>("discover");
  const [query, setQuery] = useState("");
  const [moodFilter, setMoodFilter] = useState("all");
  const [genreFilter, setGenreFilter] = useState("all");
  const [groupFilter, setGroupFilter] = useState<string | null>(null);
  const [selectedPlaylist, setSelectedPlaylist] =
    useState<MusicPlaylist | null>(null);

  const [currentTrack, setCurrentTrack] = useState<MusicTrack>(musicTracks[0]);
  const listening = useListening(currentTrack.id);
  const [listNotice, setListNotice] = useState("");
  useEffect(() => {
    if (listNotice) {
      const timer = setTimeout(() => setListNotice(""), 3000);
      return () => clearTimeout(timer);
    }
  }, [listNotice]);
  const [mine, setMine] = useState<MusicPlaylist[]>([]);
  const [editing, editList] = useState<EditList>();
  const [listError, setListError] = useState("");
  const privateList = mine.find((l) => l.id === selectedPlaylist?.id);
  const [published, setPublished] = useState(false);
  useEffect(() => {
    let stopped = false;
    setMine([]);
    if (user)
      void listsApi()
        .then((rows) => {
          if (!stopped)
            setMine(rows.map((l: MusicPlaylist) => personalCard(l, tracks)));
        })
        .catch((e) => {
          if (!stopped) setListError(e.message);
        });
    return () => {
      stopped = true;
    };
  }, [user?.id]);
  function chooseList(l: MusicPlaylist) {
    setMoodFilter("all");
    setGenreFilter("all");
    setQuery("");
    setSelectedPlaylist(l);
    document.querySelector(".music-scroll")?.scrollTo(0, 0);
  }
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [volume, setVolume] = useState(72);
  const [muted, setMuted] = useState(false);
  const [shuffle, setShuffle] = useState(false);
  const [repeat, setRepeat] = useState(false);

  const [likedIds, setLikedIds] = useState<string[]>([]);
  const [savedPlaylistIds, setSavedPlaylistIds] = useState<string[]>([]);
  const [historyIds, setHistoryIds] = useState<string[]>([]);

  useEffect(() => {
    const paramView = new URLSearchParams(window.location.search).get("view");
    if (paramView && VALID_VIEWS.has(paramView as AppView)) {
      setView(paramView as AppView);
    }
    setLikedIds(readStoredIds(LIKED_STORAGE_KEY));
    setSavedPlaylistIds(readStoredIds(SAVED_PLAYLISTS_KEY));
    setHistoryIds(readStoredIds(HISTORY_STORAGE_KEY));
  }, []);

  useEffect(() => {
    void getCurrentUser()
      .then(setUser)
      .catch((error: Error) => {
        setUser(null);
        setAccountMessage(error.message);
      })
      .finally(() => setUserLoading(false));
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.all([
      fetch(`${apiUrl}/catalog/tracks`).then((r) => (r.ok ? r.json() : null)),
      fetch(`${apiUrl}/catalog/playlists`).then((r) =>
        r.ok ? r.json() : null,
      ),
    ])
      .then(([trackRes, playlistRes]) => {
        if (!active) return;
        const apiTracks = trackRes?.data as
          | Array<Omit<MusicTrack, "cover"> & { artworkUrl?: string | null }>
          | undefined;
        const apiPlaylists = playlistRes?.data as
          | Array<Omit<MusicPlaylist, "cover"> & { artworkUrl?: string | null }>
          | undefined;

        if (Array.isArray(apiTracks) && apiTracks.length > 0) {
          const mapped = apiTracks.map((item, idx) => ({
            ...item,
            audioUrl: item.audioUrl?.startsWith("/catalog/audio/")
              ? apiUrl + item.audioUrl
              : item.audioUrl,
            cover: item.artworkUrl
              ? `url(${item.artworkUrl.startsWith("/catalog/covers/") ? apiUrl + item.artworkUrl : item.artworkUrl}) center/cover`
              : FALLBACK_COVERS[idx % FALLBACK_COVERS.length],
          }));
          setTracks(mapped);
          setPublished(true);
          setCurrentTrack(mapped[0]);
        }
        if (
          Array.isArray(apiPlaylists) &&
          (apiPlaylists.length > 0 || apiTracks?.length)
        ) {
          setPlaylists(
            apiPlaylists.map((item, idx) => ({
              ...item,
              cover: item.artworkUrl
                ? `url(${item.artworkUrl.startsWith("/catalog/covers/") ? apiUrl + item.artworkUrl : item.artworkUrl}) center/cover`
                : FALLBACK_COVERS[idx % FALLBACK_COVERS.length],
            })),
          );
        }
      })
      .catch(() => {
        // Dùng dữ liệu mẫu khi chưa seed bảng tracks/playlists.
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.volume = muted ? 0 : volume / 100;
    }
  }, [volume, muted]);

  useEffect(() => {
    const audio = audioRef.current;
    if (currentTrack.audioUrl && audio) {
      if (playing) {
        void audio.play().catch(() => setPlaying(false));
      } else {
        audio.pause();
      }
      return;
    }

    if (!playing) return;
    const durationSec =
      currentTrack.durationSeconds ??
      parseDurationToSeconds(currentTrack.duration);
    const step = 100 / Math.max(durationSec, 1);
    const timer = window.setInterval(() => {
      setProgress((value) => {
        if (value + step >= 100) {
          if (repeat) return 0;
          window.setTimeout(() => playAdjacent(1), 0);
          return 0;
        }
        return value + step;
      });
    }, 1000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, currentTrack, repeat, shuffle]);

  const moods = useMemo(
    () => Array.from(new Set(tracks.map((track) => track.mood))),
    [tracks],
  );
  const genres = useMemo(
    () => Array.from(new Set(tracks.map((track) => track.genre))),
    [tracks],
  );
  const artists = useMemo(
    () => Array.from(new Set(tracks.map((track) => track.artist))),
    [tracks],
  );

  const visibleTracks = useMemo(() => {
    let source = selectedPlaylist
      ? selectedPlaylist.trackIds
          .map((id) => tracks.find((t) => t.id === id))
          .filter((t): t is MusicTrack => Boolean(t))
      : tracks;

    if (!selectedPlaylist) {
      if (view === "library") {
        source = tracks.filter((track) => likedIds.includes(track.id));
      } else if (view === "history") {
        source = historyIds
          .map((id) => tracks.find((track) => track.id === id))
          .filter((track): track is MusicTrack => Boolean(track));
      } else if (view === "artists" && groupFilter) {
        source = source.filter((track) => track.artist === groupFilter);
      } else if (view === "genres" && groupFilter) {
        source = source.filter((track) => track.genre === groupFilter);
      } else if (view === "moods" && groupFilter) {
        source = source.filter((track) => track.mood === groupFilter);
      }
    }

    if (moodFilter !== "all") {
      source = source.filter((track) => track.mood === moodFilter);
    }
    if (genreFilter !== "all") {
      source = source.filter((track) => track.genre === genreFilter);
    }

    const normalized = query.trim().toLocaleLowerCase("vi");
    return normalized
      ? source.filter((track) =>
          `${track.title} ${track.artist} ${track.genre} ${track.mood}`
            .toLocaleLowerCase("vi")
            .includes(normalized),
        )
      : source;
  }, [
    genreFilter,
    groupFilter,
    historyIds,
    likedIds,
    moodFilter,
    query,
    selectedPlaylist,
    tracks,
    view,
  ]);

  function recordHistory(trackId: string) {
    setHistoryIds((current) => {
      const next = [trackId, ...current.filter((id) => id !== trackId)].slice(
        0,
        30,
      );
      window.localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(next));
      return next;
    });
  }

  function playTrack(track: MusicTrack) {
    if (track.id === currentTrack.id) listening.reset();
    setCurrentTrack(track);
    setProgress(0);
    setPlaying(true);
    recordHistory(track.id);
    if (audioRef.current && track.audioUrl) {
      audioRef.current.currentTime = 0;
    }
  }

  function playAdjacent(delta: 1 | -1) {
    const pool = visibleTracks.length > 0 ? visibleTracks : tracks;
    if (pool.length === 0) return;
    if (shuffle && pool.length > 1) {
      const candidates = pool.filter((item) => item.id !== currentTrack.id);
      const next = candidates[Math.floor(Math.random() * candidates.length)];
      if (next) playTrack(next);
      return;
    }
    const index = pool.findIndex((item) => item.id === currentTrack.id);
    const nextIndex = (index + delta + pool.length) % pool.length;
    playTrack(pool[nextIndex]);
  }

  function toggleLike(trackId: string) {
    setLikedIds((current) => {
      const next = current.includes(trackId)
        ? current.filter((id) => id !== trackId)
        : [trackId, ...current];
      window.localStorage.setItem(LIKED_STORAGE_KEY, JSON.stringify(next));
      return next;
    });
  }

  function toggleSavePlaylist(playlistId: string) {
    setSavedPlaylistIds((current) => {
      const next = current.includes(playlistId)
        ? current.filter((id) => id !== playlistId)
        : [playlistId, ...current];
      window.localStorage.setItem(SAVED_PLAYLISTS_KEY, JSON.stringify(next));
      return next;
    });
  }

  function handleSeek(nextProgress: number) {
    setProgress(nextProgress);
    const audio = audioRef.current;
    if (currentTrack.audioUrl && audio && audio.duration) {
      audio.currentTime = (nextProgress / 100) * audio.duration;
    }
  }

  function openView(nextView: AppView) {
    if (page === "account") {
      window.location.href = `/app?view=${nextView}`;
      return;
    }
    setQuery("");
    setMoodFilter("all");
    setGenreFilter("all");
    setView(nextView);
    setSelectedPlaylist(null);
    setGroupFilter(null);
  }

  async function handleLogout() {
    setUserLoading(true);
    setAccountMessage("");
    try {
      await logout();
      window.location.href = "/app";
    } catch (error) {
      setAccountMessage((error as Error).message);
      setUserLoading(false);
    }
  }

  const pageTitle =
    selectedPlaylist?.title ??
    navigation.find((item) => item.id === view)?.label ??
    "Khám phá";

  const durationSeconds =
    currentTrack.durationSeconds ??
    parseDurationToSeconds(currentTrack.duration);
  const elapsedSeconds = (progress / 100) * durationSeconds;
  const visiblePlaylists =
    view === "library"
      ? playlists.filter((pl) => savedPlaylistIds.includes(pl.id))
      : playlists;

  const groupItems =
    view === "artists"
      ? artists
      : view === "genres"
        ? genres
        : view === "moods"
          ? moods
          : [];

  return (
    <main className="music-app">
      {currentTrack.audioUrl && (
        <audio
          onPause={listening.finish}
          onSeeking={(e) => listening.seek(e.currentTarget)}
          onSeeked={(e) => listening.seek(e.currentTarget)}
          onEnded={() => {
            listening.reset();
            if (repeat) {
              if (audioRef.current) {
                audioRef.current.currentTime = 0;
                void audioRef.current.play();
              }
              return;
            }
            playAdjacent(1);
          }}
          onTimeUpdate={(event) => {
            const el = event.currentTarget;
            listening.tick(el);
            if (el.duration) {
              setProgress((el.currentTime / el.duration) * 100);
            }
          }}
          ref={audioRef}
          src={currentTrack.audioUrl}
        />
      )}

      <aside className="music-sidebar">
        <a className="music-logo" href="/app">
          <span>♪</span>
          <b>
            Melo<i>Biz</i>
          </b>
        </a>
        <nav>
          {navigation.map((item) => (
            <button
              className={view === item.id && !selectedPlaylist ? "active" : ""}
              key={item.id}
              onClick={() => openView(item.id)}
              type="button"
            >
              <span>{item.icon}</span>
              {item.label}
            </button>
          ))}
        </nav>
        <div className="sidebar-secondary">
          {user?.canManageCatalog && (
            <a href="/admin">
              <span>♫</span>
              <strong>Quản trị nhạc</strong>
            </a>
          )}
          <a href="/">
            <span>ⓘ</span>
            <div>
              <strong>Giới thiệu</strong>
            </div>
          </a>
          <a href="/lien-he">
            <span>✉</span>
            <div>
              <strong>Liên hệ hỗ trợ</strong>
            </div>
          </a>
        </div>
        <div className={`sidebar-business${user ? "" : " guest"}`}>
          <small>{user ? "ĐANG PHÁT CHO" : "CHẾ ĐỘ KHÁCH"}</small>
          <strong>{user?.businessName ?? "Nghe thử MeloBiz"}</strong>
          <a href={user ? "/tai-khoan" : "/dang-nhap"}>
            {user ? "Quản lý tài khoản" : "Đăng nhập để đồng bộ"}{" "}
            <span>↗</span>
          </a>
        </div>
      </aside>

      <section className="music-workspace">
        <div className="music-topbar">
          {page === "account" ? (
            <div className="app-topbar-title">
              <small>CÀI ĐẶT</small>
              <strong>Tài khoản</strong>
            </div>
          ) : (
            <label className="music-search">
              <span>⌕</span>
              <input
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Tìm bài hát, nghệ sĩ, thể loại..."
                value={query}
              />
            </label>
          )}
          <a className="location-pill" href="/tai-khoan">
            <i /> {user?.businessName ?? "Chế độ nghe thử"}
          </a>
          {user ? (
            <a
              aria-label="Tài khoản"
              className="profile-pill"
              href="/tai-khoan"
            >
              {user.name.trim().charAt(0).toUpperCase()}
            </a>
          ) : (
            <a className="guest-login-pill" href="/tai-khoan">
              Tài khoản
            </a>
          )}
        </div>

        <div
          className={`music-scroll${page === "account" ? " account-scroll" : ""}`}
        >
          {page === "account" ? (
            <AccountWorkspace
              loading={userLoading}
              message={accountMessage}
              onLogout={handleLogout}
              onUserUpdated={setUser}
              user={user}
            />
          ) : view === "ai-planner" ? (
            <AiPlaylistPlanner allTracks={tracks} onPlayTrack={playTrack} />
          ) : (
            <>
              {view === "discover" && !selectedPlaylist && (
                <section className="music-hero">
                  <div className="music-hero-copy">
                    <span>MELOBIZ SELECTS · BUỔI SÁNG</span>
                    <h1>
                      Nhạc vừa đủ hay.
                      <br />
                      Không gian vừa đủ riêng.
                    </h1>
                    <p>
                      Một tuyển tập acoustic và lo-fi ấm áp, được cân nhịp cho
                      buổi sáng tại quán.
                    </p>
                    <button
                      onClick={() => tracks[0] && playTrack(tracks[0])}
                      type="button"
                    >
                      <span>▶</span> Phát ngay
                    </button>
                  </div>
                  <div className="hero-now">
                    <small>CẢM XÚC HIỆN TẠI</small>
                    <strong>{currentTrack.mood}</strong>
                    <div>
                      {Array.from({ length: 24 }).map((_, index) => (
                        <i
                          key={index}
                          style={{ height: `${9 + ((index * 7) % 28)}px` }}
                        />
                      ))}
                    </div>
                  </div>
                </section>
              )}

              {view === "playlists" && !selectedPlaylist && (
                <section className="ml-home">
                  <div className="app-section-head">
                    <div>
                      <span>CHỈ MÌNH TÔI</span>
                      <h2>Danh sách của tôi</h2>
                    </div>
                    {user ? (
                      <button
                        className="ml-primary"
                        onClick={() => editList({})}
                      >
                        ＋ Tạo danh sách
                      </button>
                    ) : (
                      <a href="/dang-nhap">Đăng nhập để tạo danh sách</a>
                    )}
                  </div>
                  {listError && <p role="alert">{listError}</p>}
                  {user && !mine.length && !listError && (
                    <p>
                      Tạo danh sách đầu tiên và chọn các bài hát bạn muốn nghe
                      cùng nhau.
                    </p>
                  )}
                  <div className="playlist-grid-app">
                    {mine.map((l) => {
                      const card = personalCard(l, tracks);
                      return (
                        <button
                          className="playlist-card-app"
                          key={l.id}
                          onClick={() => chooseList(card)}
                        >
                          <Cover label={l.title} value={card.cover} />
                          <strong>{l.title}</strong>
                          <span>{card.subtitle} · Riêng tư</span>
                          <i>▶</i>
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}
              {selectedPlaylist && (
                <button
                  className="ml-back"
                  onClick={() => setSelectedPlaylist(null)}
                >
                  ← Quay lại
                </button>
              )}
              {selectedPlaylist && (
                <section
                  className="playlist-detail"
                  style={{
                    background:
                      "linear-gradient(100deg,#1a161350,#1a1613db)," +
                      selectedPlaylist.cover,
                  }}
                >
                  <Cover
                    label={selectedPlaylist.title}
                    value={selectedPlaylist.cover}
                  />
                  <div>
                    <span>DANH SÁCH PHÁT</span>
                    <h1>{selectedPlaylist.title}</h1>
                    <p>{selectedPlaylist.description}</p>
                    <button
                      disabled={!visibleTracks.length}
                      onClick={() =>
                        visibleTracks[0] && playTrack(visibleTracks[0])
                      }
                      type="button"
                    >
                      ▶ Phát tất cả
                    </button>
                    {privateList ? (
                      <button
                        className="soft"
                        onClick={() => editList({ list: privateList })}
                      >
                        Chỉnh sửa danh sách
                      </button>
                    ) : (
                      <button
                        className="soft"
                        onClick={() => toggleSavePlaylist(selectedPlaylist.id)}
                        type="button"
                      >
                        {savedPlaylistIds.includes(selectedPlaylist.id)
                          ? "✓ Đã lưu"
                          : "＋ Lưu"}
                      </button>
                    )}
                  </div>
                </section>
              )}

              {groupItems.length > 0 && !selectedPlaylist && (
                <section className="group-chip-section">
                  <div className="app-section-head">
                    <div>
                      <span>PHÂN LOẠI</span>
                      <h2>{pageTitle}</h2>
                    </div>
                  </div>
                  <div className="group-chip-row">
                    <button
                      className={!groupFilter ? "active" : ""}
                      onClick={() => setGroupFilter(null)}
                      type="button"
                    >
                      Tất cả
                    </button>
                    {groupItems.map((item) => (
                      <button
                        className={groupFilter === item ? "active" : ""}
                        key={item}
                        onClick={() => setGroupFilter(item)}
                        type="button"
                      >
                        {item}
                      </button>
                    ))}
                  </div>
                </section>
              )}

              {!selectedPlaylist &&
                (view === "discover" ||
                  view === "playlists" ||
                  view === "library") && (
                  <section className="playlist-section-app">
                    <div className="app-section-head">
                      <div>
                        <span>
                          {view === "library"
                            ? "ĐÃ LƯU"
                            : "ĐƯỢC BIÊN TẬP CHO BẠN"}
                        </span>
                        <h2>
                          {view === "discover" ? "Gợi ý hôm nay" : pageTitle}
                        </h2>
                      </div>
                      {view !== "playlists" && (
                        <button
                          onClick={() => openView("playlists")}
                          type="button"
                        >
                          Xem tất cả →
                        </button>
                      )}
                    </div>
                    {visiblePlaylists.length === 0 ? (
                      <div className="empty-tracks">
                        {view === "library"
                          ? "Nhấn Lưu trên một danh sách để thêm vào thư viện."
                          : "Chưa có danh sách do MeloBiz biên tập."}
                      </div>
                    ) : (
                      <div className="playlist-grid-app">
                        {visiblePlaylists.map((playlist) => (
                          <button
                            className="playlist-card-app"
                            key={playlist.id}
                            onClick={() => chooseList(playlist)}
                            type="button"
                          >
                            <Cover
                              label={playlist.title}
                              value={playlist.cover}
                            />
                            <strong>{playlist.title}</strong>
                            <span>{playlist.subtitle}</span>
                            <i>▶</i>
                          </button>
                        ))}
                      </div>
                    )}
                  </section>
                )}

              {(view !== "playlists" || selectedPlaylist) && (
                <section className="track-section-app">
                  <div className="app-section-head">
                    <div>
                      <span>
                        {selectedPlaylist
                          ? "TRONG DANH SÁCH"
                          : view === "history"
                            ? "NGHE GẦN ĐÂY"
                            : view === "library"
                              ? "BÀI HÁT YÊU THÍCH"
                              : "THƯ VIỆN MELOBIZ"}
                      </span>
                      <h2>
                        {selectedPlaylist
                          ? "Danh sách bài hát"
                          : view === "discover"
                            ? "Đang được yêu thích"
                            : pageTitle}
                      </h2>
                    </div>
                    <div className="track-filters">
                      <select
                        aria-label="Lọc theo cảm xúc"
                        onChange={(event) => setMoodFilter(event.target.value)}
                        value={moodFilter}
                      >
                        <option value="all">Tất cả cảm xúc</option>
                        {moods.map((mood) => (
                          <option key={mood} value={mood}>
                            {mood}
                          </option>
                        ))}
                      </select>
                      <select
                        aria-label="Lọc theo thể loại"
                        onChange={(event) => setGenreFilter(event.target.value)}
                        value={genreFilter}
                      >
                        <option value="all">Tất cả thể loại</option>
                        {genres.map((genre) => (
                          <option key={genre} value={genre}>
                            {genre}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div className="track-list-app">
                    <div className="track-list-head">
                      <span>#</span>
                      <span>BÀI HÁT</span>
                      <span>THỂ LOẠI</span>
                      <span>CẢM XÚC</span>
                      <span>THỜI LƯỢNG</span>
                      <span />
                    </div>
                    {visibleTracks.map((track, index) => (
                      <div className="ml-track" key={track.id}>
                        <button
                          className={
                            currentTrack.id === track.id
                              ? "track-row active"
                              : "track-row"
                          }
                          key={track.id}
                          onClick={() => playTrack(track)}
                          type="button"
                        >
                          <span className="track-index">
                            {currentTrack.id === track.id && playing
                              ? "▮▮"
                              : String(index + 1).padStart(2, "0")}
                          </span>
                          <span className="track-main">
                            <Cover
                              label={track.title}
                              small
                              value={track.cover}
                            />
                            <span>
                              <strong>{track.title}</strong>
                              <small>{track.artist}</small>
                            </span>
                          </span>
                          <span>
                            <i className="track-tag">{track.genre}</i>
                          </span>
                          <span>{track.mood}</span>
                          <span>{track.duration}</span>
                          <span
                            className={`track-more${likedIds.includes(track.id) ? " liked" : ""}`}
                            onClick={(event) => {
                              event.stopPropagation();
                              toggleLike(track.id);
                            }}
                          >
                            {likedIds.includes(track.id) ? "♥" : "♡"}
                          </span>
                        </button>
                        {published && user && (
                          <button
                            className="ml-add"
                            title="Thêm vào danh sách"
                            aria-label={"Thêm vào danh sách: " + track.title}
                            onClick={() => editList({ song: track })}
                          >
                            ＋
                          </button>
                        )}
                      </div>
                    ))}
                    {visibleTracks.length === 0 && (
                      <div className="empty-tracks">
                        {view === "history"
                          ? "Chưa có lịch sử phát. Hãy chọn một bài hát để bắt đầu."
                          : view === "library"
                            ? "Chưa có bài hát yêu thích. Nhấn biểu tượng ♡ cạnh bài hát để lưu."
                            : "Không tìm thấy bài hát phù hợp."}
                      </div>
                    )}
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      </section>

      {listNotice && (
        <div className="ml-notice" role="status">
          {listNotice}
        </div>
      )}
      {editing && user && (
        <ListEditor
          edit={editing}
          lists={mine}
          tracks={published ? tracks : []}
          close={() => editList(undefined)}
          onSaved={(list, removed) => {
            const card = personalCard(list, tracks);
            setMine((old) => [
              ...(removed ? [] : [card]),
              ...old.filter((l) => l.id !== list.id),
            ]);
            if (removed) setSelectedPlaylist(null);
            else if (!editing.song || privateList?.id === list.id)
              chooseList(card);
            setListNotice(
              removed ? "Đã xóa danh sách" : "Đã lưu “" + list.title + "”",
            );
            editList(undefined);
          }}
        />
      )}
      <div className="music-player">
        <div className="player-track">
          <Cover label={currentTrack.title} small value={currentTrack.cover} />
          <span>
            <strong>{currentTrack.title}</strong>
            <small>
              {currentTrack.artist}
              {!currentTrack.audioUrl ? " · Bản nghe thử" : ""}
            </small>
          </span>
          <button
            aria-label="Yêu thích bài hát"
            className={likedIds.includes(currentTrack.id) ? "active" : ""}
            onClick={() => toggleLike(currentTrack.id)}
            type="button"
          >
            {likedIds.includes(currentTrack.id) ? "♥" : "♡"}
          </button>
        </div>
        <div className="player-center">
          <div>
            <button
              aria-label="Trộn bài"
              className={shuffle ? "active" : ""}
              onClick={() => setShuffle((value) => !value)}
              type="button"
            >
              ↝
            </button>
            <button
              aria-label="Bài trước"
              onClick={() => playAdjacent(-1)}
              type="button"
            >
              ◀
            </button>
            <button
              aria-label={playing ? "Tạm dừng" : "Phát"}
              className="play-main"
              onClick={() => setPlaying((value) => !value)}
              type="button"
            >
              {playing ? "Ⅱ" : "▶"}
            </button>
            <button
              aria-label="Bài tiếp theo"
              onClick={() => playAdjacent(1)}
              type="button"
            >
              ▶
            </button>
            <button
              aria-label="Lặp lại"
              className={repeat ? "active" : ""}
              onClick={() => setRepeat((value) => !value)}
              type="button"
            >
              ↻
            </button>
          </div>
          <label>
            <small>{formatTime(elapsedSeconds)}</small>
            <input
              aria-label="Tiến trình phát"
              max="100"
              onChange={(event) => handleSeek(Number(event.target.value))}
              type="range"
              value={progress}
            />
            <small>{currentTrack.duration}</small>
          </label>
        </div>
        <div className="player-tools">
          <button
            aria-label="Lịch sử phát"
            onClick={() => openView("history")}
            type="button"
          >
            ▤
          </button>
          <button
            aria-label={muted ? "Bật tiếng" : "Tắt tiếng"}
            onClick={() => setMuted((value) => !value)}
            type="button"
          >
            {muted || volume === 0 ? "✕" : "◖"}
          </button>
          <input
            aria-label="Âm lượng"
            max="100"
            onChange={(event) => {
              const next = Number(event.target.value);
              setVolume(next);
              if (next > 0 && muted) setMuted(false);
            }}
            type="range"
            value={muted ? 0 : volume}
          />
        </div>
      </div>
    </main>
  );
}
