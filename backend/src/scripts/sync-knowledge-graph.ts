import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  checkDatabaseConnection,
  closeDatabase,
  query,
} from "../config/database.js";
import { createGeminiEmbedding } from "../config/embedding.js";
import { config } from "../config/index.js";
import { isNeo4jConfigured } from "../config/neo4j.js";
import {
  ensureKnowledgeSchema,
  upsertKnowledgeDoc,
  type KnowledgeDocInput,
} from "../data/knowledge-graph.repository.js";
import { loadKnowledgeRepository } from "../utils/knowledge-loader.js";

const KNOWLEDGE_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../knowledge",
);

type RawDoc = Omit<KnowledgeDocInput, "embedding">;

const staticDocs: RawDoc[] = [
  {
    id: "faq:trial",
    title: "Dùng thử miễn phí 14 ngày",
    content:
      "MeloBiz cho phép dùng thử miễn phí 14 ngày toàn bộ tính năng và kho nhạc mà không cần nhập thẻ tín dụng. Hủy bất cứ lúc nào không mất phí ẩn.",
    category: "pricing",
    url: "/bang-gia",
    topicSlug: "bang-gia",
    topicName: "Bảng giá & Gói dịch vụ",
  },
  {
    id: "faq:vat-invoice",
    title: "Hóa đơn VAT và chứng từ doanh nghiệp",
    content:
      "Mỗi điểm kinh doanh đăng ký MeloBiz được quản lý hợp đồng, giấy chứng nhận sử dụng âm nhạc, lịch sử phát và xuất hóa đơn VAT đầy đủ.",
    category: "license",
    url: "/giay-phep",
    topicSlug: "giay-phep",
    topicName: "Giấy phép & Pháp lý",
  },
  {
    id: "faq:public-license",
    title: "Quyền phát nhạc công khai tại điểm kinh doanh",
    content:
      "Giấy chứng nhận của MeloBiz thể hiện phạm vi sử dụng theo hợp đồng dịch vụ tại điểm kinh doanh. Mỗi điểm phát được cấp một mã giấy phép riêng (ví dụ MELO-2026-001) để tra cứu công khai theo mã giấy phép hoặc mã số thuế.",
    category: "license",
    url: "/giay-phep",
    topicSlug: "giay-phep",
    topicName: "Giấy phép & Pháp lý",
  },
  {
    id: "faq:multi-branch",
    title: "Quản lý chuỗi nhiều chi nhánh",
    content:
      "Mỗi gói MeloBiz áp dụng cho một điểm phát. Chuỗi nhiều chi nhánh có thể thêm nhiều địa điểm trong cùng một tài khoản doanh nghiệp, phân quyền chủ/quản lý/nhân viên và nhận báo giá linh hoạt tại trang Liên hệ.",
    category: "pricing",
    url: "/lien-he",
    topicSlug: "chuoi-chi-nhanh",
    topicName: "Chuỗi & Chi nhánh",
  },
  {
    id: "faq:auth-passwordless",
    title: "Đăng nhập không mật khẩu với JWT Cookie",
    content:
      "MeloBiz không lưu mật khẩu. Người dùng đăng nhập bằng Google OAuth hoặc mã OTP 6 chữ số gửi qua email. Phiên đăng nhập được bảo vệ bằng cặp JWT HttpOnly cookie (access token ngắn hạn + refresh token xoay vòng) và có thể thu hồi thiết bị bất cứ lúc nào tại trang Tài khoản.",
    category: "auth",
    url: "/dang-nhap",
    topicSlug: "tai-khoan",
    topicName: "Tài khoản & Bảo mật",
  },
  {
    id: "faq:how-it-works",
    title: "Quy trình 4 bước vận hành MeloBiz",
    content:
      "Bước 1: Tạo không gian và thêm địa điểm kinh doanh. Bước 2: Chọn playlist gợi ý theo loại hình và mood. Bước 3: Lên lịch phát tự động theo khung giờ trong ngày (mở cửa, trưa, tối). Bước 4: Quản lý tập trung điểm phát, lịch sử phát và giấy chứng nhận.",
    category: "faq",
    url: "/cach-hoat-dong",
    topicSlug: "cach-hoat-dong",
    topicName: "Cách hoạt động",
  },
];

