import { readFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";

const FIXTURES = new URL("../../../../fixtures/pages/", import.meta.url).pathname;
/** Fixed ports: a cache keyed by start URL (Stagehand) must see the same URL on run 1 and run 2. */
export const LOCAL_PORT = 47311;
export const FRAME_PORT = 47312;

export type LocalServers = { localBase: string; frameBase: string; close: () => Promise<void> };

function serve(port: number): Promise<Server> {
  const server = createServer((req, res) => {
    const path = new URL(req.url ?? "/", "http://x").pathname;
    if (req.method === "POST") {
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
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve(server));
  });
}

const closeServer = (s: Server): Promise<void> =>
  new Promise((resolve) => s.close(() => resolve()));

/**
 * Two origins on 127.0.0.1 serving fixtures/pages; the second one hosts the cross-origin frame.
 * Ports default to the fixed ones; pass 0 for random ports (tests).
 */
export async function startLocalServers(
  ports = { local: LOCAL_PORT, frame: FRAME_PORT },
): Promise<LocalServers> {
  const a = await serve(ports.local);
  const b = await serve(ports.frame);
  const base = (s: Server): string => `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
  return {
    localBase: base(a),
    frameBase: base(b),
    close: async () => {
      await Promise.all([closeServer(a), closeServer(b)]);
    },
  };
}
