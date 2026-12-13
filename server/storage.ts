import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  BATTLE_PASS_TIERS,
  DEFAULT_CAR_CONFIG,
  DEFAULT_SKIN,
  findColorIdByHex,
  getAllCosmeticEntries,
  getAllCosmeticIds,
  getAnimalDef,
  getBattlePassPoints,
  getCarModelDef,
  getCosmeticCatalogEntry,
  getStarterCosmeticIds,
  normalizeCarConfig,
  TEST_UNLOCK_ALL,
} from '../src/shared/types.ts';
import type {
  CarConfig,
  CarRarity,
  CharacterSkin,
  CosmeticCategory,
  FriendEntry,
  FriendRequestEntry,
  FriendSearchResult,
  FriendsStateSnapshot,
  LeaderboardEntry,
  PlayerProfile,
  WorldId,
} from '../src/shared/types.ts';

interface StoredUser extends PlayerProfile {
  passwordHash?: string;
  salt?: string;
  token: string;
  createdAt: string;
  testCoins2000Granted?: boolean;
  defaultHyperionApplied?: boolean;
}

interface StoredFriendRequest {
  id: string;
  fromId: string;
  toId: string;
  createdAt: string;
}

interface DatabaseSchema {
  users: Record<string, StoredUser>;
  leaderboards: LeaderboardEntry[];
  friends: Record<string, string[]>;
  friendRequests: StoredFriendRequest[];
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_PATH = path.join(DATA_DIR, 'chained-chaos-db.json');

const RARITY_RANK: Record<CarRarity, number> = {
  common: 0,
  uncommon: 1,
  rare: 2,
  epic: 3,
  legendary: 4,
};

function starterUnlocks(): string[] {
  return getStarterCosmeticIds();
}

function normalizeUnlocked(list?: string[]): string[] {
  const validIds = new Set(getAllCosmeticIds());
  const out = new Set(starterUnlocks());
  if (Array.isArray(list)) {
    for (const id of list) {
      if (validIds.has(id)) out.add(id);
    }
  }
  return Array.from(out);
}

function normalizeSkin(skin?: Partial<CharacterSkin> | null, unlocked?: string[]): CharacterSkin {
  const allowed = new Set(normalizeUnlocked(unlocked));
  const candidate = skin?.characterId && allowed.has(skin.characterId) ? skin.characterId : DEFAULT_SKIN.characterId;
  const def = getAnimalDef(candidate);
  return {
    characterId: def.id,
    bodyColor: def.accentColor,
  };
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.round(value)));
}

function validateOwnedCarConfig(
  car: Partial<CarConfig> | undefined,
  unlocked: string[],
  fallbackCar?: CarConfig,
): CarConfig {
  const allowed = new Set(unlocked);
  const normalized = normalizeCarConfig(car);
  const prevValid = normalizeCarConfig(fallbackCar);

  const modelDef = getCarModelDef(normalized.modelId);
  if (modelDef.price > 0 && !allowed.has(modelDef.id)) {
    normalized.modelId = allowed.has(prevValid.modelId)
      ? prevValid.modelId
      : DEFAULT_CAR_CONFIG.modelId;
  }

  const bodyColId = findColorIdByHex(normalized.bodyColor);
  if (bodyColId && !allowed.has(`color:${bodyColId}`)) {
    const prevColId = findColorIdByHex(prevValid.bodyColor);
    normalized.bodyColor =
      prevColId && allowed.has(`color:${prevColId}`)
        ? prevValid.bodyColor
        : DEFAULT_CAR_CONFIG.bodyColor;
  }

  if (!allowed.has(`finish:${normalized.paintFinish}`)) {
    normalized.paintFinish = allowed.has(`finish:${prevValid.paintFinish}`)
      ? prevValid.paintFinish
      : DEFAULT_CAR_CONFIG.paintFinish;
  }

  if (!allowed.has(`wheel:${normalized.wheelId}`)) {
    normalized.wheelId = allowed.has(`wheel:${prevValid.wheelId}`)
      ? prevValid.wheelId
      : DEFAULT_CAR_CONFIG.wheelId;
  }

  const rimColId = findColorIdByHex(normalized.rimColor);
  if (rimColId && !allowed.has(`rim:${rimColId}`)) {
    const prevRimId = findColorIdByHex(prevValid.rimColor);
    normalized.rimColor =
      prevRimId && allowed.has(`rim:${prevRimId}`)
        ? prevValid.rimColor
        : DEFAULT_CAR_CONFIG.rimColor;
  }

  if (!allowed.has(`spoiler:${normalized.spoilerId}`)) {
    normalized.spoilerId = allowed.has(`spoiler:${prevValid.spoilerId}`)
      ? prevValid.spoilerId
      : DEFAULT_CAR_CONFIG.spoilerId;
  }

  if (!allowed.has(`decal:${normalized.decalId}`)) {
    normalized.decalId = allowed.has(`decal:${prevValid.decalId}`)
      ? prevValid.decalId
      : DEFAULT_CAR_CONFIG.decalId;
  }

  if (!allowed.has(`trail:${normalized.trailId}`)) {
    normalized.trailId = allowed.has(`trail:${prevValid.trailId}`)
      ? prevValid.trailId
      : DEFAULT_CAR_CONFIG.trailId;
  }

  return normalized;
}

