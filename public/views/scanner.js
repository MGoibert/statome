/**
 * StaTome — Ajout : scanner de code-barres (caméra en direct, ZBar WASM, détecteur natif, photo).
 * Scripts classiques à portée globale partagée avec views/add-book.js et views/add-search.js.
 */
let cameraSlowTimer = null;
let zbarLiveInterval = null;
let activeMediaStream = null;
let cachedZbarScanner = null;
let cachedNativeDetector = null;
let liveHwZoomActive = false;

async function getConfiguredZbarScanner() {
  if (cachedZbarScanner) return cachedZbarScanner;
  if (typeof zbarWasm === "undefined") {
    await loadScriptOnce("/zbar-wasm.js?v=dev");
  }
  if (typeof zbarWasm === "undefined" || !zbarWasm.ZBarScanner) return null;
  try {
    const sc = await zbarWasm.ZBarScanner.create();
    const ST = zbarWasm.ZBarSymbolType;
    const CT = zbarWasm.ZBarConfigType;
    sc.setConfig(ST.ZBAR_NONE, CT.ZBAR_CFG_ENABLE, 0);
    sc.setConfig(ST.ZBAR_EAN13, CT.ZBAR_CFG_ENABLE, 1);
    sc.setConfig(ST.ZBAR_ISBN13, CT.ZBAR_CFG_ENABLE, 1);
    sc.setConfig(ST.ZBAR_ISBN10, CT.ZBAR_CFG_ENABLE, 1);
    sc.setConfig(ST.ZBAR_EAN8, CT.ZBAR_CFG_ENABLE, 1);
    sc.setConfig(ST.ZBAR_UPCA, CT.ZBAR_CFG_ENABLE, 1);
    sc.setConfig(ST.ZBAR_UPCE, CT.ZBAR_CFG_ENABLE, 1);
    sc.setConfig(ST.ZBAR_NONE, CT.ZBAR_CFG_X_DENSITY, 2);
    sc.setConfig(ST.ZBAR_NONE, CT.ZBAR_CFG_Y_DENSITY, 2);
    if (CT.ZBAR_CFG_TEST_INVERTED !== undefined) {
      sc.setConfig(ST.ZBAR_NONE, CT.ZBAR_CFG_TEST_INVERTED, 1);
    }
    sc.enableCache(false);
    cachedZbarScanner = sc;
    return sc;
  } catch (e) {
    console.warn("ZBar init error:", e);
    return null;
  }
}

function getNativeBarcodeDetector() {
  if (cachedNativeDetector) return cachedNativeDetector;
  try {
    if (typeof window.BarcodeDetector !== "undefined") {
      cachedNativeDetector = new window.BarcodeDetector({
        formats: ["ean_13", "ean_8", "upc_a", "upc_e"]
      });
      return cachedNativeDetector;
    }
  } catch {}
  return null;
}

function extractValidIsbn(raw) {
  const digits = String(raw || "").replace(/[^0-9Xx]/g, "").toUpperCase();
  if (digits.length === 13 && (digits.startsWith("978") || digits.startsWith("979") || digits.startsWith("977") || digits.startsWith("378"))) return digits;
  if (digits.length === 10) return digits;
  const m13 = digits.match(/((?:97[789]|378)\d{10})/);
  if (m13) return m13[1];
  return null;
}

function rgbaToGrayBuffer(rgba, stretchContrast = false) {
  const len = rgba.length >> 2;
  const gray = new Uint8Array(len);
  let minL = 255;
  let maxL = 0;
  for (let i = 0, p = 0; i < len; i++, p += 4) {
    const l = (rgba[p] * 77 + rgba[p + 1] * 150 + rgba[p + 2] * 29) >> 8;
    gray[i] = l;
    if (stretchContrast) {
      if (l < minL) minL = l;
      if (l > maxL) maxL = l;
    }
  }
  if (stretchContrast && maxL - minL > 20) {
    const low = minL + ((maxL - minL) * 0.08);
    const high = maxL - ((maxL - minL) * 0.08);
    const span = Math.max(1, high - low);
    for (let i = 0; i < len; i++) {
      const v = ((gray[i] - low) * 255) / span;
      gray[i] = v <= 0 ? 0 : v >= 255 ? 255 : v | 0;
    }
  }
  return gray;
}

