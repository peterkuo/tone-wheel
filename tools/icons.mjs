// Original precision brushed-aluminum tuning flywheel icon for tone-wheel.
import { deflateSync, crc32 } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';

function u32(n) {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n);
  return b;
}

function chunk(type, data) {
  const input = Buffer.concat([Buffer.from(type), data]);
  return Buffer.concat([u32(data.length), input, u32(crc32(input))]);
}

function clamp(v, lo = 0, hi = 255) {
  return Math.max(lo, Math.min(hi, Math.round(v)));
}

function mix(a, b, t) {
  const k = Math.max(0, Math.min(1, t));
  return [
    a[0] + (b[0] - a[0]) * k,
    a[1] + (b[1] - a[1]) * k,
    a[2] + (b[2] - a[2]) * k
  ];
}

function smoothstep(e0, e1, x) {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

mkdirSync('icons', { recursive: true });

for (const n of [180, 192, 512]) {
  const data = Buffer.alloc((n * 3 + 1) * n);
  const cx = n / 2;
  const cy = n / 2;
  const rBase = n * 0.36;
  const rBevel = n * 0.385;
  const rCap = n * 0.315;
  const rDot = n * 0.036;
  const dotAngle = -Math.PI * 0.68; // Upper-left indicator like a vintage radio dial
  const dotDist = n * 0.21;
  const dxDot = Math.cos(dotAngle) * dotDist;
  const dyDot = Math.sin(dotAngle) * dotDist;

  const bgTop = [239, 237, 231];
  const bgBot = [223, 220, 212];
  const accent = [184, 66, 40];
  const ink = [46, 52, 48];

  for (let y = 0; y < n; y++) {
    const rowOff = y * (n * 3 + 1);
    data[rowOff] = 0;
    const ny = y / (n - 1);
    const baseBg = mix(bgTop, bgBot, ny);

    for (let x = 0; x < n; x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const dist = Math.hypot(dx, dy);
      const angle = Math.atan2(dy, dx);

      let col = baseBg;

      // Subtle outer dial scale ticks (upper arc)
      if (dist >= n * 0.42 && dist <= n * 0.465 && angle >= -Math.PI * 0.88 && angle <= -Math.PI * 0.12) {
        const tickCount = 24;
        const pos = ((angle + Math.PI * 0.88) / (Math.PI * 0.76)) * tickCount;
        const frac = Math.abs(pos - Math.round(pos));
        if (frac < 0.09) {
          const isMajor = Math.round(pos) % 6 === 0;
          const inner = isMajor ? n * 0.415 : n * 0.428;
          if (dist >= inner) {
            col = isMajor ? accent : mix(baseBg, ink, 0.48);
          }
        }
      }

      // Soft contact shadow below flywheel
      const sDist = Math.hypot(dx, dy - n * 0.028);
      if (sDist > rBevel * 0.85 && sDist < rBevel * 1.18) {
        const sh = (1 - smoothstep(rBevel * 0.92, rBevel * 1.18, sDist)) * 0.22;
        col = mix(col, [30, 32, 28], sh);
      }

      // Outer chamfered dark bezel
      if (dist <= rBevel) {
        const bezelMask = 1 - smoothstep(rBevel - 1.5, rBevel, dist);
        const rimShade = mix([84, 88, 84], [42, 46, 44], (dy / rBevel + 1) * 0.5);
        col = mix(col, rimShade, bezelMask);
      }

      // Knurled rim ring
      if (dist <= rBase) {
        const knurlWave = 0.5 + 0.5 * Math.cos(angle * 48);
        const rimMetal = mix([115, 118, 114], [198, 198, 192], knurlWave * 0.65 + (0.5 - dy / (rBase * 2.4)) * 0.35);
        const mask = 1 - smoothstep(rBase - 1.2, rBase, dist);
        col = mix(col, rimMetal, mask);
      }

      // Brushed aluminum flywheel face with conic sheen and fine concentric grooves
      if (dist <= rCap) {
        const sheen = Math.pow(Math.abs(Math.cos(angle * 2 + 0.65)), 1.6);
        const groove = Math.sin(dist * (n > 256 ? 1.45 : 2.2)) * 4;
        const grad = (0.5 - dy / (rCap * 2.6)) * 22;
        const baseVal = 205 + sheen * 28 + grad + groove;
        const faceCol = [baseVal, baseVal - 1, baseVal - 4];
        const bevelHighlight = smoothstep(rCap - n * 0.018, rCap, dist);
        const faceWithEdge = mix(faceCol, [248, 247, 242], bevelHighlight * 0.55);
        const mask = 1 - smoothstep(rCap - 1.2, rCap, dist);
        col = mix(col, faceWithEdge, mask);

        // Recessed center ring line
        const centerRing = Math.abs(dist - n * 0.115);
        if (centerRing < n * 0.008) {
          col = mix(col, [120, 122, 118], (1 - centerRing / (n * 0.008)) * 0.35);
        }
      }

      // Precision recessed red-orange pointer dimple
      const dDot = Math.hypot(dx - dxDot, dy - dyDot);
      if (dDot <= rDot + 1.2) {
        const mask = 1 - smoothstep(rDot - 1, rDot + 0.8, dDot);
        const dimpleShade = mix(accent, [128, 40, 22], (dDot / rDot) * 0.35);
        col = mix(col, dimpleShade, mask);
      }

      const off = rowOff + 1 + x * 3;
      data[off] = clamp(col[0]);
      data[off + 1] = clamp(col[1]);
      data[off + 2] = clamp(col[2]);
    }
  }

  const png = Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', Buffer.concat([u32(n), u32(n), Buffer.from([8, 2, 0, 0, 0])])),
    chunk('IDAT', deflateSync(data)),
    chunk('IEND', Buffer.alloc(0))
  ]);
  writeFileSync('icons/app-' + n + '.png', png);
}
console.log('Generated tone-wheel flywheel icons (180, 192, 512).');
