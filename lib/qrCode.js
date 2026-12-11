"use strict";

// Self-contained ISO/IEC 18004 QR Code (Byte mode, Error Correction Level H,
// Versions 1..15, up to 220 UTF-8 bytes) with zero runtime dependencies.

const QR_PALETTE = {
  background: "#FFFFFF",
  ink: "#14171F",
  accent: "#8F0000",
  accentMid: "#7A0000",
  accentDeep: "#5E0000",
  badgeRing: "#E6D4D4",
};

const FINDER_SIZE = 7;

// [version]: [totalDataCodewords, ecCodewordsPerBlock, group1Blocks, group1DataCw, group2Blocks, group2DataCw]
const LEVEL_H_SPEC = [
  null,
  [9, 17, 1, 9, 0, 0], // v1 (21x21, max 7 bytes)
  [16, 28, 1, 16, 0, 0], // v2 (25x25, max 14 bytes)
  [26, 22, 2, 13, 0, 0], // v3 (29x29, max 24 bytes)
  [36, 16, 4, 9, 0, 0], // v4 (33x33, max 34 bytes)
  [46, 22, 2, 11, 2, 12], // v5 (37x37, max 44 bytes)
  [60, 28, 4, 15, 0, 0], // v6 (41x41, max 58 bytes)
  [66, 26, 4, 13, 1, 14], // v7 (45x45, max 64 bytes)
  [86, 26, 4, 14, 2, 15], // v8 (49x49, max 84 bytes)
  [100, 24, 4, 12, 4, 13], // v9 (53x53, max 98 bytes)
  [122, 28, 6, 15, 2, 16], // v10 (57x57, max 119 bytes)
  [140, 24, 3, 12, 8, 13], // v11 (61x61, max 137 bytes)
  [158, 28, 7, 14, 4, 15], // v12 (65x65, max 155 bytes)
  [180, 22, 12, 11, 4, 12], // v13 (69x69, max 177 bytes)
  [197, 24, 11, 12, 5, 13], // v14 (73x73, max 194 bytes)
  [223, 24, 11, 12, 7, 13], // v15 (77x77, max 220 bytes)
];

const ALIGNMENT_CENTERS = [
  null,
  [],
  [6, 18],
  [6, 22],
  [6, 26],
  [6, 30],
  [6, 34],
  [6, 22, 38],
  [6, 24, 42],
  [6, 26, 46],
  [6, 28, 50],
  [6, 30, 54],
  [6, 32, 58],
  [6, 34, 62],
  [6, 26, 46, 66],
  [6, 26, 48, 70],
];