function normalizeBestTimes(raw: unknown): Partial<Record<WorldId, number>> {
  const out: Partial<Record<WorldId, number>> = {};
  if (!raw || typeof raw !== 'object') return out;
  const validWorlds: WorldId[] = ['island', 'circuit', 'complex', 'lab'];
  const src = raw as Record<string, unknown>;
  for (const w of validWorlds) {
    const val = src[w];
    if (typeof val === 'number' && Number.isFinite(val) && val >= 1000 && val <= 3600000) {
      out[w] = Math.round(val);
    }
  }
  return out;
}

function normalizeClaimedTiers(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  const validTiers = new Set(BATTLE_PASS_TIERS.map((t) => t.tier));
  return Array.from(
    new Set(raw.filter((t): t is number => typeof t === 'number' && validTiers.has(t))),
  ).sort((a, b) => a - b);
}

export interface GuestRestorePayload {
  username?: string;
  level?: number;
  xp?: number;
  coins?: number;
  wins?: number;
  matchesPlayed?: number;
  revives?: number;
  bestTimes?: Partial<Record<WorldId, number>>;
  unlockedCosmetics?: string[];
  claimedPassTiers?: number[];
  equippedSkin?: Partial<CharacterSkin>;
  equippedCar?: Partial<CarConfig>;
}

class StorageService {
  private db: DatabaseSchema = { users: {}, leaderboards: [], friends: {}, friendRequests: [] };
  private tokenIndex: Map<string, string> = new Map();
  private dirEnsured = false;
  private saveDirty = false;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private saveInFlight: Promise<void> | null = null;

  constructor() {
    this.load();
    const onShutdown = () => this.flushSync();
    process.once('SIGTERM', onShutdown);
    process.once('SIGINT', onShutdown);
    process.once('beforeExit', onShutdown);
  }

