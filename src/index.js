const ROOM_HISTORY_LIMIT = 100;
const ROOM_ID_PATTERN = /^[a-z0-9-]{1,64}$/i;

function json(data, init = {}) {
  const headers = new Headers(init.headers || {});
  headers.set('content-type', 'application/json; charset=utf-8');

  return new Response(JSON.stringify(data), {
    ...init,
    headers,
  });
}

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function normalizeRoomId(roomId) {
  return roomId.trim().toLowerCase();
}

function parseJsonBody(request) {
  return request.json().catch(() => null);
}

function createRoomId() {
  return crypto.randomUUID().slice(0, 8);
}

function renderShell({ title, description, body, roomId = '', roomHint = '' }) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)}</title>
  <style>
    :root {
      color-scheme: dark;
      --bg: #111318;
      --panel: #171a21;
      --panel-2: #1c2028;
      --border: #2c3340;
      --text: #e8edf5;
      --muted: #95a0b6;
      --accent: #8b5cf6;
      --accent-2: #22c55e;
      --danger: #ef4444;
      --radius: 16px;
      font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      background: radial-gradient(circle at top, rgba(139,92,246,.18), transparent 30%), var(--bg);
      color: var(--text);
    }
    a { color: inherit; }
    .wrap { width: min(1100px, calc(100vw - 32px)); margin: 0 auto; padding: 32px 0 48px; }
    .hero, .panel {
      background: rgba(23, 26, 33, 0.88);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      box-shadow: 0 20px 60px rgba(0, 0, 0, .25);
      backdrop-filter: blur(16px);
    }
    .hero { padding: 28px; margin-bottom: 20px; }
    .eyebrow {
      display: inline-flex; gap: 8px; align-items: center;
      color: var(--muted); font-size: 12px; letter-spacing: .12em;
      text-transform: uppercase;
    }
    h1 { margin: 10px 0 10px; font-size: clamp(2rem, 4vw, 3.2rem); line-height: 1.05; }
    p { margin: 0; color: var(--muted); line-height: 1.6; }
    .actions { display: flex; gap: 12px; flex-wrap: wrap; margin-top: 18px; }
    .btn {
      display: inline-flex; align-items: center; justify-content: center;
      min-height: 44px; padding: 0 16px; border-radius: 999px;
      border: 1px solid var(--border); background: var(--panel-2); color: var(--text);
      text-decoration: none; cursor: pointer; font-weight: 600;
    }
    .btn.primary { background: var(--accent); border-color: transparent; }
    .btn:hover { filter: brightness(1.08); }
    .grid { display: grid; gap: 20px; grid-template-columns: 1.1fr .9fr; }
    .panel { padding: 20px; }
    .label { display: block; margin-bottom: 8px; font-size: 12px; color: var(--muted); text-transform: uppercase; letter-spacing: .12em; }
    input, textarea {
      width: 100%; background: #0f1218; color: var(--text); border: 1px solid var(--border);
      border-radius: 12px; padding: 12px 14px; font: inherit;
    }
    textarea { min-height: 92px; resize: vertical; }
    .field { margin-bottom: 14px; }
    .meta { display: flex; gap: 12px; flex-wrap: wrap; margin-top: 14px; color: var(--muted); font-size: 14px; }
    .feed { display: grid; gap: 12px; margin-top: 16px; }
    .message {
      border: 1px solid var(--border); background: #0f1218; border-radius: 14px; padding: 14px;
    }
    .message__top { display: flex; justify-content: space-between; gap: 12px; margin-bottom: 8px; }
    .message__author { font-weight: 700; }
    .message__time { color: var(--muted); font-size: 12px; white-space: nowrap; }
    .message__text { white-space: pre-wrap; line-height: 1.55; }
    .status { margin-top: 12px; font-size: 14px; color: var(--muted); }
    .status strong { color: var(--text); }
    .empty {
      padding: 24px; border: 1px dashed var(--border); border-radius: 14px; color: var(--muted);
      text-align: center;
    }
    @media (max-width: 900px) { .grid { grid-template-columns: 1fr; } }
  </style>
</head>
<body>
  <div class="wrap">
    ${body}
  </div>
  <script>
    ${roomId ? `window.__ROOMBOX__ = ${JSON.stringify({ roomId, roomHint })};` : ''}
    ${roomId ? roomClientScript() : ''}
  </script>
