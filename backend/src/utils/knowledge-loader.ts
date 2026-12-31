import { execFile } from "node:child_process";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import type { KnowledgeDocInput } from "../data/knowledge-graph.repository.js";

const execFileAsync = promisify(execFile);

export type RawKnowledgeDoc = Omit<KnowledgeDocInput, "embedding">;

const DEFAULT_KNOWLEDGE_DIR = path.resolve(process.cwd(), "knowledge");
const CHUNK_MAX_CHARS = 850;
const CHUNK_OVERLAP_CHARS = 120;

function toSlug(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

function cleanWhitespace(text: string): string {
  return text
    .replace(/\r\n/g, "\n")
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function splitLongText(text: string, maxChars = CHUNK_MAX_CHARS): string[] {
  const cleaned = cleanWhitespace(text);
  if (!cleaned) return [];
  if (cleaned.length <= maxChars) return [cleaned];

  const paragraphs = cleaned.split(/\n{2,}/);
  const chunks: string[] = [];
  let buffer = "";

  for (const para of paragraphs) {
    if ((buffer + "\n\n" + para).trim().length <= maxChars) {
      buffer = buffer ? `${buffer}\n\n${para}` : para;
      continue;
    }

    if (buffer) {
      chunks.push(buffer.trim());
      const tail = buffer.slice(-CHUNK_OVERLAP_CHARS).trim();
      buffer = tail ? `${tail}\n\n${para}` : para;
    } else {
      buffer = para;
    }

    while (buffer.length > maxChars) {
      chunks.push(buffer.slice(0, maxChars).trim());
      buffer = buffer.slice(maxChars - CHUNK_OVERLAP_CHARS).trim();
    }
  }

  if (buffer.trim()) {
    chunks.push(buffer.trim());
  }

  return chunks;
}

function chunkMarkdownOrText(
  rawText: string,
  baseTitle: string,
): Array<{ title: string; content: string }> {
  const cleaned = cleanWhitespace(rawText);
  if (!cleaned) return [];

  const sections = cleaned.split(/\n(?=##\s+)/);
  const results: Array<{ title: string; content: string }> = [];

  for (const section of sections) {
    const trimmed = section.trim();
    if (!trimmed) continue;

    const headingMatch = trimmed.match(/^#{1,3}\s+(.+)\n?([\s\S]*)$/);
    const sectionTitle = headingMatch?.[1]
      ? `${baseTitle} — ${headingMatch[1].trim()}`
      : baseTitle;
    const body = headingMatch ? (headingMatch[2] ?? "").trim() : trimmed;
    if (!body) continue;
    const parts = splitLongText(body);

    parts.forEach((part, index) => {
      results.push({
        title: parts.length > 1 ? `${sectionTitle} (${index + 1})` : sectionTitle,
        content: part,
      });
    });
  }

  return results;
}

function stripHtmlToText(html: string): { title: string | null; text: string } {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const rawTitle = titleMatch?.[1]
    ? cleanWhitespace(titleMatch[1].replace(/<[^>]+>/g, " "))
    : null;

  const cleaned = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<svg[\s\S]*?<\/svg>/gi, " ")
    .replace(/<(header|footer|nav)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<\/(p|div|li|h[1-6]|br|tr|section|article)>/gi, "\n\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");

  return { title: rawTitle, text: cleanWhitespace(cleaned) };
}

async function extractPdfText(filePath: string): Promise<string> {
  const script = [
    "import sys",
    "from pypdf import PdfReader",
    "reader = PdfReader(sys.argv[1])",
    "pages = [(p.extract_text() or '').strip() for p in reader.pages]",
    "print('\\n\\n'.join([p for p in pages if p]))",
  ].join("; ");

  const { stdout } = await execFileAsync("python3", ["-c", script, filePath], {
    maxBuffer: 20 * 1024 * 1024,
    timeout: 60_000,
  });
  return cleanWhitespace(stdout);
}

async function safeListDir(dirPath: string): Promise<string[]> {
  try {
    return await readdir(dirPath);
  } catch {
    return [];
  }
}

async function loadTextFolder(txtDir: string): Promise<RawKnowledgeDoc[]> {
  const files = await safeListDir(txtDir);
  const docs: RawKnowledgeDoc[] = [];

  for (const fileName of files.sort()) {
    if (fileName === "chinh-sach-mau.md") continue;
    if (!/\.(txt|md)$/i.test(fileName)) continue;
    const fullPath = path.join(txtDir, fileName);
    const content = await readFile(fullPath, "utf8");
    const baseName = fileName.replace(/\.(txt|md)$/i, "");
    const chunks = chunkMarkdownOrText(content, baseName);

    chunks.forEach((chunk, index) => {
      docs.push({
        id: `doc:txt:${toSlug(baseName)}:${index + 1}`,
        title: chunk.title,
        content: chunk.content,
        category: "license",
        url: "/giay-phep",
        topicSlug: "tai-lieu-chinh-sach",
        topicName: "Tài liệu & Chính sách",
      });
    });
  }

  return docs;
}

async function loadPdfFolder(pdfDir: string): Promise<RawKnowledgeDoc[]> {
  const files = await safeListDir(pdfDir);
  const docs: RawKnowledgeDoc[] = [];

  for (const fileName of files.sort()) {
    if (!/\.pdf$/i.test(fileName)) continue;
    const fullPath = path.join(pdfDir, fileName);
    const baseName = fileName.replace(/\.pdf$/i, "");

    try {
      const extracted = await extractPdfText(fullPath);
      if (!extracted) {
        console.warn(`Bỏ qua PDF không có text (có thể là PDF scan): ${fileName}`);
        continue;
      }
      const chunks = splitLongText(extracted);
      chunks.forEach((part, index) => {
        docs.push({
          id: `doc:pdf:${toSlug(baseName)}:${index + 1}`,
          title: chunks.length > 1 ? `${baseName} (${index + 1})` : baseName,
          content: part,
          category: "license",
          url: "/giay-phep",
          topicSlug: "tai-lieu-pdf",
          topicName: "Tài liệu PDF chính sách",
        });
      });
    } catch (error) {
      console.warn(
        `Không thể đọc file PDF "${fileName}": ${(error as Error).message}`,
      );
    }
  }

  return docs;
}

async function loadWebFolder(webDir: string): Promise<RawKnowledgeDoc[]> {
  const files = await safeListDir(webDir);
  const docs: RawKnowledgeDoc[] = [];

  for (const fileName of files.sort()) {
    if (!/\.(html|htm)$/i.test(fileName)) continue;
    const fullPath = path.join(webDir, fileName);
    const baseName = fileName.replace(/\.(html|htm)$/i, "");
    const html = await readFile(fullPath, "utf8");
    const parsed = stripHtmlToText(html);
    const chunks = splitLongText(parsed.text);

    chunks.forEach((part, index) => {
      const title = parsed.title || baseName;
      docs.push({
        id: `doc:webfile:${toSlug(baseName)}:${index + 1}`,
        title: chunks.length > 1 ? `${title} (${index + 1})` : title,
        content: part,
        category: "faq",
        topicSlug: "tai-lieu-web",
        topicName: "Tài liệu Web",
      });
    });
  }

  const urlsFile = path.join(webDir, "urls.txt");
  let rawUrls = "";
  try {
    rawUrls = await readFile(urlsFile, "utf8");
  } catch {
    return docs;
  }

  const urls = rawUrls
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"))
    .filter((line) => /^https?:\/\//i.test(line));

  for (const url of urls) {
    try {
      const response = await fetch(url, {
        headers: {
          "User-Agent": "MeloBizKnowledgeBot/1.0",
          Accept: "text/html, text/plain;q=0.9",
        },
        signal: AbortSignal.timeout(15_000),
      });
      if (!response.ok) {
        console.warn(`Không tải được URL (${response.status}): ${url}`);
        continue;
      }
      const contentType = response.headers.get("content-type") ?? "";
      if (
        !contentType.includes("text/html") &&
        !contentType.includes("text/plain")
      ) {
        console.warn(`Bỏ qua URL không phải HTML/Text (${contentType}): ${url}`);
        continue;
      }
      const rawBody = await response.text();
      const parsed = contentType.includes("text/html")
        ? stripHtmlToText(rawBody)
        : { title: url, text: cleanWhitespace(rawBody) };
      const title = parsed.title || url;
      const chunks = splitLongText(parsed.text);
      const urlSlug = toSlug(url);

      chunks.forEach((part, index) => {
        docs.push({
          id: `doc:url:${urlSlug}:${index + 1}`,
          title: chunks.length > 1 ? `${title} (${index + 1})` : title,
          content: part,
          category: "faq",
          url,
          topicSlug: "tai-lieu-web",
          topicName: "Tài liệu Web",
        });
      });
    } catch (error) {
      console.warn(`Lỗi tải URL "${url}": ${(error as Error).message}`);
    }
  }

  return docs;
}

export async function loadKnowledgeRepository(
  baseDir = DEFAULT_KNOWLEDGE_DIR,
): Promise<{
  docs: RawKnowledgeDoc[];
  stats: { txt: number; pdf: number; web: number };
}> {
  const [txtDocs, pdfDocs, webDocs] = await Promise.all([
    loadTextFolder(path.join(baseDir, "txt")),
    loadPdfFolder(path.join(baseDir, "pdf")),
    loadWebFolder(path.join(baseDir, "web")),
  ]);

  return {
    docs: [...txtDocs, ...pdfDocs, ...webDocs],
    stats: {
      txt: txtDocs.length,
      pdf: pdfDocs.length,
      web: webDocs.length,
    },
  };
}
