// Tells when an action (what Weapons.action says a soldier's hands are
// doing) passes its beats, so a sound or a jolt lands exactly where the
// animation shows it, whatever the frame rate and however the reload was
// sped up. No three.js, no game rules.
//
// create() -> { step(action, cues) -> the cues passed since the last call }
//   action: { type, phase, kind, p (0..1), dur (seconds), marks: { name: share of dur } }
//   cues:   [[anchor, seconds after it (may be negative), ...anything], ...]; anchor:
//           'start', 'end' or a mark's name; one whose mark the action lacks never comes
//   `stretch` on the cue list: the length in seconds its offsets were timed for
const ActionClock = (() => {
    function when(cue, a, k) {
        const at = cue[0] === 'start' ? 0 : cue[0] === 'end' ? a.dur : a.marks && a.marks[cue[0]] !== undefined ? a.marks[cue[0]] * a.dur : NaN;
        // Nothing comes before the action starts; what should follow it comes as it ends.
        return Math.max(0, Math.min(a.dur, at + cue[1] * k));
    }
    const NONE = [];
    function create() {
        let key = '', lastP = 0, last = -1, left = NONE;
        return {
            step(a, cues) {
                const k = a.type + '|' + (a.phase || '') + '|' + (a.kind || '');
                let out = NONE;
                if (k !== key || a.p < lastP - 0.05) {
                    // The one before ran to its end: whatever it had left comes now.
                    if (lastP > 0.9 && left.length) out = left;
                    key = k; last = -1; left = NONE;
                }
                lastP = a.p || 0;
                if (!cues || !cues.length || !a.dur) return out;
                const now = a.p * a.dur, s = cues.stretch ? a.dur / cues.stretch : 1;
                const due = [], rest = [];
                for (const c of cues) { const t = when(c, a, s); if (t > last) (t <= now ? due : rest).push(c); }
                last = now; left = rest;
                return out.length ? out.concat(due) : due;
            }
        };
    }
    return { create };
})();
