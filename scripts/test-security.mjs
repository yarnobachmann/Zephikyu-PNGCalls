import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import WebSocket from "ws";

const port = 4193;
const baseUrl = `http://127.0.0.1:${port}`;
const socketUrl = `ws://127.0.0.1:${port}`;
const testRoot = mkdtempSync(path.join(os.tmpdir(), "pngcalls-security-test-"));
const env = { ...process.env, PORT: String(port), HOST: "127.0.0.1", DATA_DIR: path.join(testRoot, "data"), UPLOAD_DIR: path.join(testRoot, "uploads"), NODE_ENV: "test", SETUP_CODE: "test-setup-code", CLIENT_IP_HEADER: "cf-connecting-ip", DEFAULT_ROOM_ID: "test-default", DEFAULT_JOIN_TOKEN: "test-default-join-key-0001", DEFAULT_OVERLAY_TOKEN: "test-default-overlay-key-01" };

assert.equal(spawnSync(process.execPath, ["scripts/init-db.mjs"], { env, stdio: "inherit" }).status, 0);
const server = spawn(process.execPath, ["server.mjs"], { env, stdio: ["ignore", "pipe", "ignore"] });
const ready = new Promise((resolve, reject) => {
  server.stdout.on("data", (chunk) => String(chunk).includes("is ready") && resolve());
  server.once("exit", (code) => reject(new Error(`Server exited early with code ${code}`)));
});

const post = (url, body, headers = {}) => fetch(baseUrl + url, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body || {}) });
const cookiesFrom = (response) => response.headers.getSetCookie().map((value) => value.split(";", 1)[0]).join("; ");
const open = (url, cookie) => new Promise((resolve, reject) => {
  const socket = new WebSocket(socketUrl + url, { headers: cookie ? { Cookie: cookie } : {} });
  socket.messages = [];
  socket.on("message", (data) => socket.messages.push(String(data)));
  socket.once("open", () => resolve(socket));
  socket.once("error", reject);
});
const pause = (ms = 400) => new Promise((resolve) => setTimeout(resolve, ms));
const sockets = [];

