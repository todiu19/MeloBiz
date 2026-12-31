import { config } from "../config/index.js";

export interface TrackTagPrediction {
  source: "pytorch-model" | "heuristic-untrained";
  data: {
    genre: string;
    genreConfidence: number;
    mood: string;
    moodConfidence: number;
    energy: number;
    energyScore: number;
    bpm: number;
    durationSeconds: number;
  };
}

export async function checkAudioTaggerHealth(): Promise<{
  connected: boolean;
  modelLoaded: boolean;
}> {
  try {
    const response = await fetch(`${config.aiTaggerUrl}/health`, {
      signal: AbortSignal.timeout(2_500),
    });
    if (!response.ok) return { connected: false, modelLoaded: false };
    const body = (await response.json()) as { modelLoaded?: boolean };
    return {
      connected: true,
      modelLoaded: Boolean(body.modelLoaded),
    };
  } catch {
    return { connected: false, modelLoaded: false };
  }
}

export async function predictTrackTags(input: {
  fileName: string;
  audioBuffer: Buffer;
  mimeType: string;
}): Promise<TrackTagPrediction> {
  const form = new FormData();
  const blob = new Blob([new Uint8Array(input.audioBuffer)], {
    type: input.mimeType,
  });
  form.append("file", blob, input.fileName);

  const response = await fetch(`${config.aiTaggerUrl}/predict`, {
    method: "POST",
    body: form,
    signal: AbortSignal.timeout(60_000),
  });

  const payload = (await response.json()) as TrackTagPrediction & {
    success?: boolean;
    detail?: string;
  };

  if (!response.ok || !payload.success || !payload.data) {
    throw new Error(
      payload.detail ??
        `PyTorch AI Tagger lỗi (${response.status}). Hãy kiểm tra service ai-tagger đang chạy tại ${config.aiTaggerUrl}.`,
    );
  }

  return {
    source: payload.source,
    data: payload.data,
  };
}
