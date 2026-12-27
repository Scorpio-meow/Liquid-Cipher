import { APP_CONFIG, DAILY_POLICY, MECHANIC_POLICY, REAGENTS, TUBE_SHAPES } from './constants.js';
import { hash32 } from './hash.js';
import { createPRNG } from './prng.js';
function getHiddenTubeCount(level, colorCount) {
    if (level < MECHANIC_POLICY.hiddenFromLevel) return 0;
    const extra = Math.floor((level - MECHANIC_POLICY.hiddenFromLevel) / MECHANIC_POLICY.hiddenLevelsPerExtraTube);
    return Math.min(colorCount, MECHANIC_POLICY.hiddenBaseTubes + extra);
}
function getLockThresholds(level) {
    const stage = MECHANIC_POLICY.lockStages.findLast(s => level >= s.fromLevel);
    return stage ? [...stage.thresholds] : [];
}
export function getLevelParams(level, generatorVersion = APP_CONFIG.generatorVersion) {
    const L = Math.max(1, Math.floor(level));
    const colorCount = Math.min(REAGENTS.length, Math.floor(3 + 1.8 * Math.log(L)));
    const capacity = L <= 2 ? 3 : 4;
    const emptyTubeCount = 2;
    const tubeCount = colorCount + emptyTubeCount;
    const scrambleDepth = Math.min(160, Math.floor(12 + 18 * Math.log(L + 1) + colorCount * 4));
    const minSteps = Math.max(3, Math.floor(1.8 * colorCount + 1.5 * Math.log(L)));
    const maxSteps = Math.floor(6.0 * colorCount + 12 * Math.log(L + 1) + 8);
    let availableShapes = ['cylinder'];
    if (L >= 4) availableShapes.push('erlenmeyer');
    if (L >= 8) availableShapes.push('bulb');
    if (L >= 14) availableShapes.push('funnel');
    if (L >= 22) availableShapes.push('hourglass');
    const hasMechanics = generatorVersion >= MECHANIC_POLICY.sinceGeneratorVersion;
    return {
        level: L,
        colorCount,
        capacity,
        emptyTubeCount,
        tubeCount,
        scrambleDepth,
        minSteps,
        maxSteps,
        availableShapes,
        hiddenTubeCount: hasMechanics ? getHiddenTubeCount(L, colorCount) : 0,
        lockThresholds: hasMechanics ? getLockThresholds(L) : []
    };
}
export function getDailyParams(date) {
    const prng = createPRNG(hash32(`${APP_CONFIG.dailySeedPrefix}:${date}:params`));
    const { capacity, emptyTubeCount, hiddenTubeCount } = DAILY_POLICY;
    const colorCount = prng.nextInt(DAILY_POLICY.minColors, DAILY_POLICY.maxColors);
    return {
        level: 0,
        colorCount,
        capacity,
        emptyTubeCount,
        tubeCount: colorCount + emptyTubeCount,
        minSteps: colorCount * DAILY_POLICY.minStepsPerColor,
        maxSteps: colorCount * DAILY_POLICY.maxStepsPerColor,
        availableShapes: [...TUBE_SHAPES],
        hiddenTubeCount,
        lockThresholds: [prng.nextInt(1, DAILY_POLICY.maxLockThreshold)]
    };
}
export function assignTubeShapes(params, prng) {
    const shapes = [];
    for (let i = 0; i < params.tubeCount; i++) {
        shapes.push(prng.choice(params.availableShapes));
    }
    return shapes;
}
