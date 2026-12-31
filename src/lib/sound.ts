// Crisp synthesized Web Audio feedback with rising combo streak chimes

class SoundEngine {
  private ctx: AudioContext | null = null;
  public enabled = true;

  private getCtx(): AudioContext | null {
    if (!this.enabled || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => undefined);
    }
    return this.ctx;
  }

  private playTone(
    freq: number,
    duration: number,
    type: OscillatorType,
    gainPeak = 0.08,
    delay = 0
  ) {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playValidMove(stepIndex: number, streak = 1) {
    // Rising pentatonic pitch that climbs smoothly with streak momentum!
    const pentatonic = [329.63, 392.0, 440.0, 523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];
    const idx = Math.min(pentatonic.length - 1, Math.max(0, (streak - 1) % pentatonic.length));
    const freq = pentatonic[idx];
    this.playTone(freq, 0.11, 'sine', 0.075);
    this.playTone(freq * 1.5, 0.09, 'triangle', streak >= 3 ? 0.05 : 0.03, 0.03);
    if (streak >= 5 && stepIndex % 2 === 0) {
      this.playTone(freq * 2, 0.1, 'sine', 0.035, 0.055);
    }
  }

  playInvalid() {
    this.playTone(170, 0.16, 'sawtooth', 0.07);
    this.playTone(130, 0.2, 'sawtooth', 0.06, 0.09);
  }

  playDeadEndWarning() {
    this.playTone(255, 0.2, 'triangle', 0.08);
    this.playTone(195, 0.28, 'triangle', 0.08, 0.13);
  }

  playHint() {
    this.playTone(587.33, 0.14, 'sine', 0.06);
    this.playTone(880, 0.18, 'sine', 0.05, 0.07);
  }

  playVictory() {
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    notes.forEach((f, idx) => this.playTone(f, 0.34, 'triangle', 0.085, idx * 0.095));
  }
}

export const soundEngine = new SoundEngine();
