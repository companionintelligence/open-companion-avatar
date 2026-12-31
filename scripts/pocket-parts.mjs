// Pages' 25 MiB file limit is smaller than several Pocket resources.
// Generate the list of routes from the verified build, never the request.
import { createHash } from "node:crypto";
import {
  existsSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
  mkdirSync,
  unlinkSync,
} from "node:fs";
import { join } from "node:path";

export function splitPocket(dir, limit, width = 16 * 1024 * 1024) {
  const files = join(dir, "pocket/files");
  if (!existsSync(files)) return;
  const manifest = {};
  const output = join(dir, "assets/pocket-parts");
  mkdirSync(output, { recursive: true });
  for (const path of readdirSync(files, { recursive: true })) {
    const file = join(files, path);
    const stat = statSync(file);
    if (!stat.isFile() || stat.size <= limit) continue;
    const data = readFileSync(file);
    const id = createHash("sha256").update(data).digest("hex");
    for (let offset = 0; offset < data.length; offset += width) {
      writeFileSync(
        join(output, id + "-" + offset / width + ".bin"),
        data.subarray(offset, offset + width),
      );
    }
    manifest["/pocket/files/" + path.replaceAll("\\", "/")] = {
      id,
      size: data.length,
      width,
    };
    unlinkSync(file);
  }
  const paths = Object.keys(manifest);
  if (!paths.length) return;
  const routes = join(dir, "_routes.json");
  const rules = JSON.parse(readFileSync(routes, "utf8"));
  rules.include.push(...paths);
  writeFileSync(routes, JSON.stringify(rules));
  writeFileSync(join(dir, "pocket/parts.json"), JSON.stringify(manifest));
  console.log(
    "[pocket] Serving " + paths.length + " large files with byte ranges",
  );
}
