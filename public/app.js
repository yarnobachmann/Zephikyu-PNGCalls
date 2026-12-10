import { inspectGifTiming } from "./gif-timing.js?v=1";

const app = document.querySelector("#app");
document.title = "Zephikyu PNGCalls";
let sessionId = localStorage.getItem("pngcalls.sessionId") || localStorage.getItem("relay.sessionId");
const pathParts = location.pathname.split("/").filter(Boolean);
const isOverlay = pathParts[0] === "overlay" && pathParts.length >= 3;
const isJoin = pathParts[0] === "join" && pathParts.length >= 3;
let session = null;
let activeView = "overlay";
let csrfToken = null;
let discordConnection = null;
let dashboardEvents = null;
let placementEditing = false;
let selectedPlacementId = null;
let placementSnapEnabled = localStorage.getItem("pngcalls.placementSnap") !== "false";
let placementExpanded = false;
let placementEditorCleanup = null;
let savedLayouts = [];

const escapeHtml = (value = "") => String(value).replace(/[&<>'"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" })[char]);

const clamp = (value, minimum, maximum) => Math.min(maximum, Math.max(minimum, Number(value)));
const nameFontValues = ["rounded", "comic", "typewriter", "classic", "bold", "clean", "modern", "narrow", "slab", "elegant", "bubbly", "marker", "pixel", "fantasy", "spooky"];
const normalizeNameFont = (value) => nameFontValues.includes(value) ? value : "rounded";
const speakingAnimationValues = ["none", "bounce", "pulse", "shake", "glow", "sway", "float", "breathe"];
const normalizeSpeakingAnimation = (value) => speakingAnimationValues.includes(value) ? value : "none";
const speakingAnimationOptions = (selected = "bounce") => [
  ["bounce", "Bounce"], ["pulse", "Pulse"], ["shake", "Shake"], ["glow", "Glow"],
  ["sway", "Soft sway"], ["float", "Gentle float"], ["breathe", "Breathe"],
].map(([value, label]) => `<option value="${value}" ${value === selected ? "selected" : ""}>${label}</option>`).join("");
const nameFontOptions = (selected = "rounded") => [
  ["rounded", "Friendly rounded"],
  ["comic", "Handwritten"],
  ["typewriter", "Typewriter"],
  ["classic", "Classic serif"],
  ["bold", "Big and bold"],
  ["clean", "Clean sans"],
  ["modern", "Modern geometric"],
  ["narrow", "Tall condensed"],
  ["slab", "Strong slab serif"],
  ["elegant", "Elegant book serif"],
  ["bubbly", "Bubbly display"],
  ["marker", "Marker pen"],
  ["pixel", "Retro pixel"],
  ["fantasy", "Fantasy"],
  ["spooky", "Spooky"],
].map(([value, label]) => `<option value="${value}" ${value === selected ? "selected" : ""}>${label}</option>`).join("");
const namePositionPresets = {
  overlay: { x: 0, y: 0 },
  below: { x: 0, y: 8 },
  above: { x: 0, y: -38 },
  left: { x: -14, y: -32 },
  right: { x: 14, y: -32 },
};
const namePositionOptions = (selected = "current", includeCurrent = true) => [
  ...(includeCurrent ? [["current", "Keep current position"]] : []),
  ["overlay", "On the image"], ["below", "Below"], ["above", "Above"], ["left", "Left side"], ["right", "Right side"], ["hidden", "Hidden"],
].map(([value, label]) => `<option value="${value}" ${value === selected ? "selected" : ""}>${label}</option>`).join("");
const storedJson = (key, fallback = null) => {
  try { return JSON.parse(localStorage.getItem(key) || "null") ?? fallback; }
  catch { return fallback; }
};
function normalizeCrop(crop = {}) {
  return {
    zoom: clamp(crop.zoom || 1, 1, 8),
    x: clamp(crop.x ?? 50, 0, 100),
    y: clamp(crop.y ?? 50, 0, 100),
  };
}

function drawCroppedFrame(video, canvas, cropValue) {
  if (video.readyState < 2 || !video.videoWidth || !video.videoHeight) return false;
  const crop = normalizeCrop(cropValue);
  const targetAspect = canvas.width / canvas.height;
  const sourceAspect = video.videoWidth / video.videoHeight;
  const baseWidth = sourceAspect > targetAspect ? video.videoHeight * targetAspect : video.videoWidth;
  const baseHeight = sourceAspect > targetAspect ? video.videoHeight : video.videoWidth / targetAspect;
  const sourceWidth = baseWidth / crop.zoom;
  const sourceHeight = baseHeight / crop.zoom;
  const sourceX = (video.videoWidth - sourceWidth) * (crop.x / 100);
  const sourceY = (video.videoHeight - sourceHeight) * (crop.y / 100);
  canvas.getContext("2d").drawImage(video, sourceX, sourceY, sourceWidth, sourceHeight, 0, 0, canvas.width, canvas.height);
  return true;
}

function cropControlsMarkup(hidden = false) {
  return `<div id="crop-controls" class="crop-controls" ${hidden ? "hidden" : ""}>
    <div class="crop-heading"><strong>Crop camera</strong><button id="reset-crop" class="btn ghost compact" type="button">Reset</button></div>
    <label for="crop-zoom"><span>Zoom</span><output id="crop-zoom-value">1.0x</output></label><input id="crop-zoom" name="cropZoom" type="range" min="1" max="8" step="0.1" value="1" />
    <label for="crop-x"><span>Horizontal position</span><output id="crop-x-value">50%</output></label><input id="crop-x" name="cropX" type="range" min="0" max="100" step="1" value="50" />
    <label for="crop-y"><span>Vertical position</span><output id="crop-y-value">50%</output></label><input id="crop-y" name="cropY" type="range" min="0" max="100" step="1" value="50" />
  </div>`;
}

function bindCropControls(initialCrop = {}, onChange = () => {}) {
  const crop = normalizeCrop(initialCrop);
  const zoom = document.querySelector("#crop-zoom");
  const x = document.querySelector("#crop-x");
  const y = document.querySelector("#crop-y");
  zoom.value = String(crop.zoom);
  x.value = String(crop.x);
  y.value = String(crop.y);
  const current = () => normalizeCrop({ zoom: zoom.value, x: x.value, y: y.value });
  const sync = () => {
    const value = current();
    document.querySelector("#crop-zoom-value").textContent = `${value.zoom.toFixed(1)}x`;
    document.querySelector("#crop-x-value").textContent = `${value.x}%`;
    document.querySelector("#crop-y-value").textContent = `${value.y}%`;
    onChange(value);
  };
  [zoom, x, y].forEach((input) => { input.oninput = sync; });
  document.querySelector("#reset-crop").onclick = () => {
    zoom.value = "1";
    x.value = "50";
    y.value = "50";
    sync();
  };
  sync();
  return current;
}

function avatarMarkup(player) {
  const isWebcam = player.mediaMode === "webcam";
  const avatarFallback = player.useDiscordAvatar ? player.discordAvatar : null;
  const idleImage = player.idleImage || avatarFallback;
  const talkingImage = player.talkingImage || idleImage;
  const animation = normalizeSpeakingAnimation(player.speakingAnimation);
  const font = normalizeNameFont(player.nameFont);
  const positioned = player.positionX !== null && player.positionX !== undefined && player.positionY !== null && player.positionY !== undefined;
  const x = clamp(player.positionX ?? 50, 0, 100);
  const y = clamp(player.positionY ?? 50, 0, 100);
  const size = clamp(player.displaySize || 1, 0.4, 2.5);
  const nameSize = clamp(player.nameSize || 1, 0.5, 3);
  const nameX = clamp(player.nameOffsetX || 0, -100, 100);
  const nameY = clamp(player.nameOffsetY || 0, -100, 100);
  const renderedNameX = nameX * size;
  const renderedNameY = nameY * size;
  const layer = Math.round(clamp(player.displayLayer || 0, 0, 1000));
  const nameBackgroundClass = player.nameBackground === "none" ? " no-background" : "";
  return `<article class="avatar font-${font} ${positioned ? "custom-position" : ""} ${isWebcam ? "webcam" : ""} ${player.idleTransparent === false ? "idle-opaque" : ""} ${player.nameVisible === false ? "name-hidden" : ""} ${player.speaking ? "speaking" : ""} animation-${animation}" data-player-id="${escapeHtml(player.id)}" data-speaking="${player.speaking ? "true" : "false"}" style="--accent:${escapeHtml(player.accent)};--x:${x}%;--y:${y}%;--size:${size};--layer:${layer};--name-size:${nameSize};--name-x:${renderedNameX}cqw;--name-y:${renderedNameY}cqh;--name-bg:${escapeHtml(player.nameBackgroundColor || "#090305")}">
    <div class="avatar-visual">${isWebcam && player.localWebcamPreview ? `<canvas id="camera-output-preview" class="avatar-img webcam-img" width="640" height="360" aria-label="${escapeHtml(player.name)} camera preview"></canvas>` : isWebcam && player.webcamImage ? `<img class="avatar-img webcam-img" src="${escapeHtml(player.webcamImage)}?v=${Date.now()}" data-webcam-src="${escapeHtml(player.webcamImage)}" alt="${escapeHtml(player.name)} webcam" />` : idleImage ? `<img class="avatar-img avatar-img-idle" src="${escapeHtml(idleImage)}" data-source="${escapeHtml(idleImage)}" alt="" /><img class="avatar-img avatar-img-talking" src="${escapeHtml(talkingImage)}" data-source="${escapeHtml(talkingImage)}" alt="${escapeHtml(player.name)}" />` : `<div class="avatar-fallback"><span>${isWebcam ? "CAMERA" : player.speaking ? "TALK" : "IDLE"}</span></div>`}</div>
    <div class="avatar-name${nameBackgroundClass}" title="Drag to move the name">${escapeHtml(player.name)}</div>
    <button class="avatar-resize" type="button" aria-label="Resize ${escapeHtml(player.name)}" title="Drag to resize">↘</button>
  </article>`;
}

const gifPlaybackPromises = new Map();
const gifPlaybackResources = new Map();

function loadGifPlayback(source) {
  if (gifPlaybackPromises.has(source)) return gifPlaybackPromises.get(source);
  const pending = fetch(source, { cache: "force-cache" }).then(async (response) => {
    if (!response.ok) throw new Error(`Could not load GIF (${response.status})`);
    const blob = await response.blob();
    const timing = inspectGifTiming(await blob.arrayBuffer());
    const resource = { blob, durationMs: timing.durationMs };
    gifPlaybackResources.set(source, resource);
    return resource;
  }).catch(() => ({ blob: null, durationMs: 4000 }));
  gifPlaybackPromises.set(source, pending);
  return pending;
}

function freshGifUrl(source, blob = null) {
  if (blob) return URL.createObjectURL(blob);
  const url = new URL(source, location.href);
  url.searchParams.set("pngcalls-gif", `${Date.now()}-${Math.random().toString(36).slice(2)}`);
  return url.href;
}

function gifLayerState(avatar, layer) {
  avatar.gifPlayback ||= {};
  avatar.gifPlayback[layer] ||= { armed: false, generation: 0, source: "", timer: null };
  return avatar.gifPlayback[layer];
}

function stopAnimatedGif(avatar, layer) {
  if (!avatar) return;
  const state = gifLayerState(avatar, layer);
  clearTimeout(state.timer);
  state.timer = null;
  state.armed = false;
  state.generation += 1;
}

function restartAnimatedGif(avatar, source, layer) {
  if (!avatar || !/\.gif(?:$|[?#])/i.test(source || "")) return stopAnimatedGif(avatar, layer);
  const state = gifLayerState(avatar, layer);
  const selector = layer === "idle" ? ".avatar-img-idle" : ".avatar-img-talking";
  const image = avatar.querySelector(selector);
  if (!image) return stopAnimatedGif(avatar, layer);
  clearTimeout(state.timer);
  state.armed = true;
  state.source = source;
  const generation = state.generation + 1;
  state.generation = generation;
  const resource = gifPlaybackResources.get(source);
  const previousBlobUrl = image.dataset.pngcallsBlobUrl || "";
  const restarted = image.cloneNode(true);
  restarted.dataset.source = source;
  delete restarted.dataset.pngcallsBlobUrl;
  const nextUrl = freshGifUrl(source, resource?.blob);
  if (resource?.blob) restarted.dataset.pngcallsBlobUrl = nextUrl;
  const abandonNewImage = () => { if (restarted.dataset.pngcallsBlobUrl) URL.revokeObjectURL(restarted.dataset.pngcallsBlobUrl); };
  restarted.addEventListener("load", async () => {
    const currentState = gifLayerState(avatar, layer);
    const stillActive = avatar.isConnected && currentState.armed && currentState.generation === generation && currentState.source === source;
    if (!stillActive || !image.isConnected) return abandonNewImage();
    image.replaceWith(restarted);
    if (previousBlobUrl) URL.revokeObjectURL(previousBlobUrl);
    const { durationMs } = await loadGifPlayback(source);
    if (!avatar.isConnected || !currentState.armed || currentState.generation !== generation || currentState.source !== source) return;
    currentState.timer = setTimeout(() => restartAnimatedGif(avatar, source, layer), clamp(durationMs, 250, 60_000));
  }, { once: true });
  restarted.addEventListener("error", abandonNewImage, { once: true });
  restarted.src = nextUrl;
  loadGifPlayback(source);
}

function syncAnimatedGifPlayback(avatar, idleSource, talkingSource, speaking) {
  if (!avatar) return;
  const activeLayer = speaking ? "talking" : "idle";
  const inactiveLayer = speaking ? "idle" : "talking";
  const activeSource = speaking ? talkingSource : idleSource;
  const state = gifLayerState(avatar, activeLayer);
  stopAnimatedGif(avatar, inactiveLayer);
  if (!state.armed || state.source !== activeSource) restartAnimatedGif(avatar, activeSource, activeLayer);
}

function positionAvatarName(avatar, player) {
  if (!avatar) return;
  const size = clamp(player.displaySize || 1, 0.4, 2.5);
  avatar.style.setProperty("--name-x", `${clamp(player.nameOffsetX || 0, -100, 100) * size}cqw`);
  avatar.style.setProperty("--name-y", `${clamp(player.nameOffsetY || 0, -100, 100) * size}cqh`);
}

setInterval(() => {
  document.querySelectorAll("img[data-webcam-src]").forEach((image) => {
    if (image.dataset.webcamLive === "true") return;
    if (image.dataset.webcamLoading === "true") return;
    image.dataset.webcamLoading = "true";
    const nextFrame = new Image();
    nextFrame.onload = () => {
      if (image.isConnected) image.src = nextFrame.src;
      delete image.dataset.webcamLoading;
    };
    nextFrame.onerror = () => { delete image.dataset.webcamLoading; };
    nextFrame.src = `${image.dataset.webcamSrc}?v=${Date.now()}`;
  });
}, 500);

function connectWebcamStream(image, roomId, overlayToken, playerId) {
  if (image.webcamSocket && image.webcamSocket.readyState < 2) return;
  const protocol = location.protocol === "https:" ? "wss:" : "ws:";
  const socket = new WebSocket(`${protocol}//${location.host}/ws/view/${encodeURIComponent(roomId)}/${encodeURIComponent(overlayToken)}/${encodeURIComponent(playerId)}`);
  socket.binaryType = "blob";
  image.webcamSocket = socket;
  socket.onopen = () => { image.dataset.webcamLive = "true"; };
  const displayNewestFrame = () => {
    const frame = image.webcamQueuedFrame;
    if (!frame || image.webcamDecoding) return;
    image.webcamQueuedFrame = null;
    image.webcamDecoding = true;
    const frameUrl = URL.createObjectURL(frame);
    const nextFrame = new Image();
    nextFrame.onload = () => {
      if (!image.isConnected) {
        URL.revokeObjectURL(frameUrl);
        image.webcamDecoding = false;
        socket.close();
        return;
      }
      const previous = image.dataset.webcamBlob;
      image.src = frameUrl;
      image.dataset.webcamBlob = frameUrl;
      if (previous) URL.revokeObjectURL(previous);
      image.webcamDecoding = false;
      displayNewestFrame();
    };
    nextFrame.onerror = () => {
      URL.revokeObjectURL(frameUrl);
      image.webcamDecoding = false;
      displayNewestFrame();
    };
    nextFrame.src = frameUrl;
  };
  socket.onmessage = (event) => {
    image.webcamQueuedFrame = event.data;
    displayNewestFrame();
  };
  socket.onclose = () => {
    image.dataset.webcamLive = "false";
    if (image.isConnected) setTimeout(() => { if (image.isConnected) connectWebcamStream(image, roomId, overlayToken, playerId); }, 1500);
  };
}

async function api(url, options = {}) {
  const method = String(options.method || "GET").toUpperCase();
  const securityHeaders = csrfToken && !["GET", "HEAD", "OPTIONS"].includes(method) ? { "X-CSRF-Token": csrfToken } : {};
  const response = await fetch(url, {
    ...options,
    cache: options.cache || (method === "GET" ? "no-store" : undefined),
    headers: { ...(options.body instanceof FormData ? {} : { "Content-Type": "application/json" }), ...securityHeaders, ...options.headers },
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    const error = new Error(body.error || (response.status === 429 ? "Too many attempts. Wait a few minutes, then try again." : `Request failed (${response.status})`));
    error.status = response.status;
    throw error;
  }
  return response.status === 204 ? null : response.json();
}

function toast(message) {
  const node = document.createElement("div");
  node.className = "toast";
  node.setAttribute("role", "status");
  node.textContent = message;
  document.body.append(node);
  setTimeout(() => node.remove(), 3600);
}

async function copyField(input, message) {
  try {
    await navigator.clipboard.writeText(input.value);
    toast(message);
  } catch {
    if (input.getClientRects().length) {
      input.focus();
      input.select();
      toast("The link is selected. Copy it using your browser or keyboard.");
    } else {
      prompt("Copy this link", input.value);
    }
  }
}

const tutorialImage = "/assets/tutorial-zeph.gif";
const tutorialRevision = "13";
const tutorialOnboardingKey = "pngcalls.tutorialOnboardingComplete";
function tutorialSteps() {
  if (isJoin && document.querySelector("#join-form")) return [
    ["input[name='name']", "Enter your display name. PNGCalls remembers it and the other setup choices on this device."],
    ["#media-mode", "Choose an image avatar or webcam. Webcam mode opens camera setup."],
    ["#png-fields", "Choose an avatar image. Add a second image if you want your avatar to change when you speak."],
    [".microphone-options summary", "Use your system microphone or open this section to choose another input."],
    ["#find-cameras", "Find cameras lists every detected source. If one is busy, choose a different camera from the list."],
    [".appearance-options summary", "Open these options to change your name style, speaking accent or animation."],
    ["#join-form button[type='submit']", "Join when everything looks right. PNGCalls keeps this player profile, including uploaded images, so it can be restored on a future invitation from this browser."],
  ];
  if (isJoin) return [
    ["#guest-live-preview", "This uses the same character scale and name coordinates as the host preview and OBS. Host arrangement changes appear here live, and you can speak to test your talking image."],
    ["#guest-name-controls", "Fine tune your name here. Change its font, hide it if wanted, and use the sliders to move or resize it while watching the live preview."],
    ["#camera-output-preview", "This is the exact camera crop sent to the overlay."],
    ["#crop-controls", "Adjust zoom and position here. Changes are saved on this device."],
    [".meter", "The meter shows microphone activity. Your speaking state changes automatically."],
    ["#leave-room", "Leave the overlay without losing your images, name settings, or saved position. You can explicitly forget the setup afterward if needed."],
  ];
  if (document.querySelector("#auth-form")) return [];
  if (document.querySelector("#create-form")) return [
    ["#room-name", "Give the room a name that you will recognize in the host dashboard."],
    ["#create-form button[type='submit']", "Create the room to receive separate player invitation and OBS overlay links."],
  ];
  return [
    ["#copy-join", "Copy this invitation link and send it to every player who should appear."],
    ["[data-reset-player-link]", "Reset the invitation between streams without changing OBS. Current players disconnect, but their saved names, styling, and uploaded PNGs return when they join the new invitation from the same browser."],
    ["#copy-overlay", "Copy this private link into an OBS Browser Source. Speaking changes use the same direct live connection as this preview."],
    ["#edit-placement", "Open Arrange players to drag and resize avatars and names. Use the 1920 x 1080 editor for the exact OBS canvas, and select a PNGTuber for idle appearance, name visibility, and snapping controls."],
    ["#layout-preset-name", "Save a named layout for this group. PNGCalls records the included player names and restores returning players by their stable identity, with their name as a fallback."],
    ["[data-view='players']", "The player room shows everyone who joined. Use Shown or Hidden to control whether each person appears in the live preview and OBS without removing their saved setup. Edit changes their images, font, name background, accent, and profile-picture fallback."],
    ["[data-view='settings']", "Settings control the room and Discord Activity. The connector reconnects automatically, but works best when you keep its Discord Activity tab open."],
  ];
}

function startTutorial() {
  const steps = tutorialSteps().map(([selector, copy]) => ({ target: document.querySelector(selector), copy })).filter((step) => step.target?.getClientRects().length);
  if (!steps.length) return toast("Open a room or player setup first, then press Zeph for help.");
  let index = 0;
  const popover = document.createElement("section");
  popover.className = "tutorial-popover";
  popover.setAttribute("role", "dialog");
  popover.setAttribute("aria-live", "polite");
  document.body.append(popover);
  const cleanup = () => {
    document.querySelectorAll(".tutorial-highlight").forEach((node) => node.classList.remove("tutorial-highlight"));
    popover.remove();
    localStorage.setItem("pngcalls.tutorialRevision", tutorialRevision);
  };
  const show = () => {
    document.querySelectorAll(".tutorial-highlight").forEach((node) => node.classList.remove("tutorial-highlight"));
    const step = steps[index];
    step.target.classList.add("tutorial-highlight");
    step.target.scrollIntoView({ behavior: "smooth", block: "center" });
    popover.innerHTML = `<div class="tutorial-copy"><img src="${tutorialImage}" alt="" /><div><span class="eyebrow">Step ${index + 1} of ${steps.length}</span><p>${step.copy}</p></div></div><div class="tutorial-actions"><button class="btn ghost tutorial-close" type="button">Close</button><div><button class="btn ghost tutorial-back" type="button" ${index === 0 ? "disabled" : ""}>Back</button><button class="btn primary tutorial-next" type="button">${index === steps.length - 1 ? "Finish" : "Next"}</button></div></div>`;
    setTimeout(() => {
      const rect = step.target.getBoundingClientRect();
      const popoverRect = popover.getBoundingClientRect();
      const below = rect.bottom + 14;
      popover.style.top = `${below + popoverRect.height < innerHeight - 12 ? below : Math.max(12, rect.top - popoverRect.height - 14)}px`;
      popover.style.left = `${clamp(rect.left, 12, innerWidth - popoverRect.width - 12)}px`;
    }, 220);
    popover.querySelector(".tutorial-close").onclick = cleanup;
    popover.querySelector(".tutorial-back").onclick = () => { if (index > 0) { index -= 1; show(); } };
    popover.querySelector(".tutorial-next").onclick = () => { if (index === steps.length - 1) cleanup(); else { index += 1; show(); } };
  };
  show();
}

function mountTutorialHelper() {
  if (isOverlay || document.querySelector(".tutorial-helper")) return;
  if (!app.children.length) { setTimeout(mountTutorialHelper, 400); return; }
  if (document.querySelector("#auth-form")) return;
  const helper = document.createElement("aside");
  helper.className = "tutorial-helper";
  helper.innerHTML = `<button type="button" aria-label="Open PNGCalls tutorial"><span class="tutorial-balloon">Guided tour</span><img src="${tutorialImage}" alt="" /></button>`;
  document.body.append(helper);
  helper.querySelector("button").onclick = startTutorial;
  const previousTutorial = localStorage.getItem("pngcalls.tutorialRevision");
  if (localStorage.getItem(tutorialOnboardingKey) === "true" || previousTutorial) {
    if (previousTutorial && localStorage.getItem(tutorialOnboardingKey) !== "true") localStorage.setItem(tutorialOnboardingKey, "true");
    return;
  }
  const prompt = document.createElement("dialog");
  prompt.className = "tutorial-prompt";
  prompt.setAttribute("aria-labelledby", "tutorial-title");
  prompt.innerHTML = `<section class="tutorial-prompt-card"><img src="${tutorialImage}" alt="" /><div><h2 id="tutorial-title">Take a quick tour</h2><p>Zeph can show you the controls on this screen.</p><div class="actions"><button class="btn primary tutorial-yes" type="button" autofocus>Show me</button><button class="btn ghost tutorial-no" type="button">No, thanks</button></div></div></section>`;
  document.body.append(prompt);
  prompt.addEventListener("close", () => {
    prompt.remove();
    localStorage.setItem(tutorialOnboardingKey, "true");
    localStorage.setItem("pngcalls.tutorialRevision", tutorialRevision);
    if (prompt.returnValue === "tour") startTutorial();
  }, { once: true });
  prompt.querySelector(".tutorial-yes").onclick = () => prompt.close("tour");
  prompt.querySelector(".tutorial-no").onclick = () => prompt.close();
  prompt.showModal();
}

function refreshTutorialHelper() {
  document.querySelector(".tutorial-helper")?.remove();
  document.querySelector(".tutorial-prompt")?.remove();
  mountTutorialHelper();
}

function brandMarkup() {
  return `<div class="brand"><img class="brand-gif" src="/assets/zeph-still.png" alt="" /><span>Zephikyu <i>PNGCalls</i></span></div>`;
}

function studioShelfMarkup(extraClass = "") {
  return `<div class="studio-shelf ${extraClass}" aria-label="Studio sound shelf">
    <img class="studio-shelves" src="/assets/studio/shelves.png" alt="" />
    <button class="shelf-item shelf-monster" type="button" data-shelf-sound="/assets/studio/monster-drink.mp3" aria-label="Play Monster can sound"><img src="/assets/studio/monster.png" alt="" /></button>
    <button class="shelf-item shelf-foxy" type="button" data-shelf-sound="/assets/studio/foxy-scream.mp3" aria-label="Play Foxy sound"><img src="/assets/studio/foxy.png" alt="" /></button>
    <button class="shelf-item shelf-funko" type="button" data-shelf-sound="/assets/studio/funko-voice.mp3" aria-label="Play Funko sound"><img src="/assets/studio/funko.png" alt="" /></button>
    <button class="shelf-item shelf-mimikyu" type="button" data-shelf-sound="/assets/studio/mimikyu-cry.mp3" aria-label="Play Mimikyu sound"><img src="/assets/studio/mimikyu-head.png" alt="" /></button>
  </div>`;
}

let shelfAudio = null;
document.addEventListener("click", (event) => {
  const item = event.target.closest("[data-shelf-sound]");
  if (!item) return;
  if (shelfAudio) {
    shelfAudio.pause();
    shelfAudio.currentTime = 0;
  }
  document.querySelectorAll(".shelf-item.playing").forEach((node) => node.classList.remove("playing"));
  shelfAudio = new Audio(item.dataset.shelfSound);
  item.classList.add("playing");
  shelfAudio.addEventListener("ended", () => item.classList.remove("playing"), { once: true });
  shelfAudio.play().catch(() => {
    item.classList.remove("playing");
    toast("Your browser blocked the sound. Press the item again.");
  });
});

function studioDeskMarkup() {
  return `<div class="studio-desk" aria-hidden="true">
    <img class="studio-chair" src="/assets/studio/chair.png" alt="" />
    <img class="studio-foxy" src="/assets/studio/foxy.png" alt="" />
    <img class="studio-desk-top" src="/assets/studio/desk.png" alt="" />
  </div>`;
}

function renderAuth(needsSetup, needsSetupCode = false) {
  stopDashboardLive();
  app.innerHTML = `<main class="auth-page">
    <section class="auth-crest"><img class="auth-banner" src="/assets/team-banner.png" alt="Zephikyu's favorite team" /><div class="auth-banner-copy"><h1>Put your party on stream</h1><p>Private PNG avatars and camera tiles for OBS.</p></div></section>
    <section class="auth-panel">
      ${brandMarkup()}
      <div><h2>${needsSetup ? "Create the host account" : "Host sign-in"}</h2><p class="subtle">Players join with an invite link.</p></div>
      <form id="auth-form" class="stack">
        <div class="field"><label for="auth-username">Username</label><input id="auth-username" class="input" name="username" required minlength="2" autocomplete="username" /></div>
        <div class="field"><label for="auth-password">Password</label><input id="auth-password" class="input" name="password" type="password" required minlength="12" autocomplete="${needsSetup ? "new-password" : "current-password"}" /></div>
        ${needsSetupCode ? `<div class="field"><label for="auth-setupCode">Setup code</label><input id="auth-setupCode" class="input" name="setupCode" type="password" required autocomplete="off" /></div>` : ""}
        <button class="btn primary" type="submit">${needsSetup ? "Create host account" : "Sign in"}</button>
        <p id="auth-error" class="form-error" role="alert"></p>
      </form>
    </section>
  </main>`;
  const authForm = document.querySelector("#auth-form");
  authForm.onsubmit = async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const button = event.submitter;
    const errorMessage = document.querySelector("#auth-error");
    errorMessage.textContent = "";
    button.disabled = true;
    try {
      const result = await api(`/api/auth/${needsSetup ? "setup" : "login"}`, { method: "POST", body: JSON.stringify({ username: form.get("username"), password: form.get("password"), setupCode: form.get("setupCode") || undefined }) });
      csrfToken = result.csrfToken;
      await initializeHost();
      refreshTutorialHelper();
    } catch (error) {
      errorMessage.textContent = error.message;
      button.disabled = false;
    }
  };
}

function renderWelcome() {
  stopDashboardLive();
  app.innerHTML = `<main class="welcome">
    <section class="welcome-copy">
      ${brandMarkup()}
      <h1>Create your first room</h1>
      <p>Give each player a speaking-aware PNG avatar or webcam tile in OBS.</p>
      ${studioDeskMarkup()}
    </section>
    <section class="welcome-panel">
      <h2>Room details</h2>
      <form id="create-form" class="field">
        <label for="room-name">Overlay name</label>
        <input id="room-name" class="input" value="The Crimson Room" maxlength="80" required />
        <button class="btn primary" type="submit">Create room</button>
        <p id="create-error" class="form-error" role="alert"></p>
      </form>
      <div class="steps">
        <div class="step"><span class="mono">01</span><span>Share one browser join link with the players.</span></div>
        <div class="step"><span class="mono">02</span><span>Each player chooses PNG images or a webcam and allows microphone access.</span></div>
        <div class="step"><span class="mono">03</span><span>Paste the separate overlay link into OBS.</span></div>
      </div>
    </section>
  </main>`;
  document.querySelector("#create-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = event.submitter;
    const errorMessage = document.querySelector("#create-error");
    errorMessage.textContent = "";
    button.disabled = true;
    try {
      const result = await api("/api/sessions", { method: "POST", body: JSON.stringify({ name: document.querySelector("#room-name").value }) });
      localStorage.setItem("pngcalls.sessionId", result.sessionId);
      sessionId = result.sessionId;
      await loadDashboard();
    } catch (error) {
      errorMessage.textContent = sessionId ? "Room created. Reload this page to open it." : error.message;
      button.disabled = Boolean(sessionId);
    }
  });
}

function stopDashboardLive() {
  dashboardEvents?.close();
  dashboardEvents = null;
}

function playerSignature(players = []) {
  return players.map((player) => [player.id, player.mediaMode, player.idleImage || "", player.talkingImage || "", player.discordAvatar || "", player.useDiscordAvatar !== false, player.nameBackground || "solid", player.overlayVisible !== false].join(":")).join("|");
}

function playerVisibilityButton(player) {
  const shown = player.overlayVisible !== false;
  return `<button class="btn compact visibility-toggle ${shown ? "shown" : "hidden-player"}" type="button" data-player-visibility="${escapeHtml(player.id)}" aria-pressed="${shown}" title="${shown ? "Hide from the live preview and OBS" : "Show in the live preview and OBS"}">${shown ? "Shown" : "Hidden"}</button>`;
}

function hasCustomPlacement(players = []) {
  return players.some((player) => player.positionX !== null && player.positionX !== undefined && player.positionY !== null && player.positionY !== undefined);
}

function automaticLayoutPlayers(players = [], layout = "row") {
  if (hasCustomPlacement(players) || !players.length) return players;
  const count = players.length;
  const rowSize = clamp(1.48 - Math.max(0, count - 1) * 0.17, 0.55, 1.48);
  return players.map((player, index) => {
    let x;
    let y;
    let size = rowSize;
    if (layout === "stack") {
      const columns = count > 5 ? 2 : 1;
      const row = Math.floor(index / columns);
      const rows = Math.ceil(count / columns);
      x = columns === 1 ? 18 : 13 + (index % columns) * 20;
      y = ((row + 1) / (rows + 1)) * 82 + 9;
      size = clamp(0.98 - Math.max(0, rows - 2) * 0.11, 0.48, 0.98);
    } else {
      x = ((index + 1) / (count + 1)) * 92 + 4;
      const across = count === 1 ? 0 : (index / (count - 1)) * 2 - 1;
      y = layout === "arc" ? 58 + Math.abs(across) * 11 : 65;
    }
    return { ...player, positionX: x, positionY: y, displaySize: size, displayLayer: index };
  });
}

// A talking change on its own: switch the picture straight away.
function applySpeaking(avatar, speaking) {
  if (!avatar || avatar.dataset.speaking === String(speaking)) return;
  avatar.dataset.speaking = String(speaking);
  avatar.classList.toggle("speaking", speaking);
  const idle = avatar.querySelector(".avatar-img-idle");
  if (idle) syncAnimatedGifPlayback(avatar, idle.dataset.source || "", avatar.querySelector(".avatar-img-talking")?.dataset.source || "", speaking);
}

function applyPlayerState(avatar, player, includePlacement = true) {
  avatar.dataset.speaking = player.speaking ? "true" : "false";
  avatar.classList.toggle("speaking", Boolean(player.speaking));
  avatar.classList.toggle("idle-opaque", player.idleTransparent === false);
  avatar.classList.toggle("name-hidden", player.nameVisible === false);
  avatar.classList.remove(...speakingAnimationValues.map((animation) => `animation-${animation}`));
  avatar.classList.add(`animation-${normalizeSpeakingAnimation(player.speakingAnimation)}`);
  avatar.classList.remove(...nameFontValues.map((font) => `font-${font}`));
  avatar.classList.add(`font-${normalizeNameFont(player.nameFont)}`);
  avatar.style.setProperty("--accent", player.accent);
  avatar.style.setProperty("--name-size", clamp(player.nameSize || 1, 0.5, 3));
  positionAvatarName(avatar, player);
  avatar.style.setProperty("--name-bg", player.nameBackgroundColor || "#090305");
  const nameLabel = avatar.querySelector(".avatar-name");
  nameLabel.textContent = player.name;
  nameLabel.classList.toggle("no-background", player.nameBackground === "none");
  if (includePlacement && !avatar.classList.contains("dragging")) {
    const positioned = player.positionX !== null && player.positionX !== undefined && player.positionY !== null && player.positionY !== undefined;
    avatar.classList.toggle("custom-position", positioned);
    avatar.style.setProperty("--x", `${clamp(player.positionX ?? 50, 0, 100)}%`);
    avatar.style.setProperty("--y", `${clamp(player.positionY ?? 50, 0, 100)}%`);
    avatar.style.setProperty("--size", clamp(player.displaySize || 1, 0.4, 2.5));
    avatar.style.setProperty("--layer", Math.round(clamp(player.displayLayer || 0, 0, 1000)));
  }
  if (player.mediaMode !== "webcam") {
    const avatarFallback = player.useDiscordAvatar ? player.discordAvatar : null;
    const idleSource = player.idleImage || avatarFallback;
    const talkingSource = player.talkingImage || idleSource;
    const idleImage = avatar.querySelector(".avatar-img-idle");
    const talkingImage = avatar.querySelector(".avatar-img-talking");
    if (idleImage && idleSource && idleImage.dataset.source !== idleSource) { idleImage.dataset.source = idleSource; idleImage.src = idleSource; }
    if (talkingImage && talkingSource && talkingImage.dataset.source !== talkingSource) { talkingImage.dataset.source = talkingSource; talkingImage.src = talkingSource; }
    syncAnimatedGifPlayback(avatar, idleSource, talkingSource, Boolean(player.speaking));
  }
}

function connectDashboardWebcams() {
  app.querySelectorAll(".preview img[data-webcam-src]").forEach((image) => connectWebcamStream(image, session.id, session.overlayToken, image.closest(".avatar").dataset.playerId));
}

function syncDashboardLive(data) {
  if (!session || !document.querySelector(".shell")) return;
  if (data.type === "speaking") {
    const player = session.players.find((entry) => entry.id === data.playerId);
    if (player) player.speaking = data.speaking;
    applySpeaking(document.querySelector(`#live-preview .avatar[data-player-id="${CSS.escape(data.playerId)}"]`), data.speaking);
    document.querySelector(`.mic[data-id="${CSS.escape(data.playerId)}"]`)?.classList.toggle("talking", data.speaking);
    return;
  }
  if (playerSignature(session.players) !== playerSignature(data.players)) {
    const secrets = { joinToken: session.joinToken, overlayToken: session.overlayToken };
    session = { ...data, ...secrets };
    renderDashboard();
    return;
  }
  session.onlineCount = data.onlineCount;
  session.updatedAt = data.updatedAt;
  const preview = document.querySelector("#live-preview");
  data.players.forEach((incoming, index) => {
    const current = session.players[index];
    const avatar = preview?.querySelector(`.avatar[data-player-id="${CSS.escape(current.id)}"]`);
    const draftPlacement = avatar?.classList.contains("dragging") ? {
      positionX: current.positionX, positionY: current.positionY, displaySize: current.displaySize, displayLayer: current.displayLayer, nameSize: current.nameSize, nameOffsetX: current.nameOffsetX, nameOffsetY: current.nameOffsetY, nameVisible: current.nameVisible,
    } : null;
    Object.assign(current, incoming, draftPlacement || {});
  });
  const visiblePlayers = session.players.filter((player) => player.overlayVisible !== false);
  const customArrangement = hasCustomPlacement(visiblePlayers);
  const displayPlayers = automaticLayoutPlayers(visiblePlayers, session.layout);
  if (preview) preview.className = `preview ${session.background} ${session.layout} ${customArrangement ? "custom-layout" : "automatic-layout"} ${placementEditing ? "placement-editing" : ""}`;
  displayPlayers.forEach((player) => {
    const avatar = preview?.querySelector(`.avatar[data-player-id="${CSS.escape(player.id)}"]`);
    if (avatar) applyPlayerState(avatar, player);
    document.querySelector(`.mic[data-id="${CSS.escape(player.id)}"]`)?.classList.toggle("talking", Boolean(player.speaking));
  });
  const liveBadge = document.querySelector("#live-count-badge");
  if (liveBadge) {
    liveBadge.classList.toggle("live", Boolean(data.onlineCount));
    liveBadge.textContent = data.onlineCount ? `${data.onlineCount} ONLINE` : "PREVIEW";
  }
  const roomNumber = document.querySelector(".room-number");
  if (roomNumber) roomNumber.textContent = data.onlineCount;
  const railStatus = document.querySelector("#rail-status");
  if (railStatus) railStatus.innerHTML = `<span class="dot ${data.onlineCount ? "live" : ""}"></span>${data.onlineCount ? `${data.onlineCount} connected` : "Waiting for players"}`;
}

function startDashboardLive() {
  if (dashboardEvents?.roomId === session.id && dashboardEvents.readyState <= WebSocket.OPEN) return;
  stopDashboardLive();
  const protocol = location.protocol === "https:" ? "wss:" : "ws:";
  const liveSocket = new WebSocket(`${protocol}//${location.host}/ws/overlay/${encodeURIComponent(session.id)}/${encodeURIComponent(session.overlayToken)}`);
  liveSocket.roomId = session.id;
  dashboardEvents = liveSocket;
  liveSocket.onmessage = (event) => {
    try { syncDashboardLive(JSON.parse(String(event.data))); } catch {}
  };
  liveSocket.onclose = () => {
    if (dashboardEvents !== liveSocket) return;
    dashboardEvents = null;
    setTimeout(() => { if (session?.id === liveSocket.roomId) startDashboardLive(); }, 1000);
  };
}

const placementPayload = (players) => players.map((player) => ({
  id: player.id,
  x: clamp(player.positionX ?? 50, 0, 100),
  y: clamp(player.positionY ?? 50, 0, 100),
  size: clamp(player.displaySize || 1, 0.4, 2.5),
  layer: Math.round(clamp(player.displayLayer || 0, 0, 1000)),
  nameSize: clamp(player.nameSize || 1, 0.5, 3),
  nameX: clamp(player.nameOffsetX || 0, -100, 100),
  nameY: clamp(player.nameOffsetY || 0, -100, 100),
  nameVisible: player.nameVisible !== false,
  idleTransparent: player.idleTransparent !== false,
}));

async function savePlacements(players) {
  return api(`/api/sessions/${session.id}/placements`, { method: "PUT", body: JSON.stringify({ players: placementPayload(players) }) });
}

function openPlacementResolutionEditor() {
  if (!placementEditing || document.querySelector(".resolution-editor")) return;
  const preview = document.querySelector("#live-preview");
  const controls = document.querySelector(".placement-controls");
  if (!preview || !controls) return;
  placementExpanded = true;
  const editor = document.createElement("section");
  editor.className = "resolution-editor";
  editor.innerHTML = `<div class="resolution-editor-panel"><header class="resolution-editor-header"><div><div class="eyebrow">OBS canvas editor</div><h2>1920 × 1080 arrangement</h2><p>Every position and size maps directly to the browser source.</p></div><div class="actions"><span id="resolution-editor-scale" class="badge">Fitting canvas</span><button id="toggle-resolution-controls" class="btn ghost" type="button">Hide controls</button><button id="close-resolution-editor" class="btn ghost" type="button">Return to dashboard</button><button id="finish-resolution-editor" class="btn primary" type="button">Done arranging</button></div></header><div class="resolution-editor-viewport"><div class="resolution-editor-controls"></div><div class="resolution-editor-stage"></div></div></div>`;
  document.body.append(editor);
  editor.querySelector(".resolution-editor-controls").append(controls);
  editor.querySelector(".resolution-editor-stage").append(preview);
  const fitCanvas = () => {
    const viewport = editor.querySelector(".resolution-editor-viewport");
    const stage = editor.querySelector(".resolution-editor-stage");
    const scale = Math.min(viewport.clientWidth / 1920, viewport.clientHeight / 1080);
    stage.style.width = `${1920 * scale}px`;
    stage.style.height = `${1080 * scale}px`;
    preview.style.transform = `scale(${scale})`;
    editor.querySelector("#resolution-editor-scale").textContent = `1920 × 1080 at ${Math.round(scale * 100)}%`;
  };
  const closeEditor = (finish = false) => {
    placementExpanded = false;
    if (finish) {
      placementEditing = false;
      selectedPlacementId = null;
    }
    placementEditorCleanup?.();
    renderDashboard();
  };
  editor.querySelector("#close-resolution-editor").onclick = () => closeEditor(false);
  editor.querySelector("#finish-resolution-editor").onclick = () => closeEditor(true);
  editor.querySelector("#toggle-resolution-controls").onclick = (event) => {
    const hidden = editor.classList.toggle("controls-hidden");
    event.currentTarget.textContent = hidden ? "Show controls" : "Hide controls";
  };
  const handleKey = (event) => { if (event.key === "Escape") closeEditor(false); };
  placementEditorCleanup = () => {
    window.removeEventListener("resize", fitCanvas);
    document.removeEventListener("keydown", handleKey);
    editor.remove();
    placementEditorCleanup = null;
  };
  document.addEventListener("keydown", handleKey);
  window.addEventListener("resize", fitCanvas);
  requestAnimationFrame(fitCanvas);
}

function bindPlacementEditor() {
  const preview = document.querySelector("#live-preview");
  const editButton = document.querySelector("#edit-placement");
  const resetButton = document.querySelector("#reset-placement");
  if (!preview || !editButton || !resetButton) return;

  editButton.onclick = async () => {
    if (placementEditing) {
      placementEditing = false;
      placementExpanded = false;
      selectedPlacementId = null;
      renderDashboard();
      return;
    }
    const previewRect = preview.getBoundingClientRect();
    const editablePlayers = session.players.filter((player) => player.overlayVisible !== false);
    const automaticPlayers = automaticLayoutPlayers(editablePlayers, session.layout);
    editablePlayers.forEach((player, index) => {
      if (player.positionX !== null && player.positionX !== undefined && player.positionY !== null && player.positionY !== undefined) return;
      const avatar = preview.querySelector(`.avatar[data-player-id="${CSS.escape(player.id)}"]`);
      const rect = avatar?.getBoundingClientRect();
      const automaticPlayer = automaticPlayers[index];
      player.positionX = automaticPlayer?.positionX ?? (rect ? clamp(((rect.left + rect.width / 2 - previewRect.left) / previewRect.width) * 100, 0, 100) : 50);
      player.positionY = automaticPlayer?.positionY ?? (rect ? clamp(((rect.top + rect.height / 2 - previewRect.top) / previewRect.height) * 100, 0, 100) : 50);
      player.displaySize = automaticPlayer?.displaySize || player.displaySize || 1;
      player.nameSize = player.nameSize || 1;
      player.nameOffsetX = player.nameOffsetX || 0;
      player.nameOffsetY = player.nameOffsetY || 0;
      player.displayLayer = index;
    });
    selectedPlacementId = editablePlayers[0]?.id || null;
    placementEditing = true;
    const players = [...editablePlayers];
    renderDashboard();
    try { await savePlacements(players); }
    catch (error) { toast(error.message); }
  };

  resetButton.onclick = async () => {
    if (!confirm("Reset every player to the selected automatic layout?")) return;
    resetButton.disabled = true;
    try {
      await api(`/api/sessions/${session.id}/placements`, { method: "PUT", body: JSON.stringify({ reset: true }) });
      session.players.forEach((player) => Object.assign(player, { positionX: null, positionY: null, displaySize: 1, displayLayer: 0 }));
      placementEditing = false;
      placementExpanded = false;
      selectedPlacementId = null;
      renderDashboard();
      toast("Automatic layout restored");
    } catch (error) {
      resetButton.disabled = false;
      toast(error.message);
    }
  };

  if (!placementEditing) return;
  document.querySelector("#expand-placement")?.addEventListener("click", openPlacementResolutionEditor);
  const sizeInput = document.querySelector("#placement-size");
  const sizeOutput = document.querySelector("#placement-size-output");
  const nameSizeInput = document.querySelector("#name-size");
  const nameSizeOutput = document.querySelector("#name-size-output");
  const namePositionInput = document.querySelector("#name-position");
  const idleAppearanceInput = document.querySelector("#idle-appearance");
  const idleAppearanceRow = document.querySelector("#idle-appearance-row");
  const snapInput = document.querySelector("#placement-snap");
  const snapGuideX = document.querySelector("#snap-guide-x");
  const snapGuideY = document.querySelector("#snap-guide-y");
  const selectedName = document.querySelector("#selected-placement-name");
  const visibilityRow = document.createElement("div");
  visibilityRow.className = "placement-name-position";
  visibilityRow.innerHTML = `<label for="player-visibility">Player visibility</label><select id="player-visibility" class="input"><option value="shown">Shown in preview and OBS</option><option value="hidden">Hidden from preview and OBS</option></select>`;
  selectedName?.after(visibilityRow);
  const playerVisibilityInput = visibilityRow.querySelector("#player-visibility");
  const selectedPlayer = () => session.players.find((entry) => entry.id === selectedPlacementId && entry.overlayVisible !== false) || session.players.find((entry) => entry.overlayVisible !== false);
  const syncSizeControls = () => {
    const player = selectedPlayer();
    if (!player || !sizeInput || !sizeOutput || !nameSizeInput || !nameSizeOutput || !selectedName) return;
    selectedPlacementId = player.id;
    sizeInput.value = String(clamp(player.displaySize || 1, 0.4, 2.5));
    sizeOutput.textContent = `${Math.round(Number(sizeInput.value) * 100)}%`;
    nameSizeInput.value = String(clamp(player.nameSize || 1, 0.5, 3));
    nameSizeOutput.textContent = `${Math.round(Number(nameSizeInput.value) * 100)}%`;
    selectedName.textContent = `Arrange ${player.name}`;
    playerVisibilityInput.value = player.overlayVisible === false ? "hidden" : "shown";
    if (idleAppearanceInput) idleAppearanceInput.value = player.idleTransparent === false ? "solid" : "faded";
    if (namePositionInput) namePositionInput.value = player.nameVisible === false ? "hidden" : "current";
    preview.querySelectorAll(".avatar").forEach((entry) => entry.classList.toggle("placement-selected", entry.dataset.playerId === player.id));
  };
  playerVisibilityInput.onchange = async () => {
    const player = selectedPlayer();
    if (!player) return;
    const overlayVisible = playerVisibilityInput.value === "shown";
    playerVisibilityInput.disabled = true;
    try {
      const updated = await api(`/api/sessions/${session.id}/players/${encodeURIComponent(player.id)}`, { method: "PUT", body: JSON.stringify({ overlayVisible }) });
      player.overlayVisible = updated.overlayVisible !== false;
      if (!player.overlayVisible) selectedPlacementId = session.players.find((entry) => entry.overlayVisible !== false)?.id || null;
      renderDashboard();
      toast(`${player.name} is now ${player.overlayVisible ? "shown" : "hidden"} in preview and OBS`);
    } catch (error) { playerVisibilityInput.disabled = false; toast(error.message); }
  };
  const setSelectedSize = (size, save = false) => {
    const player = selectedPlayer();
    if (!player) return;
    player.displaySize = clamp(size, 0.4, 2.5);
    const avatar = preview.querySelector(`.avatar[data-player-id="${CSS.escape(player.id)}"]`);
    avatar?.style.setProperty("--size", player.displaySize);
    positionAvatarName(avatar, player);
    syncSizeControls();
    if (save) savePlacements([player]).catch((error) => toast(error.message));
  };
  if (sizeInput) {
    sizeInput.oninput = () => setSelectedSize(sizeInput.value);
    sizeInput.onchange = () => setSelectedSize(sizeInput.value, true);
  }
  document.querySelector("#placement-smaller")?.addEventListener("click", () => setSelectedSize((selectedPlayer()?.displaySize || 1) - 0.1, true));
  document.querySelector("#placement-larger")?.addEventListener("click", () => setSelectedSize((selectedPlayer()?.displaySize || 1) + 0.1, true));
  const setSelectedNameSize = (size, save = false) => {
    const player = selectedPlayer();
    if (!player) return;
    player.nameSize = clamp(size, 0.5, 3);
    preview.querySelector(`.avatar[data-player-id="${CSS.escape(player.id)}"]`)?.style.setProperty("--name-size", player.nameSize);
    syncSizeControls();
    if (save) savePlacements([player]).catch((error) => toast(error.message));
  };
  if (nameSizeInput) {
    nameSizeInput.oninput = () => setSelectedNameSize(nameSizeInput.value);
    nameSizeInput.onchange = () => setSelectedNameSize(nameSizeInput.value, true);
  }
  document.querySelector("#name-smaller")?.addEventListener("click", () => setSelectedNameSize((selectedPlayer()?.nameSize || 1) - 0.1, true));
  document.querySelector("#name-larger")?.addEventListener("click", () => setSelectedNameSize((selectedPlayer()?.nameSize || 1) + 0.1, true));
  if (snapInput) {
    snapInput.checked = placementSnapEnabled;
    snapInput.onchange = () => {
      placementSnapEnabled = snapInput.checked;
      localStorage.setItem("pngcalls.placementSnap", String(placementSnapEnabled));
    };
  }
  if (namePositionInput) namePositionInput.onchange = () => {
    const player = selectedPlayer();
    if (!player) return;
    if (namePositionInput.value === "hidden") {
      player.nameVisible = false;
      preview.querySelector(`.avatar[data-player-id="${CSS.escape(player.id)}"]`)?.classList.add("name-hidden");
      savePlacements([player]).catch((error) => toast(error.message));
      return;
    }
    const preset = namePositionPresets[namePositionInput.value];
    if (!preset) return;
    player.nameVisible = true;
    player.nameOffsetX = preset.x;
    player.nameOffsetY = preset.y;
    const avatar = preview.querySelector(`.avatar[data-player-id="${CSS.escape(player.id)}"]`);
    avatar?.classList.remove("name-hidden");
    positionAvatarName(avatar, player);
    namePositionInput.value = "current";
    savePlacements([player]).catch((error) => toast(error.message));
  };
  if (idleAppearanceInput) idleAppearanceInput.onchange = () => {
    const player = selectedPlayer();
    if (!player) return;
    player.idleTransparent = idleAppearanceInput.value !== "solid";
    preview.querySelector(`.avatar[data-player-id="${CSS.escape(player.id)}"]`)?.classList.toggle("idle-opaque", !player.idleTransparent);
    savePlacements([player]).catch((error) => toast(error.message));
  };
  preview.querySelectorAll(".avatar").forEach((avatar) => {
    const player = session.players.find((entry) => entry.id === avatar.dataset.playerId);
    if (!player) return;
    avatar.tabIndex = 0;
    avatar.onpointerdown = (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      const resizing = Boolean(event.target.closest(".avatar-resize"));
      const movingName = Boolean(event.target.closest(".avatar-name"));
      const previewRect = preview.getBoundingClientRect();
      const startX = event.clientX;
      const startY = event.clientY;
      const initialX = clamp(player.positionX ?? 50, 0, 100);
      const initialY = clamp(player.positionY ?? 50, 0, 100);
      const initialSize = clamp(player.displaySize || 1, 0.4, 2.5);
      const initialNameX = clamp(player.nameOffsetX || 0, -100, 100);
      const initialNameY = clamp(player.nameOffsetY || 0, -100, 100);
      selectedPlacementId = player.id;
      syncSizeControls();
      player.displayLayer = Math.min(1000, Math.max(0, ...session.players.map((entry) => entry.displayLayer || 0)) + 1);
      avatar.classList.add("dragging", "custom-position");
      avatar.setPointerCapture(event.pointerId);
      const move = (moveEvent) => {
        if (snapGuideX) snapGuideX.hidden = true;
        if (snapGuideY) snapGuideY.hidden = true;
        if (movingName) {
          const activeScale = clamp(player.displaySize || 1, 0.4, 2.5);
          player.nameOffsetX = clamp(initialNameX + (((moveEvent.clientX - startX) / previewRect.width) * 100) / activeScale, -100, 100);
          player.nameOffsetY = clamp(initialNameY + (((moveEvent.clientY - startY) / previewRect.height) * 100) / activeScale, -100, 100);
        } else if (resizing) {
          const resizeDistance = ((moveEvent.clientX - startX) + (moveEvent.clientY - startY)) / 2;
          player.displaySize = clamp(initialSize + resizeDistance / 140, 0.4, 2.5);
          if (sizeInput) sizeInput.value = String(player.displaySize);
          if (sizeOutput) sizeOutput.textContent = `${Math.round(player.displaySize * 100)}%`;
        } else {
          let nextX = clamp(initialX + ((moveEvent.clientX - startX) / previewRect.width) * 100, 0, 100);
          let nextY = clamp(initialY + ((moveEvent.clientY - startY) / previewRect.height) * 100, 0, 100);
          if (placementSnapEnabled) {
            const others = session.players.filter((entry) => entry.id !== player.id && entry.positionX !== null && entry.positionY !== null);
            const nearest = (value, candidates, threshold) => candidates.reduce((match, candidate) => {
              if (Math.abs(candidate - value) > threshold) return match;
              return match === null || Math.abs(candidate - value) < Math.abs(match - value) ? candidate : match;
            }, null);
            const snappedX = nearest(nextX, [50, ...others.map((entry) => entry.positionX)], (10 / previewRect.width) * 100);
            const snappedY = nearest(nextY, [50, ...others.map((entry) => entry.positionY)], (10 / previewRect.height) * 100);
            if (snappedX !== null) {
              nextX = snappedX;
              if (snapGuideX) { snapGuideX.style.left = `${snappedX}%`; snapGuideX.hidden = false; }
            }
            if (snappedY !== null) {
              nextY = snappedY;
              if (snapGuideY) { snapGuideY.style.top = `${snappedY}%`; snapGuideY.hidden = false; }
            }
          }
          player.positionX = nextX;
          player.positionY = nextY;
        }
        avatar.style.setProperty("--x", `${player.positionX}%`);
        avatar.style.setProperty("--y", `${player.positionY}%`);
        avatar.style.setProperty("--size", player.displaySize);
        positionAvatarName(avatar, player);
        avatar.style.setProperty("--layer", player.displayLayer);
      };
      const finish = () => {
        if (snapGuideX) snapGuideX.hidden = true;
        if (snapGuideY) snapGuideY.hidden = true;
        avatar.classList.remove("dragging");
        avatar.onpointermove = null;
        avatar.onpointerup = null;
        avatar.onpointercancel = null;
        savePlacements([player]).catch((error) => toast(error.message));
      };
      avatar.onpointermove = move;
      avatar.onpointerup = finish;
      avatar.onpointercancel = finish;
    };
    avatar.onkeydown = (event) => {
      const moves = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
      if (!moves[event.key]) return;
      event.preventDefault();
      player.positionX = clamp((player.positionX ?? 50) + moves[event.key][0], 0, 100);
      player.positionY = clamp((player.positionY ?? 50) + moves[event.key][1], 0, 100);
      avatar.style.setProperty("--x", `${player.positionX}%`);
      avatar.style.setProperty("--y", `${player.positionY}%`);
      savePlacements([player]).catch((error) => toast(error.message));
    };
  });
  syncSizeControls();
  if (placementExpanded) requestAnimationFrame(openPlacementResolutionEditor);
}

async function chooseAutomaticLayout(layout) {
  await api(`/api/sessions/${session.id}/placements`, { method: "PUT", body: JSON.stringify({ reset: true }) });
  const secrets = { joinToken: session.joinToken, overlayToken: session.overlayToken };
  session = await api(`/api/sessions/${session.id}`, { method: "PATCH", body: JSON.stringify({ layout }) });
  Object.assign(session, secrets);
  session.players.forEach((player) => Object.assign(player, { positionX: null, positionY: null, displaySize: 1, displayLayer: 0 }));
  placementEditing = false;
  placementExpanded = false;
  selectedPlacementId = null;
  renderDashboard();
  toast(`${layout[0].toUpperCase()}${layout.slice(1)} layout applied to preview and OBS`);
}

function renderDashboard() {
  placementEditorCleanup?.();
  app.querySelectorAll("img[data-webcam-src]").forEach((image) => {
    image.webcamSocket?.close();
    if (image.dataset.webcamBlob) URL.revokeObjectURL(image.dataset.webcamBlob);
  });
  const origin = location.origin;
  const overlayUrl = `${origin}/overlay/${session.id}/${session.overlayToken}`;
  const joinUrl = `${origin}/join/${session.id}/${session.joinToken}`;
  const players = session.players || [];
  const visiblePlayers = players.filter((player) => player.overlayVisible !== false);
  const customArrangement = hasCustomPlacement(visiblePlayers);
  const displayPlayers = automaticLayoutPlayers(visiblePlayers, session.layout);
  app.innerHTML = `<div class="shell">
    <aside class="rail">
      ${brandMarkup()}
      <nav class="nav" aria-label="Dashboard">${[["overlay", "Overlay"], ["players", "Player room"], ["settings", "Settings"]].map(([view, label]) => `<button class="nav-item ${activeView === view ? "active" : ""}" data-view="${view}"${activeView === view ? ' aria-current="page"' : ""}>${label}</button>`).join("")}</nav>
      ${studioShelfMarkup()}
      <div class="rail-note"><div id="rail-status" class="status-line"><span class="dot ${session.onlineCount ? "live" : ""}"></span>${session.onlineCount ? `${session.onlineCount} connected` : "Waiting for players"}</div>${session.companion?.online ? `Discord companion connected${session.companion.channelName ? ` to ${escapeHtml(session.companion.channelName)}` : ""}.` : "Invite links work alone. Discord is optional."}</div>
    </aside>
    <main class="main">
      <header class="topbar">
        <div><div class="eyebrow">OBS workspace</div><h1>${escapeHtml(session.name)}</h1></div>
        <div class="actions"><button id="copy-join" class="btn ghost">Copy player link</button><button class="btn ghost danger" type="button" data-reset-player-link>Reset player link</button><button id="add-player" class="btn primary">Add manually</button></div>
      </header>
      <section class="view-panel ${activeView === "overlay" ? "active" : ""}" data-panel="overlay"><div class="grid">
        <section class="card">
          <div class="card-head"><div><h2>Live preview</h2><p class="subtle">The same player feed used by your OBS browser source</p></div><span id="live-count-badge" class="badge ${session.onlineCount ? "live" : ""}">${session.onlineCount ? `${session.onlineCount} ONLINE` : "PREVIEW"}</span></div>
          <div id="live-preview" class="preview ${escapeHtml(session.background)} ${escapeHtml(session.layout)} ${customArrangement ? "custom-layout" : "automatic-layout"} ${placementEditing ? "placement-editing" : ""}">${placementEditing ? `<div id="snap-guide-x" class="snap-guide vertical" hidden></div><div id="snap-guide-y" class="snap-guide horizontal" hidden></div>` : ""}${visiblePlayers.length ? displayPlayers.map(avatarMarkup).join("") : `<div class="empty">${players.length ? "All connected players are hidden. Use the Players list to show someone." : "Share the player link to fill this room."}</div>`}</div>
          <div class="placement-toolbar"><button id="edit-placement" class="btn ${placementEditing ? "primary" : "ghost"}" type="button">${placementEditing ? "Done arranging" : "Arrange players"}</button>${placementEditing ? `<button id="expand-placement" class="btn ghost" type="button">Open 1920 × 1080 editor</button>` : ""}<button id="reset-placement" class="btn ghost" type="button" ${customArrangement ? "" : "hidden"}>Reset arrangement</button><span>${placementEditing ? "Drag players to move them. Select one and use the size controls." : "Positions are shared with the OBS browser source."}</span></div>
          <div class="layout-presets"><div class="field"><label for="layout-preset-name">Save this setup</label><input id="layout-preset-name" class="input" maxlength="60" placeholder="For example: Friday stream" /></div><button id="save-layout-preset" class="btn ghost" type="button" ${players.length ? "" : "disabled"}>Save layout</button><div class="field"><label for="layout-preset-select">Load a setup</label><select id="layout-preset-select" class="input"><option value="">Choose a saved layout</option>${savedLayouts.map((preset) => `<option value="${preset.id}">${escapeHtml(preset.name)}${preset.playerNames?.length ? ` (${escapeHtml(preset.playerNames.join(", "))})` : ""}</option>`).join("")}</select></div><button id="load-layout-preset" class="btn ghost" type="button" ${savedLayouts.length ? "" : "disabled"}>Load</button><button id="delete-layout-preset" class="btn ghost danger" type="button" ${savedLayouts.length ? "" : "disabled"}>Delete</button></div>
          ${placementEditing && visiblePlayers.length ? `<div class="placement-controls"><strong id="selected-placement-name">Arrange player</strong><div class="placement-control-row"><span>Avatar size</span><button id="placement-smaller" class="btn compact" type="button" aria-label="Make selected player smaller">Smaller</button><input id="placement-size" type="range" min="0.4" max="2.5" step="0.05" value="1" aria-label="Selected player size" /><output id="placement-size-output">100%</output><button id="placement-larger" class="btn compact" type="button" aria-label="Make selected player larger">Larger</button></div><div class="placement-control-row"><span>Name size</span><button id="name-smaller" class="btn compact" type="button" aria-label="Make selected name smaller">Smaller</button><input id="name-size" type="range" min="0.5" max="3" step="0.05" value="1" aria-label="Selected name size" /><output id="name-size-output">100%</output><button id="name-larger" class="btn compact" type="button" aria-label="Make selected name larger">Larger</button></div><div class="placement-name-position"><label for="name-position">Name position</label><select id="name-position" class="input">${namePositionOptions()}</select></div><div id="idle-appearance-row" class="placement-name-position"><label for="idle-appearance">Idle appearance</label><select id="idle-appearance" class="input"><option value="faded">Transparent while idle</option><option value="solid">Fully visible while idle</option></select></div><label class="placement-snap"><input id="placement-snap" type="checkbox" ${placementSnapEnabled ? "checked" : ""} /><span>Snap to other players and the canvas center</span></label><p>Select a PNGTuber to edit its idle appearance. Choose a name position, then drag the label for fine adjustment.</p></div>` : ""}
          <div class="game-strip"><span>Works with</span><strong>R.E.P.O.</strong><strong>PEAK</strong><strong>Meccha Chameleon</strong><strong>Any game</strong></div>
        </section>
        <div class="stack">
          <section class="card">
            <div class="card-head"><div><h2>Players</h2><p class="subtle">Choose who appears in the overlay</p></div><span class="badge">${visiblePlayers.length} SHOWN</span></div>
            <div class="player-list">${players.length ? players.map((player) => `<div class="player-row ${player.overlayVisible === false ? "player-row-hidden" : ""}">
              <div class="player-meta"><div class="player-name">${escapeHtml(player.name)}</div><div class="player-id">${player.mediaMode === "webcam" ? "Webcam and microphone" : player.source === "browser" ? "PNG and microphone" : player.source === "discord" ? "Discord call" : "Manual PNG"}</div></div>
              <div class="row-actions">${playerVisibilityButton(player)}<button class="icon-btn mic ${player.speaking ? "talking" : ""}" data-id="${escapeHtml(player.id)}" title="Test talking">◉</button><button class="icon-btn edit" data-id="${escapeHtml(player.id)}" title="Edit player">✎</button></div>
            </div>`).join("") : `<div class="empty">No players yet</div>`}</div>
          </section>
          <section class="card">
            <div class="card-head"><div><h2>Player join link</h2><p class="subtle">Send this to everyone who should appear.</p></div></div>
            <div class="copy-field"><input id="overlay-invite-url" class="input mono" aria-label="Player invitation URL" value="${escapeHtml(joinUrl)}" readonly /><button id="copy-join-2" class="btn" aria-label="Copy player link">Copy</button></div>
            <p class="hint">Players keep this page open while playing. PNG mode sends speaking status only. Webcam mode also sends camera frames to this server.</p>
            <button class="btn ghost danger reset-link-button" type="button" data-reset-player-link>Reset player link for a new stream</button>
            <p class="hint">This removes invited guests and makes their old link stop working. Your OBS browser-source link stays unchanged.</p>
          </section>
          <section class="card">
            <div class="card-head"><div><h2>OBS browser source</h2><p class="subtle">Keep this different link private.</p></div></div>
            <div class="copy-field"><input id="obs-source-url" class="input mono" aria-label="OBS browser source URL" value="${escapeHtml(overlayUrl)}" readonly /><button id="copy-overlay" class="btn" aria-label="Copy OBS browser source link">Copy</button></div>
            <p class="hint">In OBS, add a Browser source, paste this URL, and set it to 1920 × 1080 or your scene size. The source background is transparent.</p>
            <button id="reset-overlay" class="btn compact" type="button">New OBS link</button>
            <div class="divider"></div>
            <div class="field"><label>Automatic layout</label><select id="layout" class="input">${customArrangement ? `<option value="" selected disabled>Custom arrangement</option>` : ""}<option value="row" ${!customArrangement && session.layout === "row" ? "selected" : ""}>Horizontal row</option><option value="arc" ${!customArrangement && session.layout === "arc" ? "selected" : ""}>Soft arc</option><option value="stack" ${!customArrangement && session.layout === "stack" ? "selected" : ""}>Vertical stack</option></select><span class="hint">Choosing one clears the custom arrangement and updates the OBS source.</span></div>
          </section>
        </div>
      </div></section>
      <section class="view-panel ${activeView === "players" ? "active" : ""}" data-panel="players">
        <div class="section-heading"><div><div class="eyebrow">Open invitation</div><h2>Player room</h2></div><button id="copy-join-room" class="btn primary">Copy invite link</button></div>
        <div class="room-callout"><div><span class="room-number">${session.onlineCount}</span><span>online now</span></div><p>Guests do not create accounts. They open your private link, choose PNG or webcam mode, and grant the required browser permissions.</p><button class="btn danger" type="button" data-reset-player-link>Reset player link for a new stream</button></div>
        <section class="card"><div class="card-head"><div><h2>Invitation link</h2><p class="subtle">Anyone with this link can join this overlay.</p></div></div><div class="copy-field"><input id="room-invite-url" class="input mono" aria-label="Player invitation URL" value="${escapeHtml(joinUrl)}" readonly /><button id="copy-join-room-2" class="btn" aria-label="Copy player link">Copy</button></div></section>
        <section class="card room-list"><div class="card-head"><div><h2>Room roster</h2><p class="subtle">Hidden players remain here so you can show them again.</p></div><span class="badge">${visiblePlayers.length} SHOWN / ${players.length} TOTAL</span></div><div class="player-list">${players.length ? players.map((player) => `<div class="player-row ${player.overlayVisible === false ? "player-row-hidden" : ""}"><div class="player-meta"><div class="player-name">${escapeHtml(player.name)}</div><div class="player-id">${player.source === "browser" ? "Guest browser" : player.source === "discord" ? "Discord call" : "Added by host"}</div></div><div class="row-actions">${playerVisibilityButton(player)}<button class="icon-btn edit" data-id="${escapeHtml(player.id)}" title="Edit player">✎</button></div></div>`).join("") : `<div class="empty">No players have joined yet.</div>`}</div></section>
      </section>
      <section class="view-panel ${activeView === "settings" ? "active" : ""}" data-panel="settings">
        <div class="section-heading"><div><div class="eyebrow">Host controls</div><h2>Settings</h2></div></div>
        <form id="settings-form" class="settings-grid">
          <section class="card stack"><div><h2>Room identity</h2><p class="subtle">Shown in the host dashboard and guest join page.</p></div><div class="field"><label>Room name</label><input class="input" name="name" value="${escapeHtml(session.name)}" maxlength="80" /></div></section>
          <section class="card stack"><div><h2>Overlay appearance</h2><p class="subtle">Choose how avatars and cameras are arranged in OBS.</p></div><div class="field"><label>Layout</label><select class="input" name="layout">${customArrangement ? `<option value="" selected disabled>Custom arrangement</option>` : ""}<option value="row" ${!customArrangement && session.layout === "row" ? "selected" : ""}>Horizontal row</option><option value="arc" ${!customArrangement && session.layout === "arc" ? "selected" : ""}>Soft arc</option><option value="stack" ${!customArrangement && session.layout === "stack" ? "selected" : ""}>Vertical stack</option></select><span class="hint">Choosing an automatic layout clears saved custom positions.</span></div><div class="field"><label>Preview background</label><select class="input" name="background"><option value="transparent" ${session.background === "transparent" ? "selected" : ""}>Transparent</option><option value="checker" ${session.background === "checker" ? "selected" : ""}>Checker</option><option value="dark" ${session.background === "dark" ? "selected" : ""}>Dark</option></select></div></section>
          <section class="card stack discord-card">
            <div><h2>Discord Activity call connector</h2><p class="subtle">Use Discord's own speaking events in direct calls, group DMs, and server calls. Launch PNGCalls from Discord's App Launcher while the call is active and keep that Activity tab open for the most reliable connection. No EXE, microphone threshold, or repeated pairing code is needed.</p></div>
            <div class="field"><label for="discord-callback">Website OAuth redirect</label><div class="copy-field"><input id="discord-callback" class="input mono" value="${escapeHtml(discordConnection?.callbackUrl || `${origin}/auth/discord/callback`)}" readonly /><button id="copy-discord-callback" class="btn" type="button">Copy</button></div><span class="hint">Keep this redirect for linking your host Discord account. For the Activity itself, Discord also requires the placeholder redirect https://127.0.0.1.</span></div>
            <div class="two-col"><div class="field"><label for="discord-client-id">Application client ID</label><input id="discord-client-id" class="input mono" inputmode="numeric" value="${escapeHtml(discordConnection?.clientId || "")}" placeholder="Discord client ID" /></div><div class="field"><label for="discord-client-secret">Client secret</label><input id="discord-client-secret" class="input" type="password" autocomplete="new-password" placeholder="${discordConnection?.configured ? "Leave blank to keep the saved secret" : "Discord client secret"}" /></div></div>
            <p class="hint">The client secret and Discord tokens are encrypted in SQLite and never sent to the browser. Add your Discord account under the application testers while developing RPC access.</p>
            ${discordConnection?.connected ? `<div class="connection-state"><span class="dot live"></span><span>Connected as <strong>${escapeHtml(discordConnection.connected.username)}</strong> and ready to verify the Activity</span></div>` : ""}
            <div class="discord-config-actions"><button id="save-discord-config" class="btn primary" type="button">Save Discord configuration</button>${discordConnection?.configured && !discordConnection?.connected ? `<a class="btn discord-btn" href="/auth/discord">Connect Discord account</a>` : ""}${discordConnection?.connected ? `<button id="disconnect-discord" class="btn ghost" type="button">Disconnect account</button>` : ""}${discordConnection?.source === "settings" ? `<button id="remove-discord-config" class="btn ghost danger" type="button">Remove configuration</button>` : ""}</div>
            <div class="companion-panel">
              <div><div class="eyebrow">DISCORD ACTIVITY</div><h3>${session.companion?.mode === "activity" && session.companion.online ? "Call detection is live" : "Launch inside your active call"}</h3><p class="subtle">${session.companion?.mode === "activity" && session.companion.channelName ? `Following ${escapeHtml(session.companion.channelName)} with Discord speaking events.` : "In the Developer Portal, enable Activities, map / to pngcalls.yarnobachmann.nl, and enable both User Install and Guild Install. Then launch PNGCalls from the Discord App Launcher in the DM or voice call."}</p></div>
              <div class="discord-config-actions">${discordConnection?.activityUrl ? `<a class="btn discord-btn" href="${escapeHtml(discordConnection.activityUrl)}" target="_blank" rel="noopener">Open PNGCalls in Discord</a>` : ""}</div>
              <div class="activity-artwork">
                <img class="activity-artwork-icon" src="/assets/discord/pngcalls-activity-icon.gif" alt="Animated PNGCalls Activity icon" />
                <div><strong>Discord artwork requires a manual portal upload</strong><p class="subtle">Upload the Zeph PNG under General Information as the App Icon. Upload the wall banner under Activities as the Activity Cover Image. Discord does not copy these files from PNGCalls automatically.</p><div class="discord-config-actions"><a class="btn ghost" href="/assets/discord/pngcalls-activity-icon.gif" download>Download image GIF</a><a class="btn ghost" href="/assets/discord/pngcalls-activity-icon.png" download>Download App Icon PNG</a><a class="btn ghost" href="/assets/discord/pngcalls-activity-banner.png" download>Download Activity Cover</a></div></div>
              </div>
              <details><summary>Windows EXE fallback</summary><p class="subtle">Use this only while the Activity is awaiting Discord approval or for troubleshooting. Pairing is saved after the first setup.</p><div class="discord-config-actions"><a class="btn ghost" href="${escapeHtml(discordConnection?.companionDownloadUrl || session.companion?.downloadUrl || "#")}" download>Download Windows EXE</a>${discordConnection?.connected && !discordConnection.connected.rpcReady ? `<a class="btn" href="/auth/discord/companion">Authorize EXE fallback</a>` : ""}${discordConnection?.connected?.rpcReady ? `<button id="pair-discord-companion" class="btn" type="button">${session.companion?.paired ? "Replace saved pairing" : "Create one-time pairing"}</button>` : ""}${session.companion?.paired ? `<button id="remove-discord-companion" class="btn ghost danger" type="button">Forget companion</button>` : ""}</div></details>
            </div>
          </section>
          <div class="settings-actions"><button class="btn primary" type="submit">Save settings</button><button id="sign-out" class="btn ghost" type="button">Sign out</button></div>
        </form>
      </section>
    </main>
  </div>`;

  const copyJoin = () => copyField(document.querySelector(activeView === "players" ? "#room-invite-url" : "#overlay-invite-url"), "Player link copied");
  document.querySelector("#copy-join").onclick = copyJoin;
  document.querySelector("#copy-join-2").onclick = copyJoin;
  document.querySelector("#copy-join-room").onclick = copyJoin;
  document.querySelector("#copy-join-room-2").onclick = copyJoin;
  document.querySelector("#copy-overlay").onclick = () => copyField(document.querySelector("#obs-source-url"), "OBS link copied");
  document.querySelector("#reset-overlay").onclick = async (event) => {
    if (!confirm("Create a new OBS link? The old one stops working, so you must paste the new link into OBS.")) return;
    const button = event.currentTarget;
    button.disabled = true;
    try {
      stopDashboardLive();
      session = await api(`/api/sessions/${session.id}/reset-overlay`, { method: "POST" });
      toast("New OBS link ready. Update your OBS browser source.");
      renderDashboard();
    } catch (error) {
      button.disabled = false;
      toast(error.message);
    }
    startDashboardLive();
  };
  bindPlacementEditor();
  const presetSelect = document.querySelector("#layout-preset-select");
  const selectedPresetId = () => Number.parseInt(presetSelect?.value || "", 10);
  document.querySelector("#save-layout-preset").onclick = async () => {
    const nameInput = document.querySelector("#layout-preset-name");
    const name = nameInput.value.trim();
    if (!name) { nameInput.focus(); toast("Give this layout a name"); return; }
    try {
      await api(`/api/sessions/${session.id}/layouts`, { method: "POST", body: JSON.stringify({ name, playerIds: players.map((player) => player.id) }) });
      savedLayouts = await api(`/api/sessions/${session.id}/layouts`);
      renderDashboard();
      toast(`Saved “${name}” with ${players.length} ${players.length === 1 ? "player" : "players"}`);
    } catch (error) { toast(error.message); }
  };
  document.querySelector("#load-layout-preset").onclick = async () => {
    const presetId = selectedPresetId();
    if (!Number.isSafeInteger(presetId)) { presetSelect.focus(); toast("Choose a saved layout first"); return; }
    try {
      const secrets = { joinToken: session.joinToken, overlayToken: session.overlayToken };
      const result = await api(`/api/sessions/${session.id}/layouts/${presetId}/load`, { method: "POST" });
      session = { ...result.room, ...secrets };
      placementEditing = false;
      placementExpanded = false;
      selectedPlacementId = null;
      renderDashboard();
      const waiting = result.missingNames?.length ? ` Waiting for: ${result.missingNames.join(", ")}.` : "";
      toast(`Loaded layout for ${result.matchedCount} ${result.matchedCount === 1 ? "player" : "players"}.${waiting}`);
    } catch (error) { toast(error.message); }
  };
  document.querySelector("#delete-layout-preset").onclick = async () => {
    const presetId = selectedPresetId();
    const preset = savedLayouts.find((entry) => entry.id === presetId);
    if (!preset) { presetSelect.focus(); toast("Choose a saved layout first"); return; }
    if (!confirm(`Delete the saved layout “${preset.name}”?`)) return;
    try {
      await api(`/api/sessions/${session.id}/layouts/${presetId}`, { method: "DELETE" });
      savedLayouts = await api(`/api/sessions/${session.id}/layouts`);
      renderDashboard();
      toast("Saved layout deleted");
    } catch (error) { toast(error.message); }
  };
  connectDashboardWebcams();
  document.querySelectorAll("[data-reset-player-link]").forEach((button) => {
    button.onclick = async () => {
      if (!confirm("Create a new player link and remove all invited guests? The old player link will stop working. Your OBS browser source will stay the same.")) return;
      const resetButtons = [...document.querySelectorAll("[data-reset-player-link]")];
      resetButtons.forEach((resetButton) => { resetButton.disabled = true; });
      try {
        session = await api(`/api/sessions/${session.id}/reset-join`, { method: "POST" });
        toast("New player link ready. The OBS link did not change.");
        renderDashboard();
      } catch (error) {
        resetButtons.forEach((resetButton) => { resetButton.disabled = false; });
        toast(error.message);
      }
    };
  });
  document.querySelector("#add-player").onclick = () => showPlayerModal();
  document.querySelectorAll(".edit").forEach((button) => button.onclick = () => showPlayerModal(players.find((player) => player.id === button.dataset.id)));
  document.querySelectorAll("[data-player-visibility]").forEach((button) => {
    button.onclick = async () => {
      const player = players.find((entry) => entry.id === button.dataset.playerVisibility);
      if (!player) return;
      button.disabled = true;
      try {
        const updated = await api(`/api/sessions/${session.id}/players/${encodeURIComponent(player.id)}`, { method: "PUT", body: JSON.stringify({ overlayVisible: player.overlayVisible === false }) });
        player.overlayVisible = updated.overlayVisible !== false;
        if (selectedPlacementId === player.id && !player.overlayVisible) selectedPlacementId = visiblePlayers.find((entry) => entry.id !== player.id)?.id || null;
        renderDashboard();
        toast(`${player.name} is now ${player.overlayVisible ? "shown" : "hidden"} in preview and OBS`);
      } catch (error) { button.disabled = false; toast(error.message); }
    };
  });
  document.querySelectorAll(".mic").forEach((button) => {
    const setSpeaking = (speaking) => api(`/api/sessions/${session.id}/manual/${encodeURIComponent(button.dataset.id)}`, { method: "POST", body: JSON.stringify({ speaking }) }).catch((error) => toast(error.message));
    button.onpointerdown = () => setSpeaking(true);
    button.onpointerup = button.onpointerleave = button.onpointercancel = () => setSpeaking(false);
    let keyboardSpeaking = false;
    button.onkeydown = (event) => {
      if (event.key !== " " && event.key !== "Enter") return;
      event.preventDefault();
      if (keyboardSpeaking) return;
      keyboardSpeaking = true;
      setSpeaking(true);
    };
    const endKeyboardTest = () => {
      if (!keyboardSpeaking) return;
      keyboardSpeaking = false;
      setSpeaking(false);
    };
    button.onkeyup = (event) => {
      if (event.key === " " || event.key === "Enter") endKeyboardTest();
    };
    button.onblur = endKeyboardTest;
  });
  document.querySelector("#layout").onchange = async (event) => {
    event.target.disabled = true;
    try { await chooseAutomaticLayout(event.target.value); }
    catch (error) { event.target.disabled = false; toast(error.message); }
  };
  document.querySelectorAll("[data-view]").forEach((button) => button.onclick = () => {
    activeView = button.dataset.view;
    renderDashboard();
    document.querySelector(".nav-item.active").focus({ preventScroll: true });
  });
  document.querySelector("#settings-form").onsubmit = async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const secrets = { joinToken: session.joinToken, overlayToken: session.overlayToken };
    const chosenLayout = form.get("layout");
    const nextLayout = chosenLayout || session.layout;
    if (chosenLayout && (customArrangement || nextLayout !== session.layout)) await api(`/api/sessions/${session.id}/placements`, { method: "PUT", body: JSON.stringify({ reset: true }) });
    session = await api(`/api/sessions/${session.id}`, { method: "PATCH", body: JSON.stringify({ name: form.get("name"), layout: nextLayout, background: form.get("background") }) });
    Object.assign(session, secrets);
    toast("Settings saved");
    renderDashboard();
  };
  document.querySelector("#sign-out").onclick = async () => {
    await api("/api/auth/logout", { method: "POST" });
    await initializeHost();
    refreshTutorialHelper();
  };
  document.querySelector("#copy-discord-callback").onclick = () => navigator.clipboard.writeText(document.querySelector("#discord-callback").value).then(() => toast("Discord redirect URL copied"));
  document.querySelector("#save-discord-config").onclick = async () => {
    const button = document.querySelector("#save-discord-config");
    button.disabled = true;
    try {
      await api("/api/discord/config", { method: "POST", body: JSON.stringify({ clientId: document.querySelector("#discord-client-id").value, clientSecret: document.querySelector("#discord-client-secret").value }) });
      discordConnection = await api("/api/discord/status");
      toast("Discord configuration saved");
      renderDashboard();
    } catch (error) {
      toast(error.message);
      button.disabled = false;
    }
  };
  document.querySelector("#disconnect-discord")?.addEventListener("click", async () => {
    await api("/api/discord/disconnect", { method: "POST" });
    discordConnection = await api("/api/discord/status");
    toast("Discord disconnected");
    renderDashboard();
  });
  document.querySelector("#remove-discord-config")?.addEventListener("click", async () => {
    if (!confirm("Remove the saved Discord configuration and disconnect the account?")) return;
    await api("/api/discord/config", { method: "DELETE" });
    discordConnection = await api("/api/discord/status");
    toast("Discord configuration removed");
    renderDashboard();
  });
  document.querySelector("#pair-discord-companion")?.addEventListener("click", async () => {
    const result = await api(`/api/sessions/${session.id}/discord-companion/pair`, { method: "POST" });
    const modal = document.createElement("div");
    modal.className = "modal";
    modal.innerHTML = `<section class="modal-card pairing-modal" role="dialog" aria-modal="true" aria-labelledby="pairing-title"><h2 id="pairing-title">Pair the Windows companion</h2><ol><li>Download and open PNGCalls-Companion.exe.</li><li>Enter <strong>${escapeHtml(origin)}</strong> as the PNGCalls address.</li><li>Paste the pairing code below. It is replaced whenever you create a new one.</li></ol><div class="copy-field"><input id="companion-pairing-code" class="input mono" value="${escapeHtml(result.pairingCode)}" readonly /><button id="copy-companion-code" class="btn primary" type="button">Copy code</button></div><p class="hint">Windows may warn that this unsigned personal application is not commonly downloaded. The source and build workflow are included in this repository.</p><div class="actions"><a class="btn ghost" href="${escapeHtml(result.downloadUrl)}" download>Download EXE</a><button id="close-pairing" class="btn" type="button">Done</button></div></section>`;
    document.body.append(modal);
    modal.querySelector("#copy-companion-code").onclick = () => navigator.clipboard.writeText(result.pairingCode).then(() => toast("Pairing code copied"));
    modal.querySelector("#close-pairing").onclick = () => { modal.remove(); loadDashboard(); };
  });
  document.querySelector("#remove-discord-companion")?.addEventListener("click", async () => {
    if (!confirm("Forget this companion and stop importing the current Discord call?")) return;
    await api(`/api/sessions/${session.id}/discord-companion/pair`, { method: "DELETE" });
    toast("Discord companion forgotten");
    await loadDashboard();
  });
}

function showPlayerModal(player = null) {
  const modal = document.createElement("dialog");
  modal.className = "player-dialog";
  modal.setAttribute("aria-labelledby", "player-dialog-title");
  const opener = document.activeElement;
  modal.innerHTML = `<form class="modal-card" id="player-form">
    <h2 id="player-dialog-title">${player ? "Edit player" : "Add player"}</h2>
    <div class="field"><label for="player-display-name">Display name</label><input id="player-display-name" name="name" class="input" required maxlength="60" autofocus value="${escapeHtml(player?.name || "")}" /></div>
    <div class="two-col"><div class="field"><label for="player-idle-image">Avatar image</label><input id="player-idle-image" name="idle" class="input" type="file" accept="image/png,image/jpeg,image/webp,image/gif" /></div><div class="field"><label for="player-talking-image">Speaking image</label><input id="player-talking-image" name="talking" class="input" type="file" accept="image/png,image/jpeg,image/webp,image/gif" /></div></div>
    <label class="check-row"><input name="overlayVisible" type="checkbox" ${player?.overlayVisible !== false ? "checked" : ""} /><span>Show this player in the live preview and OBS</span></label>
    <details class="appearance-options">
    <summary>Name and speaking effects</summary>
    <div class="field"><label for="player-stable-id">Stable player ID</label><input id="player-stable-id" name="id" class="input mono" value="${escapeHtml(player?.id || "")}" ${player ? "readonly" : ""} /><span class="hint">Leave blank to generate an ID automatically.</span></div>
    <div class="field"><label>Name font</label><select name="nameFont" class="input font-choice font-${normalizeNameFont(player?.nameFont)}">${nameFontOptions(normalizeNameFont(player?.nameFont))}</select></div>
    <div class="field"><label>Name position</label><select name="namePosition" class="input">${namePositionOptions(player?.nameVisible === false ? "hidden" : "current")}</select><span class="hint">Choose a preset or hide the name, then fine tune it by dragging the name in Arrange players.</span></div>
    <div class="two-col"><div class="field"><label>Name background</label><select name="nameBackground" class="input"><option value="solid" ${player?.nameBackground !== "none" ? "selected" : ""}>Background color</option><option value="none" ${player?.nameBackground === "none" ? "selected" : ""}>No background</option></select></div><div class="field"><label>Background color</label><input name="nameBackgroundColor" class="input" type="color" value="${escapeHtml(player?.nameBackgroundColor || "#090305")}" /></div></div>
    ${player?.source === "discord" ? `<label class="check-row"><input name="useDiscordAvatar" type="checkbox" ${player.useDiscordAvatar !== false ? "checked" : ""} /><span>Use this person's Discord profile picture when no custom image is set</span></label>` : ""}
    <div class="field"><label>Speaking accent</label><input name="accent" class="input" type="color" value="${escapeHtml(player?.accent || "#d0193c")}" /><span class="hint">Used for the name outline, webcam border, and glow while speaking.</span></div>
    <div class="animation-controls"><label class="check-row"><input id="animate-speaking" name="animateSpeaking" type="checkbox" ${player?.speakingAnimation && player.speakingAnimation !== "none" ? "checked" : ""} /><span>Animate while speaking</span></label><div class="field"><label for="speaking-animation">Animation style</label><select id="speaking-animation" name="speakingAnimation" class="input">${speakingAnimationOptions(player?.speakingAnimation)}</select></div></div>
    </details>
    <p id="player-error" class="form-error" role="alert"></p>
    <div class="actions"><button class="btn primary" type="submit">Save player</button><button class="btn ghost" type="button" id="cancel-modal">Cancel</button>${player ? `<button class="btn ghost danger" type="button" id="delete-player">Remove player</button>` : ""}</div>
  </form>`;
  document.body.append(modal);
  modal.showModal();
  modal.addEventListener("close", () => { modal.remove(); opener?.focus(); }, { once: true });
  modal.querySelector("#cancel-modal").onclick = () => modal.close();
  const errorMessage = modal.querySelector("#player-error");
  const actionButtons = modal.querySelectorAll(".actions button");
  const setBusy = (busy) => actionButtons.forEach((button) => { button.disabled = busy; });
  modal.addEventListener("cancel", (event) => {
    if (actionButtons[0].disabled) event.preventDefault();
  });
  const animationToggle = document.querySelector("#animate-speaking");
  const animationSelect = document.querySelector("#speaking-animation");
  const syncAnimationControl = () => { animationSelect.disabled = !animationToggle.checked; };
  animationToggle.onchange = syncAnimationControl;
  syncAnimationControl();
  const generatedId = `player-${crypto.getRandomValues(new Uint32Array(2)).join("-")}`;
  document.querySelector("#player-form").onsubmit = async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const id = String(form.get("id")).trim() || generatedId;
    const positionPreset = namePositionPresets[form.get("namePosition")];
    errorMessage.textContent = "";
    setBusy(true);
    try {
      await api(`/api/sessions/${session.id}/players/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify({ name: form.get("name"), overlayVisible: Boolean(form.get("overlayVisible")), nameFont: form.get("nameFont"), nameBackground: form.get("nameBackground"), nameBackgroundColor: form.get("nameBackgroundColor"), nameVisible: form.get("namePosition") !== "hidden", ...(positionPreset ? { nameOffsetX: positionPreset.x, nameOffsetY: positionPreset.y } : {}), accent: form.get("accent"), pinned: true, speakingAnimation: form.get("animateSpeaking") ? form.get("speakingAnimation") : "none", ...(player?.source === "discord" ? { useDiscordAvatar: Boolean(form.get("useDiscordAvatar")) } : {}) }) });
      if (form.get("idle")?.size || form.get("talking")?.size) {
        const images = new FormData();
        if (form.get("idle")?.size) images.append("idle", form.get("idle"));
        if (form.get("talking")?.size) images.append("talking", form.get("talking"));
        await api(`/api/sessions/${session.id}/players/${encodeURIComponent(id)}/images`, { method: "POST", body: images });
      }
    } catch (error) {
      errorMessage.textContent = error.message;
      setBusy(false);
      return;
    }
    modal.close();
    await loadDashboard().catch((error) => toast(error.message));
  };
  if (player) document.querySelector("#delete-player").onclick = async () => {
    if (!confirm(`Remove ${player.name} from this room?`)) return;
    errorMessage.textContent = "";
    setBusy(true);
    try {
      await api(`/api/sessions/${session.id}/players/${encodeURIComponent(player.id)}`, { method: "DELETE" });
    } catch (error) {
      errorMessage.textContent = error.message;
      setBusy(false);
      return;
    }
    modal.close();
    await loadDashboard().catch((error) => toast(error.message));
  };
}

