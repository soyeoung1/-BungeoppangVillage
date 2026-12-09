// 효과음/배경음: 파일 없이 WebAudio로 직접 합성 (용량 0, 저작권 걱정 없음)
let ctx = null, master = null, sizzleGain = null, muted = false;

function ensure() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return true; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return false;
  ctx = new AC();
  master = ctx.createGain(); master.gain.value = 0.7; master.connect(ctx.destination);
  // 지글지글 소리: 노이즈를 계속 돌리고 볼륨만 조절
  const len = ctx.sampleRate * 2, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (Math.random() < 0.15 ? 1 : 0.25);
  const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
  const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 2500;
  sizzleGain = ctx.createGain(); sizzleGain.gain.value = 0;
  src.connect(hp); hp.connect(sizzleGain); sizzleGain.connect(master); src.start();
  startMusic();
  return true;
}

function tone(freq, dur, type = 'sine', vol = 0.2, delay = 0, slideTo = null) {
  if (!ensure() || muted) return;
  const t = ctx.currentTime + delay, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.05);
}
function noiseBurst(dur, vol, hpf = 800) {
  if (!ensure() || muted) return;
  const n = Math.floor(ctx.sampleRate * dur), buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
  const s = ctx.createBufferSource(); s.buffer = buf;
  const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = hpf;
  const g = ctx.createGain(); g.gain.value = vol;
  s.connect(f); f.connect(g); g.connect(master); s.start();
}

// 피아노 크리스마스 캐롤 배경음 (저작권 만료 곡만: Jingle Bells, We Wish You a Merry Christmas, Silent Night, Deck the Halls)
const NOTE = { C4: 262, D4: 294, E4: 330, F4: 349, G4: 392, A4: 440, B4: 494, C5: 523, D5: 587, E5: 659, F5: 698, Fs5: 740, G5: 784, A5: 880, B5: 988, C6: 1047 };
const ROOT = { C: 131, D: 147, F: 175, G: 196 };
const SONGS = [
  { beat: 0.33, bpb: 4, pickup: 0, bass: 'C C C F F G G C C C C F F G G G C C C C F C D G C C C C F C G C',
    mel: 'G4:1 E5:1 D5:1 C5:1 G4:3 G4:.5 G4:.5 G4:1 E5:1 D5:1 C5:1 A4:4 A4:1 F5:1 E5:1 D5:1 B4:4 G5:1 G5:1 F5:1 D5:1 E5:4 ' +
         'G4:1 E5:1 D5:1 C5:1 G4:4 G4:1 E5:1 D5:1 C5:1 A4:3 A4:1 A4:1 F5:1 E5:1 D5:1 G5:1 G5:1 G5:1 G5:1 A5:1 G5:1 F5:1 D5:1 C5:2 G5:2 ' +
         'E5:1 E5:1 E5:2 E5:1 E5:1 E5:2 E5:1 G5:1 C5:1.5 D5:.5 E5:4 F5:1 F5:1 F5:1.5 F5:.5 F5:1 E5:1 E5:1 E5:.5 E5:.5 E5:1 D5:1 D5:1 E5:1 D5:2 G5:2 ' +
         'E5:1 E5:1 E5:2 E5:1 E5:1 E5:2 E5:1 G5:1 C5:1.5 D5:.5 E5:4 F5:1 F5:1 F5:1.5 F5:.5 F5:1 E5:1 E5:1 E5:.5 E5:.5 G5:1 G5:1 F5:1 D5:1 C5:4' },
  { beat: 0.36, bpb: 3, pickup: 1, bass: 'C F D G C F G C',
    mel: 'G4:1 C5:1 C5:.5 D5:.5 C5:.5 B4:.5 A4:1 A4:1 A4:1 D5:1 D5:.5 E5:.5 D5:.5 C5:.5 B4:1 G4:1 G4:1 ' +
         'E5:1 E5:.5 F5:.5 E5:.5 D5:.5 C5:1 A4:1 G4:.5 G4:.5 A4:1 D5:1 B4:1 C5:3' },
  { beat: 0.24, bpb: 6, pickup: 0, bass: 'C C G C F C F C G C C C',
    mel: 'G4:1.5 A4:.5 G4:1 E4:3 G4:1.5 A4:.5 G4:1 E4:3 D5:2 D5:1 B4:3 C5:2 C5:1 G4:3 ' +
         'A4:2 A4:1 C5:1.5 B4:.5 A4:1 G4:1.5 A4:.5 G4:1 E4:3 A4:2 A4:1 C5:1.5 B4:.5 A4:1 G4:1.5 A4:.5 G4:1 E4:3 ' +
         'D5:2 D5:1 F5:1.5 D5:.5 B4:1 C5:3 E5:3 C5:1.5 G4:.5 E4:1 G4:1.5 F4:.5 D4:1 C4:6' },
  { beat: 0.3, bpb: 4, pickup: 0, bass: 'C C G C C C G C G C G G C C G C',
    mel: 'G5:1.5 F5:.5 E5:1 D5:1 C5:1 D5:1 E5:1 C5:1 D5:.5 E5:.5 F5:.5 D5:.5 E5:1.5 D5:.5 C5:1 B4:1 C5:2 ' +
         'G5:1.5 F5:.5 E5:1 D5:1 C5:1 D5:1 E5:1 C5:1 D5:.5 E5:.5 F5:.5 D5:.5 E5:1.5 D5:.5 C5:1 B4:1 C5:2 ' +
         'D5:1.5 E5:.5 F5:1 D5:1 E5:1.5 F5:.5 G5:1 D5:1 E5:.5 Fs5:.5 G5:1 A5:.5 B5:.5 C6:1 B5:1 A5:1 G5:2 ' +
         'G5:1.5 F5:.5 E5:1 D5:1 C5:1 D5:1 E5:1 C5:1 A5:.5 A5:.5 A5:.5 A5:.5 G5:1.5 F5:.5 E5:1 D5:1 C5:2' },
];
{ const w = SONGS[1]; w.mel = w.mel.replace(/C5:3$/, 'C5:2 ') + w.mel; w.bass += ' ' + w.bass; } // 짧은 곡은 두 번
// 피아노 느낌: 삼각파 + 한 옥타브 위 사인파, 빠르게 울리고 천천히 사라짐
const piano = (f, dur, vol, delay) => { tone(f, dur, 'triangle', vol, delay); tone(f * 2, dur * 0.6, 'sine', vol * 0.35, delay); };
let musicOn = false;
function startMusic() {
  if (musicOn) return; musicOn = true;
  let si = 0, next = ctx.currentTime + 0.5;
  const play = () => {
    const s = SONGS[si++ % SONGS.length], t0 = next;
    let t = t0;
    for (const n of s.mel.split(' ')) { const [k, b] = n.split(':'); if (!muted) piano(NOTE[k], Math.max(0.6, b * s.beat * 1.8), 0.05, t - ctx.currentTime); t += b * s.beat; }
    s.bass.split(' ').forEach((r, i) => { if (!muted) piano(ROOT[r] * 2, s.bpb * s.beat * 1.2, 0.04, t0 + (s.pickup + i * s.bpb) * s.beat - ctx.currentTime); });
    next = t + s.beat * 4;
    setTimeout(play, (next - ctx.currentTime - 1) * 1000);
  };
  play();
}