try {
  await ready;
  const account = { username: "test-host", password: "correct-horse-battery-staple" };
  assert.equal((await (await fetch(`${baseUrl}/api/auth/status`)).json()).needsSetupCode, true);
  assert.equal((await post("/api/auth/setup", account)).status, 403, "setup needs the code");
  const setupResponse = await post("/api/auth/setup", { ...account, setupCode: "test-setup-code" });
  assert.equal(setupResponse.status, 201);
  const host = { Cookie: cookiesFrom(setupResponse), "X-CSRF-Token": (await setupResponse.json()).csrfToken };

  // One visitor's wrong passwords do not lock out another.
  const wrong = { username: "test-host", password: "wrong-password-here" };
  let status;
  for (let i = 0; i < 12; i++) status = (await post("/api/auth/login", wrong, { "cf-connecting-ip": "203.0.113.5" })).status;
  assert.equal(status, 429);
  assert.equal((await post("/api/auth/login", account, { "cf-connecting-ip": "203.0.113.9" })).status, 200);

  const room = await (await post("/api/sessions", { name: "Test" }, host)).json();
  // The default room from the settings exists with exactly those links and is listed first.
  assert.equal((await (await fetch(`${baseUrl}/api/sessions`, { headers: host })).json())[0].id, env.DEFAULT_ROOM_ID);
  assert.equal((await fetch(`${baseUrl}/api/overlay/${env.DEFAULT_ROOM_ID}/${env.DEFAULT_OVERLAY_TOKEN}`)).status, 200);
  assert.equal((await fetch(`${baseUrl}/join/${env.DEFAULT_ROOM_ID}/${env.DEFAULT_JOIN_TOKEN}`)).status, 200);

  const joined = await post(`/api/join/${room.sessionId}/${room.joinToken}`, { name: "Cam", mediaMode: "webcam" });
  const guestCookie = cookiesFrom(joined);
  const guest = await joined.json();
  assert.equal("joinKey" in guest.player, false, "the player key stays in the cookie");

  const guestSocket = await open(`/ws/join/${room.sessionId}/${room.joinToken}/${guest.playerId}`, guestCookie);
  sockets.push(guestSocket);
  await pause();
  assert.ok(guestSocket.messages.length > 0, "guest receives its own state");
  assert.equal(guestSocket.messages.join("").includes(room.overlayToken), false, "guest never sees the overlay key");

  const frame = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0]), Buffer.alloc(200), Buffer.from([0xff, 0xd9])]);
  const stored = await fetch(`${baseUrl}/api/join/${room.sessionId}/${room.joinToken}/${guest.playerId}/webcam-frame`, { method: "PUT", headers: { "Content-Type": "image/jpeg", Cookie: guestCookie }, body: frame });
  assert.equal(stored.status, 204);
  const file = `webcam-${room.sessionId}-${guest.playerId}.jpg`;
  for (const url of [`/uploads/${file}`, `/uploads/${file.replace("w", "%77")}`, `/uploads/WEBCAM${file.slice(6)}`, `/uploads/x/..%2f${file}`]) {
    assert.notEqual((await fetch(baseUrl + url)).status, 200, `webcam picture is not public: ${url}`);
  }
  assert.equal((await fetch(`${baseUrl}/api/webcam/${room.sessionId}/${room.overlayToken}/${guest.playerId}`)).status, 200);

  // A talking change reaches the overlay at once, as its own small message.
  const watcher = await open(`/ws/overlay/${room.sessionId}/${room.overlayToken}`);
  sockets.push(watcher);
  await pause();
  assert.equal(JSON.parse(watcher.messages[0]).players[0].idleTransparent, false, "a camera starts fully visible");
  const arrival = (speaking) => new Promise((resolve) => {
    const started = performance.now();
    const listen = (data) => {
      const message = JSON.parse(String(data));
      if (message.type === "speaking" && message.speaking === speaking) { watcher.off("message", listen); resolve(performance.now() - started); }
    };
    watcher.on("message", listen);
    guestSocket.send(JSON.stringify({ type: "state", speaking }));
  });
  const delays = [];
  for (let i = 0; i < 10; i++) delays.push(await arrival(i % 2 === 0));
  console.log(`speaking change reaches the overlay in ${Math.max(...delays).toFixed(1)} ms at most`);
  await arrival(true);
  const during = await (await fetch(`${baseUrl}/api/overlay/${room.sessionId}/${room.overlayToken}`)).json();
  assert.equal(during.players[0].speaking, true, "the full room agrees");

  const look = await fetch(`${baseUrl}/api/join/${room.sessionId}/${room.joinToken}/${guest.playerId}/look`, { method: "PUT", headers: { "Content-Type": "application/json", Cookie: guestCookie }, body: JSON.stringify({ idleTransparent: true, speakingAnimation: "bounce" }) });
  assert.equal(look.status, 200);
  const looked = await look.json();
  assert.deepEqual([looked.idleTransparent, looked.speakingAnimation, "joinKey" in looked], [true, "bounce", false]);
  assert.equal((await fetch(`${baseUrl}/api/join/${room.sessionId}/${room.joinToken}/${guest.playerId}/look`, { method: "PUT" })).status, 401);

  // Oversized messages close that connection, not the server.
  for (const [url, cookie] of [["/ws/discord"], [`/ws/overlay/${room.sessionId}/${room.overlayToken}`], [`/ws/join/${room.sessionId}/${room.joinToken}/${guest.playerId}`, guestCookie]]) {
    const socket = await open(url, cookie);
    const closed = once(socket, "close");
    socket.on("error", () => {});
    socket.send("x".repeat(600 * 1024));
    await closed;
    await pause();
    assert.equal((await fetch(`${baseUrl}/api/health`)).status, 200, `server survives ${url.split("/")[2]}`);
  }

  const overlay = await open(`/ws/overlay/${room.sessionId}/${room.overlayToken}`);
  const overlayClosed = once(overlay, "close");
  assert.equal((await post(`/api/sessions/${room.sessionId}/reset-overlay`, {}, { Cookie: host.Cookie })).status, 403, "needs the security token");
  const renewed = await (await post(`/api/sessions/${room.sessionId}/reset-overlay`, {}, host)).json();
  assert.notEqual(renewed.overlayToken, room.overlayToken);
  assert.equal((await overlayClosed)[0], 4001);
  assert.equal((await fetch(`${baseUrl}/api/overlay/${room.sessionId}/${room.overlayToken}`)).status, 401);
  assert.equal((await fetch(`${baseUrl}/api/overlay/${room.sessionId}/${renewed.overlayToken}`)).status, 200);
  console.log("Setup code, per-visitor limits, private keys, crash protection and OBS link renewal passed");
} finally {
  for (const socket of sockets) socket.terminate();
  server.kill("SIGTERM");
  await Promise.race([once(server, "exit"), pause(5000)]);
  rmSync(testRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
