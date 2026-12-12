/**
 * Compress the path-traced shadow masks and pack the two moving screw heads.
 * After render_wall_teardown.py, run node tools/pack_teardown.cjs with sharp installed.
 */
const assert = require("node:assert/strict");
const path = require("node:path");
const sharp = require("sharp");
const dir = path.join(__dirname, "../docs/assets/teardown");
const {frames, width, height, columns} = require(path.join(dir, "poses.json"));
const seated = frames.find(frame => frame.t === .36);
const spin = frames.filter(frame => frame.t >= .434 && frame.t <= .468);
const patch = 64, across = 10;
const atlasWidth = patch * across;
const atlasHeight = patch * 2 * Math.ceil(spin.length / across);
const decode = file => sharp(path.join(dir, file)).ensureAlpha().raw().toBuffer();

function patchStart(tile, y) {
  const left = (tile % columns) * width + 432;
  const top = Math.floor(tile / columns) * height + y;
  return (top * width * columns + left) * 4;
}

async function pack() {
  assert(width === 960 && height === 720 && spin.length === 80);
  const atlas = Buffer.alloc(atlasWidth * atlasHeight * 3);
  const base = await decode(seated.sheet);
  let file, rgba;
  for (const [index, pose] of spin.entries()) {
    assert.deepEqual(pose.mount, seated.mount);
    assert.deepEqual(pose.top, seated.top);
    if (file !== pose.sheet) {
      file = pose.sheet;
      rgba = await decode(file);
    }
    for (const [part, offset] of [128, 544].entries()) {
      const row = Math.floor(index / across) * 2 + part;
      const col = index % across;
      const source = patchStart(pose.tile, offset);
      const reference = patchStart(seated.tile, offset);
      for (let y = 0; y < patch; y++) {
        for (let x = 0; x < patch; x++) {
          const pixel = (width * columns * y + x) * 4;
          const dst = ((row * patch + y) * atlasWidth + col * patch + x) * 3;
          assert.equal(base[reference + pixel + 3], 255, "Patch outside opaque carrier");
          assert.equal(rgba[source + pixel + 3], 255, "Patch outside opaque carrier");
          // Ease the four outer pixels into the seated frame to avoid hard shadow edges.
          const mix = Math.min(x, y, patch - 1 - x, patch - 1 - y, 4) / 4;
          for (let c = 0; c < 3; c++) {
            const background = base[reference + pixel + c];
            atlas[dst + c] = Math.round(background * (1 - mix) + rgba[source + pixel + c] * mix);
          }
        }
      }
    }
  }
  const raw = {width: atlasWidth, height: atlasHeight, channels: 3};
  await sharp(atlas, {raw}).webp({quality: 95, effort: 6}).toFile(path.join(dir, "fasteners.webp"));
}

// Faceplate shadows cover much of each tile. Quantize only their alpha
// channel to within 2/255, preserving the original compressed RGB stream.
const fs = require("node:fs/promises");
function colorOffset(webp) {
  // The renderer writes a single extended WebP, VP8X + ALPH + VP8.
  assert.equal(webp.toString("ascii", 12, 16), "VP8X");
  assert.equal(webp.toString("ascii", 30, 34), "ALPH");
  const end = 38 + webp.readUInt32LE(34);
  const offset = end + end % 2;
  assert.equal(webp.toString("ascii", offset, offset + 4), "VP8 ");
  return offset;
}

async function compressShadows() {
  const peel = new Set(frames.filter(frame => frame.t < .346).map(frame => frame.sheet));
  for (const name of peel) {
    const file = path.join(dir, name);
    const original = await fs.readFile(file);
    const {data, info} = await sharp(original).ensureAlpha().raw().toBuffer({resolveWithObject: true});
    const raw = {width: info.width, height: info.height, channels: 4};
    const mask = Buffer.alloc(data.length);
    for (let i = 3; i < data.length; i += 4) mask[i] = Math.min(255, Math.round(data[i] / 4) * 4);
    const encoded = await sharp(mask, {raw}).webp({effort: 5}).toBuffer();
    const result = Buffer.concat([
      encoded.subarray(0, colorOffset(encoded)), original.subarray(colorOffset(original)),
    ]);
    if (result.length >= original.length) continue;
    result.writeUInt32LE(result.length - 8, 4);
    const check = await sharp(result).ensureAlpha().raw().toBuffer();
    assert.equal(check.length, data.length);
    for (let i = 3; i < data.length; i += 4) assert(Math.abs(check[i] - data[i]) <= 2);
    await fs.writeFile(file, result);
  }
}

pack().then(compressShadows).catch(error => { console.error(error); process.exitCode = 1; });