async function decodeCanvasForIsbn(canvas, zbarScanner, nativeDetector) {
  const w = canvas.width;
  const h = canvas.height;
  if (!w || !h) return { isbn: null, raw: "" };
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const imgData = ctx.getImageData(0, 0, w, h);
  let lastRaw = "";

  if (zbarScanner && typeof zbarWasm !== "undefined") {
    // 1. Luminance brute
    const gray1 = rgbaToGrayBuffer(imgData.data, false);
    const syms1 = await zbarWasm.scanGrayBuffer(gray1.buffer, w, h, zbarScanner).catch(() => []);
    for (const s of syms1 || []) {
      const val = s.decode();
      if (val) lastRaw = val;
      const isbn = extractValidIsbn(val);
      if (isbn) return { isbn, raw: val };
    }
    // 2. Luminance à contraste normalisé (très efficace sur couvertures brillantes / faible lumière)
    const gray2 = rgbaToGrayBuffer(imgData.data, true);
    const syms2 = await zbarWasm.scanGrayBuffer(gray2.buffer, w, h, zbarScanner).catch(() => []);
    for (const s of syms2 || []) {
      const val = s.decode();
      if (val) lastRaw = val;
      const isbn = extractValidIsbn(val);
      if (isbn) return { isbn, raw: val };
    }
  }

  if (nativeDetector) {
    const hits = await nativeDetector.detect(canvas).catch(() => []);
    for (const hit of hits || []) {
      if (hit && hit.rawValue) {
        lastRaw = hit.rawValue;
        const isbn = extractValidIsbn(hit.rawValue);
        if (isbn) return { isbn, raw: hit.rawValue };
      }
    }
  }

  return { isbn: null, raw: lastRaw };
}

window.setCameraZoom = async function (z) {
  state.cameraZoom = Number(z) || 1;
  document.querySelectorAll(".cam-zoom-btn").forEach((btn) => {
    const bz = Number(btn.getAttribute("data-zoom"));
    btn.classList.toggle("btn-primary", bz === state.cameraZoom);
  });
  const video = document.getElementById("live-barcode-video");
  if (!video) return;
  liveHwZoomActive = false;
  try {
    const track = activeMediaStream && activeMediaStream.getVideoTracks && activeMediaStream.getVideoTracks()[0];
    if (track && track.getCapabilities) {
      const caps = track.getCapabilities();
      if (caps && caps.zoom) {
        const targetZoom = Math.min(caps.zoom.max || state.cameraZoom, Math.max(caps.zoom.min || 1, state.cameraZoom));
        await track.applyConstraints({ advanced: [{ zoom: targetZoom }] });
        liveHwZoomActive = true;
      }
    }
  } catch {}
  video.style.transition = "transform 0.2s ease";
  video.style.transformOrigin = "center center";
  video.style.transform = liveHwZoomActive ? "scale(1)" : `scale(${state.cameraZoom})`;
};

window.toggleCameraTorch = async function () {
  const track = activeMediaStream && activeMediaStream.getVideoTracks && activeMediaStream.getVideoTracks()[0];
  if (!track) return;
  const next = !state.cameraTorch;
  try {
    await track.applyConstraints({ advanced: [{ torch: next }] });
    state.cameraTorch = next;
    const btn = document.getElementById("cam-torch-btn");
    if (btn) btn.classList.toggle("btn-warning", next);
  } catch {}
};

window.cycleRearCamera = async function () {
  if (!state.rearCameras || state.rearCameras.length < 2) return;
  state.rearCameraIdx = (state.rearCameraIdx + 1) % state.rearCameras.length;
  const targetDev = state.rearCameras[state.rearCameraIdx];
  await openCameraStreamWithDevice(targetDev ? targetDev.deviceId : null);
  const btn = document.getElementById("cam-lens-btn");
  if (btn) btn.textContent = `🔄 Objectif (${state.rearCameraIdx + 1}/${state.rearCameras.length})`;
};

function stopActiveMediaStreamOnly() {
  if (activeMediaStream) {
    try {
      activeMediaStream.getTracks().forEach((t) => {
        try { t.stop(); } catch {}
      });
    } catch {}
    activeMediaStream = null;
  }
}

