import { startApp } from "./app.ts";

const app = await startApp({ workers: process.env.WORKERS !== "0" });
for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, async () => {
    app.ctx.log("app", `received ${sig}, shutting down`);
    await app.stop();
    process.exit(0);
  });
}
