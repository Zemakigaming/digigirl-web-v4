/* Digigirl v13 anchored unit tooltip: pure placement logic (no DOM) so it can be unit-tested in Node.
   place(anchor, size, vw, vh, order) -> { x, y, side }
     anchor = { left, top, right, bottom } of the hovered/selected unit or card (viewport px)
     size   = { w, h } of the tooltip card
     order  = preferred sides, first one that fits fully inside the viewport (MARGIN) wins; the card never overlaps the anchor (GAP between).
   If no side fits, the side with the most free room is used and the card is clamped into the viewport; if that would still overlap the anchor,
   it is pushed to the larger free side along the secondary axis. */
(function (global) {
  const MARGIN = 8;
  const GAP = 8;
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function overlaps(a, b) { return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top; }
  function candidate(side, a, s, vw, vh) {
    const cx = (a.left + a.right) / 2, cy = (a.top + a.bottom) / 2;
    let x, y;
    if (side === "left") { x = a.left - GAP - s.w; y = cy - s.h / 2; }
    else if (side === "right") { x = a.right + GAP; y = cy - s.h / 2; }
    else if (side === "up") { x = cx - s.w / 2; y = a.top - GAP - s.h; }
    else { x = cx - s.w / 2; y = a.bottom + GAP; }
    const fits = x >= MARGIN && y >= MARGIN && x + s.w <= vw - MARGIN && y + s.h <= vh - MARGIN;
    // clamp the free axis (the side axis is kept exactly so the card hugs the anchor)
    if (side === "left" || side === "right") y = clamp(y, MARGIN, vh - MARGIN - s.h);
    else x = clamp(x, MARGIN, vw - MARGIN - s.w);
    const room = side === "left" ? a.left - GAP - MARGIN : side === "right" ? vw - MARGIN - a.right - GAP : side === "up" ? a.top - GAP - MARGIN : vh - MARGIN - a.bottom - GAP;
    return { x, y, side, fits, room };
  }
  function place(anchor, size, vw, vh, order) {
    order = order && order.length ? order : ["right", "left", "up", "down"];
    const cands = order.map((sd) => candidate(sd, anchor, size, vw, vh));
    let pick = cands.find((c) => c.fits);
    if (!pick) {
      pick = cands.slice().sort((p, q) => q.room - p.room)[0];
      const x = clamp(pick.x, MARGIN, vw - MARGIN - size.w), y = clamp(pick.y, MARGIN, vh - MARGIN - size.h);
      pick = { x, y, side: pick.side, fits: false, room: pick.room };
      const box = { left: pick.x, top: pick.y, right: pick.x + size.w, bottom: pick.y + size.h };
      if (overlaps(box, anchor)) {
        // push along the secondary axis to whichever side of the anchor has more space
        if (pick.side === "left" || pick.side === "right") {
          const above = anchor.top - MARGIN, below = vh - MARGIN - anchor.bottom;
          pick.y = above >= below ? clamp(anchor.top - GAP - size.h, MARGIN, vh - MARGIN - size.h) : clamp(anchor.bottom + GAP, MARGIN, vh - MARGIN - size.h);
        } else {
          const l = anchor.left - MARGIN, r = vw - MARGIN - anchor.right;
          pick.x = l >= r ? clamp(anchor.left - GAP - size.w, MARGIN, vw - MARGIN - size.w) : clamp(anchor.right + GAP, MARGIN, vw - MARGIN - size.w);
        }
      }
    }
    return { x: Math.round(pick.x), y: Math.round(pick.y), side: pick.side };
  }
  global.DigiTip = { place, overlaps, MARGIN, GAP };
})(typeof window !== "undefined" ? window : globalThis);
