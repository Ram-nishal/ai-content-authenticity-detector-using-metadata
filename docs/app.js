const SELECTED_TAGS = [
  "Make",
  "Model",
  "Software",
  "DateTime",
  "ExifImageWidth",
  "ExifImageHeight",
  "Orientation",
  "ColorSpace",
];

const SAMPLE_PRESETS = {
  dslr: {
    name: "Canon EOS R5 (Sample DSLR)",
    metadata: {
      Make: "Canon",
      Model: "Canon EOS R5",
      Software: "Adobe Photoshop Lightroom Classic 13.0",
      DateTime: "2026:01:14 16:42:10",
      ExifImageWidth: 8192,
      ExifImageHeight: 5464,
      Orientation: 1,
      ColorSpace: 1,
    },
  },
  smartphone: {
    name: "iPhone 15 Pro (Sample Phone)",
    metadata: {
      Make: "Apple",
      Model: "iPhone 15 Pro",
      Software: "17.4.1",
      DateTime: "2026:02:02 10:15:33",
      ExifImageWidth: 4032,
      ExifImageHeight: 3024,
      Orientation: 1,
      ColorSpace: 65535,
    },
  },
  ai_clean: {
    name: "Midjourney / Flux Export (No EXIF)",
    metadata: {
      Make: null,
      Model: null,
      Software: null,
      DateTime: null,
      ExifImageWidth: null,
      ExifImageHeight: null,
      Orientation: null,
      ColorSpace: null,
    },
  },
  ai_software: {
    name: "Stable Diffusion PNG (Software Tag)",
    metadata: {
      Make: null,
      Model: null,
      Software: "AUTOMATIC1111 Stable Diffusion WebUI",
      DateTime: null,
      ExifImageWidth: 1024,
      ExifImageHeight: 1024,
      Orientation: null,
      ColorSpace: null,
    },
  },
};

let loadedModel = null;

async function loadModel() {
  if (loadedModel) return loadedModel;
  const res = await fetch("./model.json");
  if (!res.ok) {
    throw new Error(`Failed to load model.json (${res.status})`);
  }
  loadedModel = await res.json();
  return loadedModel;
}

function createEmptyMetadata() {
  const meta = {};
  for (const tag of SELECTED_TAGS) meta[tag] = null;
  return meta;
}

function readAscii(view, offset, length) {
  let out = "";
  const end = Math.min(offset + length, view.byteLength);
  for (let i = offset; i < end; i++) {
    const code = view.getUint8(i);
    if (code === 0) break;
    out += String.fromCharCode(code);
  }
  const trimmed = out.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function parseTiffExif(view, tiffStart) {
  const meta = createEmptyMetadata();
  if (tiffStart + 8 > view.byteLength) return meta;

  const byteOrder = view.getUint16(tiffStart, false);
  let littleEndian;
  if (byteOrder === 0x4949) {
    littleEndian = true; // II
  } else if (byteOrder === 0x4d4d) {
    littleEndian = false; // MM
  } else {
    return meta;
  }

  if (view.getUint16(tiffStart + 2, littleEndian) !== 0x002a) {
    return meta;
  }

  const firstIfdOffset = view.getUint32(tiffStart + 4, littleEndian);
  const typeSizes = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 };

  function readIfdValue(entryOffset, type, count) {
    const unitSize = typeSizes[type] || 1;
    const totalBytes = unitSize * count;
    const valueFieldOffset = entryOffset + 8;
    const dataOffset =
      totalBytes <= 4
        ? valueFieldOffset
        : tiffStart + view.getUint32(valueFieldOffset, littleEndian);

    if (dataOffset < 0 || dataOffset >= view.byteLength) return null;

    if (type === 2) {
      return readAscii(view, dataOffset, count);
    }
    if (type === 3 && dataOffset + 2 <= view.byteLength) {
      return view.getUint16(dataOffset, littleEndian);
    }
    if (type === 4 && dataOffset + 4 <= view.byteLength) {
      return view.getUint32(dataOffset, littleEndian);
    }
    return null;
  }

  function parseIfd(ifdRelativeOffset, tagMap) {
    const ifdOffset = tiffStart + ifdRelativeOffset;
    if (ifdOffset + 2 > view.byteLength) return {};
    const entryCount = view.getUint16(ifdOffset, littleEndian);
    const found = {};

    for (let i = 0; i < entryCount; i++) {
      const entryOffset = ifdOffset + 2 + i * 12;
      if (entryOffset + 12 > view.byteLength) break;

      const tagId = view.getUint16(entryOffset, littleEndian);
      const type = view.getUint16(entryOffset + 2, littleEndian);
      const count = view.getUint32(entryOffset + 4, littleEndian);

      if (tagId === 0x8769) {
        found._exifIfdOffset = readIfdValue(entryOffset, type, count);
      } else if (tagMap[tagId]) {
        found[tagMap[tagId]] = readIfdValue(entryOffset, type, count);
      }
    }
    return found;
  }

  const ifd0Tags = {
    0x010f: "Make",
    0x0110: "Model",
    0x0112: "Orientation",
    0x0131: "Software",
    0x0132: "DateTime",
  };

  const exifIfdTags = {
    0x9003: "DateTimeOriginal",
    0xa001: "ColorSpace",
    0xa002: "ExifImageWidth",
    0xa003: "ExifImageHeight",
  };

  const ifd0 = parseIfd(firstIfdOffset, ifd0Tags);
  for (const key of ["Make", "Model", "Orientation", "Software", "DateTime"]) {
    if (ifd0[key] !== undefined && ifd0[key] !== null) {
      meta[key] = ifd0[key];
    }
  }

  if (typeof ifd0._exifIfdOffset === "number") {
    const exifIfd = parseIfd(ifd0._exifIfdOffset, exifIfdTags);
    if (meta.DateTime === null && exifIfd.DateTimeOriginal) {
      meta.DateTime = exifIfd.DateTimeOriginal;
    }
    for (const key of ["ColorSpace", "ExifImageWidth", "ExifImageHeight"]) {
      if (exifIfd[key] !== undefined && exifIfd[key] !== null) {
        meta[key] = exifIfd[key];
      }
    }
  }

  return meta;
}

