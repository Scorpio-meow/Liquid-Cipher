import { FEEDBACK_CONFIG } from '../core/constants.js';
const POUR_DROPS = 6;
export class SoundSynth {
    constructor(now = () => performance.now()) {
        this.now = now;
        this.ctx = null;
        this.master = null;
        this.enabled = true;
        this.active = true;
        this.waiting = [];
        this.pourBus = null;
        this.lastErrorAt = -Infinity;
    }
    unlock() {
        if (!this.enabled || !this.active) return;
        this.open();
        this.wake();
    }
    open() {
        if (this.ctx) return;
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        this.ctx = new AudioCtx();
        this.renewMaster();
        this.ctx.addEventListener('statechange', () => this.flush());
    }
    renewMaster() {
        this.master?.disconnect();
        this.master = this.ctx.createGain();
        this.master.gain.value = this.enabled ? 1 : 0;
        this.master.connect(this.ctx.destination);
        this.pourBus = null;
    }
    wake() {
        if (!this.ctx) return;
        if (this.ctx.state === 'running') {
            this.flush();
            return;
        }
        this.ctx.resume().then(() => this.flush()).catch(() => {});
    }
    flush() {
        if (this.ctx.state !== 'running') return;
        const fresh = this.waiting.filter(({ at }) => this.now() - at <= FEEDBACK_CONFIG.staleSoundMs);
        this.waiting = [];
        for (const { schedule } of fresh) schedule();
    }
    play(schedule) {
        if (!this.enabled || !this.active) return;
        if (this.ctx?.state === 'running') {
            schedule();
            return;
        }
        this.waiting = [...this.waiting.slice(-3), { at: this.now(), schedule }];
        if (this.ctx || navigator.userActivation?.hasBeenActive) this.unlock();
    }
    setEnabled(enabled) {
        this.enabled = enabled;
        if (!enabled) this.waiting = [];
        if (!this.ctx) return;
        const { gain } = this.master;
        const now = this.ctx.currentTime;
        gain.cancelScheduledValues(now);
        gain.setValueAtTime(gain.value, now);
        gain.linearRampToValueAtTime(enabled ? 1 : 0, now + FEEDBACK_CONFIG.muteFadeMs / 1000);
    }
    setActive(active) {
        this.active = active;
        this.waiting = [];
        if (!this.ctx) return;
        if (active) {
            this.wake();
            return;
        }
        this.renewMaster();
        this.ctx.suspend().catch(() => {});
    }
    tone({ type = 'sine', from, to = from, at = 0, length, volume, attack = 0, linear = false, bus = this.master }) {
        const start = this.ctx.currentTime + at;
        const end = start + length;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        const glide = linear ? 'linearRampToValueAtTime' : 'exponentialRampToValueAtTime';
        osc.type = type;
        osc.frequency.setValueAtTime(from, start);
        if (to !== from) osc.frequency[glide](to, end);
        gain.gain.setValueAtTime(attack > 0 ? 0 : volume, start);
        if (attack > 0) gain.gain.linearRampToValueAtTime(volume, start + attack);
        gain.gain[glide](0.001, end);
        osc.connect(gain);
        gain.connect(bus);
        osc.start(start);
        osc.stop(end);
    }
    playClick() {
        this.play(() => this.tone({ from: 440, to: 880, length: 0.08, volume: 0.12 }));
    }
    playSelect() {
        this.play(() => this.tone({ type: 'triangle', from: 520, to: 1040, length: 0.12, volume: 0.15 }));
    }
    playPour({ delayMs, lengthMs }) {
        this.play(() => {
            this.stopPour();
            this.pourBus = this.ctx.createGain();
            this.pourBus.connect(this.master);
            for (let i = 0; i < POUR_DROPS; i++) {
                const at = (delayMs + (lengthMs * i) / POUR_DROPS) / 1000;
                if (at < 0) continue;
                const from = 320 + Math.random() * 120 + i * 40;
                this.tone({ from, to: from + 280, at, length: 0.06, volume: 0.12, bus: this.pourBus });
            }
        });
    }
    stopPour() {
        this.pourBus?.gain.setTargetAtTime(0, this.ctx.currentTime, 0.01);
        this.pourBus = null;
    }
    playError() {
        if (this.now() - this.lastErrorAt < FEEDBACK_CONFIG.errorSoundGapMs) return;
        this.lastErrorAt = this.now();
        this.play(() => this.tone({ type: 'sawtooth', from: 140, to: 80, length: 0.18, volume: 0.08, linear: true }));
    }
    playHint() {
        this.play(() => [587.33, 880].forEach((from, i) => {
            this.tone({ from, at: i * 0.09, length: 0.4, volume: 0.12 });
        }));
    }
    playSeal() {
        this.play(() => [659.25, 987.77].forEach((from, i) => {
            this.tone({ type: 'triangle', from, at: i * 0.07, length: 0.25, volume: 0.1 });
        }));
    }
    playUnlock() {
        this.play(() => [392, 523.25, 783.99].forEach((from, i) => {
            this.tone({ type: 'triangle', from, at: 0.12 + i * 0.06, length: 0.22, volume: 0.1 });
        }));
    }
    playReveal() {
        this.play(() => this.tone({ from: 740, to: 1110, at: 0.04, length: 0.16, volume: 0.09 }));
    }
    playStuck() {
        this.play(() => [329.63, 246.94].forEach((from, i) => {
            this.tone({ type: 'triangle', from, at: 0.1 + i * 0.16, length: 0.3, volume: 0.12 });
        }));
    }
    playWin(delayMs = 0) {
        this.play(() => [261.63, 329.63, 392, 493.88, 587.33, 659.25].forEach((from, i) => {
            this.tone({ from, at: delayMs / 1000 + i * 0.1, length: 1.4, volume: 0.11, attack: 0.08 });
        }));
    }
}
