// Fixed-step clock: real frame time in, whole simulation steps out. A long
// frame (a background tab, a slow phone) is capped so the game slows down
// instead of jumping.
const simLoop = (() => {
    function create(stepFn, { step = gameConfig.sim.step, maxFrame = gameConfig.sim.maxFrame } = {}) {
        let carry = 0;
        return {
            step,
            // Feed `seconds` of real time; runs and returns the steps due.
            advance(seconds) {
                carry += Math.min(Math.max(0, seconds), maxFrame);
                let n = 0;
                while (carry >= step - 1e-9) { stepFn(step); carry -= step; n++; }
                return n;
            },
            // How far real time has run into the next step, 0..1: drawing
            // blends the last two states by this so motion stays even.
            alpha() { return Math.min(1, carry / step); },
            // Run exactly `seconds` of simulation now (tests, headless runs).
            run(seconds) {
                const n = Math.round(seconds / step);
                for (let i = 0; i < n; i++) stepFn(step);
                return n;
            }
        };
    }
    return { create };
})();
