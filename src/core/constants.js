export const REAGENTS = [
    { id: 'crimson', name: '赤紅', hex: '#E5484D', rgb: [229, 72, 77], glyph: 'circle' },
    { id: 'cobalt', name: '鈷藍', hex: '#3E63DD', rgb: [62, 99, 221], glyph: 'triangle' },
    { id: 'solar', name: '日耀黃', hex: '#F5C542', rgb: [245, 197, 66], glyph: 'square' },
    { id: 'emerald', name: '翡翠綠', hex: '#2FA36B', rgb: [47, 163, 107], glyph: 'diamond' },
    { id: 'amethyst', name: '紫晶', hex: '#8E4EC6', rgb: [142, 78, 198], glyph: 'star' },
    { id: 'amber', name: '琥珀橙', hex: '#F2711C', rgb: [242, 113, 28], glyph: 'plus' },
    { id: 'cyan', name: '電青', hex: '#3CC6DD', rgb: [60, 198, 221], glyph: 'hexagon' },
    { id: 'rose', name: '薔薇粉', hex: '#EE6FB0', rgb: [238, 111, 176], glyph: 'ring' },
    { id: 'lime', name: '熒綠', hex: '#A8D13A', rgb: [168, 209, 58], glyph: 'cross' },
    { id: 'umber', name: '赭棕', hex: '#A0703F', rgb: [160, 112, 63], glyph: 'bar' },
    { id: 'pearl', name: '珍珠白', hex: '#E6E9EC', rgb: [230, 233, 236], glyph: 'chevron' },
    { id: 'slate', name: '石板灰', hex: '#6F7C8C', rgb: [111, 124, 140], glyph: 'moon' }
];
export const TUBE_SHAPES = [
    'cylinder',
    'erlenmeyer',
    'bulb',
    'funnel',
    'hourglass'
];
export const EXACT_SOLVER_POLICY = {
    maxNodesPerAttempt: 2000000,
    maxDepth: 160,
    maxAttempts: 120
};
export const HINT_SOLVER_POLICY = {
    maxNodesPerAttempt: 250000,
    maxDepth: 160
};
export const WORKER_POLICY = {
    generateTimeoutMs: 20000,
    hintTimeoutMs: 8000
};
export const APP_CONFIG = {
    schemaVersion: 2,
    generatorVersion: 2,
    rootSeedPrefix: 'liquid-cipher:v1',
    fallbackSeedPrefix: 'liquid-cipher:fallback:v1',
    dailySeedPrefix: 'liquid-cipher:daily:v1',
    storageKey: 'liquid_cipher_save_v2',
    cachePrefix: 'liquid_cipher_level_v2_',
    dailySchemaVersion: 1,
    dailyStorageKey: 'liquid_cipher_daily_v1',
    dailyLevelKey: 'liquid_cipher_daily_level_v1',
    legacyStorageKey: 'liquid_cipher_save_v1',
    legacyCachePrefix: 'liquid_cipher_level_cache_v1_'
};
export const RANK_POLICY = {
    rankAMinOver: 3,
    rankAStepsPerExtra: 5
};
export const MECHANIC_POLICY = {
    sinceGeneratorVersion: 2,
    hiddenFromLevel: 30,
    hiddenBaseTubes: 2,
    hiddenLevelsPerExtraTube: 40,
    lockStages: [
        { fromLevel: 60, thresholds: [1] },
        { fromLevel: 120, thresholds: [2] },
        { fromLevel: 200, thresholds: [1, 2] },
        { fromLevel: 350, thresholds: [2, 3] },
        { fromLevel: 600, thresholds: [1, 2, 3] }
    ]
};
export const DAILY_POLICY = {
    minColors: 7,
    maxColors: 9,
    capacity: 4,
    emptyTubeCount: 2,
    minStepsPerColor: 2,
    maxStepsPerColor: 6,
    hiddenTubeCount: 3,
    maxLockThreshold: 2,
    keepResultDays: 60
};
export const RENDER_CONFIG = {
    tubeAspect: 3.2,
    tubeMaxWidth: 80,
    tubeMinWidth: 30,
    tubeFloorWidth: 12,
    cellFill: 0.58,
    maxRows: 3,
    liftRatio: 0.13,
    labelSpace: 22,
    headroomRatio: 1.05,
    edgePadding: 3,
    pourDurationMs: 560,
    pourFlowStart: 0.28,
    pourFlowSpan: 0.46,
    pourHurryFactor: 0.4,
    pourGapRatio: 0.1,
    pourMinGapRatio: 0.02,
    pourMinTiltRad: Math.PI * 0.29,
    pourMaxTiltRad: Math.PI * 0.44,
    levelChangeMs: 180,
    shakeDurationMs: 320,
    outlineFlashMs: 300,
    hintDurationMs: 5000,
    sealFlashMs: 700,
    unlockFadeMs: 420,
    revealFadeMs: 260,
    confettiParticleCount: 90
};
export const FEEDBACK_CONFIG = {
    winDialogDelayMs: 950,
    winDialogReducedDelayMs: 400,
    winSoundDelayMs: 250,
    staleSoundMs: 150,
    errorSoundGapMs: 150,
    hintPressGapMs: 500,
    muteFadeMs: 30
};