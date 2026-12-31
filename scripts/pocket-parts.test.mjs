import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { splitPocket } from "./pocket-parts.mjs";
import { onRequest } from "../functions/pocket/files/[[file]].js";

it("restores verified model paths, including SDK resumes, without routing unrelated or small files", async () => {
  const dir = mkdtempSync(join(tmpdir(), "parts-"));
  const path = "/pocket/files/run/ort.wasm";
  const data = Buffer.from([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  try {
    mkdirSync(join(dir, "pocket/files/run"), { recursive: true });
    writeFileSync(join(dir, path), data);
    writeFileSync(join(dir, "pocket/files/small.bin"), data.subarray(0, 2));
    writeFileSync(
      join(dir, "_routes.json"),
      JSON.stringify({ include: ["/api/scene-turn"], exclude: [] }),
    );
    splitPocket(dir, 6, 4);
    expect(JSON.parse(readFileSync(join(dir, "_routes.json"))).include).toEqual(
      ["/api/scene-turn", path],
    );
    const fetched = [];
    const env = {
      ASSETS: {
        async fetch(url) {
          const { origin, pathname } = new URL(url);
          expect(origin).toBe("https://local.test");
          fetched.push(pathname);
          return new Response(readFileSync(join(dir, pathname)));
        },
      },
    };
    const read = (range, method = "GET", file = path) =>
      onRequest({
        request: new Request("https://local.test" + file, {
          method,
          headers: range ? { Range: range } : {},
        }),
        env,
      });
    const head = await read(null, "HEAD");
    expect(head.headers.get("content-length")).toBe("11");
    expect(head.body).toBeNull();
    expect((await read(null, "POST")).status).toBe(405);
    expect((await read(null, "GET", "/pocket/files/unlisted")).status).toBe(
      404,
    );
    for (const invalid of [
      "bytes=5-4",
      "bytes=1-2,3-4",
      "bytes=11-",
      "bytes=-0",
      "bytes=-",
    ]) {
      const rejected = await read(invalid);
      expect(rejected.status).toBe(416);
      expect(rejected.headers.get("content-range")).toBe("bytes */11");
    }
    expect(fetched.every((p) => p === "/pocket/parts.json")).toBe(true);
    const response = await read();
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/wasm");
    expect(Buffer.from(await response.arrayBuffer())).toEqual(data);
    for (const [range, start, end] of [
      ["0-0", 0, 0],
      ["3-8", 3, 8],
      ["4-", 4, 10],
      ["-4", 7, 10],
      ["8-18", 8, 10],
    ]) {
      const partial = await read("bytes=" + range);
      expect(partial.status).toBe(206);
      expect(partial.headers.get("content-range")).toBe(
        "bytes " + start + "-" + end + "/11",
      );
      expect(Buffer.from(await partial.arrayBuffer())).toEqual(
        data.subarray(start, end + 1),
      );
    }
    writeFileSync(join(dir, fetched.at(-1)), "damaged");
    await expect((await read("bytes=-1")).arrayBuffer()).rejects.toThrow(
      "Incomplete",
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
