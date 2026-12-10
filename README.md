# Lobby Lies — Render deployment

This project is already a Node.js web server with WebSocket multiplayer. It serves
the game from `public/` and uses Render's `PORT` environment variable. The browser
automatically chooses `wss://` on HTTPS, so no separate WebSocket server is needed.

## Deploy it

1. Create a new GitHub repository.
2. Upload the **contents of this folder** to the repository's root (so `package.json`,
   `server.js`, and `render.yaml` are at the top level).
3. In Render, choose **New → Blueprint** and connect that GitHub repository.
4. Render reads `render.yaml` and creates the `lobby-lies` web service.
5. When the deploy finishes, open the `onrender.com` URL and share it with friends.

You can also create a **Web Service** manually with:
- Runtime: Node
- Build command: `npm ci`
- Start command: `npm start`

## Important notes

- Keep `server.js`, `package.json`, `package-lock.json`, `public/`, and `render.yaml`
  together in the repository root.
- The free Render service may spin down when inactive, so the first visit after a
  quiet period can take a little while to load.
- Room data is stored in server memory. Rooms and matches are not persistent, and
  active rooms are lost if the service restarts or redeploys.
- This is a single-instance setup. Do not scale it to multiple instances without
  adding shared room state and WebSocket coordination.
- The game uses WebSockets for multiplayer; clients automatically use secure
  WebSockets (`wss://`) when the site is served over HTTPS.

## Run locally

```bash
npm ci
npm start
```

Then open http://localhost:3000 in multiple tabs.
