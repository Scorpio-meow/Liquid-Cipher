import { APP_CONFIG, DAILY_POLICY } from '../src/core/constants.js';
import { getDailyParams } from '../src/core/difficulty.js';
import { generateDailyLevel, generateLevel, validateBoardStructure } from '../src/core/generator.js';
import { GameSession } from '../src/core/session.js';
import { SaveStore, createDefaultProfile } from '../src/core/storage.js';
import {
    createDefaultDailyState,
    formatDateKey,
    getCurrentStreak,
    isDateKey,
    normalizeDailyState,
    recordDailyResult,
    shiftDateKey,
    toDateKey
} from '../src/core/daily.js';
import { runTask } from '../src/core/tasks.js';
import { FakeStorage } from './fixtures/fakeStorage.js';
function assert(condition, message) {
    if (!condition) {
        throw new Error(`[Assertion Failed] ${message}`);
    }
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
console.log('--- 正在執行每日關卡測試 ---');
{
    assert(toDateKey(new Date(2026, 0, 5, 0, 0, 1)) === '2026-01-05', '必須使用本地日期而非 UTC');
    assert(toDateKey(new Date(2026, 0, 5, 23, 59, 59)) === '2026-01-05', '當天結束前日期不變');
    assert(shiftDateKey('2026-02-28', 1) === '2026-03-01' && shiftDateKey('2028-02-28', 1) === '2028-02-29', '跨月與閏年必須正確');
    assert(shiftDateKey('2026-01-01', -1) === '2025-12-31', '跨年必須正確');
    assert(isDateKey('2026-12-27') && !isDateKey('2026-13-01') && !isDateKey('2026-02-30') && !isDateKey(null), '不存在的日期必須被拒絕');
    assert(formatDateKey('2026-03-09') === '3 月 9 日', '日期顯示格式正確');
    console.log('✓ 本地日期鍵值驗證通過');
}
{
    const boards = new Set();
    let date = '2026-12-20';
    for (let i = 0; i < 21; i++) {
        const params = getDailyParams(date);
        const def = generateDailyLevel(date);
        assert(def.date === date && def.level === 0, `${date} 必須標記日期且不佔用主線關卡序號`);
        assert(validateBoardStructure(def.initialBoard, params), `${date} 盤面結構必須合法`);
        assert(def.solverProof.optimalityProven && def.optimalPath.length === def.knownOptimalSteps, `${date} 最少步數必須由 BFS 證明`);
        assert(def.locks.filter(n => n > 0).length === 1, `${date} 必須有一支鎖定試管`);
        assert(def.hiddenLayers.filter(n => n > 0).length === DAILY_POLICY.hiddenTubeCount, `${date} 隱藏試管數不符`);
        const session = new GameSession(() => 0);
        session.load(def, null);
        for (const move of def.optimalPath) assert(session.pour(move.from, move.to).ok, `${date} 最短路徑必須合法`);
        assert(session.isSolved, `${date} 依最短路徑必須可通關`);
        boards.add(JSON.stringify(def.initialBoard));
        date = shiftDateKey(date, 1);
    }
    assert(boards.size === 21, '不同日期的題目必須不同');
    assert(same(generateDailyLevel('2026-12-27'), runTask('GENERATE_DAILY', { date: '2026-12-27' })), '同一天必須產生相同題目');
    const pinned = generateDailyLevel('2026-12-27');
    assert(pinned.derivedSeed === 3756566223 && pinned.knownOptimalSteps === 18, '改版不可讓同一天的題目改變');
    const fallback = generateDailyLevel('2026-12-27', { maxAttempts: 0 });
    assert(fallback.date === '2026-12-27' && fallback.locks === null && fallback.knownOptimalSteps > 0, '生成失敗時必須有可解的備援題目');
    console.log('✓ 連續 21 天題目可重現、互不相同且皆可解');
}
{
    const daily = createDefaultDailyState();
    const score = (moves, hints, timeMs) => ({ moves, hints, timeMs, optimal: 25 });
    assert(getCurrentStreak(daily, '2026-12-27') === 0, '尚未完成時連續天數為 0');
    recordDailyResult(daily, '2026-12-25', score(30, 0, 90000));
    recordDailyResult(daily, '2026-12-26', score(30, 2, 90000));
    assert(getCurrentStreak(daily, '2026-12-26') === 2, '連兩天完成為 2');
    assert(getCurrentStreak(daily, '2026-12-27') === 2, '今天尚未完成時保留昨天為止的連續天數');
    assert(getCurrentStreak(daily, '2026-12-28') === 0, '中斷一天後連續天數歸零');
    assert(!recordDailyResult(daily, '2026-12-26', score(31, 0, 1000)).isRecord, '步數較多不覆蓋當日最佳');
    assert(recordDailyResult(daily, '2026-12-26', score(30, 0, 95000)).isRecord, '同步數但沒用提示較佳');
    assert(recordDailyResult(daily, '2026-12-26', score(30, 0, 80000)).isRecord, '同步數同提示時較快較佳');
    assert(daily.streak.count === 2, '同一天重玩不可重複累計連續天數');
    recordDailyResult(daily, '2026-12-25', score(26, 0, 1000));
    assert(daily.streak.count === 2 && daily.streak.lastDate === '2026-12-26', '重玩連續期間內的日期不影響連續天數');
    recordDailyResult(daily, '2026-12-29', score(26, 0, 1000));
    assert(daily.streak.count === 1 && daily.streak.best === 2, '中斷後重新起算並保留最長紀錄');
    let date = '2027-01-01';
    for (let i = 0; i < DAILY_POLICY.keepResultDays + 15; i++) {
        recordDailyResult(daily, date, score(26, 0, 1000));
        date = shiftDateKey(date, 1);
    }
    assert(Object.keys(daily.results).length === DAILY_POLICY.keepResultDays, '每日成績不可無限成長');
    assert(daily.streak.count === DAILY_POLICY.keepResultDays + 15, '清除舊成績不影響連續天數');
    console.log('✓ 當日成績與連續天數驗證通過');
}
{
    const score = { moves: 26, hints: 0, timeMs: 1000, optimal: 25 };
    const play = (daily, ...dates) => dates.forEach(date => recordDailyResult(daily, date, score));
    const ahead = createDefaultDailyState();
    play(ahead, '2026-12-25', '2026-12-26', '2027-01-20');
    assert(getCurrentStreak(ahead, '2026-12-27') === 2, '時鐘超前後調回，仍要看得到先前的連續天數');
    play(ahead, '2026-12-27');
    assert(ahead.streak.count === 3 && ahead.streak.lastDate === '2026-12-27', '時鐘超前後調回，連續天數必須接續');
    play(ahead, '2026-12-28');
    assert(getCurrentStreak(ahead, '2026-12-29') === 4 && ahead.streak.best === 4, '調回後每天完成都要累加');
    const behind = createDefaultDailyState();
    play(behind, '2026-12-25', '2026-12-26', '2026-12-10', '2026-12-27');
    assert(behind.streak.count === 3, '時鐘落後後調回，連續天數必須接續');
    console.log('✓ 裝置時鐘往前或往後跳動後，連續天數可恢復');
}
{
    const backend = new FakeStorage();
    const store = new SaveStore(backend);
    const profile = createDefaultProfile();
    profile.activeLevel = 42;
    profile.records[41] = { moves: 30, timeMs: 1000 };
    store.saveProfile(profile);
    store.putLevel(generateLevel(42), 42);
    const mainSave = backend.getItem(APP_CONFIG.storageKey);
    const def = generateDailyLevel('2026-12-27');
    const session = new GameSession(() => 0);
    session.load(def, null);
    session.pour(def.optimalPath[0].from, def.optimalPath[0].to);
    const daily = store.loadDaily();
    daily.session = { ...session.snapshot(), date: def.date, solved: false };
    daily.active = true;
    recordDailyResult(daily, def.date, { moves: 30, timeMs: 1000, hints: 0, optimal: def.knownOptimalSteps });
    store.putDailyLevel(def);
    store.saveDaily(daily);
    assert(backend.getItem(APP_CONFIG.storageKey) === mainSave, '每日關卡不可改動主線存檔');
    store.putLevel(generateLevel(43), 43);
    assert(same(store.loadDaily(), daily), '每日存檔必須完整讀回');
    assert(same(store.getDailyLevel('2026-12-27'), def), '清理主線關卡快取不可影響每日題目');
    assert(store.getDailyLevel('2026-12-28') === null, '隔天不可沿用前一天的題目');
    const restored = new GameSession(() => 0);
    assert(restored.load(store.getDailyLevel(def.date), store.loadDaily().session) && restored.moves === 1, '每日對局必須可還原');
    assert(!new GameSession(() => 0).load(generateDailyLevel('2026-12-28'), daily.session), '前一天的對局不可套用到今天');
    console.log('✓ 每日存檔與主線分開並可還原');
}
{
    assert(same(normalizeDailyState(null), createDefaultDailyState()), '沒有存檔時使用預設值');
    const dirty = normalizeDailyState({
        schemaVersion: APP_CONFIG.dailySchemaVersion,
        active: true,
        results: { '2026-02-30': { moves: 1, timeMs: 1, hints: 0, optimal: 1 }, '2026-12-01': { moves: 0 }, '2026-12-02': { moves: 20, timeMs: 5, hints: 0, optimal: null } },
        streak: { count: 'x', best: 9, lastDate: '2026-12-02' },
        session: { date: 'bad' }
    });
    assert(same(Object.keys(dirty.results), ['2026-12-02']), '不合法的每日成績必須被丟棄');
    assert(dirty.streak.count === 0 && dirty.session === null && dirty.active === false, '損毀的欄位必須回到預設值');
    const huge = normalizeDailyState({ schemaVersion: APP_CONFIG.dailySchemaVersion, streak: { count: 1e15, best: 1e15, lastDate: '2026-12-02' } });
    assert(getCurrentStreak(huge, '2026-12-02') === 1e15 && getCurrentStreak(huge, '2026-12-27') === 0, '異常大的連續天數不可造成錯誤');
    for (const session of [{ date: '2026-12-02' }, { date: '2026-12-02', history: null, redo: [] }, { date: '2026-12-02', history: [] }]) {
        const { session: loaded, active } = normalizeDailyState({ schemaVersion: APP_CONFIG.dailySchemaVersion, active: true, session });
        assert(loaded === null && active === false, '缺少移動紀錄的每日對局必須被丟棄');
    }
    console.log('✓ 損毀每日存檔容錯驗證通過');
}
console.log('所有每日關卡測試全部成功！');
