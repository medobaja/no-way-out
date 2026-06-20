// demo.js — a tiny scripted "bot" that produces the SAME input shape a real
// player/controller would. It's used to drive player slots that have no
// controller, so a solo developer can SEE teammates walk, swap, and shoot.
// Toggle with the M key (game.demoEnabled). Also a first step toward the
// optional AI-bot teammates in the spec.
export class DemoController {
  constructor(seed = 0) {
    this.t = seed * 1.7;   // phase offset so multiple bots aren't in sync
    this.seed = seed;
  }

  getInput(dt, ctx) {
    const prev = this.t;
    this.t += dt;
    const t = this.t;

    // If a teammate is downed nearby, go revive them (hold interact when close).
    if (ctx && ctx.self && !ctx.self.downed) {
      const self = ctx.self;
      let target = null, nd = Infinity;
      for (const p of ctx.players) {
        if (p !== self && p.downed) {
          const d = Math.hypot(p.body.position.x - self.body.position.x, p.body.position.z - self.body.position.z);
          if (d < nd) { nd = d; target = p; }
        }
      }
      if (target && nd < 18) {
        const dx = target.body.position.x - self.body.position.x;
        const dz = target.body.position.z - self.body.position.z;
        let dy = Math.atan2(-dx, -dz) - self.yaw;       // turn to face the downed teammate
        while (dy > Math.PI) dy -= 2 * Math.PI;
        while (dy < -Math.PI) dy += 2 * Math.PI;
        const lookX = -Math.max(-0.08, Math.min(0.08, dy));
        const close = nd < 2.2;
        return {
          move: { x: 0, y: close ? 0 : 1 }, look: { x: lookX, y: 0 },
          sprint: false, jump: false, shoot: false, swap: false, interact: close, medkit: false,
        };
      }
    }

    const moveY = Math.sin(t * 0.6);            // pace forward/back
    const sprint = moveY > 0.55;                // run on the forward stride
    const lookX = Math.cos(t * 0.4 + this.seed) * 0.4 * dt; // gentle turning (stays facing forward-ish)
    const swap = Math.floor(t / 4) !== Math.floor(prev / 4); // swap weapon every ~4s (1-frame pulse)
    const jump = Math.floor(t / 6) !== Math.floor(prev / 6);  // hop every ~6s (1-frame pulse)
    const shoot = (t % 5) < 0.5;                // short burst every ~5s

    return {
      move: { x: 0, y: moveY },
      look: { x: lookX, y: 0 },
      sprint, jump, shoot, swap,
      interact: false, medkit: false,
    };
  }
}