async function openCameraStreamWithDevice(explicitDeviceId = null) {
  stopActiveMediaStreamOnly();
  state.cameraTorch = false;
  state.cameraHasTorch = false;
  liveHwZoomActive = false;

  const attempts = [];
  if (explicitDeviceId) {
    attempts.push({
      audio: false,
      video: { deviceId: { exact: explicitDeviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }
    });
    attempts.push({
      audio: false,
      video: { deviceId: { exact: explicitDeviceId } }
    });
  } else {
    attempts.push({
      audio: false,
      video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } }
    });
    attempts.push({
      audio: false,
      video: { facingMode: "environment" }
    });
    attempts.push({ audio: false, video: true });
  }

  let lastErr = null;
  for (const c of attempts) {
    try {
      activeMediaStream = await navigator.mediaDevices.getUserMedia(c);
      break;
    } catch (e) {
      lastErr = e;
    }
  }
  if (!activeMediaStream) throw lastErr || new Error("Impossible d'ouvrir le flux vidéo");

  const video = document.getElementById("live-barcode-video");
  if (!video) throw new Error("Élément vidéo introuvable");
  video.srcObject = activeMediaStream;
  video.setAttribute("playsinline", "true");
  video.muted = true;
  await video.play();

  const track = activeMediaStream.getVideoTracks()[0];
  if (track) {
    try {
      const caps = track.getCapabilities ? track.getCapabilities() : {};
      if (caps && Array.isArray(caps.focusMode) && caps.focusMode.includes("continuous")) {
        await track.applyConstraints({ advanced: [{ focusMode: "continuous" }] }).catch(() => {});
      }
      state.cameraHasTorch = Boolean(caps && caps.torch);
      const torchBtn = document.getElementById("cam-torch-btn");
      if (torchBtn) torchBtn.style.display = state.cameraHasTorch ? "inline-flex" : "none";
    } catch {}

    // Liste les objectifs arrière pour permettre le changement d'objectif en 1 clic si nécessaire
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const vids = devices.filter((d) => d.kind === "videoinput");
      const rears = vids.filter((d) => !/\b(front|user|selfie|facetime|avant)\b/i.test(d.label || ""));
      state.rearCameras = rears.length > 0 ? rears : vids;
      const curSettings = track.getSettings ? track.getSettings() : {};
      if (curSettings.deviceId) {
        const idx = state.rearCameras.findIndex((d) => d.deviceId === curSettings.deviceId);
        if (idx >= 0) state.rearCameraIdx = idx;
      }
      const lensBtn = document.getElementById("cam-lens-btn");
      if (lensBtn) {
        lensBtn.style.display = state.rearCameras.length > 1 ? "inline-flex" : "none";
        lensBtn.textContent = `🔄 Objectif (${state.rearCameraIdx + 1}/${state.rearCameras.length})`;
      }
    } catch {}
  }

  if (state.cameraZoom !== 1) {
    await window.setCameraZoom(state.cameraZoom);
  }
}

function formatCameraError(err) {
  const ua = navigator.userAgent || "";
  const isInApp = /FBAN|FBAV|Instagram|WhatsApp|Snapchat|Line|MicroMessenger|TikTok/i.test(ua);
  const name = (err && err.name) || "";
  const msg = (err && err.message) || String(err || "");

  if (isInApp) {
    return {
      title: "Navigateur intégré détecté (WhatsApp / Instagram...)",
      hint: "Les navigateurs intégrés aux messageries bloquent souvent l'appareil photo. Ouvre ce lien directement dans Safari (iPhone) ou Chrome (Android).",
      tech: name || msg
    };
  }
  if (typeof window !== "undefined" && !window.isSecureContext) {
    return {
      title: "Connexion non sécurisée",
      hint: "L'accès à la caméra nécessite une adresse en HTTPS.",
      tech: name || msg
    };
  }
  if (/NotAllowedError|PermissionDenied/i.test(name + " " + msg)) {
    return {
      title: "Accès à la caméra refusé",
      hint: "Autorise la caméra dans les réglages de Safari / Chrome (icône cadenas ou « Aa » dans la barre d'adresse), puis réessaie.",
      tech: name || msg
    };
  }
  if (/NotFoundError|DevicesNotFound/i.test(name + " " + msg)) {
    return {
      title: "Aucune caméra détectée",
      hint: "Ton appareil ne semble pas exposer de caméra compatible au navigateur.",
      tech: name || msg
    };
  }
  if (/NotReadableError|TrackStartError|AbortError/i.test(name + " " + msg)) {
    return {
      title: "Caméra déjà utilisée",
      hint: "Une autre application utilise peut-être déjà la caméra. Ferme-la et réessaie.",
      tech: name || msg
    };
  }
  return {
    title: "Impossible de démarrer la caméra",
    hint: "Essaie de recharger la page, d'ouvrir l'app dans Safari/Chrome, ou utilise la recherche par titre.",
    tech: name ? `${name}: ${msg}` : msg
  };
}

