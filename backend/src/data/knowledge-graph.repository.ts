import { config } from "../config/index.js";
import { runCypher } from "../config/neo4j.js";

export const KNOWLEDGE_VECTOR_INDEX = "melobiz_gemini_2_vec";

export interface KnowledgeDocInput {
  id: string;
  title: string;
  content: string;
  category: "pricing" | "industry" | "faq" | "license" | "playlist" | "auth";
  url?: string;
  topicSlug: string;
  topicName: string;
  industrySlug?: string;
  industryName?: string;
  embedding: number[] | null;
}

export interface KnowledgeSearchHit {
  id: string;
  title: string;
  content: string;
  category: string;
  url: string | null;
  score: number;
  topics: string[];
  relatedTitles: string[];
}

export async function ensureKnowledgeSchema(): Promise<void> {
  await runCypher(
    `
      CREATE CONSTRAINT knowledge_doc_id IF NOT EXISTS
      FOR (d:KnowledgeDoc) REQUIRE d.id IS UNIQUE
    `,
  );
  await runCypher(
    `
      CREATE CONSTRAINT topic_slug IF NOT EXISTS
      FOR (t:Topic) REQUIRE t.slug IS UNIQUE
    `,
  );
  await runCypher(
    `
      CREATE CONSTRAINT industry_node_slug IF NOT EXISTS
      FOR (i:IndustryNode) REQUIRE i.slug IS UNIQUE
    `,
  );
  await runCypher(`
    CREATE FULLTEXT INDEX melobiz_knowledge_text IF NOT EXISTS
    FOR (d:KnowledgeDoc) ON EACH [d.searchText]
    OPTIONS {indexConfig: {\`fulltext.analyzer\`: 'whitespace'}}
  `);
  await runCypher(
    `
      CREATE VECTOR INDEX ${KNOWLEDGE_VECTOR_INDEX} IF NOT EXISTS
      FOR (d:KnowledgeDoc) ON (d.geminiVector)
      OPTIONS {
        indexConfig: {
          \`vector.dimensions\`: ${config.embeddingDimensions},
          \`vector.similarity_function\`: 'cosine'
        }
      }
    `,
  );
}

export async function upsertKnowledgeDoc(
  doc: KnowledgeDocInput,
): Promise<void> {
  if (doc.embedding && doc.embedding.length !== config.embeddingDimensions) {
    throw new Error(
      `Vector embedding của "${doc.id}" phải có đúng ${config.embeddingDimensions} chiều.`,
    );
  }

  await runCypher(
    `
      MERGE (d:KnowledgeDoc {id: $id})
      SET
        d.geminiVector = CASE
          WHEN $embedding IS NOT NULL THEN $embedding
          WHEN d.title = $title AND d.content = $content THEN d.geminiVector
          ELSE null END,
        d.title = $title,
        d.content = $content,
        d.category = $category,
        d.url = $url,
        d.searchText = $searchText,
        d.updatedAt = datetime()
      MERGE (t:Topic {slug: $topicSlug})
      SET t.name = $topicName
      MERGE (d)-[:ABOUT_TOPIC]->(t)
      WITH d
      FOREACH (_ IN CASE WHEN $industrySlug IS NOT NULL THEN [1] ELSE [] END |
        MERGE (ind:IndustryNode {slug: $industrySlug})
        SET ind.name = $industryName
        MERGE (d)-[:FOR_INDUSTRY]->(ind)
      )
    `,
    {
      id: doc.id,
      title: doc.title,
      content: doc.content,
      category: doc.category,
      url: doc.url ?? null,
      embedding: doc.embedding,
      searchText: words(doc.title + " " + doc.content).join(" "),
      topicSlug: doc.topicSlug,
      topicName: doc.topicName,
      industrySlug: doc.industrySlug ?? null,
      industryName: doc.industryName ?? null,
    },
  );
}

function words(input: string) {
  return (
    input
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/đ/g, "d")
      .match(/[a-z0-9]+/g) ?? []
  );
}

const stopWords = new Set(
  "a ban bao bi cho co cua da de den duoc gi hay hoi khong khi la lam minh muon nao nhieu nhu o phai the thi toi trong va ve voi xin".split(
    " ",
  ),
);

export async function searchKnowledgeGraph(
  queryEmbedding: number[] | string,
  topK = 5,
): Promise<KnowledgeSearchHit[]> {
  const keyword = typeof queryEmbedding === "string";
  const tokens = keyword
    ? [...new Set(words(queryEmbedding))]
        .filter((w) => !stopWords.has(w))
        .slice(0, 25)
    : [];
  if (tokens.length > 1 && tokens.includes("melobiz"))
    tokens.splice(tokens.indexOf("melobiz"), 1);
  if (keyword && !tokens.length) return [];
  if (!keyword && queryEmbedding.length !== config.embeddingDimensions) {
    throw new Error(
      `Query embedding phải có đúng ${config.embeddingDimensions} chiều.`,
    );
  }

  const rows = await runCypher<{
    id: string;
    title: string;
    content: string;
    category: string;
    url: string | null;
    score: number;
    topics: string[];
    relatedTitles: string[];
  }>(
    `
      ${
        keyword
          ? "CALL db.index.fulltext.queryNodes('melobiz_knowledge_text', $keywords, {limit: $topK})"
          : "CALL db.index.vector.queryNodes($indexName, $topK, $queryEmbedding)"
      }
      YIELD node AS d, score
      ${keyword ? "WITH d, score WHERE size([word IN $tokens WHERE word IN split(d.searchText, ' ')]) >= $minMatches" : ""}
      OPTIONAL MATCH (d)-[:ABOUT_TOPIC]->(t:Topic)
      OPTIONAL MATCH (d)-[:ABOUT_TOPIC|FOR_INDUSTRY]->()<-[:ABOUT_TOPIC|FOR_INDUSTRY]-(rel:KnowledgeDoc)
      WHERE rel.id <> d.id
      WITH d, score,
           collect(DISTINCT t.name) AS topics,
           collect(DISTINCT rel.title)[0..3] AS relatedTitles
      RETURN
        d.id AS id,
        d.title AS title,
        d.content AS content,
        d.category AS category,
        d.url AS url,
        score,
        topics,
        relatedTitles
      ORDER BY score DESC
    `,
    {
      indexName: KNOWLEDGE_VECTOR_INDEX,
      topK,
      tokens,
      minMatches: Math.ceil(tokens.length * 0.6),
      keywords: tokens.map((w) => `"${w}"`).join(" OR "),
      queryEmbedding: keyword ? null : queryEmbedding,
    },
  );

  return rows.map((row) => ({
    id: String(row.id),
    title: String(row.title),
    content: String(row.content),
    category: String(row.category),
    url: row.url ? String(row.url) : null,
    score: Number(row.score),
    topics: Array.isArray(row.topics) ? row.topics.map(String) : [],
    relatedTitles: Array.isArray(row.relatedTitles)
      ? row.relatedTitles.map(String)
      : [],
  }));
}

export async function countKnowledgeDocs(): Promise<number> {
  const rows = await runCypher<{ total: number }>(
    "MATCH (d:KnowledgeDoc) RETURN count(d) AS total",
  );
  return Number(rows[0]?.total ?? 0);
}

export async function countGeminiDocs(): Promise<number> {
  const rows = await runCypher<{ total: number }>(
    "MATCH (d:KnowledgeDoc) WHERE d.geminiVector IS NOT NULL RETURN count(d) AS total",
  );
  return Number(rows[0]?.total ?? 0);
}
