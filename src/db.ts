import pg from "pg";
export function connect() {
  const url = new URL(process.env.DATABASE_URL!);
  if (url.searchParams.get("channel_binding") !== "require")
    throw Error("Require channel binding");
  url.search = "";
  const db = new pg.Pool({
    connectionString: url.href,
    ssl: { rejectUnauthorized: true },
    enableChannelBinding: true,
    max: 5,
    connectionTimeoutMillis: 15000,
  });
  db.on("error", () => console.error("Database connection interrupted"));
  return db;
}
