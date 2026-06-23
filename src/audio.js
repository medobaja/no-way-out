// audio.js — all game sound, synthesized live with the Web Audio API. No files
// to download: each sound is built from oscillators + filtered noise, so it's
// tiny and works offline. Browsers block audio until a user gesture, so call
// init() from a click (we do it when the game starts).
export class Audio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this._noiseBuffer = null;
    this._amb = null;        // running ambience nodes (null when stopped)
    this._ambTimer = null;   // timer for the next random one-shot
    this._lastSting = 0;     // rate-limit the monster sting
    this.clips = {};         // name -> decoded AudioBuffer (downloaded mp3s)
    this.loops = {};         // name -> active looping source node
    this._voices = {};       // name -> [active sources] (for capping overlap)
  }

  // ===== Downloaded audio clips (mp3), routed through the master gain so they
  //       balance with the synthesized SFX. Each play()/event no-ops silently if
  //       the clip failed to load (so a missing file never breaks the game). =====
  async loadClips(map) {
    if (!this.ctx) return;
    await Promise.all(Object.entries(map).map(async ([name, url]) => {
      try {
        const data = await (await fetch(url)).arrayBuffer();
        this.clips[name] = await this.ctx.decodeAudioData(data);
      } catch (e) { /* missing/undecodable — skip */ }
    }));
  }

  play(name, { gain = 1, loop = false, rate = 1, cap = 0 } = {}) {
    if (!this.ctx || !this.clips[name]) return null;
    // Cap concurrent instances (stop the oldest) so rapid fire stays crisp
    // instead of piling overlapping tails into a wall of noise.
    if (cap > 0) {
      const v = this._voices[name] || (this._voices[name] = []);
      while (v.length >= cap) { const old = v.shift(); try { old.stop(); } catch (e) { /* done */ } }
    }
    const src = this.ctx.createBufferSource();
    src.buffer = this.clips[name]; src.loop = loop; src.playbackRate.value = rate;
    const g = this.ctx.createGain(); g.gain.value = gain;
    src.connect(g); g.connect(this.master);
    src.start();
    if (cap > 0) {
      const v = this._voices[name];
      v.push(src);
      src.onended = () => { const i = v.indexOf(src); if (i >= 0) v.splice(i, 1); };
    }
    return { src, g };
  }
  // Loop a clip SEAMLESSLY: meme mp3s usually carry leading/trailing silence, so
  // we loop only the non-silent content region — no gap/pause between repeats.
  startLoop(name, gain = 0.4) {
    if (this.loops[name] || !this.ctx || !this.clips[name]) return;
    const buffer = this.clips[name];
    const { start, end } = this._contentBounds(buffer);
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true; src.loopStart = start; src.loopEnd = end;
    const g = this.ctx.createGain(); g.gain.value = gain;
    src.connect(g); g.connect(this.master);
    src.start(0, start); // begin at the content start (skip leading silence)
    this.loops[name] = { src, g };
  }

  // First/last non-silent sample (seconds) → the loop region, padded a touch.
  _contentBounds(buffer) {
    const data = buffer.getChannelData(0), n = data.length, thresh = 0.004, sr = buffer.sampleRate;
    let a = 0, b = n - 1;
    while (a < n && Math.abs(data[a]) < thresh) a++;
    while (b > a && Math.abs(data[b]) < thresh) b--;
    if (a >= b) return { start: 0, end: buffer.duration }; // all quiet → loop the whole thing
    return { start: Math.max(0, a / sr - 0.005), end: Math.min(buffer.duration, (b + 1) / sr + 0.005) };
  }
  stopLoop(name) {
    const node = this.loops[name];
    if (node) { try { node.src.stop(); } catch (e) { /* already stopped */ } this.loops[name] = null; }
  }

  // Event sounds (clip-backed; balanced against the synth bed).
  menuMusic()      { this.startLoop('menu_music', 0.22); }
  stopMenuMusic()  { this.stopLoop('menu_music'); }
  bossIntro()      { this.play('boss_intro', { gain: 0.7 }); } // the "tung tung" reveal
  bossMusic()      { this.startLoop('boss_music', 0.34); }     // epic loop during the fight
  stopBossMusic()  { this.stopLoop('boss_music'); }
  // The boss "speaks" his line — a deep, ominous rumble under the on-screen text.
  bossSpeak() {
    this._tone({ freq: 92, slideTo: 58, dur: 0.85, type: 'sawtooth', gain: 0.32 });
    this._tone({ freq: 138, slideTo: 104, dur: 0.7, type: 'square', gain: 0.12 });
    this._noiseBurst({ dur: 0.6, type: 'lowpass', freq: 280, gain: 0.2 });
    this.growl();
  }
  // A rising whine that "charges up" right before the boss bursts apart.
  bossCharge() {
    this._tone({ freq: 60, slideTo: 520, dur: 0.5, type: 'sawtooth', gain: 0.16 });
    this._noiseBurst({ dur: 0.5, type: 'bandpass', freq: 900, q: 0.8, gain: 0.12 });
  }
  // A deep explosive BOOM for the boss's death — low body + a sharp crack on top.
  bossBoom() {
    this._tone({ freq: 120, slideTo: 30, dur: 1.2, type: 'sine', gain: 0.5 });
    this._tone({ freq: 76, slideTo: 26, dur: 1.4, type: 'sawtooth', gain: 0.26 });
    this._noiseBurst({ dur: 1.0, type: 'lowpass', freq: 260, q: 0.7, gain: 0.55 });
    this._noiseBurst({ dur: 0.2, type: 'highpass', freq: 1800, gain: 0.16 });
  }
  gameStart()      { this.play('game_start', { gain: 0.55 }); }
  killSmall()      { this.play('kill_small', { gain: 0.5 }); }
  playerDeath()    { this.play('death', { gain: 0.6 }); }
  puzzleSolved()   { this.play('puzzle_solved', { gain: 0.55 }); }
  button1()        { this.play('button1', { gain: 0.5 }); }
  button2()        { this.play('button2', { gain: 0.5 }); }
  radio()          { this.play('creepy' + (1 + Math.floor(Math.random() * 10)), { gain: 0.5, cap: 2 }); } // a "station" tunes in
  levelComplete(n) { this.play('level' + n, { gain: 0.5 }); } // one clip per level (n = 1..4)
  heal()           { this.play('heal', { gain: 0.5 }); }              // picked up health
  kill()           { this.play('kill', { gain: 0.5, cap: 3 }); }      // killed a monster
  // Play the win-ending song (tracked so it can be stopped). onEnded (optional) fires
  // when the song FINISHES playing naturally — NOT when it's stopped early, because
  // stopEnding() clears the handler before stopping, so a skip can't double-trigger it.
  gameFinish(onEnded) {
    this.stopEnding();
    this._ending = this.play('game_finish', { gain: 0.6 });
    if (this._ending && onEnded) this._ending.src.onended = () => onEnded();
  }
  stopEnding() {
    if (this._ending) {
      try { this._ending.src.onended = null; } catch (e) { /* ignore */ } // a manual stop must NOT fire the natural-end callback
      try { this._ending.src.stop(); } catch (e) { /* already done */ }
      this._ending = null;
    }
  }
  // Length of the win-ending song in seconds (0 if the clip didn't load).
  endingDuration() { return this.clips['game_finish'] ? this.clips['game_finish'].duration : 0; }
  hurt()           { this.play('hurt', { gain: 0.5, cap: 2 }); }      // player takes damage
  flashlightClick() { this.play('flashlight', { gain: 0.55 }); }      // toggle the flashlight
  funny()          { this.play('funny' + (Math.random() < 0.5 ? 1 : 2), { gain: 0.55, cap: 1 }); }

  // Create (or resume) the audio engine. Safe to call repeatedly.
  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.45;
    this.master.connect(this.ctx.destination);
    this._noiseBuffer = this._makeNoise(1.0);
  }

  _makeNoise(seconds) {
    const len = Math.floor(this.ctx.sampleRate * seconds);
    const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return buffer;
  }

  // A short burst of filtered noise (thuds, footsteps, gun "crack").
  _noiseBurst({ dur = 0.1, type = 'lowpass', freq = 1000, q = 1, gain = 0.5, delay = 0 } = {}) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this._noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type; filter.frequency.value = freq; filter.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    src.connect(filter); filter.connect(g); g.connect(this.master);
    src.start(t); src.stop(t + dur);
  }

  // A short tone, optionally sliding in pitch (blips, swap clicks).
  _tone({ freq = 440, dur = 0.1, type = 'square', gain = 0.3, slideTo = null, delay = 0 } = {}) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    osc.connect(g); g.connect(this.master);
    osc.start(t); osc.stop(t + dur);
  }

  footstep(running) {
    this._noiseBurst({
      dur: running ? 0.07 : 0.09,
      type: 'lowpass',
      freq: running ? 520 : 360,
      gain: running ? 0.22 : 0.16,
    });
  }

  // Soft wet splash for moving through the ankle-deep pool water (Level 2). Quiet,
  // a touch brighter than the dry footstep, with a little splashy tail.
  waterStep() {
    this._noiseBurst({ dur: 0.12, type: 'bandpass', freq: 900, q: 0.8, gain: 0.10 });
    this._noiseBurst({ dur: 0.18, type: 'highpass', freq: 1700, gain: 0.045, delay: 0.02 });
  }

  // The boxes challenge (Level 2) — one clip per box, in sequence (box1/box2/box3).
  box(n) { this.play('box' + n, { gain: 0.55 }); }

  jump() { this._tone({ freq: 300, slideTo: 540, dur: 0.15, type: 'sine', gain: 0.22 }); }

  land() {
    this._noiseBurst({ dur: 0.12, type: 'lowpass', freq: 200, gain: 0.3 });
    this._tone({ freq: 150, slideTo: 80, dur: 0.12, type: 'sine', gain: 0.18 });
  }

  shoot(weaponKey) {
    // Real gun-shot clip per weapon; fall back to synth if it didn't load.
    if (this.clips['shoot_' + weaponKey]) { this.play('shoot_' + weaponKey, { gain: weaponKey === 'rifle' ? 0.38 : 0.5, cap: 3 }); return; }
    if (weaponKey === 'rifle') {
      this._noiseBurst({ dur: 0.07, type: 'highpass', freq: 1700, q: 0.7, gain: 0.30 });
      this._tone({ freq: 210, slideTo: 90, dur: 0.06, type: 'square', gain: 0.16 });
    } else { // pistol (default)
      this._noiseBurst({ dur: 0.10, type: 'bandpass', freq: 1100, q: 0.8, gain: 0.38 });
      this._tone({ freq: 170, slideTo: 70, dur: 0.09, type: 'square', gain: 0.20 });
    }
  }

  // Weapon swap = rack/reload the new gun: the reload clip, else a synth click.
  swap() {
    if (this.clips.reload) { this.play('reload', { gain: 0.5 }); return; }
    this._tone({ freq: 620, dur: 0.05, type: 'square', gain: 0.14 });
    this._tone({ freq: 920, dur: 0.05, type: 'square', gain: 0.11, delay: 0.06 });
  }

  // Reloading the mag: the reload clip (cap 2 so rapid reloads across players
  // don't stack), with a synth mag-click fallback.
  reload() {
    if (this.clips.reload) { this.play('reload', { gain: 0.5, cap: 2 }); return; }
    this._noiseBurst({ dur: 0.06, type: 'bandpass', freq: 900, q: 1.2, gain: 0.16 });
    this._tone({ freq: 520, dur: 0.05, type: 'square', gain: 0.12, delay: 0.18 });
    this._tone({ freq: 760, dur: 0.05, type: 'square', gain: 0.12, delay: 0.30 });
  }

  // Picked up ammo — a brighter metallic two-tone, distinct from the heal blip.
  ammo() {
    this._tone({ freq: 760, slideTo: 1040, dur: 0.10, type: 'square', gain: 0.18 });
    this._noiseBurst({ dur: 0.05, type: 'bandpass', freq: 1300, q: 1.5, gain: 0.12, delay: 0.05 });
  }

  // Out of ammo — a hollow dry-fire click (no gunshot).
  dryFire() {
    this._noiseBurst({ dur: 0.035, type: 'highpass', freq: 2600, gain: 0.10 });
    this._tone({ freq: 240, slideTo: 150, dur: 0.04, type: 'square', gain: 0.07 });
  }

  growl() {
    // Audible on laptop/TV speakers: a rasp around 320 Hz plus a sawtooth body
    // ~130 Hz and a square overtone — menacing but actually hearable.
    this._noiseBurst({ dur: 0.5, type: 'bandpass', freq: 320, q: 1.0, gain: 0.45 });
    this._tone({ freq: 130, slideTo: 85, dur: 0.5, type: 'sawtooth', gain: 0.25 });
    this._tone({ freq: 260, slideTo: 170, dur: 0.45, type: 'square', gain: 0.14 });
  }

  monsterHit() {
    this._noiseBurst({ dur: 0.12, type: 'bandpass', freq: 480, q: 1, gain: 0.30 });
    this._tone({ freq: 120, slideTo: 55, dur: 0.12, type: 'square', gain: 0.18 });
  }

  monsterDie() {
    this._noiseBurst({ dur: 0.5, type: 'lowpass', freq: 420, q: 1, gain: 0.28 });
    this._tone({ freq: 220, slideTo: 40, dur: 0.5, type: 'sawtooth', gain: 0.14 });
  }

  // Crisp "kill confirm" ding when you down a monster.
  killConfirm() {
    this._tone({ freq: 880, dur: 0.07, type: 'square', gain: 0.20 });
    this._tone({ freq: 1320, dur: 0.10, type: 'square', gain: 0.18, delay: 0.06 });
  }

  // A player goes down — the "oof" clip over a light synth thud.
  downed() {
    this.play('teammate_down', { gain: 0.55 });
    this._tone({ freq: 300, slideTo: 90, dur: 0.45, type: 'sawtooth', gain: 0.14 });
    this._noiseBurst({ dur: 0.3, type: 'lowpass', freq: 320, gain: 0.12 });
  }

  revive() {
    this._tone({ freq: 330, slideTo: 660, dur: 0.5, type: 'sine', gain: 0.22 });
    this._tone({ freq: 500, slideTo: 880, dur: 0.45, type: 'sine', gain: 0.12, delay: 0.05 });
  }

  pickup() {
    this._tone({ freq: 700, slideTo: 1100, dur: 0.12, type: 'square', gain: 0.20 });
    this._tone({ freq: 1000, slideTo: 1400, dur: 0.10, type: 'square', gain: 0.12, delay: 0.08 });
  }

  // Triumphant C–E–G chime when the objective is solved and the exit unlocks
  // (distinct from the quick pickup blip so the final item doesn't double up).
  unlock() {
    this._tone({ freq: 523, dur: 0.18, type: 'triangle', gain: 0.22 });               // C5
    this._tone({ freq: 659, dur: 0.18, type: 'triangle', gain: 0.20, delay: 0.10 });  // E5
    this._tone({ freq: 784, dur: 0.34, type: 'triangle', gain: 0.20, delay: 0.20 });  // G5
  }

  // ===== Ambient bed: a constant low drone + fluorescent buzz + room tone, with
  //       occasional distant one-shots layered on top. Start on game start, stop
  //       on returning to the menu. =====
  startAmbience() {
    if (!this.ctx || this._amb) return;
    const t = this.ctx.currentTime;
    const bus = this.ctx.createGain();
    bus.gain.setValueAtTime(0.0001, t);
    bus.gain.exponentialRampToValueAtTime(1, t + 1.5); // fade in
    bus.connect(this.master);

    // Deep drone — two detuned low oscillators through a lowpass (kept subtle).
    const droneGain = this.ctx.createGain(); droneGain.gain.value = 0.09; droneGain.connect(bus);
    const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 200; lp.connect(droneGain);
    const o1 = this.ctx.createOscillator(); o1.type = 'sawtooth'; o1.frequency.value = 42; o1.connect(lp);
    const o2 = this.ctx.createOscillator(); o2.type = 'sine'; o2.frequency.value = 55; o2.connect(lp);

    // Fluorescent mains buzz — a FAINT 120 Hz hum with a gentle flicker (was a heavy
    // 0.7 Hz throb that read as a weird pulsing noise; now a subtle background hum).
    const buzzGain = this.ctx.createGain(); buzzGain.gain.value = 0.022; buzzGain.connect(bus);
    const buzz = this.ctx.createOscillator(); buzz.type = 'square'; buzz.frequency.value = 120;
    const buzzBp = this.ctx.createBiquadFilter(); buzzBp.type = 'bandpass'; buzzBp.frequency.value = 120; buzzBp.Q.value = 8;
    buzz.connect(buzzBp); buzzBp.connect(buzzGain);
    const lfo = this.ctx.createOscillator(); lfo.type = 'sine'; lfo.frequency.value = 0.5;
    const lfoGain = this.ctx.createGain(); lfoGain.gain.value = 0.006; // shallow flicker, not a pulse
    lfo.connect(lfoGain); lfoGain.connect(buzzGain.gain); // tremolo on the buzz

    // Air / room tone — very quiet looping filtered noise.
    const noiseGain = this.ctx.createGain(); noiseGain.gain.value = 0.014; noiseGain.connect(bus);
    const noiseLp = this.ctx.createBiquadFilter(); noiseLp.type = 'lowpass'; noiseLp.frequency.value = 600; noiseLp.connect(noiseGain);
    const noise = this.ctx.createBufferSource(); noise.buffer = this._makeNoise(2); noise.loop = true; noise.connect(noiseLp);

    for (const n of [o1, o2, buzz, lfo, noise]) n.start(t);
    this._amb = { bus, nodes: [o1, o2, buzz, lfo, noise] };
    this._scheduleAmbientOneShot();
  }

  stopAmbience() {
    if (!this._amb) return;
    const t = this.ctx.currentTime;
    const { bus, nodes } = this._amb;
    bus.gain.cancelScheduledValues(t);
    bus.gain.setValueAtTime(Math.max(0.0001, bus.gain.value), t);
    bus.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
    for (const n of nodes) { try { n.stop(t + 0.5); } catch (e) { /* already stopped */ } }
    clearTimeout(this._ambTimer);
    this._amb = null;
  }

  _scheduleAmbientOneShot() {
    if (!this._amb) return;
    const delay = 3500 + Math.random() * 9000; // every 3.5–12.5s
    this._ambTimer = setTimeout(() => {
      if (!this._amb) return;
      this._randomAmbientSound();
      this._scheduleAmbientOneShot();
    }, delay);
  }

  _randomAmbientSound() {
    // ~40% of the time, a downloaded creepy clip (quiet); otherwise a synth one-shot.
    if (Math.random() < 0.4) {
      const n = 1 + Math.floor(Math.random() * 10); // creepy1..creepy10
      if (this.clips['creepy' + n]) { this.play('creepy' + n, { gain: 0.3 }); return; }
    }
    // NOTE: the synthesized "_distantFootsteps" one-shot was removed — disembodied
    // footsteps with no on-screen source read as a weird, unplaceable noise (easily
    // mistaken for monster footsteps), not atmosphere.
    const pick = Math.floor(Math.random() * 4);
    if (pick === 0) this._distantThud();
    else if (pick === 1) this._creak();
    else if (pick === 2) this._whisper();
    else this._distantBang();
  }

  // --- Distant, quiet one-shots (dread, not jump-scares) ---
  _distantThud() {
    this._noiseBurst({ dur: 0.35, type: 'lowpass', freq: 90, q: 1, gain: 0.18 });
    this._tone({ freq: 70, slideTo: 45, dur: 0.3, type: 'sine', gain: 0.12 });
  }
  _creak() {
    this._tone({ freq: 220, slideTo: 178, dur: 0.6, type: 'sawtooth', gain: 0.05 });
    this._noiseBurst({ dur: 0.5, type: 'bandpass', freq: 820, q: 6, gain: 0.05 });
  }
  _whisper() {
    this._noiseBurst({ dur: 0.7, type: 'bandpass', freq: 1800, q: 3, gain: 0.05 });
    this._noiseBurst({ dur: 0.5, type: 'bandpass', freq: 2600, q: 4, gain: 0.03, delay: 0.22 });
  }
  _distantBang() {
    this._noiseBurst({ dur: 0.5, type: 'bandpass', freq: 420, q: 2, gain: 0.14 });
    this._tone({ freq: 180, slideTo: 60, dur: 0.4, type: 'square', gain: 0.08 });
  }

  // Sharp dissonant sting when a monster appears (rate-limited so it can't spam).
  sting() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    if (t - this._lastSting < 0.8) return;
    this._lastSting = t;
    this._tone({ freq: 1400, slideTo: 600, dur: 0.5, type: 'sawtooth', gain: 0.15 });
    this._tone({ freq: 1480, dur: 0.45, type: 'square', gain: 0.05 }); // dissonant beat against the sweep
    this._noiseBurst({ dur: 0.4, type: 'highpass', freq: 2000, gain: 0.16 });
    this._tone({ freq: 110, slideTo: 48, dur: 0.6, type: 'sine', gain: 0.17 }); // low body
  }
}