// GF(256) with primitive polynomial 0x11D
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(function initGaloisField() {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array(poly.length + 1).fill(0);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsComputeRemainder(data, ecLen) {
  const gen = rsGeneratorPoly(ecLen);
  const rem = new Uint8Array(ecLen);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ rem[0];
    for (let j = 0; j < ecLen - 1; j++) {
      rem[j] = rem[j + 1] ^ gfMul(gen[j + 1], factor);
    }
    rem[ecLen - 1] = gfMul(gen[ecLen], factor);
  }
  return rem;
}

function encodeByteModeLevelH(text) {
  const bytes = Buffer.from(text, "utf8");
  let version = 0;
  for (let v = 1; v < LEVEL_H_SPEC.length; v++) {
    const totalDataCw = LEVEL_H_SPEC[v][0];
    const countBits = v <= 9 ? 8 : 16;
    const capacityBytes = Math.floor((totalDataCw * 8 - 4 - countBits) / 8);
    if (bytes.length <= capacityBytes) {
      version = v;
      break;
    }
  }
  if (!version) {
    throw new Error("QR code value exceeds maximum supported length");
  }

  const [totalDataCw, ecPerBlock, g1Blocks, g1DataCw, g2Blocks, g2DataCw] =
    LEVEL_H_SPEC[version];
  const countBits = version <= 9 ? 8 : 16;

  // Build bit stream: Mode (0100) + length + payload + terminator + pad
  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i--) {
      bits.push((val >>> i) & 1);
    }
  };
  pushBits(0b0100, 4);
  pushBits(bytes.length, countBits);
  for (let i = 0; i < bytes.length; i++) {
    pushBits(bytes[i], 8);
  }
  const totalDataBits = totalDataCw * 8;
  const termLen = Math.min(4, totalDataBits - bits.length);
  pushBits(0, termLen);
  while (bits.length % 8 !== 0) bits.push(0);

  const dataCw = new Uint8Array(totalDataCw);
  let cwIdx = 0;
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
    dataCw[cwIdx++] = b;
  }
  const padBytes = [0xec, 0x11];
  let padIdx = 0;
  while (cwIdx < totalDataCw) {
    dataCw[cwIdx++] = padBytes[padIdx % 2];
    padIdx++;
  }

  // Split into RS blocks and interleave data + EC codewords
  const dataBlocks = [];
  const ecBlocks = [];
  let offset = 0;
  for (let i = 0; i < g1Blocks; i++) {
    const block = dataCw.subarray(offset, offset + g1DataCw);
    offset += g1DataCw;
    dataBlocks.push(block);
    ecBlocks.push(rsComputeRemainder(block, ecPerBlock));
  }
  for (let i = 0; i < g2Blocks; i++) {
    const block = dataCw.subarray(offset, offset + g2DataCw);
    offset += g2DataCw;
    dataBlocks.push(block);
    ecBlocks.push(rsComputeRemainder(block, ecPerBlock));
  }

  const maxDataLen = Math.max(g1DataCw, g2DataCw);
  const finalCodewords = [];
  for (let i = 0; i < maxDataLen; i++) {
    for (let b = 0; b < dataBlocks.length; b++) {
      if (i < dataBlocks[b].length) finalCodewords.push(dataBlocks[b][i]);
    }
  }
  for (let i = 0; i < ecPerBlock; i++) {
    for (let b = 0; b < ecBlocks.length; b++) {
      finalCodewords.push(ecBlocks[b][i]);
    }
  }

  return buildQrMatrix(version, finalCodewords);
}

