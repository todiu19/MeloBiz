import { config } from "./index.js";

interface Neo4jQueryApiResponse {
  data?: {
    fields: string[];
    values: unknown[][];
  };
  errors?: Array<{ code?: string; message?: string }>;
}

export function isNeo4jConfigured(): boolean {
  return Boolean(config.neo4jUrl && config.neo4jUser && config.neo4jPassword);
}

function authHeader(): string {
  const token = Buffer.from(
    `${config.neo4jUser}:${config.neo4jPassword}`,
    "utf8",
  ).toString("base64");
  return `Basic ${token}`;
}

export async function runCypher<Row extends Record<string, unknown>>(
  statement: string,
  parameters: Record<string, unknown> = {},
): Promise<Row[]> {
  if (!isNeo4jConfigured()) {
    throw new Error(
      "Neo4j chưa được cấu hình. Hãy thiết lập NEO4J_HTTP_URL, NEO4J_USER, NEO4J_PASSWORD trong Docker Compose hoặc backend/.env.local.",
    );
  }

  const endpoint = `${config.neo4jUrl}/db/${encodeURIComponent(config.neo4jDatabase)}/query/v2`;
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      Authorization: authHeader(),
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({ statement, parameters }),
    signal: AbortSignal.timeout(15_000),
  });

  const payload = (await response.json()) as Neo4jQueryApiResponse;
  if (!response.ok || (payload.errors && payload.errors.length > 0)) {
    const firstError = payload.errors?.[0];
    throw new Error(
      firstError?.message ??
        `Neo4j HTTP ${response.status}: Không thể thực thi truy vấn Cypher.`,
    );
  }

  const fields = payload.data?.fields ?? [];
  const rows = payload.data?.values ?? [];

  return rows.map((values) => {
    const row: Record<string, unknown> = {};
    fields.forEach((field, index) => {
      row[field] = values[index];
    });
    return row as Row;
  });
}

export async function checkNeo4jConnection(): Promise<boolean> {
  if (!isNeo4jConfigured()) return false;
  try {
    await runCypher("RETURN 1 AS ok");
    return true;
  } catch {
    return false;
  }
}