async function loadDashboard() {
  try {
    session = await api(`/api/sessions/${sessionId}`);
    [discordConnection, savedLayouts] = await Promise.all([
      api("/api/discord/status").catch(() => ({ configured: false, connected: null })),
      api(`/api/sessions/${sessionId}/layouts`).catch(() => []),
    ]);
    renderDashboard();
    startDashboardLive();
  } catch {
    localStorage.removeItem("pngcalls.sessionId");
    localStorage.removeItem("relay.sessionId");
    sessionId = null;
    await initializeHost();
  }
}

async function initializeHost() {
  const auth = await api("/api/auth/status");
  csrfToken = auth.csrfToken;
  if (!auth.authenticated) {
    renderAuth(auth.needsSetup, auth.needsSetupCode);
    return;
  }
  const rooms = await api("/api/sessions");
  const selected = rooms.find((room) => room.id === sessionId) || rooms[0];
  if (!selected) {
    renderWelcome();
    return;
  }
  sessionId = selected.id;
  localStorage.setItem("pngcalls.sessionId", sessionId);
  await loadDashboard();
}

async function runJoin() {
  const [, id, joinToken] = pathParts;
  const storageKey = `pngcalls.join.${id}`;
  const draftKey = `pngcalls.joinDraft.${id}`;
  let identity = storedJson(storageKey);
  let draft = storedJson(draftKey, {});
  let cameraPreviewStream = null;
  let cropPreviewAnimation = 0;

  const restoredIdentity = (player, previous = {}) => ({
    ...previous,
    playerId: player.id,
    name: player.name || previous.name || "Player",
    nameFont: normalizeNameFont(player.nameFont || previous.nameFont),
    namePosition: player.nameVisible === false ? "hidden" : previous.namePosition || "below",
    nameOffsetX: player.nameOffsetX ?? previous.nameOffsetX ?? 0,
    nameOffsetY: player.nameOffsetY ?? previous.nameOffsetY ?? 8,
    nameSize: player.nameSize ?? previous.nameSize ?? 1,
    nameVisible: player.nameVisible !== false,
    nameBackground: player.nameBackground || previous.nameBackground || "solid",
    nameBackgroundColor: player.nameBackgroundColor || previous.nameBackgroundColor || "#090305",
    displaySize: player.displaySize ?? previous.displaySize ?? 1,
    positionX: player.positionX ?? null,
    positionY: player.positionY ?? null,
    customLayout: (player.positionX !== null && player.positionX !== undefined && player.positionY !== null && player.positionY !== undefined) || previous.customLayout === true,
    accent: player.accent || previous.accent || "#d0193c",
    speakingAnimation: player.speakingAnimation || previous.speakingAnimation || "none",
    mediaMode: player.mediaMode || previous.mediaMode || "png",
    idleTransparent: player.idleTransparent ?? previous.idleTransparent,
    idleImage: player.idleImage || previous.idleImage || "",
    talkingImage: player.talkingImage || previous.talkingImage || player.idleImage || previous.idleImage || "",
    microphoneDeviceId: String(previous.microphoneDeviceId || ""),
    cameraDeviceId: String(previous.cameraDeviceId || ""),
    cameraFps: previous.cameraFps === 60 ? 60 : 30,
    crop: normalizeCrop(previous.crop),
  });

  const stopCameraPreview = () => {
    cancelAnimationFrame(cropPreviewAnimation);
    cropPreviewAnimation = 0;
    cameraPreviewStream?.getTracks().forEach((track) => track.stop());
    cameraPreviewStream = null;
  };

  const renderForm = () => {
    app.innerHTML = `<main class="join-page">
      <section class="join-card">
        ${brandMarkup()}
        <h1>Join the overlay</h1>
        <p class="join-copy">Use an image or your camera to appear on stream. Your microphone audio stays on this device.</p>
        <form id="join-form" class="stack">
          <div class="field"><label for="join-display-name">Display name</label><input id="join-display-name" class="input" name="name" required maxlength="60" value="${escapeHtml(draft.name || "")}" /></div>
          <div class="field"><label for="media-mode">Appear on stream as</label><select id="media-mode" class="input" name="mediaMode"><option value="png" ${draft.mediaMode !== "webcam" ? "selected" : ""}>Image avatar</option><option value="webcam" ${draft.mediaMode === "webcam" ? "selected" : ""}>Webcam</option></select></div>
          <div id="png-fields" class="two-col"><div class="field"><label for="join-idle-image">Avatar image</label><input id="join-idle-image" class="input" name="idle" type="file" required accept="image/png,image/jpeg,image/webp,image/gif" /></div><div class="field"><label for="join-talking-image">Speaking image <span class="hint">(optional)</span></label><input id="join-talking-image" class="input" name="talking" type="file" accept="image/png,image/jpeg,image/webp,image/gif" /></div></div>
          <details id="microphone-fields" class="appearance-options microphone-options">
            <summary>Microphone <span class="hint">optional settings</span></summary>
            <div class="field"><label for="microphone-device">Microphone source</label><div class="camera-actions"><select id="microphone-device" class="input" name="microphoneDeviceId"><option value="${escapeHtml(draft.microphoneDeviceId || "")}">${draft.microphoneDeviceId ? "Saved microphone" : "System default microphone"}</option></select><button id="find-microphones" class="btn ghost" type="button">Find microphones</button></div></div>
            <p id="microphone-status" class="hint" role="status">Use the default microphone or choose another.</p>
          </details>
          <section id="camera-fields" class="camera-picker" hidden>
            <div class="field"><label for="camera-device">Camera source</label><div class="camera-actions"><select id="camera-device" class="input" name="cameraDeviceId" disabled><option value="">Find cameras first</option></select><button id="find-cameras" class="btn ghost" type="button">Find cameras</button></div></div>
            <div class="field"><label for="camera-fps">Frame rate</label><select id="camera-fps" class="input" name="cameraFps"><option value="30" ${draft.cameraFps === 60 ? "" : "selected"}>30 FPS</option><option value="60" ${draft.cameraFps === 60 ? "selected" : ""}>60 FPS</option></select></div>
            <video id="camera-test-preview" autoplay muted playsinline hidden></video>
            <canvas id="crop-test-preview" class="camera-preview" width="640" height="360" hidden></canvas>
            ${cropControlsMarkup(true)}
            <p id="camera-status" class="hint" role="status">Use Find cameras to select and preview a source, including OBS Virtual Camera if it is running.</p>
          </section>
          <p id="webcam-note" class="hint" hidden>Camera frames go to this PNGCalls server while you are connected.</p>
          <details class="appearance-options">
            <summary>Name and speaking effects</summary>
            <div class="field"><label for="name-font">Name font</label><select id="name-font" class="input font-choice font-${normalizeNameFont(draft.nameFont)}" name="nameFont">${nameFontOptions(normalizeNameFont(draft.nameFont))}</select><span id="font-preview" class="font-preview font-${normalizeNameFont(draft.nameFont)}">Your name will look like this</span></div>
            <div class="field"><label for="join-name-position">Name position</label><select id="join-name-position" class="input" name="namePosition">${namePositionOptions(draft.namePosition || "below", false)}</select></div>
            <div class="field"><label for="join-accent">Speaking accent</label><input id="join-accent" class="input" name="accent" type="color" value="${escapeHtml(draft.accent || "#d0193c")}" /></div>
            <div class="animation-controls"><label class="check-row"><input id="animate-speaking" name="animateSpeaking" type="checkbox" ${draft.speakingAnimation && draft.speakingAnimation !== "none" ? "checked" : ""} /><span>Animate while speaking</span></label><div class="field"><label for="speaking-animation">Animation style</label><select id="speaking-animation" name="speakingAnimation" class="input">${speakingAnimationOptions(draft.speakingAnimation)}</select></div></div>
          </details>
          <button class="btn primary" type="submit">Join and enable microphone</button>
          <p id="join-error" class="form-error" role="alert"></p>
        </form>
      </section>
      ${studioShelfMarkup("join-studio-shelf")}
    </main>`;
    const modeSelect = document.querySelector("#media-mode");
    const nameInput = document.querySelector("input[name='name']");
    const nameFontSelect = document.querySelector("#name-font");
    const fontPreview = document.querySelector("#font-preview");
    const syncFontPreview = () => {
      nameFontSelect.className = `input font-choice font-${normalizeNameFont(nameFontSelect.value)}`;
      fontPreview.className = `font-preview font-${normalizeNameFont(nameFontSelect.value)}`;
      fontPreview.textContent = nameInput.value.trim() || "Your name will look like this";
    };
    nameFontSelect.onchange = syncFontPreview;
    nameInput.oninput = syncFontPreview;
    syncFontPreview();
    const syncMode = () => {
      const webcam = modeSelect.value === "webcam";
      document.querySelector("#png-fields").hidden = webcam;
      document.querySelector("#camera-fields").hidden = !webcam;
      document.querySelector("#webcam-note").hidden = !webcam;
      document.querySelector("#join-idle-image").required = !webcam;
      if (!webcam) stopCameraPreview();
    };
    modeSelect.onchange = syncMode;
    syncMode();
    const animationToggle = document.querySelector("#animate-speaking");
    const animationSelect = document.querySelector("#speaking-animation");
    const joinForm = document.querySelector("#join-form");
    const saveDraft = () => {
      const form = new FormData(joinForm);
      draft = {
        name: String(form.get("name") || ""),
        nameFont: normalizeNameFont(form.get("nameFont")),
        namePosition: (namePositionPresets[form.get("namePosition")] || form.get("namePosition") === "hidden") ? form.get("namePosition") : "below",
        mediaMode: form.get("mediaMode") === "webcam" ? "webcam" : "png",
        accent: String(form.get("accent") || "#d0193c"),
        speakingAnimation: form.get("animateSpeaking") ? String(form.get("speakingAnimation") || "bounce") : "none",
        microphoneDeviceId: String(form.get("microphoneDeviceId") || ""),
        cameraDeviceId: String(form.get("cameraDeviceId") || draft.cameraDeviceId || ""),
        cameraFps: form.get("cameraFps") === "60" ? 60 : 30,
        crop: normalizeCrop({ zoom: form.get("cropZoom"), x: form.get("cropX"), y: form.get("cropY") }),
      };
      localStorage.setItem(draftKey, JSON.stringify(draft));
    };
    const syncAnimation = () => { animationSelect.disabled = !animationToggle.checked; };
    animationToggle.onchange = syncAnimation;
    syncAnimation();
    joinForm.addEventListener("input", saveDraft);
    joinForm.addEventListener("change", saveDraft);
    const cameraSelect = document.querySelector("#camera-device");
    const microphoneSelect = document.querySelector("#microphone-device");
    const microphoneStatus = document.querySelector("#microphone-status");
    const cameraStatus = document.querySelector("#camera-status");
    const cameraPreview = document.querySelector("#camera-test-preview");
    const cropPreview = document.querySelector("#crop-test-preview");
    const cropControls = document.querySelector("#crop-controls");
    const currentCrop = bindCropControls(draft.crop || {});
    document.querySelector("#find-microphones").onclick = async () => {
      microphoneStatus.textContent = "Requesting microphone access...";
      let permissionStream;
      try {
        permissionStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
        const activeDevice = permissionStream.getAudioTracks()[0]?.getSettings().deviceId || "";
        const devices = (await navigator.mediaDevices.enumerateDevices()).filter((device) => device.kind === "audioinput");
        const preferredDevice = devices.some((device) => device.deviceId === draft.microphoneDeviceId) ? draft.microphoneDeviceId : activeDevice;
        microphoneSelect.innerHTML = `<option value="">System default microphone</option>${devices.map((device, index) => `<option value="${escapeHtml(device.deviceId)}" ${device.deviceId === preferredDevice ? "selected" : ""}>${escapeHtml(device.label || `Microphone ${index + 1}`)}</option>`).join("")}`;
        microphoneStatus.textContent = devices.length ? `${devices.length} microphone${devices.length === 1 ? "" : "s"} found. Choose the input you want to use.` : "No microphones were found.";
        saveDraft();
      } catch (error) {
        microphoneStatus.textContent = `Microphone access failed: ${error.message}`;
      } finally {
        permissionStream?.getTracks().forEach((track) => track.stop());
      }
    };
    const renderCropPreview = () => {
      drawCroppedFrame(cameraPreview, cropPreview, currentCrop());
      cropPreviewAnimation = requestAnimationFrame(renderCropPreview);
    };
    const openCameraPreview = async (deviceId = "") => {
      stopCameraPreview();
      const video = deviceId ? { deviceId: { exact: deviceId }, width: { ideal: 640 }, height: { ideal: 360 } } : true;
      cameraPreviewStream = await navigator.mediaDevices.getUserMedia({ video, audio: false });
      cameraPreview.srcObject = cameraPreviewStream;
      await cameraPreview.play().catch(() => {});
      cropPreview.hidden = false;
      cropControls.hidden = false;
      renderCropPreview();
    };
    document.querySelector("#find-cameras").onclick = async () => {
      cameraStatus.textContent = "Requesting camera access...";
      let previewError = null;
      try {
        await openCameraPreview(cameraSelect.value);
      } catch (error) {
        previewError = error;
        stopCameraPreview();
        cropPreview.hidden = true;
        cropControls.hidden = true;
      }
      try {
        const devices = (await navigator.mediaDevices.enumerateDevices()).filter((device) => device.kind === "videoinput");
        const activeDevice = cameraPreviewStream?.getVideoTracks()[0]?.getSettings().deviceId || "";
        cameraSelect.innerHTML = devices.length
          ? `${activeDevice ? "" : `<option value="" selected disabled>Choose an available camera</option>`}${devices.map((device, index) => `<option value="${escapeHtml(device.deviceId)}" ${device.deviceId === activeDevice ? "selected" : ""}>${escapeHtml(device.label || `Camera ${index + 1}`)}</option>`).join("")}`
          : `<option value="">No cameras found</option>`;
        cameraSelect.disabled = !devices.length;
        cameraStatus.textContent = devices.length
          ? previewError ? `${devices.length} camera source${devices.length === 1 ? "" : "s"} found. The default camera is unavailable, so choose another source from the list.` : `${devices.length} camera source${devices.length === 1 ? "" : "s"} found and ready.`
          : "No camera sources were found.";
      } catch (error) {
        stopCameraPreview();
        cropPreview.hidden = true;
        cropControls.hidden = true;
        cameraStatus.textContent = `Camera access failed: ${error.message}`;
      }
    };
    cameraSelect.onchange = async () => {
      try {
        await openCameraPreview(cameraSelect.value);
        cameraStatus.textContent = "Camera source ready.";
      } catch (error) {
        cropPreview.hidden = true;
        cropControls.hidden = true;
        cameraStatus.textContent = `Could not open this camera: ${error.message}`;
      }
    };
    joinForm.onsubmit = async (event) => {
      event.preventDefault();
      const submit = event.submitter;
      const errorMessage = document.querySelector("#join-error");
      errorMessage.textContent = "";
      submit.disabled = true;
      submit.textContent = "Joining...";
      try {
        const form = new FormData(event.currentTarget);
        const mediaMode = form.get("mediaMode");
        const speakingAnimation = form.get("animateSpeaking") ? form.get("speakingAnimation") : "none";
        const selectedNamePosition = form.get("namePosition");
        const namePosition = namePositionPresets[selectedNamePosition] || namePositionPresets.below;
        saveDraft();
        const joined = await api(`/api/join/${id}/${joinToken}`, { method: "POST", body: JSON.stringify({ name: form.get("name"), nameFont: normalizeNameFont(form.get("nameFont")), nameVisible: selectedNamePosition !== "hidden", nameOffsetX: namePosition.x, nameOffsetY: namePosition.y, accent: form.get("accent"), mediaMode, speakingAnimation }) });
        identity = {
          playerId: joined.playerId,
          name: form.get("name"),
          nameFont: normalizeNameFont(form.get("nameFont")),
          namePosition: selectedNamePosition,
          nameOffsetX: namePosition.x,
          nameOffsetY: namePosition.y,
          nameVisible: selectedNamePosition !== "hidden",
          displaySize: joined.player?.displaySize ?? 1,
          idleTransparent: joined.player?.idleTransparent,
          positionX: joined.player?.positionX ?? null,
          positionY: joined.player?.positionY ?? null,
          customLayout: false,
          accent: form.get("accent"),
          speakingAnimation,
          mediaMode,
          microphoneDeviceId: form.get("microphoneDeviceId") || "",
          cameraDeviceId: mediaMode === "webcam" ? form.get("cameraDeviceId") || "" : "",
          cameraFps: mediaMode === "webcam" && form.get("cameraFps") === "60" ? 60 : 30,
          crop: mediaMode === "webcam" ? normalizeCrop({ zoom: form.get("cropZoom"), x: form.get("cropX"), y: form.get("cropY") }) : normalizeCrop(),
        };
        localStorage.setItem(storageKey, JSON.stringify(identity));
        if (mediaMode === "png") {
          const images = new FormData();
          images.append("idle", form.get("idle"));
          if (form.get("talking")?.size) images.append("talking", form.get("talking"));
          const imagePlayer = await api(`/api/join/${id}/${joinToken}/${identity.playerId}/images`, { method: "POST", body: images });
          identity.idleImage = imagePlayer.idleImage || "";
          identity.talkingImage = imagePlayer.talkingImage || identity.idleImage;
          localStorage.setItem(storageKey, JSON.stringify(identity));
        }
        stopCameraPreview();
        await startMic(id, joinToken, identity, storageKey);
      } catch (error) {
        stopCameraPreview();
        submit.disabled = false;
        submit.textContent = "Join and enable microphone";
        errorMessage.textContent = error.message;
      }
    };
  };

  if (!identity) {
    try {
      const resumed = await api(`/api/join/${id}/${joinToken}`, { method: "POST", body: JSON.stringify({ resumeOnly: true }) });
      identity = restoredIdentity(resumed.player);
      localStorage.setItem(storageKey, JSON.stringify(identity));
      return startMic(id, joinToken, identity, storageKey);
    } catch {
      return renderForm();
    }
  }
  try {
    const resumed = await api(`/api/join/${id}/${joinToken}`, { method: "POST", body: JSON.stringify({ playerId: identity.playerId }) });
    identity = restoredIdentity(resumed.player, identity);
    localStorage.setItem(storageKey, JSON.stringify(identity));
    await startMic(id, joinToken, identity, storageKey);
  } catch {
    localStorage.removeItem(storageKey);
    identity = null;
    renderForm();
  }
}

