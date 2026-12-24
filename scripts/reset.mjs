import { parseArgs } from "node:util";

async function run() {
  const { values } = parseArgs({
    options: { local: { type: "boolean" }, confirm: { type: "string" } },
  });
  const live = "https://rescue.dabelwal.online";
  const origin = values.local ? "http://127.0.0.1:3000" : live;
  const { DESK_SECRET: password, RESET_TOKEN: token } = process.env;
  if (!password || !token || password === token)
    throw Error(
      "Configure separate DESK_SECRET and RESET_TOKEN values in the private .env.",
    );
  const scope =
    values.confirm === undefined
      ? null
      : values.confirm === "RESET DEMO"
        ? "demo"
        : values.confirm === "RESET ALL"
          ? "all"
          : undefined;
  if (scope === undefined)
    throw Error('Use --confirm "RESET DEMO" or --confirm "RESET ALL".');
  console.log("Target", origin);
  const request = async (path, headers, body) =>
    fetch(origin + path, {
      method: body ? "POST" : "GET",
      redirect: "error",
      signal: AbortSignal.timeout(300000),
      headers: {
        origin,
        ...headers,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  const login = await request("/desk/login", {}, { password });
  const cookie = login.headers.get("set-cookie")?.split(";")[0];
  if (!login.ok || !cookie)
    throw Error("Operator sign-in failed (HTTP " + login.status + ").");
  try {
    const headers = { cookie, "x-reset-token": token };
    const check = await request("/desk/reset", headers);
    if (!check.ok)
      throw Error(
        "Preview denied (HTTP " +
          check.status +
          "). Check operator access, migration and reset token.",
      );
    const preview = await check.json();
    console.log("Generation", preview.generation);
    console.log(
      "Demo rows",
      preview.demo,
      "| Other Rescue rows",
      preview.total - preview.demo,
      "| Pending demo / total",
      preview.demo_pending,
      "/",
      preview.pending,
    );
    if (preview.preparing) throw Error("Another reset is in progress.");
    if (!scope) {
      console.log("Preview only. No data changed.");
      return;
    }
    if (scope === "all" ? preview.pending : preview.demo_pending)
      throw Error("Resolve pending carrier writes first.");
    console.log(
      "Preparing 2,000 fresh sandbox records. Allow several minutes.",
    );
    const result = await request("/desk/reset", headers, {
      scope,
      confirm: values.confirm,
      generation: preview.generation,
    });
    if (!result.ok)
      throw Error(
        "Reset returned HTTP " +
          result.status +
          ". Run a preview and check the generation before retrying.",
      );
    const data = await result.json();
    if (data.shipments !== 2000 || data.generation === preview.generation)
      throw Error("Unexpected response. Check the generation.");
    console.log(
      "Reset completed. New generation",
      data.generation,
      "| Shipments",
      data.shipments,
    );
    console.log("Sign in again and open new customer links.");
  } finally {
    await request("/desk/logout", { cookie }, {}).catch(() => {});
  }
}
run().catch((e) => {
  console.error(
    e instanceof TypeError || e instanceof DOMException
      ? "Request interrupted. Preview the current generation before retrying."
      : e.message,
  );
  process.exitCode = 1;
});
