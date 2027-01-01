"use client";
import { useState, useRef, useEffect } from "react";
import type { MusicTrack, MusicPlaylist } from "@/data/music";
import { authFetch } from "@/services/auth";

type List = Pick<MusicPlaylist, "id" | "title" | "trackIds">;
export type EditList = { list?: List; song?: MusicTrack };
export async function listsApi(path = "", method = "GET", body?: unknown) {
  const r = await authFetch("/account/playlists" + path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = await r.json();
  if (!r.ok) throw Error(json.message || "Không thể cập nhật danh sách.");
  return json.data;
}
export function personalCard(list: List, tracks: MusicTrack[]): MusicPlaylist {
  const first = tracks.find((t) => t.id === list.trackIds[0]);
  return {
    ...list,
    subtitle: list.trackIds.length + " bài hát",
    description: "Chỉ mình tôi · " + list.trackIds.length + " bài hát",
    cover: first?.cover ?? "linear-gradient(135deg,#986342,#3d2829)",
  };
}
export function ListEditor({
  edit,
  lists,
  tracks,
  close,
  onSaved,
}: {
  edit: EditList;
  lists: List[];
  tracks: MusicTrack[];
  close: () => void;
  onSaved: (list: List, removed: boolean) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [dest, setDest] = useState(edit.list?.id ?? "");
  const [name, setName] = useState(edit.list?.title ?? "");
  const [ids, setIds] = useState(
    edit.list?.trackIds ?? (edit.song ? [edit.song.id] : []),
  );
  const [search, filter] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  async function save(remove = false) {
    if (busy) return;
    if (
      remove &&
      !window.confirm("Xóa danh sách này? Các bài hát vẫn ở trong kho nhạc.")
    )
      return;
    setBusy(true);
    try {
      const result = await listsApi(
        dest ? "/" + dest : "",
        remove ? "DELETE" : dest ? "PUT" : "POST",
        { title: name, trackIds: ids },
      );
      onSaved(remove ? edit.list! : result, remove);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  const ordered = ids
    .map((id) => tracks.find((t) => t.id === id))
    .filter((t): t is MusicTrack => !!t)
    .concat(tracks.filter((t) => !ids.includes(t.id)));
  return (
    <dialog
      className="ml-modal"
      ref={ref}
      onCancel={close}
      aria-label="Danh sách cá nhân"
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div className="ml-head">
          <div>
            <small>CHỈ MÌNH TÔI</small>
            <h2>
              {edit.song
                ? "Thêm vào danh sách"
                : edit.list
                  ? "Chỉnh sửa danh sách"
                  : "Tạo danh sách phát"}
            </h2>
          </div>
          <button type="button" onClick={close} aria-label="Đóng">
            ×
          </button>
        </div>
        {edit.song && (
          <label>
            Chọn danh sách
            <select
              value={dest}
              onChange={(e) => {
                const target = lists.find((l) => l.id === e.target.value);
                setDest(e.target.value);
                setName(target?.title ?? "");
                setIds([
                  ...new Set([...(target?.trackIds ?? []), edit.song!.id]),
                ]);
              }}
            >
              <option value="">＋ Tạo danh sách mới</option>
              {lists.map((l) => (
                <option value={l.id} key={l.id}>
                  {l.title}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          Tên danh sách
          <input
            required
            maxLength={120}
            placeholder="Ví dụ: Cà phê sáng"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label>
          Chọn bài hát · {ids.length} đã chọn
          <input
            type="search"
            placeholder="Tìm bài hát hoặc nghệ sĩ"
            value={search}
            onChange={(e) => filter(e.target.value)}
          />
        </label>
        <div className="ml-choices">
          {!tracks.length && <p>Chưa có bài hát công khai.</p>}
          {ordered
            .filter((t) =>
              (t.title + " " + t.artist)
                .toLowerCase()
                .includes(search.trim().toLowerCase()),
            )
            .map((t) => (
              <div key={t.id}>
                <label>
                  <input
                    type="checkbox"
                    checked={ids.includes(t.id)}
                    onChange={(e) =>
                      setIds(
                        e.target.checked
                          ? [...ids, t.id]
                          : ids.filter((id) => id !== t.id),
                      )
                    }
                  />
                  <span>
                    {t.title}
                    <small>{t.artist}</small>
                  </span>
                </label>
                {ids.indexOf(t.id) > 0 && (
                  <button
                    type="button"
                    aria-label={"Chuyển lên " + t.title}
                    onClick={() => {
                      const copy = [...ids],
                        i = copy.indexOf(t.id);
                      [copy[i], copy[i - 1]] = [copy[i - 1], copy[i]];
                      setIds(copy);
                    }}
                  >
                    ↑
                  </button>
                )}
              </div>
            ))}
        </div>
        {error && <p role="alert">{error}</p>}
        <div className="ml-actions">
          {edit.list && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void save(true)}
            >
              Xóa danh sách
            </button>
          )}
          <button className="ml-primary" disabled={!name.trim() || busy}>
            {busy ? "Đang lưu…" : "Lưu danh sách"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