async function collectDocsFromPostgres(): Promise<RawDoc[]> {
  const docs: RawDoc[] = [...staticDocs];

  const plans = await query<{
    code: string;
    name: string;
    price: string;
    currency: string;
    billing_interval: string;
    trial_days: number;
    max_active_devices: number;
  }>(
    `
      SELECT code, name, price, currency, billing_interval, trial_days, max_active_devices
      FROM plans
      WHERE is_active = true
    `,
  );

  for (const plan of plans.rows) {
    const unit = plan.billing_interval === "month" ? "tháng" : "năm";
    const priceText = new Intl.NumberFormat("vi-VN").format(Number(plan.price));
    docs.push({
      id: `plan:${plan.code}`,
      title: `Gói dịch vụ ${plan.name}`,
      content: `${plan.name} có giá ${priceText} ${plan.currency} / điểm phát / ${unit} (chưa bao gồm VAT). Bao gồm dùng thử miễn phí ${plan.trial_days} ngày, tối đa ${plan.max_active_devices} thiết bị phát đồng thời, kho nhạc bản quyền không giới hạn, lịch phát tự động, giấy chứng nhận và hóa đơn VAT.`,
      category: "pricing",
      url: "/bang-gia",
      topicSlug: "bang-gia",
      topicName: "Bảng giá & Gói dịch vụ",
    });
  }

  const industries = await query<{
    id: string;
    slug: string;
    name: string;
    headline: string;
    excerpt: string;
    description: string;
    mood: string | null;
    group_slug: string;
  }>(
    `
      SELECT id, slug, name, headline, excerpt, description, mood, group_slug
      FROM industries
      WHERE is_active = true
      ORDER BY sort_order
    `,
  );

  for (const industry of industries.rows) {
    docs.push({
      id: `industry:${industry.slug}`,
      title: `Nhạc bản quyền cho ${industry.name}`,
      content: `${industry.headline}. ${industry.excerpt} ${industry.description} Mood gợi ý: ${industry.mood ?? "Đa dạng"}. Thuộc nhóm ngành: ${industry.group_slug}.`,
      category: "industry",
      url: `/loai-hinh/${industry.slug}`,
      topicSlug: `nhom-${industry.group_slug}`,
      topicName: `Nhóm ngành ${industry.group_slug}`,
      industrySlug: industry.slug,
      industryName: industry.name,
    });
  }

  const faqs = await query<{
    id: string;
    question: string;
    answer: string;
    slug: string;
    name: string;
  }>(
    `
      SELECT f.id, f.question, f.answer, i.slug, i.name
      FROM industry_faqs f
      JOIN industries i ON i.id = f.industry_id
      WHERE i.is_active = true
    `,
  );

  for (const faq of faqs.rows) {
    docs.push({
      id: `industry-faq:${faq.id}`,
      title: `${faq.name}: ${faq.question}`,
      content: `${faq.question} Trả lời: ${faq.answer}`,
      category: "faq",
      url: `/loai-hinh/${faq.slug}`,
      topicSlug: "hoi-dap-loai-hinh",
      topicName: "Hỏi đáp theo loại hình",
      industrySlug: faq.slug,
      industryName: faq.name,
    });
  }

  const playlists = await query<{
    slug: string;
    name: string;
    description: string;
    mood: string | null;
  }>(
    `
      SELECT slug, name, description, mood
      FROM playlists
      WHERE business_id IS NULL
        AND is_public = true
        AND is_active = true
    `,
  );

  for (const playlist of playlists.rows) {
    docs.push({
      id: `playlist:${playlist.slug}`,
      title: `Playlist ${playlist.name}`,
      content: `Danh sách phát ${playlist.name}. Mood: ${playlist.mood ?? "Tuyển chọn"}. ${playlist.description}`,
      category: "playlist",
      url: "/app?view=playlists",
      topicSlug: "playlist",
      topicName: "Playlist & Kho nhạc",
    });
  }

  return docs;
}

async function main() {
  if (!isNeo4jConfigured()) {
    throw new Error(
      "Hãy cấu hình NEO4J_HTTP_URL, NEO4J_USER và NEO4J_PASSWORD trong Docker Compose hoặc backend/.env.local trước khi sync.",
    );
  }

  console.log(
    `Kết nối PostgreSQL + ${config.geminiApiKey ? config.embeddingModel : "tìm kiếm từ khóa"} + Neo4j (${config.neo4jUrl})...`,
  );
  await checkDatabaseConnection();
  await ensureKnowledgeSchema();

  const dbDocs = await collectDocsFromPostgres();
  const repo = await loadKnowledgeRepository(KNOWLEDGE_DIR);
  const articles: Pick<RawDoc, "title" | "content" | "id" | "url">[] =
    JSON.parse(
      await readFile(path.join(KNOWLEDGE_DIR, "sources/articles.json"), "utf8"),
    );
  const docs: RawDoc[] = [
    ...dbDocs,
    ...repo.docs,
    ...articles.map((article) => ({
      ...article,
      category: "license" as const,
      topicSlug: "ban-quyen-am-nhac",
      topicName: "Quyền tác giả và quyền liên quan",
    })),
  ];
  console.log(
    `Đã đọc kho tài liệu ${KNOWLEDGE_DIR}: pháp lý=${articles.length}, txt/md=${repo.stats.txt}, pdf=${repo.stats.pdf}, web=${repo.stats.web} (tổng cộng ${docs.length} chunk kể cả PostgreSQL).`,
  );
  console.log(`Đang nạp ${docs.length} tài liệu vào Neo4j...`);

  let synced = 0;
  let failed = false;
  for (const doc of docs) {
    let embedding: number[] | null = null;
    if (config.geminiApiKey && !failed) {
      try {
        embedding = await createGeminiEmbedding(doc.content, doc.title);
      } catch (error) {
        failed = true;
        console.warn(
          "Không tạo được vector Gemini, tiếp tục lập chỉ mục từ khóa.",
          (error as Error).message,
        );
      }
    }
    await upsertKnowledgeDoc({ ...doc, embedding });
    synced += 1;
    console.log(`  [${synced}/${docs.length}] ${doc.id}`);
  }

  if (failed) process.exitCode = 1;
  console.log(`Hoàn tất đồng bộ ${synced} KnowledgeDoc vào Neo4j.`);
}

main()
  .catch((error: unknown) => {
    console.error("Sync Knowledge Graph thất bại:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDatabase().catch(() => {});
  });