window.startBarcodeCamera = async function () {
  isProcessingScan = false;
  state.cameraActive = true;
  state.cameraZoom = 1;
  state.cameraTorch = false;
  state.cameraError = null;
  state.cameraSlowHint = false;
  if (cameraSlowTimer) clearTimeout(cameraSlowTimer);
  if (zbarLiveInterval) clearInterval(zbarLiveInterval);
  renderAddView();

  try {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error("getUserMedia non supporté par ce navigateur");
    }

    const [zbarScanner, nativeDetector] = await Promise.all([
      getConfiguredZbarScanner(),
      Promise.resolve(getNativeBarcodeDetector())
    ]);

    await openCameraStreamWithDevice(null);

    const cropCanvas = document.createElement("canvas");
    const cropCtx = cropCanvas.getContext("2d", { willReadFrequently: true });
    const fullCanvas = document.createElement("canvas");
    const fullCtx = fullCanvas.getContext("2d", { willReadFrequently: true });

    let frameBusy = false;
    let frameCount = 0;

    zbarLiveInterval = setInterval(async () => {
      if (!state.cameraActive || isProcessingScan || frameBusy) return;
      const video = document.getElementById("live-barcode-video");
      if (!video || !video.videoWidth || !video.videoHeight || video.readyState < 2) return;

      frameBusy = true;
      frameCount++;
      try {
        const vw = video.videoWidth;
        const vh = video.videoHeight;

        const statusEl = document.getElementById("scanner-live-status");
        if (statusEl && frameCount % 4 === 1) {
          const engineLbl = zbarScanner ? "ZBar C++" : (nativeDetector ? "Natif" : "ZXing");
          statusEl.textContent = `🟢 Analyse active (${vw}×${vh} • ${engineLbl})`;
        }

        // Passe 1 : Recadrage central en résolution 1:1 native du capteur (zéro perte de netteté sur les barres fines)
        const zoomDiv = (!liveHwZoomActive && state.cameraZoom > 1) ? state.cameraZoom : 1;
        const cw = Math.max(160, Math.round((vw * 0.80) / zoomDiv));
        const ch = Math.max(100, Math.round((vh * 0.48) / zoomDiv));
        const sx = Math.round((vw - cw) / 2);
        const sy = Math.round((vh - ch) / 2);
        cropCanvas.width = cw;
        cropCanvas.height = ch;
        cropCtx.drawImage(video, sx, sy, cw, ch, 0, 0, cw, ch);

        const res1 = await decodeCanvasForIsbn(cropCanvas, zbarScanner, nativeDetector);
        if (res1.isbn) {
          await window.handleDetectedIsbn(res1.isbn);
          return;
        }

        // Passe 2 : Image complète redimensionnée proprement à 960 px (si le code-barres est décentré)
        const scale = Math.min(1, 960 / Math.max(vw, vh));
        const fw = Math.max(240, Math.round(vw * scale));
        const fh = Math.max(180, Math.round(vh * scale));
        fullCanvas.width = fw;
        fullCanvas.height = fh;
        fullCtx.drawImage(video, 0, 0, vw, vh, 0, 0, fw, fh);

        const res2 = await decodeCanvasForIsbn(fullCanvas, zbarScanner, nativeDetector);
        if (res2.isbn) {
          await window.handleDetectedIsbn(res2.isbn);
          return;
        }
      } catch {} finally {
        frameBusy = false;
      }
    }, 140);

    cameraSlowTimer = setTimeout(() => {
      if (state.cameraActive && !isProcessingScan) {
        state.cameraSlowHint = true;
        const hintEl = document.getElementById("scanner-slow-hint");
        if (hintEl) hintEl.style.display = "block";
      }
    }, 7000);
  } catch (err) {
    stopActiveMediaStreamOnly();
    state.cameraActive = false;
    state.cameraSlowHint = false;
    if (cameraSlowTimer) clearTimeout(cameraSlowTimer);
    if (zbarLiveInterval) clearInterval(zbarLiveInterval);
    state.cameraError = formatCameraError(err);
    renderAddView();
  }
};

