import { APP_CONFIG, DAILY_POLICY } from './constants.js';
const DATE_KEY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 86400000;
const pad = (n, width) => String(n).padStart(width, '0');
export function toDateKey(date) {
    return `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1, 2)}-${pad(date.getDate(), 2)}`;
}
function parseDateKey(key) {
    const match = typeof key === 'string' ? DATE_KEY_PATTERN.exec(key) : null;
    if (!match) return null;
    const utc = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
    return utc.toISOString().slice(0, 10) === key ? utc : null;
}
export function isDateKey(key) {
    return parseDateKey(key) !== null;
}
export function shiftDateKey(key, days) {
    const utc = parseDateKey(key);
    if (!utc) throw new Error(`日期格式錯誤: ${key}`);
    return new Date(utc.getTime() + days * DAY_MS).toISOString().slice(0, 10);
}
export function formatDateKey(key) {
    const utc = parseDateKey(key);
    if (!utc) throw new Error(`日期格式錯誤: ${key}`);
    return `${utc.getUTCMonth() + 1} 月 ${utc.getUTCDate()} 日`;
}
export function createDefaultDailyState() {
    return {
        schemaVersion: APP_CONFIG.dailySchemaVersion,
        active: false,
        results: {},
        streak: { count: 0, best: 0, lastDate: null },
        session: null
    };
}
function isCount(n) {
    return Number.isInteger(n) && n >= 0;
}
function isResultShape(result) {
    return !!result && isCount(result.moves) && result.moves > 0 && isCount(result.timeMs) && isCount(result.hints)
        && (result.optimal === null || isCount(result.optimal));
}
export function normalizeDailyState(data) {
    const daily = createDefaultDailyState();
    if (!data || data.schemaVersion !== APP_CONFIG.dailySchemaVersion) return daily;
    if (data.results && typeof data.results === 'object') {
        for (const [date, result] of Object.entries(data.results)) {
            if (isDateKey(date) && isResultShape(result)) {
                const { moves, timeMs, hints, optimal } = result;
                daily.results[date] = { moves, timeMs, hints, optimal };
            }
        }
    }
    const { streak, session } = data;
    if (streak && isCount(streak.count) && isDateKey(streak.lastDate)) {
        daily.streak = {
            count: streak.count,
            best: Math.max(streak.count, isCount(streak.best) ? streak.best : 0),
            lastDate: streak.lastDate
        };
    }
    if (session && isDateKey(session.date) && Array.isArray(session.history) && Array.isArray(session.redo)) {
        daily.session = session;
        daily.active = data.active === true;
    }
    return daily;
}
function countRun(results, date) {
    let count = 0;
    for (let key = date; results[key]; key = shiftDateKey(key, -1)) count++;
    return count;
}
function isInStreak({ count, lastDate }, date) {
    if (lastDate === null) return false;
    const age = (parseDateKey(lastDate) - parseDateKey(date)) / DAY_MS;
    return age >= 0 && age < count;
}
export function getCurrentStreak(daily, today) {
    const { streak, results } = daily;
    const yesterday = shiftDateKey(today, -1);
    if (isInStreak(streak, today) || streak.lastDate === yesterday) return streak.count;
    return countRun(results, results[today] ? today : yesterday);
}
function isBetterResult(next, previous) {
    if (next.moves !== previous.moves) return next.moves < previous.moves;
    if (next.hints !== previous.hints) return next.hints < previous.hints;
    return next.timeMs < previous.timeMs;
}
function extendStreak({ streak, results }, date) {
    if (isInStreak(streak, date)) return streak;
    const isConsecutive = streak.lastDate !== null && shiftDateKey(streak.lastDate, 1) === date;
    const count = isConsecutive ? streak.count + 1 : countRun(results, date);
    return { count, best: Math.max(streak.best, count), lastDate: date };
}
export function recordDailyResult(daily, date, result) {
    const previous = daily.results[date] ?? null;
    const isRecord = !previous || isBetterResult(result, previous);
    if (isRecord) daily.results[date] = { ...result };
    daily.streak = extendStreak(daily, date);
    const expired = Object.keys(daily.results).sort().slice(0, -DAILY_POLICY.keepResultDays);
    for (const key of expired) delete daily.results[key];
    return { previous, isRecord };
}
