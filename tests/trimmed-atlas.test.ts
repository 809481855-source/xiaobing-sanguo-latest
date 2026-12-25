import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import guanYuManifest from '../assets/battle/vfx/guan-yu-normal-slashes.json' with { type: 'json' };
import specs from '../assets/battle/trimmed-atlases.json' with { type: 'json' };
import { atlasImageSource, bindAtlas, createAtlasLoader, drawAtlasCell, runtimeAtlas } from '../src/battle/trimmed-atlas.ts';
import { ELITE_ATTACK_SOURCES, HERO_ATTACK_SOURCES, HERO_SKILL_SOURCES, HERO_SKILL_IMAGES, RUNTIME_RESOURCES, TROOP_ATTACK_SOURCES } from '../src/resources.ts';

const prefix = 'assets/battle/';
const png = (path: string) => readFile(new URL('../' + path, import.meta.url));
const area = (bytes: Buffer) => bytes.readUInt32BE(16) * bytes.readUInt32BE(20);

for (const [file, spec] of Object.entries(specs)) test(file + ' keeps authored offsets on its runtime page', async () => {
  const source = prefix + file, packed = runtimeAtlas(source);
  assert.equal(RUNTIME_RESOURCES.filter(r => r.path === packed).length, 1);
  assert.ok(!RUNTIME_RESOURCES.some(r => r.path === source));
  const [input, output] = await Promise.all([source, packed].map(png));
  assert.equal(createHash('sha256').update(input).digest('hex'), spec.sourceHash, 'regenerate after reauthoring the source');
  const [sw, sh] = spec.cell;
  const page = {} as CanvasImageSource;
  const image = bindAtlas(source, page);
  const draws: number[][] = [];
  const ctx = { drawImage(texture: CanvasImageSource, ...args: number[]) { assert.equal(texture, page); draws.push(args); } } as unknown as CanvasRenderingContext2D;
  assert.equal(spec.columns * sw, input.readUInt32BE(16));
  assert.equal(spec.frames.length * sh / spec.columns, input.readUInt32BE(20));
  for (let i = 0; i < spec.frames.length; i++) {
    const frame = spec.frames[i];
    drawAtlasCell(ctx, image, i % spec.columns * sw, Math.floor(i / spec.columns) * sh, sw, sh, -14, -42, sw * .75, sh * .5);
    if (!frame) { assert.equal(draws.length, 0); continue; }
    const [x, y, w, h, left, top] = frame;
    assert.ok(left + w <= sw && top + h <= sh);
    assert.ok(x >= 2 && y >= 2 && x + w + 2 <= output.readUInt32BE(16) && y + h + 2 <= output.readUInt32BE(20));
    assert.deepEqual(draws.shift(), [x, y, w, h, -14 + left * .75, -42 + top * .5, w * .75, h * .5]);
  }
});

test('every authored combat atlas is covered, with a bounded mobile paging and pixel budget', async () => {
  const sources = [...HERO_ATTACK_SOURCES, ...HERO_SKILL_SOURCES, ...TROOP_ATTACK_SOURCES, ...ELITE_ATTACK_SOURCES].map(([, source]) => source);
  const trimmed = new Set(Object.keys(specs).map(file => prefix + file));
  const standalone = new Set([prefix + 'vfx/guan-yu-normal-slashes.webp']);
  for (const path of standalone) assert.ok(!trimmed.has(path), `atlas is both trimmed and standalone: ${path}`);
  assert.deepEqual([...new Set(sources)].sort(), [...trimmed, ...standalone].sort());
  const trimmedSources = sources.filter(path => trimmed.has(path));
  const packed = [...new Set(trimmedSources.map(runtimeAtlas))];
  const [before, after] = await Promise.all([Promise.all(trimmedSources.map(png)), Promise.all(packed.map(png))]);
  assert.ok(packed.length < trimmedSources.length);
  for (let i = 0; i < after.length; i++) {
    const edge = Math.max(after[i].readUInt32BE(16), after[i].readUInt32BE(20));
    assert.ok(edge <= 2048);
    if (edge > 1024) assert.equal(trimmedSources.filter(s => runtimeAtlas(s) === packed[i]).length, 1, 'map of multiple clips must stay mobile sized');
  }
  const pixels = (entries: Buffer[]) => entries.reduce((n, bytes) => n + area(bytes), 0);
  assert.ok(pixels(after) < .45 * pixels(before), 'do not undo the pixel reduction with bigger pages');
});

