(() => {
  'use strict';

  const NOTE_FREQ = {
    'C2': 65.41,  'D2': 73.42,  'E2': 82.41,  'F2': 87.31,  'G2': 98.00,  'A2': 110.00, 'Bb2': 116.54, 'B2': 123.47,
    'C3': 130.81, 'D3': 146.83, 'E3': 164.81, 'F3': 174.61, 'G3': 196.00, 'A3': 220.00, 'Bb3': 233.08, 'B3': 246.94,
    'C4': 261.63, 'D4': 293.66, 'E4': 329.63, 'F4': 349.23, 'G4': 392.00, 'A4': 440.00, 'Bb4': 466.16, 'B4': 493.88,
    'C5': 523.25, 'D5': 587.33, 'E5': 659.25, 'F5': 698.46, 'G5': 783.99, 'A5': 880.00, 'Bb5': 932.33, 'B5': 987.77,
    'C6': 1046.50,'D6': 1174.66,'E6': 1318.51,'F6': 1396.91,
  };

  // Playful, bouncy F-Major 8-bar retro puzzle melody!
  // F -> C -> Dm -> Bb-C -> F -> A7 -> Dm-Bb -> C7-F
  const LEAD = [
    // Bar 1 (F)
    'A5', 'C6', 'F5', 'A5', 'G5', 'F5', 'A5', null,
    // Bar 2 (C)
    'G5', 'B5', 'C6', 'G5', 'E5', 'G5', 'C5', null,
    // Bar 3 (Dm)
    'F5', 'A5', 'D6', 'C6', 'A5', 'F5', 'D5', 'F5',
    // Bar 4 (Bb -> C)
    'Bb5', 'A5', 'G5', 'F5', 'G5', null, 'C5', 'E5',
    // Bar 5 (F)
    'F5', 'A5', 'C6', 'F6', 'E6', 'D6', 'C6', 'A5',
    // Bar 6 (C/E -> Dm)
    'G5', 'C6', 'E6', 'C6', 'D6', 'A5', 'F5', null,
    // Bar 7 (Bb -> Gm)
    'Bb5', 'D6', 'F6', 'D6', 'C6', 'Bb5', 'A5', 'G5',
    // Bar 8 (C7 -> F)
    'A5', 'G5', 'E5', 'G5', 'F5', null, 'C5', null,
  ];

  const ARP = [
    'F4', 'A4', 'C5', 'A4', 'F4', 'A4', 'C5', 'A4',
    'E4', 'G4', 'C5', 'G4', 'E4', 'G4', 'C5', 'G4',
    'F4', 'A4', 'D5', 'A4', 'F4', 'A4', 'D5', 'A4',
    'F4', 'Bb4', 'D5', 'Bb4', 'E4', 'G4', 'C5', 'G4',
    'F4', 'A4', 'C5', 'A4', 'F4', 'A4', 'C5', 'A4',
    'E4', 'G4', 'C5', 'G4', 'F4', 'A4', 'D5', 'A4',
    'F4', 'Bb4', 'D5', 'Bb4', 'G4', 'Bb4', 'D5', 'Bb4',
    'E4', 'G4', 'Bb4', 'C5', 'F4', 'A4', 'C5', null,
  ];

  const BASS = [
    'F2', 'F3', 'C3', 'F3', 'F2', 'F3', 'C3', 'A2',
    'C3', 'C4', 'G2', 'C4', 'C3', 'C4', 'G2', 'B2',
    'D3', 'D4', 'A2', 'D4', 'D3', 'D4', 'C3', 'C4',
    'Bb2', 'Bb3', 'F2', 'Bb3', 'C3', 'C4', 'G2', 'C3',
    'F2', 'F3', 'C3', 'F3', 'F2', 'F3', 'A2', 'C3',
    'E2', 'E3', 'C3', 'E3', 'D3', 'D4', 'A2', 'D3',
    'Bb2', 'Bb3', 'F2', 'Bb3', 'G2', 'G3', 'D3', 'G3',
    'C3', 'C4', 'G2', 'C3', 'F2', 'C3', 'F2', null,
  ];

  class PuyoBGM {
    constructor(getAudioCtx) {
      this.getAudioCtx = getAudioCtx;
      this.enabled = true;
      this.playing = false;
      this.step = 0;
      this.bpm = 148;
      this.timerId = null;
      this.nextNoteTime = 0;
      this.noiseBuffer = null;
    }

    setEnabled(flag) {
      this.enabled = Boolean(flag);
      if (!this.enabled) this.stop();
    }

    setUrgent(isUrgent, speedBonus = 0) {
      this.bpm = (isUrgent ? 174 : 148) + Math.min(18, speedBonus);
    }

    start() {
      if (!this.enabled || this.playing) return;
      const ac = this.getAudioCtx();
      if (!ac) return;
      this._ensureNoise(ac);
      this.playing = true;
      this.step = 0;
      this.nextNoteTime = ac.currentTime + 0.04;
      this._schedule();
      this.timerId = setInterval(() => this._schedule(), 40);
    }

    stop() {
      this.playing = false;
      if (this.timerId !== null) {
        clearInterval(this.timerId);
        this.timerId = null;
      }
    }

    _ensureNoise(ac) {
      if (this.noiseBuffer) return;
      const len = Math.floor(ac.sampleRate * 0.07);
      const buf = ac.createBuffer(1, len, ac.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this.noiseBuffer = buf;
    }

    _schedule() {
      if (!this.playing || !this.enabled) return;
      const ac = this.getAudioCtx();
      if (!ac || ac.state !== 'running') return;
      const eighth = 60 / this.bpm / 2;
      while (this.nextNoteTime < ac.currentTime + 0.14) {
        this._playStep(ac, this.step, this.nextNoteTime, eighth);
        this.nextNoteTime += eighth;
        this.step = (this.step + 1) % LEAD.length;
      }
    }

    _playStep(ac, idx, time, dur) {
      if (LEAD[idx] && NOTE_FREQ[LEAD[idx]]) {
        this._osc(ac, 'square', NOTE_FREQ[LEAD[idx]], time, dur * 0.8, 0.042);
      }
      if (ARP[idx] && NOTE_FREQ[ARP[idx]]) {
        this._osc(ac, 'square', NOTE_FREQ[ARP[idx]], time, dur * 0.45, 0.02);
      }
      if (BASS[idx] && NOTE_FREQ[BASS[idx]]) {
        this._osc(ac, 'triangle', NOTE_FREQ[BASS[idx]], time, dur * 0.78, 0.075);
      }
      const pos = idx % 8;
      if (pos === 0 || pos === 4) this._kick(ac, time);
      if (pos === 2 || pos === 6) this._snare(ac, time);
      else this._hat(ac, time);
    }

    _osc(ac, type, freq, time, dur, vol) {
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, time);
      gain.gain.setValueAtTime(0.0001, time);
      gain.gain.linearRampToValueAtTime(vol, time + 0.007);
      gain.gain.exponentialRampToValueAtTime(0.0001, time + dur);
      osc.connect(gain);
      gain.connect(ac.destination);
      osc.start(time);
      osc.stop(time + dur + 0.01);
    }

    _kick(ac, time) {
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(150, time);
      osc.frequency.exponentialRampToValueAtTime(42, time + 0.075);
      gain.gain.setValueAtTime(0.085, time);
      gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.085);
      osc.connect(gain);
      gain.connect(ac.destination);
      osc.start(time);
      osc.stop(time + 0.095);
    }

    _snare(ac, time) {
      if (!this.noiseBuffer) return;
      const src = ac.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = ac.createBiquadFilter();
      filter.type = 'highpass';
      filter.frequency.setValueAtTime(1400, time);
      const gain = ac.createGain();
      gain.gain.setValueAtTime(0.036, time);
      gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.065);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(ac.destination);
      src.start(time);
      src.stop(time + 0.07);
    }

    _hat(ac, time) {
      if (!this.noiseBuffer) return;
      const src = ac.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = ac.createBiquadFilter();
      filter.type = 'highpass';
      filter.frequency.setValueAtTime(5800, time);
      const gain = ac.createGain();
      gain.gain.setValueAtTime(0.016, time);
      gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.028);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(ac.destination);
      src.start(time);
      src.stop(time + 0.032);
    }
  }

  window.PuyoBGM = PuyoBGM;
})();
