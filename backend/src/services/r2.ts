import "../config/index.js";
import { AwsClient } from "aws4fetch";
import type { Request, Response } from "express";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

const account = process.env.R2_ACCOUNT_ID?.trim();
const bucket = process.env.R2_BUCKET?.trim();
const accessKeyId = process.env.R2_ACCESS_KEY_ID?.trim();
const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim();
export const useR2 = Boolean(
  account || bucket || accessKeyId || secretAccessKey,
);
const client =
  account &&
  /^[a-f0-9]{32}$/i.test(account) &&
  bucket &&
  /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket) &&
  accessKeyId &&
  secretAccessKey
    ? new AwsClient({
        accessKeyId,
        secretAccessKey,
        service: "s3",
        region: "auto",
        retries: 1,
      })
    : null;
export const mediaStorage = client ? "r2" : useR2 ? "incomplete" : "local";
export const coverName = /^[a-f0-9-]{36}\.(jpg|png|webp)$/;

export async function listPage(token: string) {
  const params = new URLSearchParams({
    "list-type": "2",
    "encoding-type": "url",
  });
  if (token) params.set("continuation-token", token);
  const result = await request("", { method: "GET" }, "?" + params);
  if (!result.ok) throw new Error("R2 list " + result.status);
  return result.text();
}

async function request(key: string, init: RequestInit, search = "") {
  if (!client) throw new Error("Thiếu cấu hình Cloudflare R2.");
  return client.fetch(
    `https://${account}.r2.cloudflarestorage.com/${bucket}${key ? "/" + key.split("/").map(encodeURIComponent).join("/") : ""}${search}`,
    {
      ...init,
      redirect: "error",
      signal: AbortSignal.timeout(120000),
    },
  );
}

export async function upload(key: string, data: Buffer, mime: string) {
  const res = await request(key, {
    method: "PUT",
    body: new Uint8Array(data),
    headers: { "Content-Type": mime },
  });
  if (!res.ok) throw new Error("R2 upload " + res.status);
}

// A retry may find an object uploaded just before a previous process stopped.
export async function copyAndVerify(key: string, data: Buffer, mime: string) {
  const put = await request(key, {
    method: "PUT",
    body: new Uint8Array(data),
    headers: { "Content-Type": mime, "If-None-Match": "*" },
  });
  await put.body?.cancel();
  if (!put.ok && put.status !== 412) throw new Error("R2 PUT " + put.status);

  const get = await request(key, { method: "GET" });
  if (
    get.status !== 200 ||
    get.headers.get("content-length") !== String(data.length)
  ) {
    await get.body?.cancel();
    throw new Error("R2 GET " + get.status + " hoặc sai kích thước");
  }
  if (!data.equals(Buffer.from(await get.arrayBuffer()))) {
    throw new Error("Nội dung trên R2 khác bản local");
  }
}

export async function discardObject(key: string) {
  try {
    const res = await request(key, { method: "DELETE" });
    if (!res.ok) throw new Error();
  } catch {
    console.warn("Không thể dọn tệp R2", key);
  }
}

export async function streamObject(req: Request, res: Response, key: string) {
  const range = req.headers.range;
  const upstream = await request(key, {
    method: req.method === "HEAD" ? "HEAD" : "GET",
    headers: range ? { Range: range } : {},
  });
  res.set("Cache-Control", "private, no-store");
  if (!upstream.ok) {
    await upstream.body?.cancel();
    return res.sendStatus(
      [404, 416].includes(upstream.status) ? upstream.status : 502,
    );
  }
  for (const header of [
    "content-length",
    "accept-ranges",
    "content-range",
    "content-type",
    "etag",
  ]) {
    const value = upstream.headers.get(header);
    if (value) res.set(header, value);
  }
  const mime: Record<string, string> = {
    mp3: "audio/mpeg",
    wav: "audio/wav",
    ogg: "audio/ogg",
    flac: "audio/flac",
    m4a: "audio/mp4",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    webp: "image/webp",
  };
  const type = mime[key.split(".").pop()!.toLowerCase()];
  if (type) res.set("Content-Type", type);
  res.set("X-Content-Type-Options", "nosniff");
  res.status(upstream.status);
  if (!upstream.body) return res.end();
  await pipeline(
    Readable.fromWeb(
      upstream.body as import("node:stream/web").ReadableStream<Uint8Array>,
    ),
    res,
  );
}
