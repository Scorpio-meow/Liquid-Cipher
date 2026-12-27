import { APP_CONFIG } from './constants.js';
import { isWellFormedBoard, isWellFormedTubeCounts } from './board.js';
import { normalizeDailyState } from './daily.js';
export function createDefaultProfile() {
    return {
        schemaVersion: APP_CONFIG.schemaVersion,
        activeLevel: 1,
        highestLevel: 1,
        settings: { colorBlind: false, sound: true },
        records: {},
        seenHelp: false,
        seenMechanics: { hidden: false, lock: false },
        session: null
    };
}
const RANKS = ['S', 'A', 'B'];
function pickBetterRank(a, b) {
    return RANKS.find(rank => rank === a || rank === b) ?? null;
}
function createRecord({ moves, timeMs }, rank) {
    return RANKS.includes(rank) ? { moves, timeMs, rank } : { moves, timeMs };
}
export function countRank(profile, rank) {
    return Object.values(profile.records).filter(rec => rec.rank === rank).length;
}
function isWellFormedLevel(def) {
    if (!def || def.schemaVersion !== APP_CONFIG.schemaVersion) return false;
    if (!Number.isInteger(def.capacity) || !isWellFormedBoard(def.initialBoard, def.capacity)) return false;
    if (!Array.isArray(def.tubeShapes) || def.tubeShapes.length !== def.initialBoard.length) return false;
    if (def.locks && !isWellFormedTubeCounts(def.locks, def.initialBoard, () => def.colorCount)) return false;
    return !def.hiddenLayers || isWellFormedTubeCounts(def.hiddenLayers, def.initialBoard, tube => tube.length);
}
function isPositiveInt(n) {
    return Number.isInteger(n) && n >= 1;
}
function isNonNegativeInt(n) {
    return Number.isInteger(n) && n >= 0;
}
class MemoryStorage {
    constructor() {
        this.map = new Map();
    }
    get length() {
        return this.map.size;
    }
    key(i) {
        return [...this.map.keys()][i] ?? null;
    }
    getItem(k) {
        return this.map.has(k) ? this.map.get(k) : null;
    }
    setItem(k, v) {
        this.map.set(k, String(v));
    }
    removeItem(k) {
        this.map.delete(k);
    }
}
export class SaveStore {
    constructor(backend) {
        this.backend = backend || new MemoryStorage();
    }
    readJson(key) {
        try {
            const raw = this.backend.getItem(key);
            return raw ? JSON.parse(raw) : null;
        } catch (e) {
            console.warn(`讀取存檔 ${key} 失敗:`, e);
            return null;
        }
    }
    writeJson(key, value) {
        try {
            this.backend.setItem(key, JSON.stringify(value));
        } catch (e) {
            console.warn(`寫入存檔 ${key} 失敗:`, e);
        }
    }
    keysWithPrefix(prefix) {
        const keys = [];
        for (let i = 0; i < this.backend.length; i++) {
            const k = this.backend.key(i);
            if (k && k.startsWith(prefix)) keys.push(k);
        }
        return keys;
    }
    loadProfile() {
        const profile = createDefaultProfile();
        const data = this.readJson(APP_CONFIG.storageKey) ?? this.migrateLegacy();
        if (!data || data.schemaVersion !== APP_CONFIG.schemaVersion) return profile;
        if (isPositiveInt(data.activeLevel)) profile.activeLevel = data.activeLevel;
        profile.highestLevel = Math.max(profile.activeLevel, isPositiveInt(data.highestLevel) ? data.highestLevel : 1);
        if (data.settings) {
            if (typeof data.settings.colorBlind === 'boolean') profile.settings.colorBlind = data.settings.colorBlind;
            if (typeof data.settings.sound === 'boolean') profile.settings.sound = data.settings.sound;
        }
        if (data.records && typeof data.records === 'object') {
            for (const [level, rec] of Object.entries(data.records)) {
                if (isPositiveInt(Number(level)) && rec && isPositiveInt(rec.moves) && isNonNegativeInt(rec.timeMs)) {
                    profile.records[level] = createRecord(rec, rec.rank);
                }
            }
        }
        if (typeof data.seenHelp === 'boolean') profile.seenHelp = data.seenHelp;
        if (data.seenMechanics) {
            for (const key of Object.keys(profile.seenMechanics)) {
                if (typeof data.seenMechanics[key] === 'boolean') profile.seenMechanics[key] = data.seenMechanics[key];
            }
        }
        if (data.session && data.session.level === profile.activeLevel) {
            profile.session = data.session;
        }
        return profile;
    }
    saveProfile(profile) {
        this.writeJson(APP_CONFIG.storageKey, profile);
    }
    getLevel(level) {
        const def = this.readJson(`${APP_CONFIG.cachePrefix}${level}`);
        return isWellFormedLevel(def) && def.level === level ? def : null;
    }
    putLevel(def, keepFromLevel) {
        this.writeJson(`${APP_CONFIG.cachePrefix}${def.level}`, def);
        for (const key of this.keysWithPrefix(APP_CONFIG.cachePrefix)) {
            const lvl = Number(key.slice(APP_CONFIG.cachePrefix.length));
            if (!Number.isInteger(lvl) || lvl < keepFromLevel) this.backend.removeItem(key);
        }
    }
    loadDaily() {
        return normalizeDailyState(this.readJson(APP_CONFIG.dailyStorageKey));
    }
    saveDaily(daily) {
        this.writeJson(APP_CONFIG.dailyStorageKey, daily);
    }
    getDailyLevel(date) {
        const def = this.readJson(APP_CONFIG.dailyLevelKey);
        return isWellFormedLevel(def) && def.date === date ? def : null;
    }
    putDailyLevel(def) {
        this.writeJson(APP_CONFIG.dailyLevelKey, def);
    }
    migrateLegacy() {
        const legacy = this.readJson(APP_CONFIG.legacyStorageKey);
        if (!legacy) return null;
        const profile = createDefaultProfile();
        if (isPositiveInt(legacy.activeLevel)) profile.activeLevel = legacy.activeLevel;
        profile.highestLevel = Math.max(profile.activeLevel, isPositiveInt(legacy.highestUnlockedLevel) ? legacy.highestUnlockedLevel : 1);
        if (typeof legacy.colorBlindMode === 'boolean') profile.settings.colorBlind = legacy.colorBlindMode;
        if (typeof legacy.soundEnabled === 'boolean') profile.settings.sound = legacy.soundEnabled;
        profile.seenHelp = true;
        this.saveProfile(profile);
        this.backend.removeItem(APP_CONFIG.legacyStorageKey);
        for (const key of this.keysWithPrefix(APP_CONFIG.legacyCachePrefix)) {
            this.backend.removeItem(key);
        }
        return profile;
    }
}
export function updateRecord(profile, level, result) {
    const previous = profile.records[level] || null;
    const isRecord = !previous
        || result.moves < previous.moves
        || (result.moves === previous.moves && result.timeMs < previous.timeMs);
    const bestRank = pickBetterRank(previous?.rank, result.rank);
    profile.records[level] = createRecord(isRecord ? result : previous, bestRank);
    return { previous, isRecord, bestRank };
}