async function startMic(id, joinToken, identity, storageKey) {
  const useWebcam = identity.mediaMode === "webcam";
  const previewPlayer = {
    id: identity.playerId,
    name: identity.name || "Player",
    mediaMode: identity.mediaMode,
    idleImage: identity.idleImage || "",
    talkingImage: identity.talkingImage || identity.idleImage || "",
    accent: identity.accent || "#d0193c",
    speakingAnimation: identity.speakingAnimation || "none",
    nameFont: identity.nameFont || "rounded",
    nameOffsetX: identity.nameOffsetX ?? 0,
    nameOffsetY: identity.nameOffsetY ?? 8,
    nameSize: identity.nameSize ?? 1,
    nameBackground: identity.nameBackground || "solid",
    nameBackgroundColor: identity.nameBackgroundColor || "#090305",
    nameVisible: identity.nameVisible !== false,
    displaySize: identity.displaySize ?? 1,
    speaking: false,
    localWebcamPreview: useWebcam,
  };
  app.innerHTML = `<main class="join-page">${studioShelfMarkup("join-studio-shelf")}<section class="join-card active-mic">
    ${brandMarkup()}
    <div class="eyebrow">Connected as ${escapeHtml(identity.name)}</div>
    <h1>Keep this tab open</h1>
    <p class="join-copy">${useWebcam ? "Your camera frames go to this PNGCalls server while this tab stays open. You can minimize this window." : "You can minimize this window. Only your speaking status is sent to the overlay."}</p>
    <div class="guest-device-status">
      <div class="mic-state"><span id="mic-dot" class="dot"></span><strong id="mic-label">${useWebcam ? "Waiting for camera and microphone access" : "Waiting for microphone access"}</strong></div>
      <div class="meter"><span id="meter-bar"></span></div>
      <p id="media-help" class="hint" role="status" hidden>Allow access in your browser’s site permissions, then try again.</p>
      <button id="retry-media" class="btn" type="button" hidden>Retry device access</button>
    </div>
    <section class="guest-preview-panel"><div class="guest-preview-heading"><strong>Your overlay preview</strong><span>Speak to test it</span></div><div id="guest-live-preview" class="preview guest-relative-layout ${identity.customLayout ? "custom-layout" : ""}">${avatarMarkup(previewPlayer)}</div></section>
    <section class="crop-controls guest-name-controls">
      <div class="crop-heading"><strong>Your look</strong><span id="guest-look-save-state" class="hint">Changes save to the overlay</span></div>
      <div class="field"><label for="guest-idle-look">When you are quiet</label><select id="guest-idle-look" class="input"><option value="solid" ${identity.idleTransparent === false ? "selected" : ""}>Fully visible</option><option value="faded" ${identity.idleTransparent === false ? "" : "selected"}>Dimmed</option></select></div>
      <div class="field"><label for="guest-animation">While speaking</label><select id="guest-animation" class="input"><option value="none">No movement</option>${speakingAnimationOptions(identity.speakingAnimation)}</select></div>
    </section>
    <section id="guest-name-controls" class="crop-controls guest-name-controls">
      <div class="crop-heading"><strong>Adjust your name</strong><span id="guest-name-save-state" class="hint">Changes save to the overlay</span></div>
      <div class="field"><label for="guest-name-font">Font</label><select id="guest-name-font" class="input font-${normalizeNameFont(identity.nameFont)}">${nameFontOptions(normalizeNameFont(identity.nameFont))}</select></div>
      <div class="field"><label for="guest-name-visibility">Name display</label><select id="guest-name-visibility" class="input"><option value="visible" ${identity.nameVisible !== false ? "selected" : ""}>Visible</option><option value="hidden" ${identity.nameVisible === false ? "selected" : ""}>Hidden</option></select></div>
      <label for="guest-name-size"><span>Name size</span><output id="guest-name-size-value">${Math.round((identity.nameSize ?? 1) * 100)}%</output></label><input id="guest-name-size" type="range" min="0.5" max="3" step="0.05" value="${clamp(identity.nameSize ?? 1, 0.5, 3)}" />
      <label for="guest-name-x"><span>Horizontal position</span><output id="guest-name-x-value">${Math.round(identity.nameOffsetX ?? 0)}</output></label><input id="guest-name-x" type="range" min="-100" max="100" step="1" value="${clamp(identity.nameOffsetX ?? 0, -100, 100)}" />
      <label for="guest-name-y"><span>Vertical position</span><output id="guest-name-y-value">${Math.round(identity.nameOffsetY ?? 8)}</output></label><input id="guest-name-y" type="range" min="-100" max="100" step="1" value="${clamp(identity.nameOffsetY ?? 8, -100, 100)}" />
    </section>
    ${useWebcam ? `<video id="camera-preview" autoplay muted playsinline hidden></video><div class="field"><label for="live-camera-fps">Frame rate</label><select id="live-camera-fps" class="input"><option value="30" ${identity.cameraFps === 60 ? "" : "selected"}>30 FPS</option><option value="60" ${identity.cameraFps === 60 ? "selected" : ""}>60 FPS</option></select></div>${cropControlsMarkup()}` : ""}
    <button id="leave-room" class="btn ghost">Leave overlay</button>
  </section></main>`;

  let leaving = false;
  let presenceSocket;
  const previewAvatar = document.querySelector("#guest-live-preview .avatar");
  const guestNameFont = document.querySelector("#guest-name-font");
  const guestNameVisibility = document.querySelector("#guest-name-visibility");
  const guestNameSize = document.querySelector("#guest-name-size");
  const guestNameX = document.querySelector("#guest-name-x");
  const guestNameY = document.querySelector("#guest-name-y");
  const guestNameSaveState = document.querySelector("#guest-name-save-state");
  const syncGuestNameControls = () => {
    identity.nameFont = normalizeNameFont(guestNameFont.value);
    identity.nameSize = clamp(guestNameSize.value, 0.5, 3);
    identity.nameOffsetX = clamp(guestNameX.value, -100, 100);
    identity.nameOffsetY = clamp(guestNameY.value, -100, 100);
    identity.nameVisible = guestNameVisibility.value !== "hidden";
    previewAvatar.classList.remove(...nameFontValues.map((font) => `font-${font}`));
    previewAvatar.classList.add(`font-${identity.nameFont}`);
    previewAvatar.style.setProperty("--name-size", identity.nameSize);
    positionAvatarName(previewAvatar, identity);
    previewAvatar.classList.toggle("name-hidden", !identity.nameVisible);
    guestNameFont.className = `input font-${identity.nameFont}`;
    document.querySelector("#guest-name-size-value").textContent = `${Math.round(identity.nameSize * 100)}%`;
    document.querySelector("#guest-name-x-value").textContent = `${Math.round(identity.nameOffsetX)}`;
    document.querySelector("#guest-name-y-value").textContent = `${Math.round(identity.nameOffsetY)}`;
    localStorage.setItem(storageKey, JSON.stringify(identity));
  };
  const saveGuestNameControls = async () => {
    syncGuestNameControls();
    guestNameSaveState.textContent = "Saving...";
    try {
      await api(`/api/join/${id}/${joinToken}/${identity.playerId}/name-style`, { method: "PUT", body: JSON.stringify({ nameFont: identity.nameFont, nameSize: identity.nameSize, nameOffsetX: identity.nameOffsetX, nameOffsetY: identity.nameOffsetY, nameVisible: identity.nameVisible }) });
      guestNameSaveState.textContent = "Saved to the overlay";
    } catch (error) {
      guestNameSaveState.textContent = "Could not save";
      toast(error.message);
    }
  };
  [guestNameSize, guestNameX, guestNameY].forEach((input) => {
    input.oninput = syncGuestNameControls;
    input.onchange = saveGuestNameControls;
  });
  guestNameFont.onchange = saveGuestNameControls;
  guestNameVisibility.onchange = saveGuestNameControls;
  const guestIdleLook = document.querySelector("#guest-idle-look");
  const guestAnimation = document.querySelector("#guest-animation");
  guestAnimation.value = normalizeSpeakingAnimation(identity.speakingAnimation);
  previewAvatar.classList.toggle("idle-opaque", identity.idleTransparent === false);
  const saveGuestLook = async () => {
    const state = document.querySelector("#guest-look-save-state");
    identity.idleTransparent = guestIdleLook.value !== "solid";
    identity.speakingAnimation = guestAnimation.value;
    localStorage.setItem(storageKey, JSON.stringify(identity));
    applyPlayerState(previewAvatar, { ...identity, speaking: previewAvatar.dataset.speaking === "true" }, false);
    state.textContent = "Saving...";
    try {
      await api(`/api/join/${id}/${joinToken}/${identity.playerId}/look`, { method: "PUT", body: JSON.stringify({ idleTransparent: identity.idleTransparent, speakingAnimation: identity.speakingAnimation }) });
      state.textContent = "Saved to the overlay";
    } catch (error) {
      state.textContent = "Could not save";
      toast(error.message);
    }
  };
  guestIdleLook.onchange = saveGuestLook;
  guestAnimation.onchange = saveGuestLook;
  const syncGuestPlayerState = (player, customLayout) => {
    if (!player || player.id !== identity.playerId) return;
    const localSettings = {
      microphoneDeviceId: identity.microphoneDeviceId,
      cameraDeviceId: identity.cameraDeviceId,
      cameraFps: identity.cameraFps,
      crop: identity.crop,
    };
    identity = {
      ...identity,
      ...player,
      ...localSettings,
      displaySize: player.displaySize ?? identity.displaySize ?? 1,
      positionX: player.positionX ?? null,
      positionY: player.positionY ?? null,
      customLayout: Boolean(customLayout),
    };
    localStorage.setItem(storageKey, JSON.stringify(identity));
    const guestPreview = document.querySelector("#guest-live-preview");
    guestPreview.classList.toggle("custom-layout", identity.customLayout);
    previewAvatar.style.setProperty("--size", clamp(identity.displaySize || 1, 0.4, 2.5));
    applyPlayerState(previewAvatar, { ...identity, positionX: null, positionY: null }, false);
    guestIdleLook.value = identity.idleTransparent === false ? "solid" : "faded";
    guestAnimation.value = normalizeSpeakingAnimation(identity.speakingAnimation);
    guestNameFont.value = normalizeNameFont(identity.nameFont);
    guestNameVisibility.value = identity.nameVisible === false ? "hidden" : "visible";
    guestNameSize.value = clamp(identity.nameSize ?? 1, 0.5, 3);
    guestNameX.value = clamp(identity.nameOffsetX ?? 0, -100, 100);
    guestNameY.value = clamp(identity.nameOffsetY ?? 8, -100, 100);
    guestNameFont.className = `input font-${normalizeNameFont(identity.nameFont)}`;
    document.querySelector("#guest-name-size-value").textContent = `${Math.round(identity.nameSize * 100)}%`;
    document.querySelector("#guest-name-x-value").textContent = `${Math.round(identity.nameOffsetX)}`;
    document.querySelector("#guest-name-y-value").textContent = `${Math.round(identity.nameOffsetY)}`;
  };
  document.querySelector("#leave-room").onclick = async () => {
    leaving = true;
    stopCameraWorker();
    presenceSocket?.close();
    stream?.getTracks().forEach((track) => track.stop());
    document.querySelector("#leave-room").disabled = true;
    await api(`/api/join/${id}/${joinToken}/${identity.playerId}/leave`, { method: "POST", body: JSON.stringify({ forget: false }) }).catch(() => {});
    app.innerHTML = `<main class="join-page"><section class="join-card active-mic">${brandMarkup()}<div class="eyebrow">Disconnected</div><h1>Your setup is saved</h1><p class="join-copy">Your images, name settings, and the host's arrangement will be restored when you rejoin.</p><div class="actions"><button id="rejoin-room" class="btn primary" type="button">Rejoin overlay</button><button id="forget-room" class="btn ghost" type="button">Forget saved setup</button></div></section></main>`;
    document.querySelector("#rejoin-room").onclick = () => location.reload();
    document.querySelector("#forget-room").onclick = async () => {
      await api(`/api/join/${id}/${joinToken}/${identity.playerId}/leave`, { method: "POST", body: JSON.stringify({ forget: true }) }).catch(() => {});
      localStorage.removeItem(storageKey);
      location.reload();
    };
  };

  let speaking = false;
  const heartbeat = () => leaving ? Promise.resolve() : api(`/api/join/${id}/${joinToken}/${identity.playerId}/heartbeat`, {
    method: "POST",
    body: JSON.stringify({ speaking }),
  }).catch((error) => {
    if ([401, 404, 410].includes(error.status)) {
      leaving = true;
      location.reload();
    }
  });
  heartbeat();
  const protocol = location.protocol === "https:" ? "wss:" : "ws:";
  const sendSpeakingState = () => {
    if (presenceSocket?.readyState === WebSocket.OPEN) presenceSocket.send(JSON.stringify({ type: "state", speaking }));
  };
  const connectPresence = () => {
    if (leaving) return;
    const activeSocket = new WebSocket(`${protocol}//${location.host}/ws/join/${encodeURIComponent(id)}/${encodeURIComponent(joinToken)}/${encodeURIComponent(identity.playerId)}`);
    presenceSocket = activeSocket;
    activeSocket.onopen = sendSpeakingState;
    activeSocket.onmessage = (event) => {
      try {
        const message = JSON.parse(String(event.data));
        if (message.type === "player") syncGuestPlayerState(message.player, message.customLayout);
      } catch {}
    };
    activeSocket.onclose = () => {
      if (leaving || presenceSocket !== activeSocket) return;
      presenceSocket = null;
      heartbeat().finally(() => { if (!leaving) setTimeout(connectPresence, 1200); });
    };
  };
  connectPresence();
  setInterval(() => { if (!presenceSocket || presenceSocket.readyState > WebSocket.OPEN) heartbeat(); }, 3000);

  const requestedFps = identity.cameraFps === 60 ? 60 : 30;
  let stream;
  let stopCameraWorker = () => {};
  const requestMedia = () => {
    const camera = { width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: requestedFps, max: requestedFps } };
    if (identity.cameraDeviceId) camera.deviceId = { exact: identity.cameraDeviceId };
    const audio = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
    if (identity.microphoneDeviceId) audio.deviceId = { exact: identity.microphoneDeviceId };
    return navigator.mediaDevices.getUserMedia({
      audio,
      video: useWebcam ? camera : false,
    });
  };
  try {
    stream = await requestMedia();
  } catch (error) {
    if (identity.microphoneDeviceId && ["OverconstrainedError", "NotFoundError"].includes(error.name)) {
      identity.microphoneDeviceId = "";
      localStorage.setItem(storageKey, JSON.stringify(identity));
      try { stream = await requestMedia(); } catch {}
    }
    if (!stream && useWebcam && identity.cameraDeviceId && ["OverconstrainedError", "NotFoundError"].includes(error.name)) {
      identity.cameraDeviceId = "";
      localStorage.setItem(storageKey, JSON.stringify(identity));
      try { stream = await requestMedia(); } catch {}
    }
  }
  if (!stream) {
    document.querySelector("#mic-label").textContent = useWebcam ? "Camera and microphone access are required" : "Microphone access is required";
    document.querySelector("#media-help").hidden = false;
    const retry = document.querySelector("#retry-media");
    retry.hidden = false;
    retry.onclick = () => location.reload();
    return;
  }
  document.querySelector("#mic-dot").classList.add("live");
  document.querySelector("#mic-label").textContent = "Listening for your voice";

  if (useWebcam) {
    const video = document.querySelector("#camera-preview");
    const canvas = document.querySelector("#camera-output-preview");
    video.srcObject = stream;
    await video.play().catch(() => {});
    canvas.width = 640;
    canvas.height = 360;
    let crop = normalizeCrop(identity.crop);
    bindCropControls(crop, (value) => {
      crop = value;
      identity.crop = value;
      localStorage.setItem(storageKey, JSON.stringify(identity));
    });
    const drawPreview = () => {
      drawCroppedFrame(video, canvas, crop);
      requestAnimationFrame(drawPreview);
    };
    drawPreview();
    let cameraSocket;
    const connectPublisher = () => {
      cameraSocket = new WebSocket(`${protocol}//${location.host}/ws/publish/${encodeURIComponent(id)}/${encodeURIComponent(joinToken)}/${encodeURIComponent(identity.playerId)}`);
      cameraSocket.onclose = () => { if (!leaving) setTimeout(connectPublisher, 1500); };
    };
    connectPublisher();
    let sendingFrame = false;
    let fallbackSentAt = 0;
    // A separate canvas: the preview is only redrawn while this window is visible.
    const output = Object.assign(document.createElement("canvas"), { width: 640, height: 360 });
    const worker = new Worker("/camera-worker.js");
    const sendFrame = async (blob) => {
      try {
        if (blob && cameraSocket?.readyState === WebSocket.OPEN) {
          // On a slow connection frames are skipped, not queued, so the picture does not lag behind.
          if (cameraSocket.bufferedAmount < 192 * 1024) cameraSocket.send(blob);
        } else if (blob && Date.now() - fallbackSentAt > 250) {
          fallbackSentAt = Date.now();
          await api(`/api/join/${id}/${joinToken}/${identity.playerId}/webcam-frame`, { method: "PUT", headers: { "Content-Type": "image/jpeg" }, body: blob });
        }
      } catch {}
      sendingFrame = false;
    };
    const captureFrame = async () => {
      if (leaving || sendingFrame || !drawCroppedFrame(video, output, crop)) return;
      sendingFrame = true;
      try {
        if (typeof OffscreenCanvas === "function") {
          const picture = await createImageBitmap(output);
          worker.postMessage({ picture }, [picture]);
        } else {
          // Older browsers cannot encode in the worker, so it only keeps time for them.
          output.toBlob(sendFrame, "image/jpeg", 0.68);
        }
      } catch {
        sendingFrame = false;
      }
    };
    worker.onmessage = (event) => (event.data.tick ? captureFrame() : sendFrame(event.data.blob));
    stopCameraWorker = () => worker.terminate();
    const setFrameRate = async (fps) => {
      identity.cameraFps = fps === 60 ? 60 : 30;
      localStorage.setItem(storageKey, JSON.stringify(identity));
      const videoTrack = stream.getVideoTracks()[0];
      if (videoTrack?.applyConstraints) {
        await videoTrack.applyConstraints({ frameRate: { ideal: identity.cameraFps, max: identity.cameraFps } }).catch(() => {});
      }
      worker.postMessage({ interval: 1000 / identity.cameraFps });
    };
    const fpsSelect = document.querySelector("#live-camera-fps");
    fpsSelect.onchange = () => { setFrameRate(Number(fpsSelect.value)); };
    await setFrameRate(identity.cameraFps);
  }

  const updateSpeaking = (nextSpeaking, level) => {
    const changed = speaking !== nextSpeaking;
    speaking = nextSpeaking;
    const guestAvatar = document.querySelector("#guest-live-preview .avatar");
    guestAvatar?.classList.toggle("speaking", speaking);
    if (guestAvatar) guestAvatar.dataset.speaking = speaking ? "true" : "false";
    if (changed) syncAnimatedGifPlayback(guestAvatar, identity.idleImage || "", identity.talkingImage || identity.idleImage || "", speaking);
    document.querySelector("#meter-bar").style.transform = `scaleX(${Math.min(1, level * 12)})`;
    document.querySelector("#mic-label").textContent = speaking ? "Speaking" : "Listening for your voice";
    if (changed) sendSpeakingState();
  };
  const audioContext = new AudioContext();
  const source = audioContext.createMediaStreamSource(stream);
  document.addEventListener("visibilitychange", () => { if (!document.hidden && audioContext.state === "suspended") audioContext.resume().catch(() => {}); });
  try {
    await audioContext.audioWorklet.addModule("/speech-detector-worklet.js?v=2");
    const detector = new AudioWorkletNode(audioContext, "pngcalls-speech-detector");
    const silentOutput = audioContext.createGain();
    silentOutput.gain.value = 0;
    source.connect(detector).connect(silentOutput).connect(audioContext.destination);
    detector.port.onmessage = (event) => updateSpeaking(Boolean(event.data?.speaking), Number(event.data?.level || 0));
  } catch {
    const analyser = audioContext.createAnalyser();
    analyser.fftSize = 512;
    analyser.smoothingTimeConstant = 0.45;
    source.connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    let silenceFrames = 0;
    const measure = () => {
      analyser.getFloatTimeDomainData(samples);
      let energy = 0;
      for (const value of samples) energy += value * value;
      const level = Math.sqrt(energy / samples.length);
      const detected = level > 0.035;
      silenceFrames = detected ? 0 : silenceFrames + 1;
      updateSpeaking(detected || (speaking && silenceFrames < 8), level);
    };
    measure();
    setInterval(measure, 40);
  }
}

