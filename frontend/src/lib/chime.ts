let audio: AudioContext | undefined
export function chime() {
  try {
    audio ??= new AudioContext()
    const t = audio.currentTime
    ;[880, 1320].forEach((f, i) => {
      const o = audio!.createOscillator(), g = audio!.createGain()
      o.frequency.value = f
      g.gain.setValueAtTime(0.0001, t + i * 0.18)
      g.gain.exponentialRampToValueAtTime(0.3, t + i * 0.18 + 0.02)
      g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.18 + 0.35)
      o.connect(g).connect(audio!.destination)
      o.start(t + i * 0.18)
      o.stop(t + i * 0.18 + 0.4)
    })
  } catch { /* audio blocked until first tap */ }
}
