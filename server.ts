import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { MultiplayerManager } from './server/multiplayer.ts';
import { storage } from './server/storage.ts';
import type { WorldId } from './src/shared/types.ts';

const PORT = Number(process.env.PORT) || 3000;

async function bootstrap() {
  const app = express();
  app.use(express.json({ limit: '512kb' }));

  const server = http.createServer(app);
  const multiplayer = new MultiplayerManager(server);

  app.use((req, res, next) => {
    const origin = req.headers.origin;
    res.setHeader('Access-Control-Allow-Origin', origin || '*');
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, uptime: Math.round(process.uptime()), ts: Date.now() });
  });

  app.head('/api/health', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).end();
  });

  app.get('/api/app-version', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    let version = '1.1.0';
    let buildId = 'dev';
    let isDev = process.env.NODE_ENV !== 'production';
    try {
      const pkg = JSON.parse(
        fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf8'),
      ) as { version?: string };
      if (pkg.version) version = pkg.version;
    } catch {
      // ignore
    }
    try {
      const versionFile = path.resolve(process.cwd(), 'dist', 'version.json');
      if (!isDev && fs.existsSync(versionFile)) {
        const meta = JSON.parse(fs.readFileSync(versionFile, 'utf8')) as {
          version?: string;
          buildId?: string;
        };
        if (meta.version) version = meta.version;
        if (meta.buildId) buildId = meta.buildId;
      }
    } catch {
      // ignore
    }
    res.json({
      appName: 'VELTRIX',
      packageId: 'com.VELTRIX.com',
      version,
      buildId,
      isDev,
      apkUrl: (process.env.APK_DOWNLOAD_URL || '').trim() || null,
      releaseNotes: (process.env.APP_RELEASE_NOTES || '').trim() || '',
    });
  });

  // Auth & Profile REST API
  app.post('/api/auth/guest', (req, res) => {
    const { username, restoreProfile } = req.body || {};
    const restore =
      restoreProfile && typeof restoreProfile === 'object' ? restoreProfile : undefined;
    const result = storage.createGuest(
      typeof username === 'string' ? username : undefined,
      restore,
    );
    res.json(result);
  });

  app.put('/api/profile/guest-sync', (req, res) => {
    const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    const patch = req.body && typeof req.body === 'object' ? req.body : {};
    const profile = storage.syncGuestProgress(token, patch);
    if (!profile) {
      res.status(401).json({ error: 'Aggiornamento sessione.', code: 'session_refresh_needed' });
      return;
    }
    multiplayer.notifyFriendsPresence(profile.id, multiplayer.isPlayerOnline(profile.id));
    res.json({ profile });
  });

  app.post('/api/auth/register', (req, res) => {
    const { username, password } = req.body || {};
    if (typeof username !== 'string' || typeof password !== 'string') {
      res.status(400).json({ error: 'Dati mancanti.' });
      return;
    }
    const result = storage.register(username, password);
    if ('error' in result) {
      res.status(400).json(result);
      return;
    }
    res.json(result);
  });

  app.post('/api/auth/login', (req, res) => {
    const { username, password } = req.body || {};
    if (typeof username !== 'string' || typeof password !== 'string') {
      res.status(400).json({ error: 'Dati mancanti.' });
      return;
    }
    const result = storage.login(username, password);
    if ('error' in result) {
      res.status(401).json(result);
      return;
    }
    res.json(result);
  });

  app.get('/api/profile', (req, res) => {
    const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    const profile = storage.getUserByToken(token);
    if (!profile) {
      res.status(401).json({ error: 'Aggiornamento sessione.', code: 'session_refresh_needed' });
      return;
    }
    res.json({ profile });
  });

  app.put('/api/profile/name', (req, res) => {
    const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    const { username } = req.body || {};
    if (typeof username !== 'string') {
      res.status(400).json({ error: 'Nome non valido.' });
      return;
    }
    const profile = storage.updateUsername(token, username);
    if (!profile) {
      res.status(401).json({ error: 'Aggiornamento sessione.', code: 'session_refresh_needed' });
      return;
    }
    multiplayer.notifyFriendsPresence(profile.id, multiplayer.isPlayerOnline(profile.id));
    res.json({ profile });
  });

  app.put('/api/profile/skin', (req, res) => {
    const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    const { skin } = req.body || {};
    if (!skin || typeof skin !== 'object') {
      res.status(400).json({ error: 'Skin non valida.' });
      return;
    }
    const profile = storage.updateSkin(token, skin);
    if (!profile) {
      res.status(401).json({ error: 'Aggiornamento sessione.', code: 'session_refresh_needed' });
      return;
    }
    multiplayer.notifyFriendsPresence(profile.id, multiplayer.isPlayerOnline(profile.id));
    res.json({ profile });
  });

  app.put('/api/profile/car', (req, res) => {
    const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    const { car } = req.body || {};
    if (!car || typeof car !== 'object') {
      res.status(400).json({ error: 'Configurazione auto non valida.' });
      return;
    }
    const profile = storage.updateCar(token, car);
    if (!profile) {
      res.status(401).json({ error: 'Aggiornamento sessione.', code: 'session_refresh_needed' });
      return;
    }
    res.json({ profile });
  });

  app.post('/api/profile/unlock', (req, res) => {
    const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    if (!storage.getUserByToken(token)) {
      res.status(401).json({ error: 'Aggiornamento sessione.', code: 'session_refresh_needed' });
      return;
    }
    const { itemId } = req.body || {};
    if (typeof itemId !== 'string') {
      res.status(400).json({ error: 'ID oggetto non valido.' });
      return;
    }
    const result = storage.unlockCosmetic(token, itemId);
    if ('error' in result) {
      res.status(400).json(result);
      return;
    }
    res.json(result);
  });

  app.post('/api/battlepass/claim', (req, res) => {
    const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    if (!storage.getUserByToken(token)) {
      res.status(401).json({ error: 'Aggiornamento sessione.', code: 'session_refresh_needed' });
      return;
    }
    const { tier } = req.body || {};
    if (typeof tier !== 'number') {
      res.status(400).json({ error: 'Livello Battle Pass non valido.' });
      return;
    }
    const result = storage.claimBattlePassTier(token, tier);
    if ('error' in result) {
      res.status(400).json(result);
      return;
    }
    res.json(result);
  });

  app.post('/api/training/complete', (req, res) => {
    const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    const user = storage.getUserByToken(token);
    if (!user) {
      res.status(401).json({ error: 'Aggiornamento sessione.', code: 'session_refresh_needed' });
      return;
    }
    const { worldId, mode, finishTimeMs, won } = req.body || {};
    const resolvedWorldId: WorldId =
      worldId === 'circuit'
        ? 'circuit'
        : worldId === 'complex'
          ? 'complex'
          : worldId === 'lab'
            ? 'lab'
            : 'island';
    const validTime = typeof finishTimeMs === 'number' && finishTimeMs > 1000 ? Math.round(finishTimeMs) : null;
    const isTimeTrial = mode === 'timetrial' || mode === 'solo_no_bots';
    const isSoloRace = mode === 'solo_race';
    const isInfection = mode === 'infection';
    const isHideSeek = mode === 'hideseek';
    const isCarChaos = mode === 'carchaos';
    const didWin = isTimeTrial || ((isSoloRace || isInfection || isHideSeek || isCarChaos) && Boolean(won));

    if (validTime && (isTimeTrial || isCarChaos)) {
      storage.addLeaderboardEntry({
        worldId: resolvedWorldId,
        mode: isCarChaos ? 'VELTRIX Solo' : mode === 'solo_no_bots' ? 'Solo Senza Bot' : 'Gara a Tempo',
        teamName: isCarChaos ? 'Gran Premio' : 'Solo Speedrun',
        playerNames: [user.username],
        timeMs: validTime,
      });
    }

    const xpEarned = isCarChaos ? (didWin ? 110 : 50) : isSoloRace ? (didWin ? 100 : 45) : isTimeTrial ? 80 : 40;
    const coinsEarned = isCarChaos ? (didWin ? 90 : 40) : isSoloRace ? (didWin ? 80 : 35) : isTimeTrial ? 65 : 30;

    const updated = storage.recordMatchReward(user.id, {
      won: didWin,
      xpEarned,
      coinsEarned,
      worldId: resolvedWorldId,
      finishTimeMs: validTime,
    });
    if (updated) {
      multiplayer.notifyFriendsPresence(user.id, multiplayer.isPlayerOnline(user.id));
    }
    res.json({ profile: updated, xpEarned, coinsEarned, won: didWin });
  });

  // Friends & Requests REST API
  app.get('/api/friends', (req, res) => {
    const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    const user = storage.getUserByToken(token);
    if (!user) {
      res.status(401).json({ error: 'Aggiornamento sessione.', code: 'session_refresh_needed' });
      return;
    }
    const state = storage.getFriendsState(
      user.id,
      (id) => multiplayer.isPlayerOnline(id),
      (id) => multiplayer.isPlayerInRoom(id),
    );
    res.json(state);
  });

  app.get('/api/friends/search', (req, res) => {
    const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    const user = storage.getUserByToken(token);
    if (!user) {
      res.status(401).json({ error: 'Aggiornamento sessione.', code: 'session_refresh_needed' });
      return;
    }
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const results = storage.searchUsersForFriend(
      user.id,
      q,
      (id) => multiplayer.isPlayerOnline(id),
    );
    res.json({ results });
  });

  app.post('/api/friends/request', (req, res) => {
    const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    const user = storage.getUserByToken(token);
    if (!user) {
      res.status(401).json({ error: 'Aggiornamento sessione.', code: 'session_refresh_needed' });
      return;
    }
    const { targetPlayerId } = req.body || {};
    if (typeof targetPlayerId !== 'string' || !targetPlayerId.trim()) {
      res.status(400).json({ error: 'Giocatore non valido.' });
      return;
    }
    const targetId = targetPlayerId.trim();
    const result = storage.sendFriendRequest(user.id, targetId);
    if ('error' in result) {
      res.status(400).json(result);
      return;
    }
    multiplayer.notifyFriendsUpdated([user.id, targetId]);
    res.json(result);
  });

  app.post('/api/friends/respond', (req, res) => {
    const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    const user = storage.getUserByToken(token);
    if (!user) {
      res.status(401).json({ error: 'Aggiornamento sessione.', code: 'session_refresh_needed' });
      return;
    }
    const { requestId, accept } = req.body || {};
    if (typeof requestId !== 'string' || !requestId.trim()) {
      res.status(400).json({ error: 'Richiesta non valida.' });
      return;
    }
    const result = storage.respondFriendRequest(user.id, requestId.trim(), Boolean(accept));
    if ('error' in result) {
      res.status(400).json(result);
      return;
    }
    multiplayer.notifyFriendsUpdated([user.id, result.fromId]);
    res.json({ accepted: result.accepted });
  });

  app.post('/api/friends/cancel', (req, res) => {
    const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    const user = storage.getUserByToken(token);
    if (!user) {
      res.status(401).json({ error: 'Aggiornamento sessione.', code: 'session_refresh_needed' });
      return;
    }
    const { requestId } = req.body || {};
    if (typeof requestId !== 'string' || !requestId.trim()) {
      res.status(400).json({ error: 'Richiesta non valida.' });
      return;
    }
    const result = storage.cancelFriendRequest(user.id, requestId.trim());
    if ('error' in result) {
      res.status(400).json(result);
      return;
    }
    multiplayer.notifyFriendsUpdated([user.id, result.toId]);
    res.json({ cancelled: true });
  });

  app.delete('/api/friends/:friendId', (req, res) => {
    const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    const user = storage.getUserByToken(token);
    if (!user) {
      res.status(401).json({ error: 'Aggiornamento sessione.', code: 'session_refresh_needed' });
      return;
    }
    const friendId = String(req.params.friendId || '').trim();
    if (!friendId) {
      res.status(400).json({ error: 'ID amico non valido.' });
      return;
    }
    storage.removeFriend(user.id, friendId);
    multiplayer.notifyFriendsUpdated([user.id, friendId]);
    res.json({ removed: true });
  });

  app.get('/api/leaderboards', (req, res) => {
    const worldId = req.query.worldId as WorldId | undefined;
    res.json({ entries: storage.getLeaderboards(worldId) });
  });

  app.get('/api/rooms', (_req, res) => {
    res.json({ rooms: multiplayer.getPublicRooms() });
  });

  // Always serve 3D models & textures directly (never fall back to index.html)
  app.use(
    '/models',
    express.static(path.resolve(process.cwd(), 'public/models'), {
      fallthrough: false,
      maxAge: process.env.NODE_ENV === 'production' ? '7d' : 0,
    }),
  );

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true' ? { server } : false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`VELTRIX server running on http://0.0.0.0:${PORT}`);

    const keepAliveBase = (
      process.env.KEEPALIVE_URL ||
      process.env.RENDER_EXTERNAL_URL ||
      ''
    )
      .trim()
      .replace(/\/$/, '');
    if (keepAliveBase && process.env.NODE_ENV === 'production') {
      const pingSelf = () => {
        fetch(`${keepAliveBase}/api/health`, {
          method: 'GET',
          headers: { 'Cache-Control': 'no-store' },
        }).catch(() => {});
      };
      const timer = setInterval(pingSelf, 9 * 60 * 1000);
      timer.unref?.();
    }
  });
}

bootstrap().catch((err) => {
  console.error('Server failed to start:', err);
  process.exit(1);
});
