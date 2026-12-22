/**
 * Lättviktig Web Audio-synthesizer för ljudeffekter på storskärmen (/live/<code>/screen).
 * Kräver inga externa ljudfiler.
 */

export interface LiveAudioController {
  isMuted: () => boolean;
  setMuted: (muted: boolean) => void;
  isBlocked: () => boolean;
  unlock: () => Promise<boolean>;
  playTeamJoin: () => void;
  playTeamSolved: () => void;
  playRoundStart: () => void;
  playCountdownTick: (secondsLeft: number) => void;
  playRoundEnd: () => void;
  playLeaderboardReveal: () => void;
  playPodiumFanfare: () => void;
}

const MUTE_KEY = 'livslinjen_live_muted_v1';

export function createLiveAudio(): LiveAudioController {
  let muted = false;
  try {
    muted = typeof localStorage !== 'undefined' && localStorage.getItem(MUTE_KEY) === '1';
  } catch {}

  let ctx: AudioContext | null = null;
  let blocked = false;

  const getCtx = (): AudioContext | null => {
    if (typeof window === 'undefined') return null;
    if (ctx) return ctx;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    try {
      ctx = new AudioCtx();
      blocked = ctx.state === 'suspended';
      return ctx;
    } catch {
      return null;
    }
  };

  const playTone = (
    freq: number,
    durationSec: number,
    type: OscillatorType = 'sine',
    gainVal = 0.08,
    delaySec = 0
  ): void => {
    if (muted) return;
    const audio = getCtx();
    if (!audio) return;
    if (audio.state === 'suspended') {
      blocked = true;
      audio.resume().then(() => {
        blocked = audio.state === 'suspended';
      }).catch(() => {});
      return;
    }
    blocked = false;

    try {
      const start = audio.currentTime + delaySec;
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(gainVal, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + durationSec);
      osc.connect(gain);
      gain.connect(audio.destination);
      osc.start(start);
      osc.stop(start + durationSec + 0.02);
    } catch {
      // Ignorera ljudfel
    }
  };

  return {
    isMuted: () => muted,
    setMuted: (next: boolean) => {
      muted = next;
      try {
        localStorage.setItem(MUTE_KEY, next ? '1' : '0');
      } catch {}
    },
    isBlocked: () => blocked,
    unlock: async () => {
      const audio = getCtx();
      if (!audio) return false;
      try {
        await audio.resume();
        blocked = audio.state === 'suspended';
        return !blocked;
      } catch {
        return false;
      }
    },
    playTeamJoin: () => {
      playTone(523.25, 0.09, 'sine', 0.07, 0);
      playTone(659.25, 0.12, 'sine', 0.07, 0.07);
    },
    playTeamSolved: () => {
      playTone(587.33, 0.1, 'triangle', 0.08, 0);
      playTone(880, 0.18, 'triangle', 0.09, 0.08);
    },
    playRoundStart: () => {
      playTone(523.25, 0.08, 'triangle', 0.07, 0);
      playTone(783.99, 0.18, 'triangle', 0.09, 0.07);
    },
    playCountdownTick: (secondsLeft: number) => {
      const freq = secondsLeft <= 3 ? 880 : 660;
      playTone(freq, 0.07, 'sine', secondsLeft <= 3 ? 0.08 : 0.045, 0);
    },
    playRoundEnd: () => {
      playTone(523.25, 0.12, 'triangle', 0.08, 0);
      playTone(659.25, 0.12, 'triangle', 0.08, 0.1);
      playTone(783.99, 0.25, 'triangle', 0.09, 0.2);
    },
    playLeaderboardReveal: () => {
      playTone(440, 0.1, 'sine', 0.07, 0);
      playTone(554.37, 0.1, 'sine', 0.07, 0.09);
      playTone(659.25, 0.22, 'sine', 0.08, 0.18);
    },
    playPodiumFanfare: () => {
      playTone(523.25, 0.14, 'triangle', 0.09, 0);
      playTone(659.25, 0.14, 'triangle', 0.09, 0.12);
      playTone(783.99, 0.14, 'triangle', 0.09, 0.24);
      playTone(1046.5, 0.42, 'triangle', 0.11, 0.36);
    },
  };
}