function computeFormatBits(ecFormatBits, mask) {
  const data = (ecFormatBits << 3) | mask;
  let rem = data;
  for (let i = 0; i < 10; i++) {
    rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function computeVersionBits(version) {
  let rem = version;
  for (let i = 0; i < 12; i++) {
    rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
  }
  return (version << 12) | rem;
}

function applyMaskBit(mask, r, c) {
  switch (mask) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return false;
  }
}

function evaluatePenalty(modules, size) {
  let penalty = 0;
  // Rule 1: runs of 5+ same color in rows and columns
  for (let r = 0; r < size; r++) {
    let runColor = modules[r * size];
    let runLen = 1;
    for (let c = 1; c < size; c++) {
      const v = modules[r * size + c];
      if (v === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = v;
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }
  for (let c = 0; c < size; c++) {
    let runColor = modules[c];
    let runLen = 1;
    for (let r = 1; r < size; r++) {
      const v = modules[r * size + c];
      if (v === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = v;
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }
  // Rule 2: 2x2 blocks of same color
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const v = modules[r * size + c];
      if (
        v === modules[r * size + c + 1] &&
        v === modules[(r + 1) * size + c] &&
        v === modules[(r + 1) * size + c + 1]
      ) {
        penalty += 3;
      }
    }
  }
  // Rule 4: dark ratio balance
  let dark = 0;
  for (let i = 0; i < modules.length; i++) dark += modules[i];
  const pct = (dark * 100) / modules.length;
  const k = Math.floor(Math.abs(pct - 50) / 5);
  penalty += k * 10;
  return penalty;
}

function buildQrMatrix(version, codewords) {
  const size = version * 4 + 17;
  const isFunc = new Uint8Array(size * size);
  const baseModules = new Uint8Array(size * size);

  const setFunc = (r, c, dark) => {
    if (r < 0 || r >= size || c < 0 || c >= size) return;
    isFunc[r * size + c] = 1;
    baseModules[r * size + c] = dark ? 1 : 0;
  };

  // Finder patterns + 1-module white separator
  const drawFinder = (topR, leftC) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = topR + dr;
        const c = leftC + dc;
        if (r < 0 || r >= size || c < 0 || c >= size) continue;
        const dist = Math.max(Math.abs(dr - 3), Math.abs(dc - 3));
        const dark = dist !== 2 && dist !== 4;
        setFunc(r, c, dark);
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    setFunc(6, i, i % 2 === 0);
    setFunc(i, 6, i % 2 === 0);
  }

  // Alignment patterns
  const centers = ALIGNMENT_CENTERS[version] || [];
  for (let i = 0; i < centers.length; i++) {
    for (let j = 0; j < centers.length; j++) {
      const cr = centers[i];
      const cc = centers[j];
      if (
        (i === 0 && j === 0) ||
        (i === 0 && j === centers.length - 1) ||
        (i === centers.length - 1 && j === 0)
      ) {
        continue;
      }
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dist = Math.max(Math.abs(dr), Math.abs(dc));
          setFunc(cr + dr, cc + dc, dist !== 1);
        }
      }
    }
  }

  // Reserve format info areas + dark module
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      setFunc(8, i, false);
      setFunc(i, 8, false);
    }
  }
  for (let i = 0; i < 8; i++) {
    setFunc(8, size - 1 - i, false);
  }
  for (let i = 0; i < 7; i++) {
    setFunc(size - 1 - i, 8, false);
  }
  setFunc(size - 8, 8, true);

  // Version info for v >= 7
  if (version >= 7) {
    const vBits = computeVersionBits(version);
    for (let i = 0; i < 18; i++) {
      const dark = ((vBits >>> i) & 1) === 1;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setFunc(a, b, dark);
      setFunc(b, a, dark);
    }
  }

  // Place data bits in upward/downward 2-column zigzag
  let bitIdx = 0;
  const totalBits = codewords.length * 8;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    const upward = ((right + 1) & 2) === 0;
    for (let vert = 0; vert < size; vert++) {
      const r = upward ? size - 1 - vert : vert;
      for (let j = 0; j < 2; j++) {
        const c = right - j;
        if (isFunc[r * size + c]) continue;
        let dark = false;
        if (bitIdx < totalBits) {
          dark = ((codewords[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1) === 1;
          bitIdx++;
        }
        baseModules[r * size + c] = dark ? 1 : 0;
      }
    }
  }

  // Pick lowest-penalty mask (EC Level H format indicator = 0b10)
  let bestModules = null;
  let bestPenalty = Infinity;
  for (let mask = 0; mask < 8; mask++) {
    const candidate = new Uint8Array(baseModules);
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (!isFunc[r * size + c] && applyMaskBit(mask, r, c)) {
          candidate[r * size + c] ^= 1;
        }
      }
    }
    const fBits = computeFormatBits(0b10, mask);
    // Copy 1 (around top-left finder): bits 14..7 along row 8, bits 6..0 up col 8
    for (let i = 0; i <= 5; i++) candidate[8 * size + i] = (fBits >>> (14 - i)) & 1;
    candidate[8 * size + 7] = (fBits >>> 8) & 1;
    candidate[8 * size + 8] = (fBits >>> 7) & 1;
    candidate[7 * size + 8] = (fBits >>> 6) & 1;
    for (let i = 0; i <= 5; i++) candidate[i * size + 8] = (fBits >>> i) & 1;

    // Copy 2: bits 14..8 up col 8 beside bottom-left finder, dark module at (size-8, 8),
    // and bits 7..0 across row 8 below top-right finder
    for (let i = 0; i < 7; i++) candidate[(size - 1 - i) * size + 8] = (fBits >>> (14 - i)) & 1;
    candidate[(size - 8) * size + 8] = 1;
    for (let i = 0; i < 8; i++) candidate[8 * size + (size - 8 + i)] = (fBits >>> (7 - i)) & 1;

    const pen = evaluatePenalty(candidate, size);
    if (pen < bestPenalty) {
      bestPenalty = pen;
      bestModules = candidate;
    }
  }

  return {
    size,
    get(r, c) {
      return bestModules[r * size + c] === 1;
    },
  };
}

function isInFinderPattern(row, col, size) {
  const inTop = row < FINDER_SIZE;
  const inBottom = row >= size - FINDER_SIZE;
  const inLeft = col < FINDER_SIZE;
  const inRight = col >= size - FINDER_SIZE;
  return (inTop && inLeft) || (inTop && inRight) || (inBottom && inLeft);
}