function parseJpegExif(view) {
  let offset = 2; // Skip SOI 0xFFD8
  while (offset + 4 <= view.byteLength) {
    if (view.getUint8(offset) !== 0xff) break;
    const marker = view.getUint8(offset + 1);
    if (marker === 0xda || marker === 0xd9) break; // SOS / EOI
    if (marker === 0x00 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2;
      continue;
    }
    const segmentLength = view.getUint16(offset + 2, false);
    if (segmentLength < 2) break;

    if (marker === 0xe1 && offset + 10 <= view.byteLength) {
      const header = readAscii(view, offset + 4, 6);
      if (header === "Exif") {
        return parseTiffExif(view, offset + 10);
      }
    }
    offset += 2 + segmentLength;
  }
  return createEmptyMetadata();
}

function parsePngMetadata(view) {
  const meta = createEmptyMetadata();
  let offset = 8; // Skip PNG signature
  while (offset + 8 <= view.byteLength) {
    const length = view.getUint32(offset, false);
    const type = readAscii(view, offset + 4, 4);
    const dataStart = offset + 8;
    if (dataStart + length > view.byteLength) break;

    if (type === "eXIf") {
      return parseTiffExif(view, dataStart);
    }
    if (type === "tEXt") {
      const raw = new Uint8Array(view.buffer, view.byteOffset + dataStart, length);
      const nullIdx = raw.indexOf(0);
      if (nullIdx > 0) {
        const key = new TextDecoder().decode(raw.slice(0, nullIdx));
        const val = new TextDecoder().decode(raw.slice(nullIdx + 1)).trim();
        if (key.toLowerCase() === "software" && val) {
          meta.Software = val;
        }
      }
    }
    if (type === "IEND") break;
    offset += 12 + length;
  }
  return meta;
}

function extractMetadataFromBuffer(arrayBuffer) {
  const view = new DataView(arrayBuffer);
  if (view.byteLength < 12) return createEmptyMetadata();

  // JPEG: FF D8
  if (view.getUint16(0, false) === 0xffd8) {
    return parseJpegExif(view);
  }
  // PNG: 89 50 4E 47
  if (view.getUint32(0, false) === 0x89504e47) {
    return parsePngMetadata(view);
  }
  // TIFF: II* or MM*
  const firstTwo = view.getUint16(0, false);
  if (firstTwo === 0x4949 || firstTwo === 0x4d4d) {
    return parseTiffExif(view, 0);
  }

  return createEmptyMetadata();
}

function metadataToFeatures(metadata) {
  return {
    has_make: metadata.Make !== null ? 1 : 0,
    has_model: metadata.Model !== null ? 1 : 0,
    has_software: metadata.Software !== null ? 1 : 0,
    has_datetime: metadata.DateTime !== null ? 1 : 0,
    has_orientation: metadata.Orientation !== null ? 1 : 0,
    has_colorspace: metadata.ColorSpace !== null ? 1 : 0,
    width: Number(metadata.ExifImageWidth) || 0,
    height: Number(metadata.ExifImageHeight) || 0,
  };
}

