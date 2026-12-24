import { createServer, type Server } from "node:http";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { AddressInfo } from "node:net";

const FIXTURES = new URL("../../../../fixtures/pages/", import.meta.url).pathname;

export type FixtureServer = {
  baseUrl: string;
  requests: string[];
  close: () => Promise<void>;
};

/** Serves fixtures/pages over http on a random port (cookies need http); POST /api/* answers 200. */
export async function startFixtureServer(): Promise<FixtureServer> {
  const requests: string[] = [];
  const server: Server = createServer((req, res) => {
    requests.push(`${req.method} ${req.url}`);
    const path = new URL(req.url ?? "/", "http://x").pathname;
    if (req.method === "POST" && path.startsWith("/api/")) {
      req.resume();
      res.writeHead(200, { "content-type": "application/json" }).end("{}");
      return;
    }
    const file = join(FIXTURES, path.replace(/^\/+/, "").replace(/\.\./g, ""));
    readFile(file).then(
      (body) => res.writeHead(200, { "content-type": "text/html" }).end(body),
      () => res.writeHead(404).end("not found"),
    );
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("no port");
  return {
    baseUrl: `http://127.0.0.1:${(address as AddressInfo).port}`,
    requests,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
