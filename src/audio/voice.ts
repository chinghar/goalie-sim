// Teammate callouts spoken with the browser's built-in speech. No audio files; the voice depends on the computer.

/** Say a short callout. Does nothing where the browser has no speech, or at zero volume. */
export function say(text: string, volume: number): void {
  if (typeof speechSynthesis === 'undefined' || typeof SpeechSynthesisUtterance === 'undefined' || volume <= 0) return;
  speechSynthesis.cancel(); // a stale callout is worse than none
  const u = new SpeechSynthesisUtterance(text);
  u.rate = 1.3;
  u.volume = Math.min(1, volume);
  speechSynthesis.speak(u);
}
