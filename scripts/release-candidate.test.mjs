import { afterEach, expect, it } from "vitest";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { auditFiles, matrix } from "./release-candidate.mjs";

const file = (path) =>
  readFileSync(new URL("../" + path, import.meta.url), "utf8");
const current = JSON.parse(file("release/candidate.json"));
const channels = JSON.parse(file("release/channels.json"));
const table = (changes = {}, rows = channels) =>
  matrix({ ...current, ...changes }, rows, current.version, current.version);
it("keeps the published checklist in sync with every configured target", () => {
  expect(table()).toBe(file("docs/RELEASE-MATRIX.md"));
});
it("rejects stale proxy image metadata", () => {
  expect(() => matrix(current, channels, current.version, "0.2.0")).toThrow(/proxy/);
});
it.each([
  { publicRuntime: "qa" },
  { stage: "public" },
  { releaseMode: "automatic" },
  { privateOnly: [] },
  { tag: "v9.8.7-rc.1" },
  { tag: current.tag + "-rc.2" },
])("rejects unsafe release settings %j", (patch) => {
  expect(() => table(patch)).toThrow();
});
it("rejects a missing, duplicate or misrouted store and a blank acceptance test", () => {
  const [first, ...rest] = channels;
  for (const rows of [
    rest,
    [...channels, first],
    [[first[0], first[1], "unity", ...first.slice(3)], ...rest],
    [[...first.slice(0, -1), " "], ...rest],
  ]) {
    expect(() => table({}, rows)).toThrow();
  }
});
let dir;
afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
});
it.each([
  "0.wav",
  "voice.mp3",
  "visitor.wav",
  "debug.map",
  "lam.zip",
  ".env.local",
  "flashhead.json",
  "private.mp4",
])("blocks unexpected media or private files %s", (name) => {
  dir = mkdtempSync(join(tmpdir(), "june-"));
  writeFileSync(join(dir, name), "x");
  expect(() => auditFiles(dir)).toThrow();
});
const audit = (path, content = "x") => {
  dir = mkdtempSync(join(tmpdir(), "june-"));
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), content);
  return auditFiles(dir).map((entry) => entry.path);
};
/** A tenth of a second of 16 kHz speech, as the apps record it. */
const recording = () => {
  const wav = Buffer.alloc(44 + 3200);
  wav.write("RIFF");
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(16000, 24);
  wav.writeUInt32LE(32000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(3200, 40);
  for (let i = 0; i < 1600; i++)
    wav.writeInt16LE(Math.round(9000 * Math.sin(i / 6)), 44 + i * 2);
  return wav;
};
it.each(["assets/Visitor-DYNcA1mU.js", "assets/Visitor-DQ0-zT_n.js"])(
  "lets the program file that draws a visitor through: %s",
  (path) => {
    expect(audit(path, "export{e as Visitor};")).toEqual([path]);
  },
);
it.each([
  "visitor.wav",
  "visitor-0.wav",
  "visitor.pcm",
  "assets/Visitor-DYNcA1mU.wav",
  "assets/Visitor-DYNcA1mU.mp3",
  "assets/Visitor-DYNcA1mU.webm",
  "assets/Visitor-DYNcA1mU.pcm",
  "assets/Visitor-DYNcA1mU.json",
  "assets/Visitor-DYNcA1mU.js.pcm",
  "assets/Visitor-DYNcA1mU.js/0.pcm",
  "assets/visitor-DYNcA1mU.js",
  "assets/Visitor-1.js",
  "assets/Visitor.js",
  "assets/voices/Visitor-DYNcA1mU.js",
  "Visitor-DYNcA1mU.js",
  // Under the program's own name it is still a recording.
  "assets/Visitor-DYNcA1mU.js",
])("keeps a recording of a visitor out: %s", (path) => {
  expect(() => audit(path, recording())).toThrow(/unexpected payload/);
});
it("excuses only the word visitor in that program file", () => {
  expect(() => audit("assets/Visitor-juneqa_1.js")).toThrow(/unexpected payload/);
});
it("lets every part that the apps load on demand through, under the name Vite gives it", () => {
  const parts = new Set();
  for (const app of ["apps/web", "apps/vision-pro", "packages/core"]) {
    const src = new URL(`../${app}/src/`, import.meta.url);
    for (const name of readdirSync(src, { recursive: true })) {
      if (!/\.tsx?$/.test(name) || /\.(?:test|stories)\./.test(name)) continue;
      const code = readFileSync(new URL(name.replaceAll("\\", "/"), src), "utf8");
      for (const [, path] of code.matchAll(/\bimport\(\s*["'](\.[^"']+)["']\s*\)/g))
        parts.add(`assets/${basename(path).replace(/\.\w+$/, "")}-DYNcA1mU.js`);
    }
  }
  expect(parts).toContain("assets/Visitor-DYNcA1mU.js");
  dir = mkdtempSync(join(tmpdir(), "june-"));
  mkdirSync(join(dir, "assets"));
  for (const part of parts) writeFileSync(join(dir, part), "x");
  expect(auditFiles(dir)).toHaveLength(parts.size);
});
it.each([
  "assets/environments/bay07.wav",
  "assets/environments/bay07/june-10.mp3",
  "assets/environments/kitchen/burner.mp3",
  "assets/environments/record-shop/side-two.mp3",
  "assets/voices/june/0772e427.mp3",
  "assets/voices/felix/deadbeef.mp3",
  "assets/kitchen-CSALvY4G.mp3",
  "assets/studio-DQ0-zTSn.mp3",
])("lets the sound of the rooms and the hosts through: %s", (path) => {
  expect(audit(path)).toEqual([path]);
});
it("lets the code of the Visitor component through, and nothing else with that name", () => {
  expect(audit("assets/Visitor-CzpyVOGZ.js")).toEqual(["assets/Visitor-CzpyVOGZ.js"]);
  for (const path of ["assets/visitor-CzpyVOGZ.js", "assets/Visitor-CzpyVOGZ.json", "Visitor-CzpyVOGZ.js"])
    expect(() => audit(path), path).toThrow(/unexpected payload/);
});
it("lets every sound in assets/ through, so a new room is added to the list", () => {
  const assets = new URL("../assets/", import.meta.url);
  const sounds = readdirSync(assets, { recursive: true })
    .filter((name) => /\.(?:mp3|wav)$/.test(name))
    .map((name) => "assets/" + name.replaceAll("\\", "/"));
  expect(sounds).toContain("assets/environments/bay07.wav");
  dir = mkdtempSync(join(tmpdir(), "june-"));
  for (const name of sounds) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), "x");
  }
  expect(auditFiles(dir)).toHaveLength(sounds.length);
});
it.each([
  "assets/environments/bay07/june-11.mp3",
  "assets/environments/bay07/hum.mp3",
  "assets/environments/kitchen.mp3",
  "assets/kitchen.mp3",
  "assets/workshop-CSALvY4G.mp3",
  "assets/environments/kitchen/Burner.mp3",
  "assets/environments/kitchen/burner-2.mp3",
  "assets/environments/kitchen/burner.wav",
  "assets/environments/kitchen/-burner.mp3",
  "assets/environments/kitchen/visitor.mp3",
  "assets/environments/kitchen/take/burner.mp3",
  "assets/environments/garden/birds.mp3",
  "assets/voices/0772e427.mp3",
  "assets/voices/june/hello.mp3",
  "assets/voices/june/0772E427.mp3",
  "assets/voices/june/0772e427.wav",
  "assets/voices/june/0772e4270.mp3",
  "assets/voices/june/raw/0772e427.mp3",
  "other/assets/voices/june/0772e427.mp3",
  "voices/june/0772e427.mp3",
])("blocks any other sound: %s", (path) => {
  expect(() => audit(path)).toThrow(/Unexpected audio|unexpected payload/);
});
it("hashes the actual bytes and refuses links", () => {
  dir = mkdtempSync(join(tmpdir(), "june-"));
  writeFileSync(join(dir, "index.html"), "abc");
  expect(auditFiles(dir)).toEqual([
    {
      path: "index.html",
      bytes: 3,
      sha256:
        "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    },
  ]);
  symlinkSync(dir, join(dir, "other"), "junction");
  expect(() => auditFiles(dir)).toThrow(/link/);
});
it("keeps the dry run separate from distribution and covers the XR and phone tests", () => {
  const workflow = file(".github/workflows/june-candidate.yml");
  expect(workflow).toContain("contents: read");
  expect(workflow).not.toMatch(
    /secrets\.|: write|gh release|wrangler|publish=true|\bdeploy\b/,
  );
  for (const step of [
    "pnpm release:verify",
    "pnpm test:tour",
    "pnpm test:portrait",
    "apps/web/dist xr",
    "apps/vision-pro/dist webgl2",
  ])
    expect(workflow).toContain(step);
});