function predictRandomForest(model, features) {
  const vector = model.features.map((name) => Number(features[name]) || 0);
  let probAiSum = 0;

  for (const tree of model.trees) {
    let idx = 0;
    while (true) {
      const node = tree[idx];
      const featureIdx = node[0];
      if (featureIdx === -1) {
        probAiSum += node[4];
        break;
      }
      const threshold = node[1];
      idx = vector[featureIdx] <= threshold ? node[2] : node[3];
    }
  }

  const probAi = probAiSum / model.trees.length;
  const probReal = 1 - probAi;
  const isAi = probAi >= 0.5;

  return {
    label: isAi ? "AI Generated" : "Real Image",
    isAi,
    probAi,
    probReal,
    confidence: isAi ? probAi : probReal,
  };
}

function renderResults(sourceName, metadata, features, prediction) {
  const emptyState = document.getElementById("empty-state");
  const resultsEl = document.getElementById("results-content");
  emptyState.style.display = "none";
  resultsEl.style.display = "block";

  const verdictBox = document.getElementById("verdict-box");
  verdictBox.className = `verdict-box ${prediction.isAi ? "ai" : "real"}`;
  document.getElementById("verdict-title").textContent = prediction.label;
  document.getElementById("confidence-pill").textContent = `${(
    prediction.confidence * 100
  ).toFixed(1)}% confidence`;
  document.getElementById("bar-fill").style.width = `${(
    prediction.confidence * 100
  ).toFixed(1)}%`;

  const presentCount = SELECTED_TAGS.filter((t) => metadata[t] !== null).length;
  document.getElementById(
    "verdict-note"
  ).textContent = `${sourceName} — ${presentCount} of ${SELECTED_TAGS.length} EXIF metadata fields detected (AI probability: ${(
    prediction.probAi * 100
  ).toFixed(1)}%).`;

  const tbody = document.getElementById("metadata-tbody");
  tbody.innerHTML = "";
  for (const tag of SELECTED_TAGS) {
    const val = metadata[tag];
    const tr = document.createElement("tr");
    const tdTag = document.createElement("td");
    tdTag.textContent = tag;

    const tdVal = document.createElement("td");
    tdVal.className = "mono";
    if (val !== null) {
      tdVal.textContent = String(val);
    } else {
      tdVal.innerHTML = '<span class="tag-missing">Missing</span>';
    }

    const tdStatus = document.createElement("td");
    tdStatus.innerHTML =
      val !== null
        ? '<span class="tag-present">Present</span>'
        : '<span class="tag-missing">—</span>';

    tr.append(tdTag, tdVal, tdStatus);
    tbody.appendChild(tr);
  }

  const pillsEl = document.getElementById("feature-pills");
  pillsEl.innerHTML = "";
  for (const [key, val] of Object.entries(features)) {
    const pill = document.createElement("span");
    const active = val > 0;
    pill.className = `feature-pill ${active ? "active" : ""}`;
    pill.textContent = `${key}: ${val}`;
    pillsEl.appendChild(pill);
  }
}

async function analyzeFile(file) {
  const model = await loadModel();
  const buffer = await file.arrayBuffer();
  const metadata = extractMetadataFromBuffer(buffer);
  const features = metadataToFeatures(metadata);
  const prediction = predictRandomForest(model, features);

  const previewWrap = document.getElementById("preview-wrap");
  const previewImg = document.getElementById("preview-img");
  const fileMeta = document.getElementById("file-meta");

  previewImg.src = URL.createObjectURL(file);
  fileMeta.textContent = `${file.name} • ${(file.size / 1024).toFixed(1)} KB`;
  previewWrap.classList.add("visible");

  renderResults(file.name, metadata, features, prediction);
}

async function runSample(presetKey) {
  const preset = SAMPLE_PRESETS[presetKey];
  if (!preset) return;
  const model = await loadModel();
  const features = metadataToFeatures(preset.metadata);
  const prediction = predictRandomForest(model, features);

  document.getElementById("preview-wrap").classList.remove("visible");
  renderResults(preset.name, preset.metadata, features, prediction);
}

document.addEventListener("DOMContentLoaded", () => {
  const dropzone = document.getElementById("dropzone");
  const fileInput = document.getElementById("file-input");

  dropzone.addEventListener("click", () => fileInput.click());

  dropzone.addEventListener("dragover", (e) => {
    e.preventDefault();
    dropzone.classList.add("dragover");
  });

  dropzone.addEventListener("dragleave", () => {
    dropzone.classList.remove("dragover");
  });

  dropzone.addEventListener("drop", (e) => {
    e.preventDefault();
    dropzone.classList.remove("dragover");
    const file = e.dataTransfer.files[0];
    if (file) analyzeFile(file);
  });

  fileInput.addEventListener("change", (e) => {
    const file = e.target.files[0];
    if (file) analyzeFile(file);
  });

  document.querySelectorAll("[data-sample]").forEach((btn) => {
    btn.addEventListener("click", () => runSample(btn.dataset.sample));
  });

  loadModel().catch((err) => {
    console.error(err);
  });
});
