import { useRef, useEffect } from "react";
import { apiUrl } from "@/services/auth";

export function useListening(id: string) {
  const state = useRef({ last: 0, seconds: 0, reported: 0, counted: false });
  function flush(final = false) {
    const s = state.current;
    const seconds = Math.floor(s.seconds) - s.reported;
    if (!seconds || (!final && seconds < 15 && s.counted)) return;
    if (!s.counted && !final) return;
    const continuation = s.counted;
    s.reported += seconds;
    s.counted = true;
    void fetch(apiUrl + "/catalog/tracks/" + encodeURIComponent(id) + "/play", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ seconds, continuation }),
      keepalive: true,
    }).catch(() => {});
  }
  function finish() {
    if (state.current.counted) flush(true);
  }
  function reset() {
    finish();
    state.current = { last: 0, seconds: 0, reported: 0, counted: false };
  }
  useEffect(() => {
    window.addEventListener("pagehide", finish);
    return () => {
      window.removeEventListener("pagehide", finish);
      reset();
    };
  }, [id]);
  function tick(el: HTMLAudioElement) {
    const s = state.current;
    const delta = el.currentTime - s.last;
    s.last = el.currentTime;
    if (el.seeking || delta <= 0 || delta > 2) return;
    s.seconds += delta;
    if (s.counted) flush();
    else if (s.seconds >= Math.min(5, el.duration / 2)) flush(true);
  }
  return {
    tick,
    reset,
    finish,
    seek: (el: HTMLAudioElement) => {
      state.current.last = el.currentTime;
    },
  };
}