export const sfx = {
  init: ensure,
  click: () => tone(660, 0.08, 'triangle', 0.12),
  pour: () => { noiseBurst(0.35, 0.12, 500); tone(300, 0.3, 'sine', 0.06, 0, 200); },
  bean: () => { tone(500, 0.07, 'triangle', 0.14); tone(380, 0.09, 'triangle', 0.1, 0.05); },
  start: () => { noiseBurst(0.5, 0.25, 2000); },
  flip: () => { tone(300, 0.18, 'square', 0.07, 0, 700); noiseBurst(0.1, 0.1, 3000); },
  take: () => { tone(880, 0.12, 'triangle', 0.15); tone(1175, 0.2, 'triangle', 0.12, 0.08); },
  burnt: () => { tone(160, 0.35, 'sawtooth', 0.1, 0, 90); },
  coin: () => { tone(988, 0.1, 'square', 0.1); tone(1319, 0.3, 'square', 0.1, 0.09); },
  quest: () => { [523, 659, 784].forEach((f, i) => tone(f, 0.22, 'triangle', 0.14, i * 0.1)); },
  done: () => { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.3, 'triangle', 0.16, i * 0.11)); },
  buy: () => { tone(784, 0.1, 'square', 0.09); tone(1047, 0.12, 'square', 0.09, 0.08); tone(1568, 0.3, 'square', 0.09, 0.16); },
  no: () => tone(200, 0.2, 'square', 0.1, 0, 140),
  talk: () => tone(500 + Math.random() * 200, 0.05, 'triangle', 0.08),
  // 굽는 동안 지글지글 (0~1)
  sizzle: v => { if (sizzleGain) sizzleGain.gain.setTargetAtTime(muted ? 0 : v * 0.09, ctx.currentTime, 0.15); },
  toggleMute: () => { muted = !muted; if (muted && sizzleGain) sizzleGain.gain.value = 0; return muted; },
};