  private load(): void {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      this.dirEnsured = true;
      if (fs.existsSync(DB_PATH)) {
        const raw = fs.readFileSync(DB_PATH, 'utf8');
        const parsed = JSON.parse(raw) as Partial<DatabaseSchema>;
        if (parsed && typeof parsed === 'object') {
          this.db = {
            users: parsed.users || {},
            leaderboards: Array.isArray(parsed.leaderboards) ? parsed.leaderboards : [],
            friends: parsed.friends && typeof parsed.friends === 'object' ? parsed.friends : {},
            friendRequests: Array.isArray(parsed.friendRequests) ? parsed.friendRequests : [],
          };
          let migrated = false;
          for (const u of Object.values(this.db.users)) {
            const prevCount = Array.isArray(u.unlockedCosmetics) ? u.unlockedCosmetics.length : 0;
            u.unlockedCosmetics = normalizeUnlocked(u.unlockedCosmetics);
            if (u.unlockedCosmetics.length !== prevCount) {
              migrated = true;
            }
            u.claimedPassTiers = Array.isArray(u.claimedPassTiers)
              ? u.claimedPassTiers.filter((t) => typeof t === 'number')
              : [];
            u.equippedSkin = normalizeSkin(u.equippedSkin, u.unlockedCosmetics);
            const rawCarModel = u.equippedCar?.modelId;
            u.equippedCar = normalizeCarConfig(u.equippedCar);
            if (!u.defaultHyperionApplied) {
              if (!rawCarModel || rawCarModel === 'race') {
                u.equippedCar = { ...u.equippedCar, modelId: DEFAULT_CAR_CONFIG.modelId };
              }
              u.defaultHyperionApplied = true;
              migrated = true;
            }
            u.avatarColor = u.equippedSkin.bodyColor;
            if (!u.testCoins2000Granted) {
              if (typeof u.coins !== 'number' || u.coins < 2000) {
                u.coins = 2000;
              }
              u.testCoins2000Granted = true;
              migrated = true;
            }
            if (u.token) this.tokenIndex.set(u.token, u.id);
          }
          if (migrated) {
            this.save();
          }
        }
      }
    } catch (err) {
      console.error('Failed to load DB, starting fresh:', err);
    }
  }

  private save(): void {
    this.saveDirty = true;
    if (this.saveTimer !== null) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      void this.flushAsync();
    }, 180);
  }

  private async flushAsync(): Promise<void> {
    if (this.saveInFlight) return this.saveInFlight;
    const run = async () => {
      try {
        while (this.saveDirty) {
          this.saveDirty = false;
          if (!this.dirEnsured) {
            await fs.promises.mkdir(DATA_DIR, { recursive: true });
            this.dirEnsured = true;
          }
          const payload = JSON.stringify(this.db);
          const tmp = `${DB_PATH}.tmp`;
          await fs.promises.writeFile(tmp, payload, 'utf8');
          await fs.promises.rename(tmp, DB_PATH);
        }
      } catch (err) {
        console.error('Failed to save DB:', err);
      } finally {
        this.saveInFlight = null;
        if (this.saveDirty) {
          void this.flushAsync();
        }
      }
    };
    this.saveInFlight = run();
    return this.saveInFlight;
  }

  public flushSync(): void {
    if (this.saveTimer !== null) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    if (!this.saveDirty) return;
    this.saveDirty = false;
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      const tmp = `${DB_PATH}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.db), 'utf8');
      fs.renameSync(tmp, DB_PATH);
    } catch (err) {
      console.error('Failed to flush DB:', err);
    }
  }

  private hashPassword(password: string, salt: string): string {
    return crypto.scryptSync(password, salt, 64).toString('hex');
  }

  public sanitizeProfile(u: StoredUser): PlayerProfile {
    const unlockedCosmetics = normalizeUnlocked(u.unlockedCosmetics);
    const equippedSkin = normalizeSkin(u.equippedSkin, unlockedCosmetics);
    const claimedPassTiers = Array.isArray(u.claimedPassTiers)
      ? Array.from(new Set(u.claimedPassTiers.filter((t) => typeof t === 'number'))).sort((a, b) => a - b)
      : [];
    const equippedCar = normalizeCarConfig(u.equippedCar);
    return {
      id: u.id,
      username: u.username,
      avatarColor: equippedSkin.bodyColor,
      level: u.level,
      xp: u.xp,
      coins: u.coins,
      wins: u.wins,
      matchesPlayed: u.matchesPlayed,
      revives: u.revives,
      bestTimes: u.bestTimes || {},
      unlockedCosmetics,
      claimedPassTiers,
      equippedSkin,
      equippedCar,
      isGuest: u.isGuest,
    };
  }

  public getUserByToken(token: string): PlayerProfile | null {
    if (!token) return null;
    const id = this.tokenIndex.get(token);
    if (!id) return null;
    const u = this.db.users[id];
    return u ? this.sanitizeProfile(u) : null;
  }

  public getUserBasicById(
    userId: string,
  ): {
    playerId: string;
    username: string;
    equippedSkin: CharacterSkin;
    wins: number;
    level: number;
  } | null {
    const u = this.db.users[userId];
    if (!u) return null;
    const unlocked = normalizeUnlocked(u.unlockedCosmetics);
    return {
      playerId: u.id,
      username: u.username,
      equippedSkin: normalizeSkin(u.equippedSkin, unlocked),
      wins: typeof u.wins === 'number' ? u.wins : 0,
      level: typeof u.level === 'number' ? u.level : 1,
    };
  }

  public createGuest(
    usernameInput?: string,
    restore?: GuestRestorePayload | null,
  ): { profile: PlayerProfile; token: string } {
    const rawName = typeof usernameInput === 'string' && usernameInput.trim()
      ? usernameInput
      : typeof restore?.username === 'string'
        ? restore.username
        : '';
    const cleanName = rawName
      .trim()
      .replace(/[^a-zA-Z0-9_\- ]/g, '')
      .slice(0, 18);
    const suffix = crypto.randomInt(1000, 9999);
    const username = cleanName.length >= 2 ? cleanName : `Player_${suffix}`;
    const id = `usr_${crypto.randomUUID().slice(0, 12)}`;
    const token = crypto.randomBytes(24).toString('hex');

    const unlockedCosmetics = normalizeUnlocked(restore?.unlockedCosmetics);
    const claimedPassTiers = normalizeClaimedTiers(restore?.claimedPassTiers);
    const equippedSkin = normalizeSkin(restore?.equippedSkin, unlockedCosmetics);
    const equippedCar = validateOwnedCarConfig(restore?.equippedCar, unlockedCosmetics);

    const user: StoredUser = {
      id,
      username,
      avatarColor: equippedSkin.bodyColor,
      level: clampInt(restore?.level, 1, 500, 1),
      xp: clampInt(restore?.xp, 0, 500000, 0),
      coins: clampInt(restore?.coins, 0, 500000, 2000),
      wins: clampInt(restore?.wins, 0, 100000, 0),
      matchesPlayed: clampInt(restore?.matchesPlayed, 0, 100000, 0),
      revives: clampInt(restore?.revives, 0, 100000, 0),
      bestTimes: normalizeBestTimes(restore?.bestTimes),
      unlockedCosmetics,
      claimedPassTiers,
      equippedSkin,
      equippedCar,
      isGuest: true,
      token,
      createdAt: new Date().toISOString(),
      testCoins2000Granted: true,
      defaultHyperionApplied: true,
    };

    this.db.users[id] = user;
    this.tokenIndex.set(token, id);
    this.save();
    return { profile: this.sanitizeProfile(user), token };
  }

  public syncGuestProgress(token: string, patch: GuestRestorePayload): PlayerProfile | null {
    const id = this.tokenIndex.get(token);
    if (!id) return null;
    const u = this.db.users[id];
    if (!u || !u.isGuest) return null;

    if (typeof patch.username === 'string') {
      const clean = patch.username.trim().slice(0, 18);
      if (clean.length >= 2) u.username = clean;
    }

    const prevUnlocks = normalizeUnlocked(u.unlockedCosmetics);
    const patchUnlocks = normalizeUnlocked(patch.unlockedCosmetics);
    u.unlockedCosmetics = Array.from(new Set([...prevUnlocks, ...patchUnlocks]));

    u.claimedPassTiers = Array.from(
      new Set([
        ...normalizeClaimedTiers(u.claimedPassTiers),
        ...normalizeClaimedTiers(patch.claimedPassTiers),
      ]),
    ).sort((a, b) => a - b);

    if (patch.equippedSkin) {
      u.equippedSkin = normalizeSkin(patch.equippedSkin, u.unlockedCosmetics);
      u.avatarColor = u.equippedSkin.bodyColor;
    }
    if (patch.equippedCar) {
      u.equippedCar = validateOwnedCarConfig(patch.equippedCar, u.unlockedCosmetics, u.equippedCar);
    }

    const nextMatches = clampInt(patch.matchesPlayed, 0, 100000, u.matchesPlayed);
    const hadOfflineProgress =
      nextMatches > u.matchesPlayed || u.unlockedCosmetics.length > prevUnlocks.length;

    u.level = Math.max(u.level, clampInt(patch.level, 1, 500, u.level));
    u.xp = Math.max(u.xp, clampInt(patch.xp, 0, 500000, u.xp));
    u.wins = Math.max(u.wins, clampInt(patch.wins, 0, 100000, u.wins));
    u.matchesPlayed = Math.max(u.matchesPlayed, nextMatches);
    u.revives = Math.max(u.revives, clampInt(patch.revives, 0, 100000, u.revives));
    if (hadOfflineProgress && typeof patch.coins === 'number') {
      u.coins = clampInt(patch.coins, 0, 500000, u.coins);
    }

    const mergedTimes = normalizeBestTimes(patch.bestTimes);
    for (const [w, ms] of Object.entries(mergedTimes) as [WorldId, number][]) {
      const prev = u.bestTimes[w];
      if (!prev || ms < prev) {
        u.bestTimes[w] = ms;
      }
    }

    this.save();
    return this.sanitizeProfile(u);
  }

  public register(
    usernameRaw: string,
    password: string,
  ): { profile: PlayerProfile; token: string } | { error: string } {
    const username = usernameRaw.trim().slice(0, 18);
    if (username.length < 3) {
      return { error: 'Il nome utente deve avere almeno 3 caratteri.' };
    }
    if (!password || password.length < 4) {
      return { error: 'La password deve avere almeno 4 caratteri.' };
    }
    const exists = Object.values(this.db.users).some(
      (u) => !u.isGuest && u.username.toLowerCase() === username.toLowerCase(),
    );
    if (exists) {
      return { error: 'Nome utente già registrato.' };
    }

    const id = `usr_${crypto.randomUUID().slice(0, 12)}`;
    const salt = crypto.randomBytes(16).toString('hex');
    const passwordHash = this.hashPassword(password, salt);
    const token = crypto.randomBytes(24).toString('hex');

    const user: StoredUser = {
      id,
      username,
      avatarColor: DEFAULT_SKIN.bodyColor,
      level: 1,
      xp: 0,
      coins: 2000,
      wins: 0,
      matchesPlayed: 0,
      revives: 0,
      bestTimes: {},
      unlockedCosmetics: starterUnlocks(),
      claimedPassTiers: [],
      equippedSkin: { ...DEFAULT_SKIN },
      equippedCar: { ...DEFAULT_CAR_CONFIG },
      isGuest: false,
      passwordHash,
      salt,
      token,
      createdAt: new Date().toISOString(),
      testCoins2000Granted: true,
      defaultHyperionApplied: true,
    };

    this.db.users[id] = user;
    this.tokenIndex.set(token, id);
    this.save();
    return { profile: this.sanitizeProfile(user), token };
  }

  public login(
    usernameRaw: string,
    password: string,
  ): { profile: PlayerProfile; token: string } | { error: string } {
    const username = usernameRaw.trim();
    const user = Object.values(this.db.users).find(
      (u) => !u.isGuest && u.username.toLowerCase() === username.toLowerCase(),
    );
    if (!user || !user.passwordHash || !user.salt) {
      return { error: 'Credenziali non valide.' };
    }
    const candidate = this.hashPassword(password, user.salt);
    const match = crypto.timingSafeEqual(
      Buffer.from(candidate, 'hex'),
      Buffer.from(user.passwordHash, 'hex'),
    );
    if (!match) {
      return { error: 'Credenziali non valide.' };
    }
    return { profile: this.sanitizeProfile(user), token: user.token };
  }

  public updateUsername(token: string, newName: string): PlayerProfile | null {
    const id = this.tokenIndex.get(token);
    if (!id) return null;
    const u = this.db.users[id];
    if (!u) return null;
    const clean = newName.trim().slice(0, 18);
    if (clean.length >= 2) {
      u.username = clean;
      this.save();
    }
    return this.sanitizeProfile(u);
  }

  public updateSkin(token: string, skin: CharacterSkin): PlayerProfile | null {
    const id = this.tokenIndex.get(token);
    if (!id) return null;
    const u = this.db.users[id];
    if (!u) return null;
    u.unlockedCosmetics = normalizeUnlocked(u.unlockedCosmetics);
    u.equippedSkin = normalizeSkin(skin, u.unlockedCosmetics);
    u.avatarColor = u.equippedSkin.bodyColor;
    this.save();
    return this.sanitizeProfile(u);
  }

  public updateCar(token: string, car: Partial<CarConfig>): PlayerProfile | null {
    const id = this.tokenIndex.get(token);
    if (!id) return null;
    const u = this.db.users[id];
    if (!u) return null;
    u.unlockedCosmetics = normalizeUnlocked(u.unlockedCosmetics);
    u.equippedCar = validateOwnedCarConfig(car, u.unlockedCosmetics, u.equippedCar);
    this.save();
    return this.sanitizeProfile(u);
  }

  public unlockCosmetic(
    token: string,
    itemId: string,
  ): { profile: PlayerProfile } | { error: string } {
    const id = this.tokenIndex.get(token);
    if (!id) return { error: 'Aggiornamento sessione in corso.' };
    const u = this.db.users[id];
    if (!u) return { error: 'Utente non trovato.' };

    const entry = getCosmeticCatalogEntry(itemId);
    if (!entry) return { error: 'Elemento non valido.' };

    u.unlockedCosmetics = normalizeUnlocked(u.unlockedCosmetics);
    if (u.unlockedCosmetics.includes(itemId)) {
      return { profile: this.sanitizeProfile(u) };
    }
    if (u.coins < entry.price) {
      return { error: 'Monete insufficienti.' };
    }
    u.coins -= entry.price;
    u.unlockedCosmetics.push(itemId);
    this.save();
    return { profile: this.sanitizeProfile(u) };
  }

  public claimBattlePassTier(
    token: string,
    tierNum: number,
  ):
    | {
        profile: PlayerProfile;
        rewardType: 'coins' | 'cosmetic' | 'mystery_box';
        coinsGranted: number;
        unlockedItemId?: string;
        unlockedSkinId?: string;
        rewardCategory?: CosmeticCategory;
        rarity: CarRarity;
        label: string;
      }
    | { error: string } {
    const id = this.tokenIndex.get(token);
    if (!id) return { error: 'Aggiornamento sessione in corso.' };
    const u = this.db.users[id];
    if (!u) return { error: 'Utente non trovato.' };

    const tierDef = BATTLE_PASS_TIERS.find((t) => t.tier === tierNum);
    if (!tierDef) return { error: 'Livello Battle Pass non valido.' };

    u.claimedPassTiers = Array.isArray(u.claimedPassTiers) ? u.claimedPassTiers : [];
    if (u.claimedPassTiers.includes(tierNum)) {
      return { error: 'Ricompensa già riscattata.' };
    }

    const pts = getBattlePassPoints(u);
    if (!TEST_UNLOCK_ALL && pts < tierDef.pointsRequired) {
      return { error: `Servono ${tierDef.pointsRequired} punti Pass.` };
    }

    u.claimedPassTiers.push(tierNum);
    u.unlockedCosmetics = normalizeUnlocked(u.unlockedCosmetics);

    if (tierDef.rewardType === 'cosmetic' && tierDef.itemId) {
      const entry = getCosmeticCatalogEntry(tierDef.itemId);
      if (entry && !u.unlockedCosmetics.includes(entry.id)) {
        u.unlockedCosmetics.push(entry.id);
        this.save();
        return {
          profile: this.sanitizeProfile(u),
          rewardType: 'cosmetic',
          coinsGranted: 0,
          unlockedItemId: entry.id,
          unlockedSkinId: entry.category === 'animal' ? entry.id : undefined,
          rewardCategory: entry.category,
          rarity: entry.rarity,
          label: entry.name,
        };
      }
      const fallbackCoins = tierDef.coinsAmount ?? 150;
      u.coins += fallbackCoins;
      this.save();
      return {
        profile: this.sanitizeProfile(u),
        rewardType: 'coins',
        coinsGranted: fallbackCoins,
        rarity: tierDef.rarity,
        label: `+${fallbackCoins} Monete`,
      };
    }

    if (tierDef.rewardType === 'mystery_box') {
      const minRank = RARITY_RANK[tierDef.minRarity || 'uncommon'];
      const lockedEligible = getAllCosmeticEntries().filter(
        (e) =>
          e.price > 0 &&
          !u.unlockedCosmetics.includes(e.id) &&
          RARITY_RANK[e.rarity] >= minRank,
      );
      const fallbackAnyLocked =
        lockedEligible.length > 0
          ? lockedEligible
          : getAllCosmeticEntries().filter(
              (e) => e.price > 0 && !u.unlockedCosmetics.includes(e.id),
            );
      if (fallbackAnyLocked.length > 0) {
        const pick = fallbackAnyLocked[crypto.randomInt(0, fallbackAnyLocked.length)];
        u.unlockedCosmetics.push(pick.id);
        this.save();
        return {
          profile: this.sanitizeProfile(u),
          rewardType: 'mystery_box',
          coinsGranted: 0,
          unlockedItemId: pick.id,
          unlockedSkinId: pick.category === 'animal' ? pick.id : undefined,
          rewardCategory: pick.category,
          rarity: pick.rarity,
          label: pick.name,
        };
      }
      const fallbackCoins = tierDef.coinsAmount ?? 200;
      u.coins += fallbackCoins;
      this.save();
      return {
        profile: this.sanitizeProfile(u),
        rewardType: 'coins',
        coinsGranted: fallbackCoins,
        rarity: tierDef.rarity,
        label: `+${fallbackCoins} Monete`,
      };
    }

    const coinsGranted = tierDef.coinsAmount ?? 50;
    u.coins += coinsGranted;
    this.save();
    return {
      profile: this.sanitizeProfile(u),
      rewardType: 'coins',
      coinsGranted,
      rarity: tierDef.rarity,
      label: `+${coinsGranted} Monete`,
    };
  }

  public recordMatchReward(
    playerId: string,
    opts: {
      won: boolean;
      xpEarned: number;
      coinsEarned: number;
      revives?: number;
      worldId?: WorldId;
      finishTimeMs?: number | null;
    },
  ): PlayerProfile | null {
    const u = this.db.users[playerId];
    if (!u) return null;

    u.matchesPlayed += 1;
    if (opts.won) u.wins += 1;
    if (opts.revives) u.revives += opts.revives;
    u.coins += opts.coinsEarned;
    u.xp += opts.xpEarned;

    while (u.xp >= u.level * 120) {
      u.xp -= u.level * 120;
      u.level += 1;
    }

    if (opts.worldId && opts.finishTimeMs && opts.finishTimeMs > 0) {
      const prev = u.bestTimes[opts.worldId];
      if (!prev || opts.finishTimeMs < prev) {
        u.bestTimes[opts.worldId] = opts.finishTimeMs;
      }
    }

    this.save();
    return this.sanitizeProfile(u);
  }

  public addLeaderboardEntry(entry: Omit<LeaderboardEntry, 'id' | 'createdAt'>): LeaderboardEntry {
    const record: LeaderboardEntry = {
      ...entry,
      id: `lb_${crypto.randomUUID().slice(0, 10)}`,
      createdAt: new Date().toISOString(),
    };
    this.db.leaderboards.push(record);
    this.db.leaderboards.sort((a, b) => a.timeMs - b.timeMs);
    this.db.leaderboards = this.db.leaderboards.slice(0, 200);
    this.save();
    return record;
  }

  public getLeaderboards(worldId?: WorldId): LeaderboardEntry[] {
    const list = worldId
      ? this.db.leaderboards.filter((l) => l.worldId === worldId)
      : this.db.leaderboards;
    return list.slice(0, 30);
  }

  public getFriendIds(userId: string): string[] {
    const list = this.db.friends[userId];
    return Array.isArray(list) ? list : [];
  }

  public areFriends(userIdA: string, userIdB: string): boolean {
    if (!userIdA || !userIdB || userIdA === userIdB) return false;
    return this.getFriendIds(userIdA).includes(userIdB);
  }

  public getFriendsState(
    userId: string,
    isOnlineFn: (id: string) => boolean,
    isInRoomFn?: (id: string) => boolean,
  ): FriendsStateSnapshot {
    const friendIds = this.getFriendIds(userId);
    const friends: FriendEntry[] = [];
    for (const fid of friendIds) {
      const u = this.db.users[fid];
      if (!u) continue;
      const unlocked = normalizeUnlocked(u.unlockedCosmetics);
      friends.push({
        playerId: u.id,
        username: u.username,
        equippedSkin: normalizeSkin(u.equippedSkin, unlocked),
        wins: typeof u.wins === 'number' ? u.wins : 0,
        level: typeof u.level === 'number' ? u.level : 1,
        online: isOnlineFn(u.id),
        inRoom: isInRoomFn ? isInRoomFn(u.id) : false,
      });
    }
    friends.sort((a, b) => {
      if (a.online !== b.online) return a.online ? -1 : 1;
      if (b.wins !== a.wins) return b.wins - a.wins;
      return a.username.localeCompare(b.username);
    });

    const incomingRequests: FriendRequestEntry[] = [];
    const outgoingRequests: FriendRequestEntry[] = [];
    for (const req of this.db.friendRequests) {
      if (req.toId === userId) {
        const sender = this.db.users[req.fromId];
        if (!sender) continue;
        const unlocked = normalizeUnlocked(sender.unlockedCosmetics);
        incomingRequests.push({
          id: req.id,
          playerId: sender.id,
          username: sender.username,
          equippedSkin: normalizeSkin(sender.equippedSkin, unlocked),
          wins: typeof sender.wins === 'number' ? sender.wins : 0,
          level: typeof sender.level === 'number' ? sender.level : 1,
          online: isOnlineFn(sender.id),
          createdAt: req.createdAt,
        });
      } else if (req.fromId === userId) {
        const target = this.db.users[req.toId];
        if (!target) continue;
        const unlocked = normalizeUnlocked(target.unlockedCosmetics);
        outgoingRequests.push({
          id: req.id,
          playerId: target.id,
          username: target.username,
          equippedSkin: normalizeSkin(target.equippedSkin, unlocked),
          wins: typeof target.wins === 'number' ? target.wins : 0,
          level: typeof target.level === 'number' ? target.level : 1,
          online: isOnlineFn(target.id),
          createdAt: req.createdAt,
        });
      }
    }

    incomingRequests.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    outgoingRequests.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    return { friends, incomingRequests, outgoingRequests };
  }

  public searchUsersForFriend(
    requesterId: string,
    queryRaw: string,
    isOnlineFn: (id: string) => boolean,
  ): FriendSearchResult[] {
    const q = queryRaw.trim().toLowerCase();
    if (q.length < 2) return [];

    const friendSet = new Set(this.getFriendIds(requesterId));
    const sentSet = new Set(
      this.db.friendRequests.filter((r) => r.fromId === requesterId).map((r) => r.toId),
    );
    const recvSet = new Set(
      this.db.friendRequests.filter((r) => r.toId === requesterId).map((r) => r.fromId),
    );

    const matches: FriendSearchResult[] = [];
    for (const u of Object.values(this.db.users)) {
      if (u.id === requesterId) continue;
      if (!u.username || !u.username.toLowerCase().includes(q)) continue;
      const unlocked = normalizeUnlocked(u.unlockedCosmetics);
      matches.push({
        playerId: u.id,
        username: u.username,
        equippedSkin: normalizeSkin(u.equippedSkin, unlocked),
        wins: typeof u.wins === 'number' ? u.wins : 0,
        level: typeof u.level === 'number' ? u.level : 1,
        online: isOnlineFn(u.id),
        isFriend: friendSet.has(u.id),
        requestSent: sentSet.has(u.id),
        requestReceived: recvSet.has(u.id),
      });
    }

    matches.sort((a, b) => {
      const aStarts = a.username.toLowerCase().startsWith(q) ? 1 : 0;
      const bStarts = b.username.toLowerCase().startsWith(q) ? 1 : 0;
      if (aStarts !== bStarts) return bStarts - aStarts;
      if (a.online !== b.online) return a.online ? -1 : 1;
      if (b.wins !== a.wins) return b.wins - a.wins;
      return a.username.localeCompare(b.username);
    });

    return matches.slice(0, 20);
  }

  public sendFriendRequest(
    fromId: string,
    toId: string,
  ):
    | { status: 'requested' | 'accepted' | 'already_friends'; requestId?: string }
    | { error: string } {
    if (!fromId || !toId) return { error: 'Giocatore non valido.' };
    if (fromId === toId) return { error: 'Non puoi aggiungere te stesso.' };
    if (!this.db.users[fromId] || !this.db.users[toId]) {
      return { error: 'Giocatore non trovato.' };
    }
    if (this.areFriends(fromId, toId)) {
      return { status: 'already_friends' };
    }

    // If the other player already sent us a request, accept it immediately
    const reciprocalIdx = this.db.friendRequests.findIndex(
      (r) => r.fromId === toId && r.toId === fromId,
    );
    if (reciprocalIdx >= 0) {
      this.db.friendRequests.splice(reciprocalIdx, 1);
      this.addMutualFriendIds(fromId, toId);
      this.save();
      return { status: 'accepted' };
    }

    const existing = this.db.friendRequests.find(
      (r) => r.fromId === fromId && r.toId === toId,
    );
    if (existing) {
      return { status: 'requested', requestId: existing.id };
    }

    const req: StoredFriendRequest = {
      id: `fr_${crypto.randomUUID().slice(0, 10)}`,
      fromId,
      toId,
      createdAt: new Date().toISOString(),
    };
    this.db.friendRequests.push(req);
    this.save();
    return { status: 'requested', requestId: req.id };
  }

  public respondFriendRequest(
    userId: string,
    requestId: string,
    accept: boolean,
  ): { accepted: boolean; fromId: string } | { error: string } {
    const idx = this.db.friendRequests.findIndex((r) => r.id === requestId);
    if (idx < 0) return { error: 'Richiesta non trovata o già gestita.' };
    const req = this.db.friendRequests[idx];
    if (req.toId !== userId) {
      return { error: 'Non autorizzato a gestire questa richiesta.' };
    }
    this.db.friendRequests.splice(idx, 1);
    if (accept && this.db.users[req.fromId] && this.db.users[req.toId]) {
      this.addMutualFriendIds(req.fromId, req.toId);
    }
    this.save();
    return { accepted: accept, fromId: req.fromId };
  }

  public cancelFriendRequest(
    userId: string,
    requestId: string,
  ): { cancelled: boolean; toId: string } | { error: string } {
    const idx = this.db.friendRequests.findIndex((r) => r.id === requestId);
    if (idx < 0) return { error: 'Richiesta non trovata.' };
    const req = this.db.friendRequests[idx];
    if (req.fromId !== userId) {
      return { error: 'Non autorizzato.' };
    }
    this.db.friendRequests.splice(idx, 1);
    this.save();
    return { cancelled: true, toId: req.toId };
  }

  public removeFriend(userId: string, friendId: string): boolean {
    if (!userId || !friendId) return false;
    const listA = this.getFriendIds(userId).filter((id) => id !== friendId);
    const listB = this.getFriendIds(friendId).filter((id) => id !== userId);
    this.db.friends[userId] = listA;
    if (this.db.users[friendId]) {
      this.db.friends[friendId] = listB;
    }
    this.db.friendRequests = this.db.friendRequests.filter(
      (r) =>
        !(
          (r.fromId === userId && r.toId === friendId) ||
          (r.fromId === friendId && r.toId === userId)
        ),
    );
    this.save();
    return true;
  }

  private addMutualFriendIds(aId: string, bId: string): void {
    const aList = new Set(this.getFriendIds(aId));
    aList.add(bId);
    this.db.friends[aId] = Array.from(aList);

    const bList = new Set(this.getFriendIds(bId));
    bList.add(aId);
    this.db.friends[bId] = Array.from(bList);
  }
}

export const storage = new StorageService();