function fmt(n) {
  return Number(n.toFixed(3)).toString();
}

function roundedSquareSubpath(x, y, size, radius) {
  const r = Math.min(radius, size / 2);
  const s = fmt(size - 2 * r);
  const rf = fmt(r);
  return (
    `M${fmt(x + r)},${fmt(y)}h${s}` +
    `a${rf},${rf} 0 0 1 ${rf},${rf}v${s}` +
    `a${rf},${rf} 0 0 1 -${rf},${rf}h-${s}` +
    `a${rf},${rf} 0 0 1 -${rf},-${rf}v-${s}` +
    `a${rf},${rf} 0 0 1 ${rf},-${rf}z`
  );
}

function escapeXml(text) {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function buildStyledQrModel(value, options = {}) {
  const trimmed = typeof value === "string" ? value.trim() : "";
  if (!trimmed) {
    throw new Error("QR code value cannot be empty");
  }

  const quietZone = Math.max(0, Math.floor(options.quietZone ?? 4));
  const modules = encodeByteModeLevelH(trimmed);
  const size = modules.size;

  const rawSpan = Math.min(9, Math.max(5, Math.floor(size * 0.22)));
  const moduleSpan = rawSpan % 2 === 0 ? rawSpan - 1 : rawSpan;
  const startModule = Math.floor((size - moduleSpan) / 2);
  const endModule = startModule + moduleSpan;

  const finders = [
    { row: 0, col: 0 },
    { row: 0, col: size - FINDER_SIZE },
    { row: size - FINDER_SIZE, col: 0 },
  ];

  const moduleInset = 0.06;
  const moduleDrawSize = 1 - moduleInset * 2;
  const moduleRadius = 0.26;
  const pathParts = [];

  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      if (!modules.get(row, col)) continue;
      if (isInFinderPattern(row, col, size)) continue;
      if (
        row >= startModule &&
        row < endModule &&
        col >= startModule &&
        col < endModule
      ) {
        continue;
      }

      pathParts.push(
        roundedSquareSubpath(
          quietZone + col + moduleInset,
          quietZone + row + moduleInset,
          moduleDrawSize,
          moduleRadius
        )
      );
    }
  }

  return {
    value: trimmed,
    size,
    quietZone,
    viewBoxSize: size + quietZone * 2,
    finders,
    dataPath: pathParts.join(""),
    dataModuleCount: pathParts.length,
    logoBox: {
      x: quietZone + startModule,
      y: quietZone + startModule,
      size: moduleSpan,
      startModule,
      moduleSpan,
    },
  };
}

function renderBrandShieldMarkup() {
  return [
    `<path d="M32 2.5 57 10.8V30C57 45.5 46.5 55.5 32 61.5 17.5 55.5 7 45.5 7 30V10.8Z" fill="${QR_PALETTE.accent}"/>`,
    `<path d="M32 6.8 52.5 13.6V30C52.5 43 44 51.5 32 56.8 20 51.5 11.5 43 11.5 30V13.6Z" fill="${QR_PALETTE.accentMid}"/>`,
    `<path d="M11.5 23V30C11.5 43 20 51.5 32 56.8Z" fill="${QR_PALETTE.accentDeep}"/>`,
    `<path d="M32 6.8 52.5 13.6V30C52.5 43 44 51.5 32 56.8 20 51.5 11.5 43 11.5 30V13.6Z" fill="none" stroke="#FFFFFF" stroke-width="1.8" stroke-linejoin="round"/>`,
    `<path d="M23 24C29 24 27 17.5 33 17.5M23 24C31 24 33 29.5 40 29.5" fill="none" stroke="#FFFFFF" stroke-width="2.4" stroke-linecap="round"/>`,
    `<g fill="${QR_PALETTE.accent}" stroke="#FFFFFF" stroke-width="2.4">`,
    `<rect x="11.5" y="21" width="11.5" height="6" rx="3"/>`,
    `<rect x="33" y="14.5" width="15" height="6" rx="3"/>`,
    `<rect x="40" y="26.5" width="9.5" height="6" rx="3"/>`,
    `</g>`,
    `<g stroke="#FFFFFF" stroke-width="1.8">`,
    `<rect x="22.5" y="40.5" width="5.5" height="7" rx="1.6" fill="#1FB872"/>`,
    `<rect x="29.5" y="34" width="6.5" height="19" rx="1.6" fill="#F59A1B"/>`,
    `<rect x="37.5" y="39.5" width="5.5" height="8" rx="1.6" fill="#3B3FC4"/>`,
    `</g>`,
  ].join("");
}