</body>
</html>`;
}

function roomClientScript() {
  return `
(() => {
  const state = window.__ROOMBOX__;
  if (!state) return;

  const roomId = state.roomId;
  const nicknameKey = 'roombox-name';
  const feed = document.querySelector('[data-feed]');
  const status = document.querySelector('[data-status]');
  const peerCount = document.querySelector('[data-peers]');
  const roomLabel = document.querySelector('[data-room-label]');
  const nicknameInput = document.querySelector('[data-nickname]');
  const messageInput = document.querySelector('[data-message]');
  const form = document.querySelector('[data-form]');
  const saveNameButton = document.querySelector('[data-save-name]');

  let socket = null;
  let joined = false;
  let reconnectTimer = null;
  let pingInterval = null;
  let reconnectDelay = 500;
  const MAX_RECONNECT_DELAY = 8000;
  let currentName = localStorage.getItem(nicknameKey) || 'Guest';
  const messages = [];

  nicknameInput.value = currentName;

  function setStatus(message) {
    status.textContent = message;
  }

  function setPeers(count) {
    peerCount.textContent = String(count);
  }

  function render() {
    feed.innerHTML = '';

    if (!messages.length) {
      const empty = document.createElement('div');
      empty.className = 'empty';
      empty.textContent = 'No messages yet. Start the room.';
      feed.appendChild(empty);
      return;
    }

    for (const message of messages) {
      const item = document.createElement('article');
      item.className = 'message';

      const top = document.createElement('div');
      top.className = 'message__top';

      const author = document.createElement('div');
      author.className = 'message__author';
      author.textContent = message.author;

      const time = document.createElement('div');
      time.className = 'message__time';
      time.textContent = new Date(message.createdAt).toLocaleString();

      const text = document.createElement('div');
      text.className = 'message__text';
      text.textContent = message.text;

      top.append(author, time);
      item.append(top, text);
      feed.appendChild(item);
    }

    feed.scrollTop = feed.scrollHeight;
  }

  function send(type, payload) {
    if (!socket || socket.readyState !== WebSocket.OPEN) return;
    socket.send(JSON.stringify({ type, ...payload }));
  }

  function scheduleReconnect() {
    if (reconnectTimer) return;
    setStatus('Reconnecting in ' + Math.round(reconnectDelay / 1000) + 's...');
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      connect();
    }, reconnectDelay);
    reconnectDelay = Math.min(reconnectDelay * 2, MAX_RECONNECT_DELAY);
  }

  function connect() {
    if (socket) {
      try { socket.close(); } catch {}
    }
    clearInterval(pingInterval);

    const socketUrl = new URL('/api/rooms/' + encodeURIComponent(roomId) + '/connect', location.origin);
    socketUrl.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';

    setStatus('Connecting...');
    socket = new WebSocket(socketUrl);

    socket.addEventListener('open', () => {
      joined = true;
      reconnectDelay = 500;
      setStatus('Connected.');
      send('join', { name: currentName });

      // Keep-alive ping every 25s to prevent idle timeouts
      pingInterval = setInterval(() => {
        send('ping', {});
      }, 25000);
    });

    socket.addEventListener('message', (event) => {
      const data = JSON.parse(event.data);

      if (data.type === 'snapshot') {
        messages.splice(0, messages.length, ...data.snapshot.messages);
        roomLabel.textContent = data.snapshot.roomTitle;
        setPeers(data.snapshot.peers);
        setStatus(data.snapshot.peers > 1 ? 'Live with others.' : 'You are the only person here.');
        render();
        return;
      }

      if (data.type === 'message') {
        messages.push(data.message);
        render();
        return;
      }

      if (data.type === 'presence') {
        setPeers(data.peers);
        setStatus(data.peers > 1 ? 'Live with others.' : 'You are the only person here.');
        return;
      }

      if (data.type === 'system') {
        setStatus(data.message);
      }
    });

    socket.addEventListener('close', () => {
      clearInterval(pingInterval);
      scheduleReconnect();
    });

    socket.addEventListener('error', () => {
      clearInterval(pingInterval);
    });
  }

  // Reconnect when tab becomes visible again
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && (!socket || socket.readyState !== WebSocket.OPEN)) {
      reconnectDelay = 500;
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
      connect();
    }
  });

  saveNameButton.addEventListener('click', () => {
    currentName = nicknameInput.value.trim() || 'Guest';
    localStorage.setItem(nicknameKey, currentName);
    send('join', { name: currentName });
    setStatus('Name saved.');
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const text = messageInput.value.trim();
    if (!text) return;
    send('message', { text });
    messageInput.value = '';
    messageInput.focus();
  });

  connect();
})();
`;
}

function landingPage() {
  const roomId = createRoomId();
  const body = `
    <section class="hero">
      <div class="eyebrow">Cloudflare Worker + Durable Object</div>
      <h1>RoomBox</h1>
      <p>Spin up a room, share the link, and let the Durable Object own the live state.</p>
      <div class="actions">
        <a class="btn primary" href="/room/${roomId}">Create a room</a>
        <a class="btn" href="/room/demo">Open a demo room</a>
      </div>
    </section>
    <div class="grid">
      <section class="panel">
        <span class="label">What it does</span>
        <p>Each room is a single Durable Object that stores history, broadcasts live updates over WebSocket, and tracks who is connected.</p>
      </section>
      <section class="panel">
        <span class="label">Try it</span>
        <p>Open the same room in two tabs and watch messages sync instantly.</p>
        <div class="meta">
          <span>Rooms</span>
          <span>Presence</span>
          <span>Message history</span>
        </div>
      </section>
    </div>
  `;

  return renderShell({
    title: 'RoomBox',
    description: 'Realtime rooms powered by Durable Objects',
    body,
  });
}

function roomPage(roomId) {
  const body = `
    <section class="hero">
      <div class="eyebrow">Room</div>
      <h1 data-room-label>${escapeHtml(roomId)}</h1>
      <p>Share this room link. Messages stay ordered because one Durable Object owns the room.</p>
      <div class="meta">
        <span><strong data-peers>0</strong> connected</span>
        <span data-status>Connecting…</span>
      </div>
    </section>
    <div class="grid">
      <section class="panel">
        <form data-form>
          <div class="field">
            <label class="label" for="nickname">Display name</label>
            <div style="display:flex; gap:12px;">
              <input id="nickname" data-nickname name="nickname" autocomplete="nickname" />
              <button class="btn" type="button" data-save-name>Save</button>
            </div>
          </div>
          <div class="field">
            <label class="label" for="message">Message</label>
            <textarea id="message" data-message placeholder="Write something to the room..."></textarea>
          </div>
          <button class="btn primary" type="submit">Send</button>
        </form>
      </section>
      <section class="panel">
        <span class="label">Room feed</span>
        <div class="feed" data-feed></div>
      </section>
    </div>
  `;

  return renderShell({
    title: `RoomBox · ${roomId}`,
    description: 'Live room view',
    body,
    roomId,
    roomHint: roomId,
  });
}

class RoomBoxRoom {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.messages = [];
    this.room = null;
    this.sockets = new Set();
    this.members = new Map();
    this.ready = this.state.blockConcurrencyWhile(async () => {
      const room = await this.state.storage.get('room');
      const messages = await this.state.storage.get('messages');

      this.room = room || {
        title: 'RoomBox',
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };

      this.messages = Array.isArray(messages) ? messages : [];
    });
  }

  async fetch(request) {
    await this.ready;

    const url = new URL(request.url);

    if (request.headers.get('upgrade') === 'websocket' && url.pathname.endsWith('/connect')) {
      return this.handleSocket(request);
    }

    if (request.method === 'GET' && url.pathname.endsWith('/state')) {
      return json(await this.snapshot());
    }

    if (request.method === 'POST' && url.pathname.endsWith('/message')) {
      const body = await parseJsonBody(request);
      const author = typeof body?.author === 'string' && body.author.trim() ? body.author.trim() : 'Guest';
      const text = typeof body?.text === 'string' ? body.text.trim() : '';

      if (!text) {
        return json({ error: 'message text is required' }, { status: 400 });
      }

      const message = await this.appendMessage({ author, text });

      return json({ ok: true, message }, { status: 201 });
    }

    return new Response('Not found', { status: 404 });
  }

  async snapshot() {
    return {
      roomTitle: this.room?.title || 'RoomBox',
      createdAt: this.room?.createdAt || Date.now(),
      updatedAt: this.room?.updatedAt || Date.now(),
      peers: this.sockets.size,
      messages: this.messages.slice(),
    };
  }

  async appendMessage(messageInput) {
    const message = {
      id: crypto.randomUUID(),
      author: messageInput.author,
      text: messageInput.text,
      createdAt: Date.now(),
    };

    this.messages = [...this.messages, message].slice(-ROOM_HISTORY_LIMIT);
    this.room = {
      ...this.room,
      updatedAt: message.createdAt,
      title: this.room?.title || 'RoomBox',
    };

    await this.persist();
    this.broadcast({ type: 'message', message });

    return message;
  }

  async persist() {
    await this.state.storage.put('room', this.room);
    await this.state.storage.put('messages', this.messages);
  }

  broadcast(payload) {
    const serialized = JSON.stringify(payload);

    for (const socket of this.sockets) {
      try {
        socket.send(serialized);
      } catch {
        this.disconnect(socket);
      }
    }
  }

  disconnect(socket) {
    this.sockets.delete(socket);
    this.members.delete(socket);
    this.broadcast({ type: 'presence', peers: this.sockets.size });
  }

  async handleSocket(request) {
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];

    server.accept();
    this.sockets.add(server);
    this.members.set(server, {
      name: 'Guest',
    });

    server.addEventListener('message', async (event) => {
      let payload;

      try {
        payload = JSON.parse(event.data);
      } catch {
        server.send(JSON.stringify({ type: 'system', message: 'Invalid message payload.' }));
        return;
      }

      if (payload.type === 'ping') {
        return;
      }

      if (payload.type === 'join') {
        const member = this.members.get(server) || { name: 'Guest' };
        member.name = typeof payload.name === 'string' && payload.name.trim() ? payload.name.trim() : 'Guest';
        this.members.set(server, member);
        server.send(JSON.stringify({ type: 'snapshot', snapshot: await this.snapshot() }));
        this.broadcast({ type: 'presence', peers: this.sockets.size });
        return;
      }

      if (payload.type === 'message') {
        const member = this.members.get(server) || { name: 'Guest' };
        const text = typeof payload.text === 'string' ? payload.text.trim() : '';

        if (!text) return;

        await this.appendMessage({ author: member.name, text });
        return;
      }
    });

    server.addEventListener('close', () => {
      this.disconnect(server);
    });

    server.addEventListener('error', () => {
      this.disconnect(server);
    });

    const snapshot = await this.snapshot();
    server.send(JSON.stringify({ type: 'snapshot', snapshot }));
    this.broadcast({ type: 'presence', peers: this.sockets.size });

    return new Response(null, {
      status: 101,
      webSocket: client,
    });
  }
}

async function routeApi(request, env, url) {
  const roomId = normalizeRoomId(url.pathname.split('/')[3] || '');

  if (!ROOM_ID_PATTERN.test(roomId)) {
    return json({ error: 'invalid room id' }, { status: 400 });
  }

  const roomStub = env.ROOMBOX.get(env.ROOMBOX.idFromName(roomId));

  return roomStub.fetch(request);
}

function rootRoomPageFromPath(pathname) {
  const roomId = normalizeRoomId(pathname.split('/')[2] || '');

  if (!ROOM_ID_PATTERN.test(roomId)) {
    return null;
  }

  return roomId;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === '/') {
      return new Response(landingPage(), {
        headers: { 'content-type': 'text/html; charset=utf-8' },
      });
    }

    const roomId = rootRoomPageFromPath(url.pathname);
    if (request.method === 'GET' && url.pathname.startsWith('/room/') && roomId) {
      return new Response(roomPage(roomId), {
        headers: { 'content-type': 'text/html; charset=utf-8' },
      });
    }

    if (url.pathname.startsWith('/api/rooms/')) {
      return routeApi(request, env, url);
    }

    if (request.method === 'GET' && url.pathname === '/api/new-room') {
      return json({ roomId: createRoomId() });
    }

    return new Response('Not found', { status: 404 });
  },
};

export { RoomBoxRoom };
