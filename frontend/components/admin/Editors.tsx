"use client";

import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { authFetch } from "@/services/auth";
import {
  duration,
  readAudio,
  request,
  roles,
  type Track,
  type Playlist,
  type Save,
  type Member,
  type Role,
} from "./catalog";

type Actions = { save: Save; close: () => void };

export function Dialog({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div className="ad-dialog-title">
        <h2>{title}</h2>
        <button type="button" aria-label="Đóng" onClick={close}>
          ×
        </button>
      </div>
      {children}
    </dialog>
  );
}

function Form({
  children,
  submit,
  close,
  label,
  busy = false,
}: {
  children: ReactNode;
  submit: () => Promise<void>;
  close: () => void;
  label: string;
  busy?: boolean;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  async function send(e: FormEvent) {
    e.preventDefault();
    setPending(true);
    setError("");
    try {
      await submit();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setPending(false);
    }
  }
  return (
    <form onSubmit={send}>
      <fieldset disabled={pending}>{children}</fieldset>
      {error && (
        <p className="ad-error" role="alert">
          {error}
        </p>
      )}
      <div className="ad-actions">
        <button type="button" disabled={pending} onClick={close}>
          Hủy
        </button>
        <button className="ad-primary" disabled={pending || busy}>
          {pending ? "Đang lưu…" : label}
        </button>
      </div>
    </form>
  );
}

export function TrackEditor({
  artists,
  isArtist,
  covers,
  storage,
  track,
  save,
  close,
}: Actions & {
  artists: { id: string; name: string }[];
  isArtist: boolean;
  covers: { name: string; url: string }[];
  track?: Track;
  storage: "r2" | "incomplete" | "local";
}) {
  const [author, chooseAuthor] = useState(
    track?.artistId ?? (isArtist ? artists[0]?.id : ""),
  );
  const [artistSearch, searchArtist] = useState("");
  const [r2Cover, selectCover] = useState("");
  const [remote, setRemote] = useState<File>();
  const [cover, setCover] = useState<File>();
  const storedCover = track?.artworkUrl?.startsWith("/catalog/covers/");
  const [file, setFile] = useState<File>();
  const [preview, setPreview] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [draft, set] = useState({
    title: track?.title ?? "",

    genre: track?.genre ?? "",
    mood: track?.mood ?? "",
    durationSeconds: String(track?.durationSeconds || ""),
    bpm: String(track?.bpm ?? ""),
    energy: String(track?.energy ?? 3),
    rightsOwner: track?.rightsOwner ?? "",
    licenseScope: track?.licenseScope ?? "",
    artworkUrl: storedCover ? "" : (track?.artworkUrl ?? ""),
    audioUrl: track?.audioUrl?.startsWith("http") ? track.audioUrl : "",
    active: track?.active ?? false,
  });
  useEffect(() => {
    if (!track?.audioUrl?.startsWith("/catalog/audio/import-") || file) return;
    const controller = new AbortController();
    void authFetch(track.audioUrl.replace("/catalog/", "/admin/"), {
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw Error();
        const blob = await response.blob();
        const type = blob.type.split("/")[1];
        if (!controller.signal.aborted)
          setRemote(
            new File(
              [blob],
              "track." +
                (type === "mpeg" ? "mp3" : type === "mp4" ? "m4a" : type),
              { type: blob.type },
            ),
          );
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setMessage(
            "Không đọc được tệp R2. Kiểm tra lại đường dẫn và quyền truy cập.",
          );
      });
    return () => controller.abort();
  }, [track, file]);
  useEffect(() => {
    if (!file && !remote) {
      setPreview("");
      return;
    }
    const src = URL.createObjectURL(file ?? remote!);
    setPreview(src);
    return () => URL.revokeObjectURL(src);
  }, [file, remote]);
  function choose(f?: File) {
    setMessage("");
    if (f && f.size > 15 * 1024 * 1024) {
      setMessage("Tệp vượt quá 15 MB. Hãy chọn tệp khác.");
      setFile(undefined);
      return;
    }
    setFile(f);
    if (f)
      set((old) => ({
        ...old,
        title: old.title || f.name.replace(/\.[^.]+$/, ""),
        audioUrl: "",
      }));
  }
  async function analyze() {
    const source = file ?? remote;
    if (!source) return;
    setBusy(true);
    setMessage("");
    try {
      const data = await request("/ai/tag-track", "POST", {
        fileName: source.name,
        audioBase64: await readAudio(source),
      });
      set((old) => ({
        ...old,
        genre: old.genre || data.genre,
        mood: old.mood || data.mood,
        energy: String(data.energy),
        durationSeconds: String(Math.max(1, Math.round(data.durationSeconds))),
        bpm: data.bpm ? String(data.bpm) : "",
      }));
      setMessage(
        `Đã điền gợi ý. AI dự đoán ${data.genre} (${Math.round(data.genreConfidence * 100)}%), ${data.mood} (${Math.round(data.moodConfidence * 100)}%). Hãy kiểm tra trước khi lưu.`,
      );
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function submit() {
    if (!track && !file && !draft.audioUrl)
      throw Error("Chọn tệp hoặc nhập URL nhạc.");
    if (cover && cover.size > 3 * 1024 * 1024)
      throw Error("Ảnh bìa tối đa 3 MB.");
    const upload = file
      ? { fileName: file.name, audioBase64: await readAudio(file) }
      : {};
    await save(
      track ? "/tracks/" + track.id : "/tracks",
      track ? "PUT" : "POST",
      {
        ...draft,
        artistId: author,
        ...upload,
        r2Cover: cover ? undefined : r2Cover,
        keepCover: storedCover && !draft.artworkUrl && !cover,
        coverBase64: cover ? await readAudio(cover) : undefined,
      },
    );
  }
  const input = (
    key: Exclude<keyof typeof draft, "active">,
    label: string,
    props: React.InputHTMLAttributes<HTMLInputElement> = {},
  ) => (
    <label>
      {label}
      <input
        required
        maxLength={180}
        {...props}
        value={draft[key]}
        onChange={(e) => set({ ...draft, [key]: e.target.value })}
      />
    </label>
  );
  return (
    <Dialog title={track ? "Chỉnh sửa bài hát" : "Thêm bài hát"} close={close}>
      <Form submit={submit} close={close} label="Lưu bài hát" busy={busy}>
        <div className="ad-upload">
          <label>
            {track ? "Thay tệp nhạc (tùy chọn)" : "Tải tệp nhạc"}
            <input
              type="file"
              disabled={busy}
              accept=".mp3,.m4a,.wav,.ogg,.flac"
              onChange={(e) => {
                choose(e.target.files?.[0]);
                if ((e.target.files?.[0]?.size ?? 0) > 15 * 1024 * 1024)
                  e.target.value = "";
              }}
            />
          </label>
          <button
            type="button"
            disabled={(!file && !remote) || busy}
            onClick={analyze}
          >
            {busy ? "Đang phân tích…" : "✦ Gợi ý bằng AI"}
          </button>
          <small>MP3, WAV, FLAC, OGG hoặc M4A · Tối đa 15 MB</small>
          <small>
            {storage === "r2"
              ? "Lưu tệp trên Cloudflare R2"
              : storage === "local"
                ? "Chưa cấu hình R2. Nhạc tải lên sẽ lưu trên máy chủ. Dùng URL cho ảnh bìa."
                : "Cấu hình R2 chưa đầy đủ. Hãy dùng URL hoặc kiểm tra backend/.env."}
          </small>
          {message && <p role="status">{message}</p>}
          {preview && (
            <audio
              key={preview}
              controls
              src={preview}
              onLoadedMetadata={(e) => {
                const seconds = e.currentTarget.duration;
                if (
                  Number.isFinite(seconds) &&
                  (file || !track?.durationSeconds)
                )
                  set((old) => ({
                    ...old,
                    durationSeconds: String(Math.max(1, Math.round(seconds))),
                  }));
              }}
            />
          )}
        </div>
        {!file &&
          input(
            "audioUrl",
            track
              ? "URL nhạc (để trống để giữ tệp hiện tại)"
              : "Hoặc URL nhạc trực tiếp",
            {
              required: !track,
              type: "url",
              maxLength: 2048,
              placeholder: "https://…",
            },
          )}
        <div className="ad-pair">
          {input("title", "Tên bài hát")}
          {isArtist ? (
            <label>
              Tác giả
              <input readOnly value={artists[0]?.name ?? ""} />
            </label>
          ) : (
            <div className="ad-author">
              <label>
                Tác giả · không bắt buộc
                <input
                  type="search"
                  placeholder="Tìm tác giả"
                  value={artistSearch}
                  onChange={(e) => searchArtist(e.target.value)}
                />
              </label>
              <select
                aria-label="Chọn tác giả"
                value={author}
                onChange={(e) => chooseAuthor(e.target.value)}
              >
                <option value="">Để trống</option>
                {artists
                  .filter(
                    (a) =>
                      a.id === author ||
                      a.name
                        .toLocaleLowerCase()
                        .includes(artistSearch.trim().toLocaleLowerCase()),
                  )
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
              </select>
            </div>
          )}
          {input("genre", "Thể loại")}
          {input("mood", "Cảm xúc", { required: false, maxLength: 100 })}
          {input("durationSeconds", "Thời lượng (giây)", {
            type: "number",
            min: 1,
            max: 86400,
          })}
          {input("bpm", "BPM", {
            type: "number",
            min: 0.01,
            max: 999,
            step: 0.01,
            required: false,
          })}
          {input("energy", "Năng lượng (1–5)", {
            type: "number",
            min: 1,
            max: 5,
          })}
          <label>
            {storedCover ? "Thay ảnh bìa R2" : "Ảnh bìa R2"} (tối đa 3 MB)
            <input
              type="file"
              disabled={storage !== "r2"}
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => setCover(e.target.files?.[0])}
            />
          </label>
          {covers.length > 0 && (
            <label>
              Chọn ảnh có sẵn trên R2
              <select
                value={r2Cover}
                disabled={!!cover}
                onChange={(e) => selectCover(e.target.value)}
              >
                <option value="">Giữ lựa chọn hiện tại</option>
                {covers.map((c) => (
                  <option key={c.url} value={c.url}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {input("artworkUrl", "URL ảnh bìa", {
            required: false,
            type: "url",
            maxLength: 2048,
            disabled: !!cover || !!r2Cover,
          })}
          {input("rightsOwner", "Chủ sở hữu quyền")}
          {input("licenseScope", "Phạm vi được phép sử dụng", {
            maxLength: 1000,
          })}
        </div>
        {isArtist ? (
          <p>Bài hát được gửi dưới dạng bản nháp để quản trị viên duyệt.</p>
        ) : (
          <label className="ad-check">
            <input
              type="checkbox"
              checked={draft.active}
              onChange={(e) => set({ ...draft, active: e.target.checked })}
            />
            Công khai bài hát và cho phép phát trên MeloBiz
          </label>
        )}
      </Form>
    </Dialog>
  );
}

export function PlaylistEditor({
  list,
  tracks,
  save,
  close,
}: Actions & { list?: Playlist; tracks: Track[] }) {
  const [name, setName] = useState(list?.name ?? "");
  const [mood, setMood] = useState(list?.mood ?? "");
  const [description, setDescription] = useState(list?.description ?? "");
  const [visible, setVisible] = useState(list?.public ?? false);
  const [ids, setIds] = useState(list?.trackIds ?? []);
  const [search, setSearch] = useState("");
  const sorted = [
    ...ids
      .map((id) => tracks.find((t) => t.id === id))
      .filter((t): t is Track => !!t),
    ...tracks.filter((t) => !ids.includes(t.id) && !t.deletedAt),
  ];
  function move(i: number) {
    const next = ids.slice();
    [next[i], next[i - 1]] = [next[i - 1], next[i]];
    setIds(next);
  }
  return (
    <Dialog title={list ? "Sửa danh sách phát" : "Tạo danh sách phát"} close={close}>
      <Form
        close={close}
        label="Lưu danh sách phát"
        submit={() =>
          save(
            list ? "/playlists/" + list.id : "/playlists",
            list ? "PUT" : "POST",
            { name, mood, description, public: visible, trackIds: ids },
          )
        }
      >
        <div className="ad-pair">
          <label>
            Tên danh sách phát
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label>
            Cảm xúc
            <input value={mood} onChange={(e) => setMood(e.target.value)} />
          </label>
        </div>
        <label>
          Mô tả
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </label>
        <label>
          Chọn bài và sắp xếp ({ids.length})
          <input
            placeholder="Tìm tên bài, nghệ sĩ"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <div className="ad-picker">
          {sorted
            .filter((t) =>
              (t.title + " " + t.artist)
                .toLowerCase()
                .includes(search.toLowerCase()),
            )
            .map((t) => {
              const i = ids.indexOf(t.id);
              return (
                <div key={t.id}>
                  <label className="ad-check">
                    <input
                      type="checkbox"
                      checked={i >= 0}
                      onChange={() =>
                        setIds(
                          i < 0
                            ? [...ids, t.id]
                            : ids.filter((id) => id !== t.id),
                        )
                      }
                    />
                    {i >= 0 && i + 1 + ". "}
                    {t.title} · {t.artist} {!t.active && "(ẩn)"}
                  </label>
                  {i > 0 && (
                    <button
                      type="button"
                      aria-label="Đưa lên"
                      onClick={() => move(i)}
                    >
                      ↑
                    </button>
                  )}
                  {i >= 0 && i < ids.length - 1 && (
                    <button
                      type="button"
                      aria-label="Đưa xuống"
                      onClick={() => move(i + 1)}
                    >
                      ↓
                    </button>
                  )}
                  <small>{duration(t.durationSeconds)}</small>
                </div>
              );
            })}
          {!sorted.length && "Chưa có bài hát."}
        </div>
        <label className="ad-check">
          <input
            type="checkbox"
            checked={visible}
            onChange={(e) => setVisible(e.target.checked)}
          />
          Công khai playlist (chỉ phát bài đã công khai)
        </label>
      </Form>
    </Dialog>
  );
}

export function StaffEditor({
  member,
  save,
  close,
}: Actions & { member?: Member }) {
  const [email, setEmail] = useState(member?.email ?? "");
  const [role, setRole] = useState<Role>(member?.role ?? "viewer");
  return (
    <Dialog
      title={member ? "Đổi quyền nhân viên" : "Thêm nhân viên"}
      close={close}
    >
      <Form
        close={close}
        label={member ? "Cập nhật quyền" : "Cấp quyền"}
        submit={() => save("/staff", "PUT", { email, role })}
      >
        <label>
          Email đăng nhập
          <input
            required
            type="email"
            readOnly={!!member}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="ten@congty.vn"
          />
        </label>
        <label>
          Vai trò
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as Role)}
          >
            {Object.entries(roles).map(([value, name]) => (
              <option value={value} key={value}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <p>
          {role === "admin"
            ? "Toàn quyền quản lý kho nhạc và phân quyền nhân viên."
            : role === "artist"
              ? "Gửi bài hát và xem thống kê nghe nhạc của riêng mình."
              : role === "editor"
                ? "Thêm, sửa, xóa bài hát và danh sách phát. Xem thống kê."
                : "Xem kho nhạc, nghe thử và xem thống kê."}
        </p>
        <small>
          Nhân viên đăng nhập bằng Google hoặc OTP với đúng email này. Hệ thống
          không gửi thư mời.
        </small>
      </Form>
    </Dialog>
  );
}

export function Confirm({
  message,
  submit,
  close,
}: {
  message: string;
  submit: () => Promise<void>;
  close: () => void;
}) {
  return (
    <Dialog title="Xác nhận thao tác" close={close}>
      <Form submit={submit} close={close} label="Xác nhận">
        <p>{message}</p>
      </Form>
    </Dialog>
  );
}