function renderStyledQrSvg(value, options = {}) {
  const model = buildStyledQrModel(value, {
    quietZone: options.quietZone ?? 4,
  });
  const pixelSize = options.pixelSize ?? 512;
  const vb = model.viewBoxSize;

  const findersSvg = model.finders
    .map(({ row, col }) => {
      const x = model.quietZone + col;
      const y = model.quietZone + row;
      return [
        "<g>",
        `<rect x="${x}" y="${y}" width="7" height="7" rx="1.65" fill="${QR_PALETTE.ink}"/>`,
        `<rect x="${x + 1}" y="${y + 1}" width="5" height="5" rx="1.05" fill="${QR_PALETTE.background}"/>`,
        `<rect x="${x + 2}" y="${y + 2}" width="3" height="3" rx="0.72" fill="${QR_PALETTE.accent}"/>`,
        "</g>",
      ].join("");
    })
    .join("");

  const badgeInset = 0.25;
  const badgeX = model.logoBox.x + badgeInset;
  const badgeY = model.logoBox.y + badgeInset;
  const badgeSize = model.logoBox.size - badgeInset * 2;
  const shieldSize = badgeSize * 0.74;
  const shieldOffset = (badgeSize - shieldSize) / 2;
  const shieldScale = shieldSize / 64;

  const titleMarkup = options.title
    ? `<title>${escapeXml(options.title)}</title>`
    : "";

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${pixelSize}" height="${pixelSize}" viewBox="0 0 ${vb} ${vb}" fill="none" role="img">`,
    titleMarkup,
    `<rect width="${vb}" height="${vb}" fill="${QR_PALETTE.background}"/>`,
    `<path d="${model.dataPath}" fill="${QR_PALETTE.ink}"/>`,
    findersSvg,
    "<g>",
    `<rect x="${fmt(badgeX)}" y="${fmt(badgeY)}" width="${fmt(badgeSize)}" height="${fmt(badgeSize)}" rx="${fmt(badgeSize * 0.24)}" fill="${QR_PALETTE.background}" stroke="${QR_PALETTE.badgeRing}" stroke-width="0.22"/>`,
    `<g transform="translate(${fmt(badgeX + shieldOffset)} ${fmt(badgeY + shieldOffset)}) scale(${fmt(shieldScale)})">`,
    renderBrandShieldMarkup(),
    "</g>",
    "</g>",
    "</svg>",
  ].join("");
}

function buildQrFilenameBase(instanceName) {
  const slug = String(instanceName || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return `${slug || "instance"}-qr`;
}

function resolveInstanceQrUrl(baseUrlRaw, rawPath) {
  if (typeof baseUrlRaw !== "string" || !baseUrlRaw.trim()) return null;
  let base;
  try {
    base = new URL(baseUrlRaw.trim());
  } catch {
    return null;
  }
  if (base.protocol !== "https:" && base.protocol !== "http:") {
    return null;
  }

  const trimmedPath = typeof rawPath === "string" ? rawPath.trim() : "";
  if (!trimmedPath) {
    return base.href.replace(/\/+$/, "");
  }
  if (
    !trimmedPath.startsWith("/") ||
    trimmedPath.startsWith("//") ||
    /[\r\n]/.test(trimmedPath)
  ) {
    return null;
  }

  try {
    const resolved = new URL(trimmedPath, base);
    if (resolved.origin !== base.origin) return null;
    return resolved.href.replace(/\/+$/, "");
  } catch {
    return null;
  }
}

module.exports = {
  QR_PALETTE,
  encodeByteModeLevelH,
  buildStyledQrModel,
  renderStyledQrSvg,
  buildQrFilenameBase,
  resolveInstanceQrUrl,
};