function loadImageElement(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (e) => {
      URL.revokeObjectURL(url);
      reject(e);
    };
    img.src = url;
  });
}

function buildPhotoCandidateCanvases(img) {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  const specs = [
    { crop: 1.0, maxDim: 1600, rot: 0 },
    { crop: 0.68, maxDim: 1400, rot: 0 },
    { crop: 0.45, maxDim: 1100, rot: 0 },
    { crop: 1.0, maxDim: 1400, rot: 90 },
    { crop: 0.68, maxDim: 1200, rot: 90 },
    { crop: 1.0, maxDim: 960, rot: 0 }
  ];
  const canvases = [];
  for (const sp of specs) {
    const sw = Math.round(iw * sp.crop);
    const sh = Math.round(ih * sp.crop);
    const sx = Math.round((iw - sw) / 2);
    const sy = Math.round((ih - sh) / 2);
    const scale = Math.min(1, sp.maxDim / Math.max(sw, sh));
    const dw = Math.max(120, Math.round(sw * scale));
    const dh = Math.max(120, Math.round(sh * scale));

    const c = document.createElement("canvas");
    const ctx = c.getContext("2d", { willReadFrequently: true });
    if (sp.rot === 90) {
      c.width = dh;
      c.height = dw;
      ctx.translate(c.width / 2, c.height / 2);
      ctx.rotate(Math.PI / 2);
      ctx.drawImage(img, sx, sy, sw, sh, -dw / 2, -dh / 2, dw, dh);
    } else {
      c.width = dw;
      c.height = dh;
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, dw, dh);
    }
    canvases.push(c);
  }
  return canvases;
}

window.handleBarcodePhoto = async function (event) {
  const file = event && event.target && event.target.files && event.target.files[0];
  if (!file) return;
  state.cameraError = null;
  if (state.cameraActive) {
    await window.stopBarcodeCamera();
  }
  setSyncStatus(true, "Lecture photo...");
  setAddEnrichBanner("Lecture du code-barres sur la photo...");
  try {
    const [img, zbarScanner, nativeDetector] = await Promise.all([
      loadImageElement(file),
      getConfiguredZbarScanner(),
      Promise.resolve(getNativeBarcodeDetector())
    ]);
    const candidates = buildPhotoCandidateCanvases(img);
    let foundIsbn = null;
    let lastRawCode = "";

    for (const c of candidates) {
      const res = await decodeCanvasForIsbn(c, zbarScanner, nativeDetector);
      if (res.raw) lastRawCode = res.raw;
      if (res.isbn) {
        foundIsbn = res.isbn;
        break;
      }
    }

    if (foundIsbn) {
      await window.handleDetectedIsbn(foundIsbn);
    } else if (lastRawCode) {
      setAddEnrichBanner("");
      setSyncStatus(false, "Prêt");
      state.cameraError = {
        title: "Code détecté mais ce n'est pas un ISBN de livre",
        hint: `Code lu : ${lastRawCode}. Photographie bien le code-barres commençant par 978 ou 979.`,
        tech: ""
      };
      renderAddView();
    } else {
      throw new Error("Aucun code ISBN-13 lisible trouvé sur la photo.");
    }
  } catch (err) {
    setAddEnrichBanner("");
    setSyncStatus(false, "Prêt");
    state.cameraError = {
      title: "Code-barres non détecté sur la photo",
      hint: "Prends la photo à environ 15–20 cm pour qu'elle soit bien nette et sans reflet sur les barres, ou utilise la recherche par titre.",
      tech: (err && err.message) || String(err || "")
    };
    renderAddView();
  } finally {
    if (event && event.target) event.target.value = "";
  }
};

window.stopBarcodeCamera = async function () {
  state.cameraActive = false;
  state.cameraTorch = false;
  state.cameraSlowHint = false;
  if (cameraSlowTimer) {
    clearTimeout(cameraSlowTimer);
    cameraSlowTimer = null;
  }
  if (zbarLiveInterval) {
    clearInterval(zbarLiveInterval);
    zbarLiveInterval = null;
  }
  stopActiveMediaStreamOnly();
  const video = document.getElementById("live-barcode-video");
  if (video) {
    try { video.srcObject = null; } catch {}
  }
  if (state.activeTab === "add") renderAddView();
};
