import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

const FIXTURES = new URL("../fixtures/", import.meta.url);

/** Serves the fixture shops on a random port; `writes` collects every non-GET request. */
export async function startFixtureShops() {
  const writes: string[] = [];
  const server = createServer((req, res) => {
    if (req.method !== "GET") writes.push(`${req.method} ${req.url}`);
    const name = new URL(req.url ?? "/", "http://x").pathname.slice(1).replace(/[^\w.-]/g, "");
    readFile(new URL(name, FIXTURES)).then(
      (body) => res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(body),
      () => res.writeHead(404).end("not found"),
    );
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return {
    base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    writes,
    close: () => server.close(),
  };
}