test('standalone Guan Yu WebP decodes and maps to one runtime resource and one cached page', async () => {
  const path = prefix + 'vfx/guan-yu-normal-slashes.webp';
  const bytes = await png(path);
  assert.equal(bytes.toString('ascii', 0, 4), 'RIFF');
  assert.equal(bytes.toString('ascii', 8, 12), 'WEBP');
  assert.equal(bytes.readUInt32LE(4) + 8, bytes.length);
  assert.deepEqual(HERO_SKILL_SOURCES.filter(([key]) => key === 'guanYuNormal'), [['guanYuNormal', path]]);
  assert.deepEqual(HERO_SKILL_IMAGES.filter(([key]) => key === 'guanYuNormal'), [['guanYuNormal', path]]);
  assert.deepEqual(RUNTIME_RESOURCES.filter(resource => resource.path === path),
    [{ path, mime: 'image/webp', group: 'hero-skills' }]);
  assert.equal(runtimeAtlas(path), path);

  // Pillow performs an actual pixel decode, not merely a RIFF/header inspection.
  // Fail rather than silently skip this gate when Python or WebP support is missing.
  const code = `
import json, sys
try:
    from PIL import Image, features
except ImportError as exc:
    raise SystemExit("Pillow unavailable: " + str(exc))
if not features.check("webp"):
    raise SystemExit("Pillow WebP support unavailable")
im = Image.open(sys.argv[1])
im.load()
rgba = im.convert("RGBA")
print(json.dumps({"format": im.format, "size": list(im.size), "bytes": len(rgba.tobytes())}))
`;
  // PYTHON names a single executable path, not a shell command or arguments.
  const configured = process.env.PYTHON?.trim();
  const executable = configured || (process.platform === 'win32' ? 'py' : 'python3');
  const args = !configured && process.platform === 'win32' ? ['-3', '-c', code] : ['-c', code];
  let output: string;
  try {
    output = execFileSync(executable, [...args, fileURLToPath(new URL('../' + path, import.meta.url))], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (error) {
    const detail = error as { code?: string; stderr?: string; message?: string };
    const reason = detail.code === 'ENOENT' ? `Python executable not found: ${executable}` : (detail.stderr?.trim() || detail.message || String(error));
    throw new Error(`WebP decode failed: ${reason}\nSet PYTHON to a Python 3 executable, then install dependencies into that same interpreter: \"<PYTHON>\" -m pip install -r tools/requirements-art.txt. Pillow must include WebP support. Invalid or corrupt WebP files must also be fixed.`, { cause: error });
  }
  const decoded = JSON.parse(output) as { format: string; size: [number, number]; bytes: number };
  const [width, height] = decoded.size;
  assert.equal(decoded.format, 'WEBP');
  assert.equal(decoded.bytes, width * height * 4);
  assert.equal(width, guanYuManifest.cell * guanYuManifest.columns);
  assert.equal(height % guanYuManifest.cell, 0);
  assert.ok(height > 0 && width <= 2048 && height <= 2048);
  for (const frames of Object.values(guanYuManifest.phases)) for (const frame of frames) {
    assert.ok(Number.isInteger(frame) && frame >= 0 && frame < guanYuManifest.columns * height / guanYuManifest.cell);
  }

  const page = {} as CanvasImageSource;
  assert.equal(bindAtlas(path, page), page);
  assert.equal(atlasImageSource(bindAtlas(path, page)), page);
  let requests = 0;
  const load = createAtlasLoader(async requested => { assert.equal(requested, path); requests++; return page; });
  const [first, second] = await Promise.all([load(path), load(path)]);
  assert.equal(requests, 1);
  assert.equal(first, page);
  assert.equal(second, page);
});

test('shared page loads only once, retries on failure, and keeps separate clip views', async () => {
  const paths = ['troop-attacks/ally-archer.png', 'troop-attacks/ally-guard.png'].map(p => prefix + p);
  assert.equal(runtimeAtlas(paths[0]), runtimeAtlas(paths[1]));
  const page = {} as CanvasImageSource;
  let requests = 0;
  const load = createAtlasLoader(async path => {
    assert.equal(path, runtimeAtlas(paths[0]));
    if (++requests === 1) throw new Error('offline');
    return page;
  });
  await assert.rejects(Promise.all(paths.map(load)), /offline/);
  assert.equal(requests, 1);
  const [archer, guard] = await Promise.all(paths.map(load));
  assert.equal(requests, 2);
  assert.notEqual(archer, guard);
  assert.equal(atlasImageSource(archer), page);
  assert.equal(atlasImageSource(guard), page);
  const draw: number[][] = [];
  const ctx = { drawImage(_image: CanvasImageSource, ...args: number[]) { draw.push(args); } } as unknown as CanvasRenderingContext2D;
  drawAtlasCell(ctx, archer, 0, 0, 184, 152, 0, 0, 184, 152);
  drawAtlasCell(ctx, guard, 0, 0, 184, 152, 0, 0, 184, 152);
  assert.equal(draw.length, 2);
  assert.notDeepEqual(draw[0].slice(0, 4), draw[1].slice(0, 4));
});
