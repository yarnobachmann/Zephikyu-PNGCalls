# Project Context

Zephikyu PNGCalls is a self-hosted browser source for OBS. The host manages a private room and shares a separate invitation URL with players. Players join without accounts and can use image avatars or webcam tiles.

- `server.mjs` serves the Express application and uses Prisma with SQLite.
- `public/app.js` renders host pages, invitation and player pages, and the OBS browser source. `public/interface.css` styles interactive pages, while `public/styles.css` also contains the shared overlay styles.
- Microphone analysis runs on the player’s device. The client sends speaking status and, in webcam mode, camera frames.
- Run `npm start` with Node.js 22.5 or later. Run `npm run check` for static checks. Security, GIF timing, and webcam WebSocket tests have separate package scripts.