async function runOverlay() {
  document.body.className = "overlay-page";
  const [, id, overlayToken] = pathParts;
  let playerStructure = "";
  const render = (data) => {
    document.documentElement.style.background = "transparent";
    const nextStructure = playerSignature(data.players);
    const visiblePlayers = data.players.filter((player) => player.overlayVisible !== false);
    const customArrangement = hasCustomPlacement(visiblePlayers);
    const displayPlayers = automaticLayoutPlayers(visiblePlayers, data.layout);
    let stage = app.querySelector(".overlay-stage");
    if (!stage || nextStructure !== playerStructure) {
      app.querySelectorAll("img[data-webcam-src]").forEach((image) => { image.webcamSocket?.close(); if (image.dataset.webcamBlob) URL.revokeObjectURL(image.dataset.webcamBlob); });
      app.innerHTML = `<main class="overlay-stage ${escapeHtml(data.layout)} ${customArrangement ? "custom-layout" : "automatic-layout"}">${displayPlayers.map(avatarMarkup).join("")}</main>`;
      playerStructure = nextStructure;
      stage = app.querySelector(".overlay-stage");
    }
    stage.className = `overlay-stage ${data.layout} ${customArrangement ? "custom-layout" : "automatic-layout"}`;
    [...stage.querySelectorAll(".avatar")].forEach((avatar, index) => {
      const player = displayPlayers[index];
      applyPlayerState(avatar, player);
    });
    stage.querySelectorAll("img[data-webcam-src]").forEach((image) => connectWebcamStream(image, id, overlayToken, image.closest(".avatar").dataset.playerId));
  };
  let pollBusy = false;
  let stateSocket;
  const refresh = async () => {
    if (pollBusy) return;
    pollBusy = true;
    try { render(await api(`/api/overlay/${id}/${overlayToken}?now=${Date.now()}`)); }
    finally { pollBusy = false; }
  };
  try {
    await refresh();
    const connectState = () => {
      const protocol = location.protocol === "https:" ? "wss:" : "ws:";
      stateSocket = new WebSocket(`${protocol}//${location.host}/ws/overlay/${encodeURIComponent(id)}/${encodeURIComponent(overlayToken)}`);
      stateSocket.onmessage = (event) => {
        try {
          const data = JSON.parse(String(event.data));
          if (data.type === "speaking") applySpeaking(app.querySelector(`.avatar[data-player-id="${CSS.escape(data.playerId)}"]`), data.speaking);
          else render(data);
        } catch {}
      };
      stateSocket.onclose = () => setTimeout(connectState, 1000);
    };
    connectState();
    let polls = 0;
    setInterval(() => {
      if (stateSocket?.readyState === WebSocket.OPEN && ++polls % 3) return;
      refresh().catch(() => {});
    }, 2000);
  } catch {
    app.innerHTML = "";
  }
}

function showLoadError() {
  app.innerHTML = `<main class="join-page"><section class="join-card">${brandMarkup()}<h1>Couldn't open PNGCalls</h1><p class="join-copy">Check your connection to the server and try again.</p><button id="reload-app" class="btn primary" type="button">Try again</button></section></main>`;
  document.querySelector("#reload-app").onclick = () => location.reload();
}

if (isOverlay) runOverlay();
else if (isJoin) runJoin().catch(showLoadError);
else initializeHost().catch(showLoadError);
if (!isOverlay) setTimeout(mountTutorialHelper, 700);
