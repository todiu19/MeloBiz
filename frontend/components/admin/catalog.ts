import { authFetch } from "@/services/auth";

export type Role = "admin" | "editor" | "viewer" | "artist";
export const roles = {
  admin: "Quản trị viên",
  editor: "Biên tập viên",
  viewer: "Chỉ xem",
  artist: "Nghệ sĩ",
};
export type Track = {
  id: string;
  title: string;
  artist: string;
  artistId?: string | null;
  genre: string;
  durationSeconds: number;
  mood: string;
  bpm: number | null;
  energy: number;
  rightsOwner: string;
  licenseScope: string;
  artworkUrl: string;
  active: boolean;
  audioUrl: string | null;
  deletedAt: string | null;
  plays: number;
  listenedSeconds: number;
};
export type Playlist = {
  id: string;
  name: string;
  description: string;
  mood: string;
  public: boolean;
  trackIds: string[];
};
export type Member = {
  email: string;
  role: Role;
  locked: boolean;
  name: string | null;
};
export type Catalog = {
  artists: { id: string; name: string }[];
  covers: { name: string; url: string }[];
  mediaStorage: "r2" | "incomplete" | "local";
  email: string;
  role: Role;
  tracks: Track[];
  playlists: Playlist[];
  staff: Member[];
  history: { day: string; plays: number }[];
};
export type Save = (
  path: string,
  method: string,
  body?: unknown,
) => Promise<void>;

export function duration(value: number) {
  if (!value) return "—";
  return Math.floor(value / 60) + ":" + String(value % 60).padStart(2, "0");
}

export async function request(path: string, method = "GET", body?: unknown) {
  const res = await authFetch(path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (res.status === 401)
    throw new Error("Hãy đăng nhập để quản trị kho nhạc.");
  const payload = await res.json();
  if (!res.ok || !payload.success)
    throw new Error(payload.message ?? "Thao tác thất bại.");
  return payload.data;
}

export function readAudio(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(new Error("Không đọc được tệp."));
    reader.readAsDataURL(file);
  });
}
