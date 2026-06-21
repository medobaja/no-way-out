// splitscreen.js — draws the ONE shared scene once per player, each into its
// own rectangle of the screen, using the renderer's scissor + viewport.
//
// The game is SOLO (1) or DUO (2). Layouts (by player count):
//   1 -> full screen
//   2 -> left half | right half
//
// Note: setViewport/setScissor use a BOTTOM-LEFT origin (y grows upward).

export class SplitScreen {
  constructor(renderer, gutter = 3) {
    this.renderer = renderer;
    this.gutter = gutter; // black gap between views (pixels)
  }

  // Work out each region in pixels. Returns { views: [...] } (1 = full, 2 = split).
  layout(count, W, H) {
    const g = count <= 1 ? 0 : this.gutter;
    const cell = (x, y, w, h) => ({ x: x + g, y: y + g, w: w - 2 * g, h: h - 2 * g });

    if (count <= 1) return { views: [cell(0, 0, W, H)] };
    // 2 players — left half | right half
    return { views: [cell(0, 0, W / 2, H), cell(W / 2, 0, W / 2, H)] };
  }

  render(scene, players, showViewModels = false) {
    const r = this.renderer;
    const W = window.innerWidth, H = window.innerHeight;
    const { views } = this.layout(players.length, W, H);

    // Clear the whole canvas to black first so the gaps between views are clean.
    r.setScissorTest(false);
    r.setClearColor(0x000000, 1);
    r.clear(true, true);

    // Now draw each player's view, limited to its rectangle.
    r.setScissorTest(true);
    for (let i = 0; i < players.length; i++) {
      const v = views[i];
      const p = players[i];

      p.camera.aspect = v.w / v.h;
      p.camera.updateProjectionMatrix();

      r.setViewport(v.x, v.y, v.w, v.h);
      r.setScissor(v.x, v.y, v.w, v.h);

      // For the player whose view this is: hide their third-person body and show
      // their first-person gun. Everyone else: body shown, their gun hidden.
      for (const q of players) {
        q.setBodyVisible(q !== p);
        q.setViewModelVisible(showViewModels && q === p && !q.downed);
      }
      r.render(scene, p.camera);
    }
    // Restore defaults (bodies visible, view-models hidden) for the next frame.
    for (const q of players) {
      q.setBodyVisible(true);
      q.setViewModelVisible(false);
    }
    r.setScissorTest(false);
  }
}
