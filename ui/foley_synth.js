// The sounds of a gun being handled, as sample arrays: magazines released,
// pulled, touched to the well and seated, slides, bolts, levers and pumps,
// shells, a sling's rustle. Pure maths, no WebAudio, so it runs in Node too.
// Each gun's reload plays these on the beats of its animation (the cues in
// gameConfig.weapons.*.foley); ui/sfx.js turns the arrays into AudioBuffers.
//
// A sound is a recipe: layers placed in time (seconds from its start),
//   noise   filtered noise { at, type: lowpass | highpass | bandpass, f, q,
//           attack, decay, gain, order (filter passes) }
//   modes   struck metal, damped sines { at, modes: [[freq, decay, gain]],
//           attack, spread (each mode's pitch per take, a fraction),
//           pitch (the whole layer's per take) }
//   thump   a falling sine { at, f0, f1, sweep, decay, gain }
// then a short room { rt60, damp (cutoff in the loop), mix, hp }. Decays are
// time constants (seconds to fall to 1/e); gains are linear. Each render
// takes a seed, so takes differ a little and repeat exactly.
const FoleySynth = (() => {
    const SOUNDS = {
        // Reload foley. As in the clip, each click is a burst of noise a few
        // milliseconds long with only a trace of pitch (pure ringing tones
        // read as glassy and too crisp), and almost dry.
        // The magazine release pressed and the magazine starting to slide.
        magRelease: {
            layers: [
                { k: 'noise', at: 0, type: 'highpass', f: 2500, q: 0.7, attack: 0.0002, decay: 0.0015, gain: 0.35 },
                { k: 'noise', at: 0, type: 'bandpass', f: 2800, q: 0.8, attack: 0.0003, decay: 0.003, gain: 0.5 },
                { k: 'modes', at: 0, modes: [[3300, 0.003, 0.05], [5600, 0.0025, 0.03]] },
                { k: 'noise', at: 0.004, type: 'bandpass', f: 3500, q: 1.2, attack: 0.004, decay: 0.012, gain: 0.12 },
                { k: 'noise', at: 0.001, type: 'bandpass', f: 1100, q: 0.9, attack: 0.0005, decay: 0.008, gain: 0.3 }
            ],
            reverb: { rt60: 0.4, damp: 2500, mix: 0.06 },
            gain: 0.38
        },
        // The old magazine dropping into the hand.
        magCatch: {
            layers: [
                { k: 'noise', at: 0, type: 'highpass', f: 2000, q: 0.7, attack: 0.0002, decay: 0.0015, gain: 0.35 },
                { k: 'noise', at: 0, type: 'bandpass', f: 2600, q: 0.8, attack: 0.0003, decay: 0.003, gain: 0.5 },
                { k: 'modes', at: 0, modes: [[2900, 0.003, 0.05], [4800, 0.0025, 0.03]] },
                { k: 'noise', at: 0.001, type: 'bandpass', f: 1200, q: 0.8, attack: 0.0005, decay: 0.008, gain: 0.45 },
                { k: 'noise', at: 0.002, type: 'lowpass', f: 600, q: 0.7, attack: 0.002, decay: 0.015, gain: 0.12 }
            ],
            reverb: { rt60: 0.4, damp: 2500, mix: 0.06 },
            gain: 0.29
        },
        // A light tick: a magazine touching the grip, two in the hand.
        tick: {
            layers: [
                { k: 'noise', at: 0, type: 'highpass', f: 3000, q: 0.7, attack: 0.0002, decay: 0.0008, gain: 0.15 },
                { k: 'noise', at: 0, type: 'bandpass', f: 2600, q: 0.7, attack: 0.0002, decay: 0.002, gain: 0.35 },
                { k: 'noise', at: 0, type: 'bandpass', f: 1200, q: 0.8, attack: 0.0003, decay: 0.004, gain: 0.25 },
                { k: 'modes', at: 0, modes: [[2600, 0.002, 0.03]] }
            ],
            reverb: { rt60: 0.35, damp: 2500, mix: 0.05 },
            gain: 0.44
        },
        // The magazine lips into the grip: a short scrape and a click.
        magEnter: {
            layers: [
                { k: 'noise', at: 0, type: 'bandpass', f: 3200, q: 1.5, attack: 0.006, decay: 0.012, gain: 0.2 },
                { k: 'noise', at: 0.012, type: 'highpass', f: 2500, q: 0.7, attack: 0.0002, decay: 0.0015, gain: 0.25 },
                { k: 'noise', at: 0.012, type: 'bandpass', f: 2500, q: 0.8, attack: 0.0003, decay: 0.003, gain: 0.45 },
                { k: 'noise', at: 0.012, type: 'bandpass', f: 1200, q: 0.8, attack: 0.0005, decay: 0.006, gain: 0.25 },
                { k: 'modes', at: 0.012, modes: [[2700, 0.003, 0.05], [4500, 0.0025, 0.04]] }
            ],
            reverb: { rt60: 0.4, damp: 2500, mix: 0.06 },
            gain: 0.35
        },
        // Seated: a firm click with a little body behind it.
        magSeat: {
            layers: [
                { k: 'noise', at: 0, type: 'highpass', f: 2000, q: 0.7, attack: 0.0002, decay: 0.0015, gain: 0.35 },
                { k: 'noise', at: 0, type: 'bandpass', f: 2500, q: 0.7, attack: 0.0003, decay: 0.003, gain: 0.55 },
                { k: 'noise', at: 0, type: 'bandpass', f: 1300, q: 0.8, attack: 0.0005, decay: 0.006, gain: 0.3 },
                { k: 'modes', at: 0, modes: [[1900, 0.004, 0.05], [3300, 0.003, 0.05]] },
                { k: 'thump', at: 0.001, f0: 240, f1: 120, sweep: 0.015, decay: 0.02, gain: 0.03 },
                { k: 'noise', at: 0.001, type: 'bandpass', f: 550, q: 0.7, attack: 0.001, decay: 0.015, gain: 0.4 }
            ],
            reverb: { rt60: 0.45, damp: 2500, mix: 0.07 },
            gain: 0.36
        },
        // The left hand closing over the slide.
        slideGrab: {
            layers: [
                { k: 'noise', at: 0, type: 'bandpass', f: 1600, q: 0.7, attack: 0.002, decay: 0.014, gain: 0.3 },
                { k: 'noise', at: 0.003, type: 'bandpass', f: 5000, q: 1, attack: 0.0005, decay: 0.004, gain: 0.08 }
            ],
            reverb: { rt60: 0.35, damp: 2500, mix: 0.05 },
            gain: 0.32
        },
        // The slide drawn back: small clicks as it rides over the hammer.
        slideClick: {
            layers: [
                { k: 'noise', at: 0, type: 'highpass', f: 3500, q: 0.7, attack: 0.0002, decay: 0.0008, gain: 0.08 },
                { k: 'noise', at: 0, type: 'bandpass', f: 2400, q: 0.8, attack: 0.0002, decay: 0.002, gain: 0.3 },
                { k: 'noise', at: 0, type: 'bandpass', f: 1200, q: 0.8, attack: 0.0003, decay: 0.004, gain: 0.18 },
                { k: 'modes', at: 0, modes: [[2400, 0.002, 0.03]] }
            ],
            reverb: { rt60: 0.35, damp: 2500, mix: 0.05 },
            gain: 0.33
        },
        // The slide let go and slamming home: the loudest reload sound.
        slideSlam: {
            layers: [
                { k: 'noise', at: 0, type: 'highpass', f: 2500, q: 0.7, attack: 0.0002, decay: 0.0015, gain: 1.0 },
                { k: 'noise', at: 0, type: 'bandpass', f: 4000, q: 0.6, attack: 0.0002, decay: 0.004, gain: 0.8 },
                { k: 'noise', at: 0, type: 'bandpass', f: 6500, q: 0.8, attack: 0.0002, decay: 0.003, gain: 0.4 },
                { k: 'modes', at: 0, modes: [[2400, 0.006, 0.04], [3900, 0.005, 0.05], [6100, 0.004, 0.05]] },
                { k: 'noise', at: 0.0005, type: 'bandpass', f: 1200, q: 0.8, attack: 0.0006, decay: 0.01, gain: 0.3 },
                { k: 'thump', at: 0.001, f0: 300, f1: 150, sweep: 0.01, decay: 0.015, gain: 0.08 }
            ],
            reverb: { rt60: 0.45, damp: 2500, mix: 0.08 },
            gain: 0.19
        },
        // Cloth and hands as the gun comes up or goes back.
        rustle: {
            layers: [
                { k: 'noise', at: 0, type: 'bandpass', f: 1800, q: 0.6, attack: 0.02, decay: 0.035, gain: 0.12 },
                { k: 'noise', at: 0, type: 'bandpass', f: 4200, q: 0.8, attack: 0.01, decay: 0.02, gain: 0.05 }
            ],
            gain: 0.8
        },
        // A thrown magazine hitting the ground, with a small bounce.
        magGround: {
            layers: [
                { k: 'thump', at: 0, f0: 190, f1: 95, sweep: 0.02, decay: 0.03, gain: 0.04 },
                { k: 'noise', at: 0, type: 'bandpass', f: 700, q: 0.6, attack: 0.001, decay: 0.025, gain: 0.3 },
                { k: 'noise', at: 0, type: 'highpass', f: 2500, q: 0.7, attack: 0.0003, decay: 0.0015, gain: 0.25 },
                { k: 'noise', at: 0, type: 'bandpass', f: 2500, q: 0.7, attack: 0.0003, decay: 0.004, gain: 0.25 },
                { k: 'modes', at: 0, modes: [[2100, 0.008, 0.02], [3700, 0.006, 0.02]] },
                { k: 'noise', at: 0.085, type: 'highpass', f: 2500, q: 0.7, attack: 0.0003, decay: 0.001, gain: 0.1 },
                { k: 'noise', at: 0.085, type: 'bandpass', f: 1200, q: 0.7, attack: 0.001, decay: 0.012, gain: 0.12 }
            ],
            reverb: { rt60: 0.6, damp: 2000, mix: 0.1 },
            gain: 0.25
        },
        // M4A1 reload foley, after its reference clip (an indoor range; its
        // hall is left out so they sit with the outdoor shot): bigger and
        // lower than the pistol's, the same short noise-burst clicks.
        // The magazine release pressed, the catch letting go.
        rifleMagRelease: {
            layers: [
                { k: 'noise', at: 0, type: 'highpass', f: 2500, q: 0.7, attack: 0.0002, decay: 0.0015, gain: 0.15 },
                { k: 'noise', at: 0, type: 'bandpass', f: 2500, q: 0.7, attack: 0.0003, decay: 0.003, gain: 0.5 },
                { k: 'noise', at: 0, type: 'bandpass', f: 1800, q: 0.7, attack: 0.0003, decay: 0.004, gain: 0.4 },
                { k: 'noise', at: 0.001, type: 'bandpass', f: 1000, q: 0.8, attack: 0.0005, decay: 0.006, gain: 0.7 },
                { k: 'modes', at: 0, modes: [[2200, 0.003, 0.04], [3600, 0.0025, 0.03]] }
            ],
            reverb: { rt60: 0.5, damp: 2500, mix: 0.07 },
            gain: 0.28
        },
        // The old magazine sliding out of the well: a short scrape, a clack
        // as it clears, and a low knock.
        rifleMagOut: {
            layers: [
                { k: 'noise', at: 0, type: 'bandpass', f: 2800, q: 1.2, attack: 0.006, decay: 0.01, gain: 0.25 },
                { k: 'noise', at: 0.012, type: 'highpass', f: 2500, q: 0.7, attack: 0.0002, decay: 0.0015, gain: 0.4 },
                { k: 'noise', at: 0.012, type: 'bandpass', f: 2600, q: 0.7, attack: 0.0003, decay: 0.004, gain: 0.6 },
                { k: 'noise', at: 0.012, type: 'bandpass', f: 1100, q: 0.8, attack: 0.0005, decay: 0.008, gain: 0.4 },
                { k: 'noise', at: 0.012, type: 'bandpass', f: 400, q: 0.7, attack: 0.0008, decay: 0.01, gain: 0.5 },
                { k: 'thump', at: 0.012, f0: 150, f1: 90, sweep: 0.015, decay: 0.02, gain: 0.1 },
                { k: 'modes', at: 0.012, modes: [[2300, 0.004, 0.04], [3800, 0.003, 0.03]] },
                { k: 'thump', at: 0.045, f0: 160, f1: 90, sweep: 0.015, decay: 0.02, gain: 0.08 },
                { k: 'noise', at: 0.045, type: 'lowpass', f: 300, q: 0.7, attack: 0.001, decay: 0.012, gain: 0.25 }
            ],
            reverb: { rt60: 0.5, damp: 2500, mix: 0.07 },
            gain: 0.28
        },
        // The new magazine knocking against the well before it goes in.
        rifleMagTouch: {
            layers: [
                { k: 'noise', at: 0, type: 'highpass', f: 3000, q: 0.7, attack: 0.0002, decay: 0.001, gain: 0.15 },
                { k: 'noise', at: 0, type: 'bandpass', f: 2200, q: 0.8, attack: 0.0003, decay: 0.003, gain: 0.45 },
                { k: 'noise', at: 0, type: 'bandpass', f: 1000, q: 0.8, attack: 0.0005, decay: 0.005, gain: 0.35 }
            ],
            reverb: { rt60: 0.45, damp: 2500, mix: 0.06 },
            gain: 0.22
        },
        // The magazine pushed up into the well: a scrape and a clack.
        rifleMagEnter: {
            layers: [
                { k: 'noise', at: 0, type: 'bandpass', f: 2600, q: 1.2, attack: 0.008, decay: 0.014, gain: 0.25 },
                { k: 'noise', at: 0.016, type: 'highpass', f: 2500, q: 0.7, attack: 0.0002, decay: 0.0015, gain: 0.2 },
                { k: 'noise', at: 0.016, type: 'bandpass', f: 2400, q: 0.7, attack: 0.0003, decay: 0.004, gain: 0.55 },
                { k: 'noise', at: 0.016, type: 'bandpass', f: 1000, q: 0.8, attack: 0.0005, decay: 0.007, gain: 0.55 }
            ],
            reverb: { rt60: 0.5, damp: 2500, mix: 0.07 },
            gain: 0.28
        },
        // Seated with the heel of the hand: a dull slap with a low thud, and
        // the catch clicking in.
        rifleMagSeat: {
            layers: [
                { k: 'thump', at: 0, f0: 130, f1: 70, sweep: 0.02, decay: 0.03, gain: 0.12 },
                { k: 'noise', at: 0, type: 'lowpass', f: 400, q: 0.7, attack: 0.001, decay: 0.012, gain: 0.2 },
                { k: 'noise', at: 0.002, type: 'highpass', f: 2500, q: 0.7, attack: 0.0002, decay: 0.0015, gain: 0.45 },
                { k: 'noise', at: 0.002, type: 'bandpass', f: 3000, q: 0.6, attack: 0.0003, decay: 0.004, gain: 0.7 },
                { k: 'noise', at: 0.002, type: 'bandpass', f: 1200, q: 0.8, attack: 0.0005, decay: 0.006, gain: 0.4 }
            ],
            reverb: { rt60: 0.55, damp: 2500, mix: 0.08 },
            gain: 0.31
        },
        // The palm slapping the bolt catch on the left side.
        rifleBoltSlap: {
            layers: [
                { k: 'noise', at: 0, type: 'highpass', f: 3000, q: 0.7, attack: 0.0002, decay: 0.001, gain: 0.3 },
                { k: 'noise', at: 0, type: 'bandpass', f: 4000, q: 0.7, attack: 0.0003, decay: 0.003, gain: 0.5 },
                { k: 'noise', at: 0, type: 'bandpass', f: 1500, q: 0.5, attack: 0.0005, decay: 0.006, gain: 0.7 },
                { k: 'noise', at: 0.001, type: 'lowpass', f: 600, q: 0.7, attack: 0.001, decay: 0.008, gain: 0.15 }
            ],
            reverb: { rt60: 0.5, damp: 2500, mix: 0.07 },
            gain: 0.28
        },
        // The bolt carrier running home: the loudest reload sound.
        rifleBoltHome: {
            layers: [
                { k: 'noise', at: 0, type: 'highpass', f: 2500, q: 0.7, attack: 0.0002, decay: 0.0015, gain: 1.0 },
                { k: 'noise', at: 0, type: 'bandpass', f: 4000, q: 0.6, attack: 0.0002, decay: 0.005, gain: 0.8 },
                { k: 'noise', at: 0, type: 'bandpass', f: 6500, q: 0.8, attack: 0.0002, decay: 0.003, gain: 0.25 },
                { k: 'noise', at: 0.0005, type: 'bandpass', f: 1200, q: 0.8, attack: 0.0006, decay: 0.008, gain: 1.0 },
                { k: 'modes', at: 0, modes: [[2300, 0.006, 0.04], [3700, 0.005, 0.05], [5800, 0.004, 0.04]] },
                { k: 'thump', at: 0.001, f0: 220, f1: 120, sweep: 0.01, decay: 0.015, gain: 0.25 }
            ],
            reverb: { rt60: 0.5, damp: 2500, mix: 0.08 },
            gain: 0.17
        },
        // AKM reload foley, after its reference clip (the same range; its
        // hall left out too). Steel catch and bolt, a polymer magazine: the
        // magazine knocks are duller, the latch and bolt brighter.
        // The magazine rocking out past the catch: a bright steel clack.
        akMagRock: {
            layers: [
                { k: 'noise', at: 0, type: 'highpass', f: 2500, q: 0.7, attack: 0.0002, decay: 0.0015, gain: 0.45 },
                { k: 'noise', at: 0, type: 'bandpass', f: 3500, q: 0.6, attack: 0.0003, decay: 0.004, gain: 0.7 },
                { k: 'noise', at: 0, type: 'bandpass', f: 1500, q: 0.7, attack: 0.0004, decay: 0.006, gain: 1.4 },
                { k: 'noise', at: 0.0005, type: 'bandpass', f: 500, q: 0.7, attack: 0.0008, decay: 0.008, gain: 0.5 },
                { k: 'thump', at: 0.001, f0: 150, f1: 90, sweep: 0.015, decay: 0.02, gain: 0.04 },
                { k: 'modes', at: 0, modes: [[2250, 0.005, 0.05], [3400, 0.004, 0.04]] }
            ],
            reverb: { rt60: 0.5, damp: 2500, mix: 0.07 },
            gain: 0.28
        },
        // The polymer magazine knocking the well: dull, with a woody note near 1.1 kHz.
        akMagTouch: {
            layers: [
                { k: 'noise', at: 0, type: 'bandpass', f: 1150, q: 2.5, attack: 0.0005, decay: 0.008, gain: 0.8 },
                { k: 'noise', at: 0, type: 'bandpass', f: 400, q: 0.7, attack: 0.001, decay: 0.01, gain: 0.7 },
                { k: 'noise', at: 0, type: 'lowpass', f: 200, q: 0.7, attack: 0.001, decay: 0.012, gain: 0.45 }
            ],
            reverb: { rt60: 0.45, damp: 2500, mix: 0.06 },
            gain: 0.28
        },
        // Rocked home: a low thud and a mid clack.
        akMagSeat: {
            layers: [
                { k: 'thump', at: 0, f0: 120, f1: 70, sweep: 0.02, decay: 0.035, gain: 0.16 },
                { k: 'noise', at: 0, type: 'lowpass', f: 500, q: 0.7, attack: 0.001, decay: 0.014, gain: 0.25 },
                { k: 'noise', at: 0, type: 'bandpass', f: 600, q: 0.7, attack: 0.0008, decay: 0.01, gain: 0.4 },
                { k: 'noise', at: 0.002, type: 'highpass', f: 2500, q: 0.7, attack: 0.0002, decay: 0.0015, gain: 0.7 },
                { k: 'noise', at: 0.002, type: 'bandpass', f: 3000, q: 0.6, attack: 0.0003, decay: 0.004, gain: 1.0 },
                { k: 'noise', at: 0.002, type: 'bandpass', f: 1300, q: 0.8, attack: 0.0005, decay: 0.006, gain: 0.9 },
                { k: 'modes', at: 0.002, modes: [[2000, 0.005, 0.04], [2800, 0.004, 0.04]] }
            ],
            reverb: { rt60: 0.55, damp: 2500, mix: 0.08 },
            gain: 0.31
        },
        // The catch snapping over the magazine: a bright click.
        akMagLatch: {
            layers: [
                { k: 'noise', at: 0, type: 'highpass', f: 6000, q: 0.7, attack: 0.0002, decay: 0.0012, gain: 0.8 },
                { k: 'noise', at: 0, type: 'bandpass', f: 7500, q: 0.8, attack: 0.0002, decay: 0.003, gain: 0.8 },
                { k: 'noise', at: 0, type: 'bandpass', f: 3500, q: 0.7, attack: 0.0003, decay: 0.003, gain: 0.8 },
                { k: 'noise', at: 0, type: 'bandpass', f: 1200, q: 0.8, attack: 0.0005, decay: 0.005, gain: 0.7 },
                { k: 'noise', at: 0, type: 'bandpass', f: 600, q: 0.7, attack: 0.0006, decay: 0.006, gain: 0.3 },
                { k: 'noise', at: 0, type: 'lowpass', f: 200, q: 0.7, attack: 0.001, decay: 0.015, gain: 0.25 },
                { k: 'modes', at: 0, modes: [[7400, 0.004, 0.04], [6600, 0.004, 0.03]] }
            ],
            reverb: { rt60: 0.5, damp: 3000, mix: 0.07 },
            gain: 0.28
        },
        // The bolt carrier pulled back to its stop.
        akBoltBack: {
            layers: [
                { k: 'noise', at: 0, type: 'highpass', f: 3000, q: 0.7, attack: 0.0002, decay: 0.0015, gain: 0.6 },
                { k: 'noise', at: 0, type: 'bandpass', f: 5500, q: 0.7, attack: 0.0002, decay: 0.003, gain: 0.5 },
                { k: 'noise', at: 0, type: 'bandpass', f: 1700, q: 0.7, attack: 0.0004, decay: 0.006, gain: 0.8 },
                { k: 'noise', at: 0.0005, type: 'bandpass', f: 500, q: 0.7, attack: 0.0008, decay: 0.006, gain: 0.15 },
                { k: 'modes', at: 0, modes: [[1680, 0.006, 0.04], [5400, 0.004, 0.03]] }
            ],
            reverb: { rt60: 0.5, damp: 2500, mix: 0.07 },
            gain: 0.4
        },
        // Let go: the carrier slams home, the loudest reload sound.
        akBoltHome: {
            layers: [
                { k: 'noise', at: 0, type: 'highpass', f: 2500, q: 0.7, attack: 0.0002, decay: 0.0015, gain: 1.2 },
                { k: 'noise', at: 0, type: 'bandpass', f: 4500, q: 0.6, attack: 0.0002, decay: 0.005, gain: 1.6 },
                { k: 'noise', at: 0, type: 'bandpass', f: 6500, q: 0.8, attack: 0.0002, decay: 0.004, gain: 0.8 },
                { k: 'noise', at: 0.0005, type: 'bandpass', f: 1300, q: 0.8, attack: 0.0006, decay: 0.008, gain: 1.6 },
                { k: 'noise', at: 0.0005, type: 'bandpass', f: 400, q: 0.7, attack: 0.0008, decay: 0.008, gain: 0.2 },
                { k: 'modes', at: 0, modes: [[1850, 0.006, 0.04], [3850, 0.005, 0.05], [6560, 0.004, 0.04]] },
                { k: 'thump', at: 0.001, f0: 200, f1: 110, sweep: 0.01, decay: 0.015, gain: 0.06 }
            ],
            reverb: { rt60: 0.5, damp: 2500, mix: 0.08 },
            gain: 0.17
        },
        // M700 foley, after its reference clip: a heavy steel bolt in a steel
        // receiver, a steel box magazine.
        // The handle lifting (the cocking cam): a short mid scrape and a click.
        m700BoltLift: {
            layers: [
                { k: 'noise', at: 0, type: 'bandpass', f: 900, q: 0.6, attack: 0.001, decay: 0.012, gain: 0.6 },
                { k: 'noise', at: 0, type: 'bandpass', f: 3500, q: 0.6, attack: 0.0005, decay: 0.008, gain: 0.5 },
                { k: 'noise', at: 0, type: 'highpass', f: 6000, q: 0.7, attack: 0.0003, decay: 0.003, gain: 0.25 },
                { k: 'noise', at: 0, type: 'lowpass', f: 250, q: 0.7, attack: 0.002, decay: 0.015, gain: 0.3 },
                { k: 'modes', at: 0, modes: [[2100, 0.006, 0.02], [3900, 0.005, 0.02]] }
            ],
            reverb: { rt60: 0.5, damp: 2500, mix: 0.07 },
            gain: 0.345
        },
        // Drawn back: the bolt runs along the receiver and hits its stop, a
        // broadband steel clack (flat from 1 to 8 kHz) 25 ms in.
        m700BoltBack: {
            layers: [
                { k: 'noise', at: 0, type: 'bandpass', f: 2500, q: 0.5, attack: 0.015, decay: 0.008, gain: 0.12 },
                { k: 'noise', at: 0.025, type: 'highpass', f: 2500, q: 0.7, attack: 0.0002, decay: 0.0015, gain: 0.4 },
                { k: 'noise', at: 0.025, type: 'bandpass', f: 1200, q: 0.6, attack: 0.0005, decay: 0.018, gain: 2.2 },
                { k: 'noise', at: 0.025, type: 'bandpass', f: 2600, q: 0.6, attack: 0.0004, decay: 0.009, gain: 1.2 },
                { k: 'noise', at: 0.025, type: 'bandpass', f: 5000, q: 0.6, attack: 0.0003, decay: 0.006, gain: 1.0 },
                { k: 'noise', at: 0.025, type: 'bandpass', f: 8500, q: 0.8, attack: 0.0002, decay: 0.004, gain: 0.5 },
                { k: 'noise', at: 0.025, type: 'bandpass', f: 450, q: 0.7, attack: 0.0008, decay: 0.01, gain: 0.8 },
                { k: 'noise', at: 0.025, type: 'bandpass', f: 260, q: 0.7, attack: 0.001, decay: 0.012, gain: 0.8 },
                { k: 'modes', at: 0.025, modes: [[1750, 0.008, 0.04], [2900, 0.006, 0.04], [4600, 0.005, 0.03]] }
            ],
            reverb: { rt60: 0.5, damp: 3000, mix: 0.08 },
            gain: 0.252
        },
        // Pushed home: the bolt runs forward, picks up a round and locks, a
        // clack centred lower (1-2 kHz) 30 ms in.
        m700BoltFwd: {
            layers: [
                { k: 'noise', at: 0, type: 'bandpass', f: 3000, q: 0.5, attack: 0.02, decay: 0.01, gain: 0.1 },
                { k: 'noise', at: 0.03, type: 'highpass', f: 3000, q: 0.7, attack: 0.0002, decay: 0.0012, gain: 0.35 },
                { k: 'noise', at: 0.03, type: 'bandpass', f: 1100, q: 0.7, attack: 0.0005, decay: 0.009, gain: 1.5 },
                { k: 'noise', at: 0.03, type: 'bandpass', f: 2200, q: 0.6, attack: 0.0004, decay: 0.007, gain: 1.0 },
                { k: 'noise', at: 0.03, type: 'bandpass', f: 4500, q: 0.6, attack: 0.0003, decay: 0.005, gain: 0.7 },
                { k: 'noise', at: 0.03, type: 'bandpass', f: 8000, q: 0.8, attack: 0.0002, decay: 0.003, gain: 0.4 },
                { k: 'noise', at: 0.03, type: 'bandpass', f: 500, q: 0.7, attack: 0.0008, decay: 0.008, gain: 0.6 },
                { k: 'modes', at: 0.03, modes: [[1300, 0.007, 0.05], [2450, 0.005, 0.03]] }
            ],
            reverb: { rt60: 0.5, damp: 3000, mix: 0.08 },
            gain: 0.383
        },
        // The steel box magazine pulled past its latch: a clack with a body near 500 Hz.
        m700MagOut: {
            layers: [
                { k: 'noise', at: 0, type: 'highpass', f: 3000, q: 0.7, attack: 0.0002, decay: 0.0015, gain: 0.5 },
                { k: 'noise', at: 0, type: 'bandpass', f: 520, q: 1.2, attack: 0.0008, decay: 0.014, gain: 1.4 },
                { k: 'noise', at: 0, type: 'bandpass', f: 1500, q: 0.6, attack: 0.0005, decay: 0.01, gain: 0.9 },
                { k: 'noise', at: 0, type: 'bandpass', f: 4500, q: 0.6, attack: 0.0003, decay: 0.008, gain: 0.8 },
                { k: 'modes', at: 0, modes: [[540, 0.012, 0.04], [1850, 0.006, 0.03], [3300, 0.005, 0.02]] }
            ],
            reverb: { rt60: 0.5, damp: 2500, mix: 0.07 },
            gain: 0.314
        },
        // Seated: a low knock under a bright click.
        m700MagSeat: {
            layers: [
                { k: 'thump', at: 0.004, f0: 170, f1: 110, sweep: 0.015, decay: 0.02, gain: 0.12 },
                { k: 'noise', at: 0.004, type: 'bandpass', f: 230, q: 0.8, attack: 0.002, decay: 0.012, gain: 0.5 },
                { k: 'noise', at: 0, type: 'highpass', f: 3000, q: 0.7, attack: 0.0002, decay: 0.0015, gain: 0.6 },
                { k: 'noise', at: 0, type: 'bandpass', f: 2200, q: 0.6, attack: 0.0004, decay: 0.009, gain: 1.1 },
                { k: 'noise', at: 0, type: 'bandpass', f: 5500, q: 0.6, attack: 0.0003, decay: 0.008, gain: 0.8 },
                { k: 'noise', at: 0, type: 'bandpass', f: 900, q: 0.7, attack: 0.0006, decay: 0.008, gain: 0.5 },
                { k: 'modes', at: 0, modes: [[2050, 0.006, 0.03], [4300, 0.004, 0.02]] }
            ],
            reverb: { rt60: 0.55, damp: 2500, mix: 0.08 },
            gain: 0.264
        },
        // The magazine knocking the well on its way in.
        m700MagTouch: {
            layers: [
                { k: 'noise', at: 0, type: 'bandpass', f: 520, q: 1.2, attack: 0.0008, decay: 0.008, gain: 0.6 },
                { k: 'noise', at: 0, type: 'bandpass', f: 3500, q: 0.6, attack: 0.0004, decay: 0.005, gain: 0.5 },
                { k: 'noise', at: 0, type: 'highpass', f: 6000, q: 0.7, attack: 0.0002, decay: 0.0015, gain: 0.25 }
            ],
            reverb: { rt60: 0.45, damp: 2500, mix: 0.06 },
            gain: 0.166
        },
        // The fired case landing on concrete: a brass tick, a dull bounce.
        m700CaseDrop: {
            layers: [
                { k: 'noise', at: 0, type: 'bandpass', f: 8000, q: 0.8, attack: 0.0002, decay: 0.004, gain: 0.5 },
                { k: 'noise', at: 0.004, type: 'bandpass', f: 2600, q: 0.7, attack: 0.002, decay: 0.012, gain: 0.35 },
                { k: 'modes', at: 0, modes: [[6100, 0.012, 0.025], [8900, 0.008, 0.02], [3700, 0.01, 0.015]] },
                { k: 'noise', at: 0.03, type: 'bandpass', f: 250, q: 0.8, attack: 0.003, decay: 0.02, gain: 0.25 },
                { k: 'noise', at: 0.11, type: 'bandpass', f: 7000, q: 0.8, attack: 0.0002, decay: 0.003, gain: 0.15 },
                { k: 'modes', at: 0.11, modes: [[6100, 0.008, 0.008]] }
            ],
            reverb: { rt60: 0.5, damp: 4000, mix: 0.07 },
            gain: 0.53
        },
        // M870 foley, after its reference clip: a steel receiver and slide
        // bars, plastic hulls.
        // Pulled back: the action unlocks (a broad knock), the bars slide,
        // the bolt hits its rear stop 85 ms in (a bright 2-8 kHz clack) as the hull flies.
        m870PumpBack: {
            layers: [
                { k: 'noise', at: 0, type: 'bandpass', f: 1000, q: 0.5, attack: 0.001, decay: 0.015, gain: 0.7 },
                { k: 'noise', at: 0, type: 'bandpass', f: 3000, q: 0.5, attack: 0.0005, decay: 0.01, gain: 0.6 },
                { k: 'noise', at: 0, type: 'lowpass', f: 300, q: 0.7, attack: 0.002, decay: 0.012, gain: 0.3 },
                { k: 'noise', at: 0, type: 'highpass', f: 6000, q: 0.7, attack: 0.0003, decay: 0.002, gain: 0.3 },
                { k: 'noise', at: 0.01, type: 'bandpass', f: 4000, q: 0.4, attack: 0.04, decay: 0.015, gain: 0.08 },
                { k: 'noise', at: 0.085, type: 'highpass', f: 3000, q: 0.7, attack: 0.0002, decay: 0.0015, gain: 0.4 },
                { k: 'noise', at: 0.085, type: 'bandpass', f: 2200, q: 0.6, attack: 0.0004, decay: 0.012, gain: 2.0 },
                { k: 'noise', at: 0.085, type: 'bandpass', f: 4500, q: 0.6, attack: 0.0003, decay: 0.008, gain: 1.2 },
                { k: 'noise', at: 0.085, type: 'bandpass', f: 8000, q: 0.8, attack: 0.0002, decay: 0.006, gain: 0.7 },
                { k: 'noise', at: 0.085, type: 'bandpass', f: 1000, q: 0.7, attack: 0.0006, decay: 0.01, gain: 0.7 },
                { k: 'noise', at: 0.085, type: 'bandpass', f: 400, q: 0.7, attack: 0.0008, decay: 0.012, gain: 0.9 },
                { k: 'noise', at: 0.085, type: 'bandpass', f: 250, q: 0.7, attack: 0.001, decay: 0.012, gain: 0.6 },
                { k: 'modes', at: 0.085, modes: [[2100, 0.008, 0.04], [3300, 0.006, 0.04], [5100, 0.005, 0.03]] }
            ],
            reverb: { rt60: 0.5, damp: 3500, mix: 0.08 },
            gain: 0.2
        },
        // Pushed forward: the bars slide, the bolt locks 85 ms in, very bright (8 kHz).
        m870PumpFwd: {
            layers: [
                { k: 'noise', at: 0, type: 'bandpass', f: 4000, q: 0.4, attack: 0.05, decay: 0.015, gain: 0.08 },
                { k: 'noise', at: 0.085, type: 'highpass', f: 4000, q: 0.7, attack: 0.0002, decay: 0.0015, gain: 0.45 },
                { k: 'noise', at: 0.085, type: 'bandpass', f: 2200, q: 0.6, attack: 0.0004, decay: 0.009, gain: 1.3 },
                { k: 'noise', at: 0.085, type: 'bandpass', f: 8000, q: 0.7, attack: 0.0002, decay: 0.008, gain: 1.2 },
                { k: 'noise', at: 0.085, type: 'bandpass', f: 1100, q: 0.7, attack: 0.0005, decay: 0.008, gain: 0.6 },
                { k: 'modes', at: 0.085, modes: [[2350, 0.007, 0.04], [4200, 0.005, 0.03], [7600, 0.005, 0.03]] }
            ],
            reverb: { rt60: 0.5, damp: 4000, mix: 0.08 },
            gain: 0.3
        },
        // A shell pushed past the latch into the tube: a bright click (8 kHz).
        m870ShellIn: {
            layers: [
                { k: 'noise', at: 0, type: 'highpass', f: 6000, q: 0.7, attack: 0.0002, decay: 0.0015, gain: 0.2 },
                { k: 'noise', at: 0, type: 'bandpass', f: 8000, q: 1.4, attack: 0.0002, decay: 0.006, gain: 1.3 },
                { k: 'noise', at: 0, type: 'bandpass', f: 2200, q: 0.7, attack: 0.0004, decay: 0.007, gain: 0.8 },
                { k: 'noise', at: 0, type: 'bandpass', f: 1000, q: 0.7, attack: 0.0005, decay: 0.006, gain: 0.4 },
                { k: 'noise', at: 0.002, type: 'lowpass', f: 250, q: 0.7, attack: 0.002, decay: 0.01, gain: 0.08 },
                { k: 'modes', at: 0, modes: [[7800, 0.004, 0.03], [2300, 0.005, 0.02]] }
            ],
            reverb: { rt60: 0.45, damp: 4000, mix: 0.06 },
            gain: 0.296
        },
        // The hull touching the loading port on its way in.
        m870ShellTouch: {
            layers: [
                { k: 'noise', at: 0, type: 'bandpass', f: 2200, q: 0.8, attack: 0.0004, decay: 0.004, gain: 0.4 },
                { k: 'noise', at: 0, type: 'bandpass', f: 8000, q: 0.8, attack: 0.0002, decay: 0.003, gain: 0.4 },
                { k: 'noise', at: 0, type: 'bandpass', f: 900, q: 0.7, attack: 0.0005, decay: 0.004, gain: 0.15 }
            ],
            reverb: { rt60: 0.4, damp: 3000, mix: 0.05 },
            gain: 0.3
        },
        // A shell dropped into the open port: a bright tick, then it settles on the lifter.
        m870PortDrop: {
            layers: [
                { k: 'noise', at: 0, type: 'highpass', f: 3500, q: 0.7, attack: 0.0002, decay: 0.0015, gain: 0.6 },
                { k: 'noise', at: 0, type: 'bandpass', f: 4200, q: 0.7, attack: 0.0003, decay: 0.005, gain: 0.9 },
                { k: 'noise', at: 0, type: 'bandpass', f: 2000, q: 0.7, attack: 0.0004, decay: 0.005, gain: 0.4 },
                { k: 'noise', at: 0.075, type: 'bandpass', f: 2500, q: 0.6, attack: 0.0004, decay: 0.006, gain: 0.7 },
                { k: 'thump', at: 0.075, f0: 160, f1: 110, sweep: 0.01, decay: 0.02, gain: 0.1 },
                { k: 'noise', at: 0.075, type: 'lowpass', f: 300, q: 0.7, attack: 0.001, decay: 0.012, gain: 0.35 }
            ],
            reverb: { rt60: 0.45, damp: 3000, mix: 0.06 },
            gain: 0.26
        },
        // The ejected hull landing: a hollow plastic tap and a bounce.
        hullDrop: {
            layers: [
                { k: 'noise', at: 0, type: 'bandpass', f: 1800, q: 1.5, attack: 0.0005, decay: 0.01, gain: 0.3 },
                { k: 'noise', at: 0, type: 'bandpass', f: 3600, q: 1.2, attack: 0.0004, decay: 0.008, gain: 0.2 },
                { k: 'noise', at: 0.09, type: 'bandpass', f: 1900, q: 1.5, attack: 0.0005, decay: 0.008, gain: 0.12 }
            ],
            reverb: { rt60: 0.45, damp: 3000, mix: 0.06 },
            gain: 0.23
        },
        // G17 foley, after the long showcase clip (its hall left out): a
        // polymer frame and magazine, a steel slide.
        // The release pressed and the magazine starting out: a bright click (1-8 kHz).
        g17MagRelease: {
            layers: [
                { k: 'noise', at: 0, type: 'highpass', f: 2500, q: 0.7, attack: 0.0002, decay: 0.0015, gain: 0.5 },
                { k: 'noise', at: 0, type: 'bandpass', f: 4000, q: 0.6, attack: 0.0003, decay: 0.004, gain: 0.8 },
                { k: 'noise', at: 0, type: 'bandpass', f: 2000, q: 0.7, attack: 0.0004, decay: 0.008, gain: 1.0 },
                { k: 'noise', at: 0, type: 'bandpass', f: 1000, q: 0.8, attack: 0.0005, decay: 0.005, gain: 0.5 },
                { k: 'noise', at: 0.018, type: 'lowpass', f: 150, q: 0.7, attack: 0.002, decay: 0.012, gain: 0.25 }
            ],
            reverb: { rt60: 0.4, damp: 2500, mix: 0.06 },
            gain: 0.13
        },
        // Empty, the magazine falling out of the grip: a dull polymer knock (125 Hz-1 kHz).
        g17MagDrop: {
            layers: [
                { k: 'noise', at: 0, type: 'bandpass', f: 450, q: 0.7, attack: 0.001, decay: 0.014, gain: 1.0 },
                { k: 'noise', at: 0, type: 'bandpass', f: 1000, q: 0.8, attack: 0.0006, decay: 0.008, gain: 0.5 },
                { k: 'noise', at: 0.002, type: 'lowpass', f: 300, q: 0.7, attack: 0.002, decay: 0.02, gain: 0.6 },
                { k: 'thump', at: 0.002, f0: 160, f1: 100, sweep: 0.015, decay: 0.025, gain: 0.08 },
                { k: 'noise', at: 0, type: 'bandpass', f: 2500, q: 0.8, attack: 0.0004, decay: 0.003, gain: 0.15 }
            ],
            reverb: { rt60: 0.45, damp: 2500, mix: 0.07 },
            gain: 0.19
        },
        // The magazine's lips knocking the well: a short bright tick (2-16 kHz).
        g17MagTouch: {
            layers: [
                { k: 'noise', at: 0, type: 'highpass', f: 6000, q: 0.7, attack: 0.0002, decay: 0.0015, gain: 0.4 },
                { k: 'noise', at: 0, type: 'bandpass', f: 3000, q: 0.7, attack: 0.0003, decay: 0.003, gain: 0.6 },
                { k: 'noise', at: 0, type: 'bandpass', f: 1500, q: 0.8, attack: 0.0004, decay: 0.003, gain: 0.25 }
            ],
            reverb: { rt60: 0.4, damp: 3000, mix: 0.05 },
            gain: 0.17
        },
        // Pushed into the grip: a click with a little low body.
        g17MagEnter: {
            layers: [
                { k: 'noise', at: 0, type: 'highpass', f: 4000, q: 0.7, attack: 0.0002, decay: 0.0015, gain: 0.35 },
                { k: 'noise', at: 0, type: 'bandpass', f: 2500, q: 0.7, attack: 0.0003, decay: 0.004, gain: 0.7 },
                { k: 'noise', at: 0, type: 'bandpass', f: 5000, q: 0.7, attack: 0.0003, decay: 0.003, gain: 0.4 },
                { k: 'noise', at: 0.002, type: 'bandpass', f: 250, q: 0.8, attack: 0.002, decay: 0.008, gain: 0.25 }
            ],
            reverb: { rt60: 0.4, damp: 2500, mix: 0.06 },
            gain: 0.17
        },
        // Seated: a bright clack (2-8 kHz) with some 1 kHz and a small thud.
        g17MagSeat: {
            layers: [
                { k: 'noise', at: 0, type: 'highpass', f: 3000, q: 0.7, attack: 0.0002, decay: 0.0015, gain: 0.5 },
                { k: 'noise', at: 0, type: 'bandpass', f: 4500, q: 0.6, attack: 0.0003, decay: 0.006, gain: 1.0 },
                { k: 'noise', at: 0, type: 'bandpass', f: 2200, q: 0.7, attack: 0.0004, decay: 0.006, gain: 0.8 },
                { k: 'noise', at: 0.0005, type: 'bandpass', f: 1000, q: 0.8, attack: 0.0006, decay: 0.006, gain: 0.45 },
                { k: 'noise', at: 0.001, type: 'bandpass', f: 250, q: 0.8, attack: 0.001, decay: 0.01, gain: 0.3 },
                { k: 'modes', at: 0, modes: [[2300, 0.004, 0.03], [4400, 0.003, 0.03]] }
            ],
            reverb: { rt60: 0.45, damp: 2500, mix: 0.07 },
            gain: 0.245
        },
        // The slide drawn to its stop: a 2-4 kHz scrape and clack, a low knock behind it.
        g17SlideBack: {
            layers: [
                { k: 'noise', at: 0, type: 'bandpass', f: 3000, q: 0.8, attack: 0.004, decay: 0.006, gain: 0.5 },
                { k: 'noise', at: 0.006, type: 'highpass', f: 3000, q: 0.7, attack: 0.0002, decay: 0.0015, gain: 0.4 },
                { k: 'noise', at: 0.006, type: 'bandpass', f: 3500, q: 0.6, attack: 0.0003, decay: 0.01, gain: 1.2 },
                { k: 'noise', at: 0.006, type: 'bandpass', f: 2000, q: 0.7, attack: 0.0004, decay: 0.01, gain: 0.9 },
                { k: 'noise', at: 0.006, type: 'bandpass', f: 1000, q: 0.8, attack: 0.0005, decay: 0.008, gain: 0.35 },
                { k: 'noise', at: 0.018, type: 'lowpass', f: 160, q: 0.7, attack: 0.002, decay: 0.012, gain: 0.2 },
                { k: 'modes', at: 0.006, modes: [[2600, 0.005, 0.03], [3900, 0.004, 0.03]] }
            ],
            reverb: { rt60: 0.45, damp: 3000, mix: 0.07 },
            gain: 0.2
        },
        // Let go and slamming home: the loudest reload sound, very bright
        // (4-8 kHz), with a low thud as the frame takes it.
        g17SlideHome: {
            layers: [
                { k: 'noise', at: 0, type: 'highpass', f: 4000, q: 0.7, attack: 0.0002, decay: 0.0015, gain: 0.8 },
                { k: 'noise', at: 0.002, type: 'bandpass', f: 7000, q: 0.7, attack: 0.0003, decay: 0.008, gain: 1.6 },
                { k: 'noise', at: 0.002, type: 'bandpass', f: 4000, q: 0.6, attack: 0.0003, decay: 0.008, gain: 1.4 },
                { k: 'noise', at: 0.002, type: 'bandpass', f: 1800, q: 0.7, attack: 0.0004, decay: 0.006, gain: 0.7 },
                { k: 'noise', at: 0.003, type: 'bandpass', f: 600, q: 0.7, attack: 0.0006, decay: 0.006, gain: 0.3 },
                { k: 'thump', at: 0.012, f0: 110, f1: 60, sweep: 0.015, decay: 0.03, gain: 0.08 },
                { k: 'modes', at: 0.002, modes: [[4100, 0.006, 0.04], [6300, 0.005, 0.04], [2500, 0.005, 0.03]] }
            ],
            reverb: { rt60: 0.5, damp: 3500, mix: 0.08 },
            gain: 0.15
        },
        // MP5 foley, after the same clip: a stamped steel receiver, a steel
        // magazine, the HK cocking lever.
        // The lever pulled back and flicked up into its notch: a steel clack
        // that rings on through 40 ms (0.5-8 kHz).
        mp5LeverLock: {
            layers: [
                { k: 'noise', at: 0, type: 'highpass', f: 3000, q: 0.7, attack: 0.0002, decay: 0.0015, gain: 0.5 },
                { k: 'noise', at: 0, type: 'bandpass', f: 4500, q: 0.6, attack: 0.0003, decay: 0.008, gain: 1.0 },
                { k: 'noise', at: 0, type: 'bandpass', f: 1000, q: 0.7, attack: 0.0004, decay: 0.012, gain: 0.9 },
                { k: 'noise', at: 0.004, type: 'bandpass', f: 8000, q: 0.8, attack: 0.0003, decay: 0.006, gain: 0.8 },
                { k: 'noise', at: 0.012, type: 'bandpass', f: 600, q: 0.7, attack: 0.002, decay: 0.015, gain: 0.5 },
                { k: 'modes', at: 0, modes: [[2300, 0.008, 0.03], [4100, 0.006, 0.03]] }
            ],
            reverb: { rt60: 0.5, damp: 3000, mix: 0.07 },
            gain: 0.16
        },
        // The paddle release: a short click centred on 1 kHz.
        mp5MagRelease: {
            layers: [
                { k: 'noise', at: 0, type: 'bandpass', f: 1000, q: 0.9, attack: 0.0004, decay: 0.006, gain: 1.2 },
                { k: 'noise', at: 0, type: 'bandpass', f: 2000, q: 0.8, attack: 0.0003, decay: 0.003, gain: 0.5 },
                { k: 'noise', at: 0, type: 'highpass', f: 3000, q: 0.7, attack: 0.0002, decay: 0.001, gain: 0.15 },
                { k: 'noise', at: 0.001, type: 'lowpass', f: 500, q: 0.7, attack: 0.001, decay: 0.006, gain: 0.2 }
            ],
            reverb: { rt60: 0.45, damp: 2500, mix: 0.06 },
            gain: 0.38
        },
        // The steel magazine pulled out of the well: a bright scrape and clack (1-8 kHz) over 40 ms.
        mp5MagOut: {
            layers: [
                { k: 'noise', at: 0, type: 'highpass', f: 5000, q: 0.7, attack: 0.0003, decay: 0.002, gain: 0.3 },
                { k: 'noise', at: 0.004, type: 'bandpass', f: 8000, q: 0.8, attack: 0.0003, decay: 0.006, gain: 0.9 },
                { k: 'noise', at: 0.004, type: 'bandpass', f: 2500, q: 0.6, attack: 0.0005, decay: 0.014, gain: 0.8 },
                { k: 'noise', at: 0.008, type: 'bandpass', f: 1000, q: 0.7, attack: 0.002, decay: 0.02, gain: 0.8 },
                { k: 'modes', at: 0.004, modes: [[2700, 0.01, 0.02], [5300, 0.008, 0.02]] }
            ],
            reverb: { rt60: 0.5, damp: 3000, mix: 0.07 },
            gain: 0.215
        },
        // The new one pushed into the well: a bright entry, then a 1 kHz scrape.
        mp5MagEnter: {
            layers: [
                { k: 'noise', at: 0, type: 'bandpass', f: 3000, q: 0.6, attack: 0.0004, decay: 0.008, gain: 0.6 },
                { k: 'noise', at: 0.004, type: 'bandpass', f: 8000, q: 0.8, attack: 0.0003, decay: 0.006, gain: 0.6 },
                { k: 'noise', at: 0.01, type: 'bandpass', f: 1100, q: 0.7, attack: 0.003, decay: 0.016, gain: 0.9 },
                { k: 'noise', at: 0.01, type: 'bandpass', f: 500, q: 0.8, attack: 0.003, decay: 0.012, gain: 0.25 }
            ],
            reverb: { rt60: 0.45, damp: 2500, mix: 0.07 },
            gain: 0.38
        },
        // Seated: a bright broadband click, then the magazine body's low thud.
        mp5MagSeat: {
            layers: [
                { k: 'noise', at: 0, type: 'highpass', f: 2000, q: 0.7, attack: 0.0002, decay: 0.0015, gain: 0.6 },
                { k: 'noise', at: 0, type: 'bandpass', f: 3000, q: 0.6, attack: 0.0003, decay: 0.004, gain: 0.9 },
                { k: 'noise', at: 0, type: 'bandpass', f: 7000, q: 0.7, attack: 0.0003, decay: 0.003, gain: 0.7 },
                { k: 'noise', at: 0, type: 'bandpass', f: 1200, q: 0.8, attack: 0.0004, decay: 0.004, gain: 0.6 },
                { k: 'noise', at: 0.004, type: 'bandpass', f: 400, q: 0.7, attack: 0.001, decay: 0.01, gain: 0.35 },
                { k: 'thump', at: 0.006, f0: 110, f1: 60, sweep: 0.015, decay: 0.03, gain: 0.14 },
                { k: 'noise', at: 0.006, type: 'lowpass', f: 200, q: 0.7, attack: 0.002, decay: 0.02, gain: 0.35 }
            ],
            reverb: { rt60: 0.5, damp: 2500, mix: 0.08 },
            gain: 0.3
        },
        // The palm slapping the lever out of its notch: a click, a 500 Hz
        // knock and a low thud as the bolt starts forward.
        mp5LeverSlap: {
            layers: [
                { k: 'noise', at: 0, type: 'highpass', f: 2500, q: 0.7, attack: 0.0002, decay: 0.0015, gain: 0.5 },
                { k: 'noise', at: 0, type: 'bandpass', f: 3500, q: 0.6, attack: 0.0003, decay: 0.004, gain: 0.8 },
                { k: 'noise', at: 0.002, type: 'bandpass', f: 500, q: 0.7, attack: 0.001, decay: 0.012, gain: 1.0 },
                { k: 'noise', at: 0.002, type: 'bandpass', f: 1000, q: 0.7, attack: 0.0008, decay: 0.01, gain: 0.7 },
                { k: 'thump', at: 0.008, f0: 120, f1: 65, sweep: 0.015, decay: 0.035, gain: 0.16 },
                { k: 'noise', at: 0.008, type: 'lowpass', f: 180, q: 0.7, attack: 0.003, decay: 0.025, gain: 0.4 }
            ],
            reverb: { rt60: 0.5, damp: 2500, mix: 0.08 },
            gain: 0.47
        },
        // The bolt running home and locking: bright (8 kHz) with 1 kHz, ringing on through 40 ms.
        mp5BoltHome: {
            layers: [
                { k: 'noise', at: 0, type: 'highpass', f: 5000, q: 0.7, attack: 0.0002, decay: 0.0015, gain: 0.4 },
                { k: 'noise', at: 0.004, type: 'bandpass', f: 8000, q: 0.7, attack: 0.0003, decay: 0.012, gain: 1.2 },
                { k: 'noise', at: 0.004, type: 'bandpass', f: 1000, q: 0.7, attack: 0.0006, decay: 0.016, gain: 1.0 },
                { k: 'noise', at: 0.004, type: 'bandpass', f: 3500, q: 0.6, attack: 0.0004, decay: 0.01, gain: 0.7 },
                { k: 'noise', at: 0.006, type: 'bandpass', f: 500, q: 0.7, attack: 0.001, decay: 0.012, gain: 0.35 },
                { k: 'modes', at: 0.004, modes: [[1700, 0.01, 0.03], [3900, 0.008, 0.03], [7200, 0.006, 0.03]] }
            ],
            reverb: { rt60: 0.5, damp: 3500, mix: 0.08 },
            gain: 0.17
        },
        // The hand closing on the handguard at the end: a polymer clack (1-8 kHz).
        mp5Grip: {
            layers: [
                { k: 'noise', at: 0, type: 'bandpass', f: 4000, q: 0.7, attack: 0.0003, decay: 0.005, gain: 0.8 },
                { k: 'noise', at: 0.002, type: 'bandpass', f: 1000, q: 0.7, attack: 0.0006, decay: 0.008, gain: 0.9 },
                { k: 'noise', at: 0.002, type: 'bandpass', f: 8000, q: 0.8, attack: 0.0003, decay: 0.004, gain: 0.5 },
                { k: 'noise', at: 0.004, type: 'bandpass', f: 450, q: 0.7, attack: 0.001, decay: 0.01, gain: 0.35 }
            ],
            reverb: { rt60: 0.45, damp: 2500, mix: 0.06 },
            gain: 0.33
        }
    };

    // A small seeded random source (mulberry32).
    function rng(seed) {
        let a = seed >>> 0 || 1;
        return () => {
            a = (a + 0x6d2b79f5) >>> 0;
            let t = a;
            t = Math.imul(t ^ (t >>> 15), t | 1);
            t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }
    // Biquad coefficients (RBJ cookbook); bandpass has 0 dB at the peak.
    function biquad(type, f, q, sr) {
        const w = 2 * Math.PI * Math.min(f, sr * 0.45) / sr, cs = Math.cos(w), al = Math.sin(w) / (2 * q);
        let b0, b1, b2;
        if (type === 'lowpass') { b0 = (1 - cs) / 2; b1 = 1 - cs; b2 = b0; }
        else if (type === 'highpass') { b0 = (1 + cs) / 2; b1 = -(1 + cs); b2 = b0; }
        else { b0 = al; b1 = 0; b2 = -al; }
        const a0 = 1 + al;
        return [b0 / a0, b1 / a0, b2 / a0, (-2 * cs) / a0, (1 - al) / a0];
    }
    function filter(x, c) {
        let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
        for (let i = 0; i < x.length; i++) {
            const y = c[0] * x[i] + c[1] * x1 + c[2] * x2 - c[3] * y1 - c[4] * y2;
            x2 = x1; x1 = x[i]; y2 = y1; y1 = y; x[i] = y;
        }
    }
    // Attack (linear) then an exponential fall, out to about -60 dB.
    const envLen = (attack, decay) => attack + decay * 7;
    const env = (t, attack, decay) => (t < attack ? t / attack : Math.exp(-(t - attack) / decay));

    function layerLen(L) {
        if (L.k === 'modes') return L.at + (L.attack || 0.0003) + Math.max(...L.modes.map(m => m[1])) * 7 + 0.001;
        return L.at + envLen(L.attack || 0.001, L.decay);
    }
    function addNoise(out, L, sr, rnd, jit) {
        const at = Math.round((L.at + jit) * sr), n = Math.ceil(envLen(L.attack, L.decay) * sr);
        const x = new Float32Array(n);
        for (let i = 0; i < n; i++) x[i] = rnd() * 2 - 1;
        const c = biquad(L.type, L.f * (0.97 + rnd() * 0.06), L.q, sr);
        for (let p = 0; p < (L.order || 1); p++) filter(x, c);
        for (let i = 0; i < n && at + i < out.length; i++) out[at + i] += x[i] * env(i / sr, L.attack, L.decay) * L.gain;
    }
    // Per take each mode's pitch moves by up to `spread` (a fraction, 0.02
    // unless given) and, with `pitch`, the whole layer's by up to that.
    function addModes(out, L, sr, rnd, jit) {
        const at = Math.round((L.at + jit) * sr), atk = L.attack || 0.0003, sp = L.spread === undefined ? 0.02 : L.spread;
        const pk = L.pitch ? 1 + (rnd() * 2 - 1) * L.pitch : 1;
        for (const [f0, decay, g] of L.modes) {
            const f = f0 * pk * (1 + (rnd() * 2 - 1) * sp), ph = rnd() * Math.PI * 2, n = Math.ceil((atk + decay * 7) * sr), w = 2 * Math.PI * f / sr;
            for (let i = 0; i < n && at + i < out.length; i++) out[at + i] += Math.sin(ph + w * i) * env(i / sr, atk, decay) * g;
        }
    }
    function addThump(out, L, sr, rnd, jit) {
        const at = Math.round((L.at + jit) * sr), atk = 0.001, n = Math.ceil(envLen(atk, L.decay) * sr), k = 0.97 + rnd() * 0.06;
        let ph = 0;
        for (let i = 0; i < n && at + i < out.length; i++) {
            const t = i / sr, f = (L.f1 + (L.f0 - L.f1) * Math.exp(-t / L.sweep)) * k;
            ph += 2 * Math.PI * f / sr;
            out[at + i] += Math.sin(ph) * env(t, atk, L.decay) * L.gain;
        }
    }
    // A four-line feedback delay network with damping in the loop.
    function addReverb(out, dry, R, sr) {
        if (R.hp) { dry = Float32Array.from(dry); filter(dry, biquad('highpass', R.hp, 0.7, sr)); }
        const lens = [0.0317, 0.0373, 0.0419, 0.0473].map(s => Math.round(s * sr));
        const fb = lens.map(n => Math.pow(10, -3 * (n / sr) / R.rt60));
        const lines = lens.map(n => new Float32Array(n)), pos = [0, 0, 0, 0], lp = [0, 0, 0, 0];
        const a = Math.exp(-2 * Math.PI * R.damp / sr), o = [0, 0, 0, 0];
        for (let i = 0; i < out.length; i++) {
            const x = i < dry.length ? dry[i] : 0;
            for (let j = 0; j < 4; j++) { const v = lines[j][pos[j]]; lp[j] = v * (1 - a) + lp[j] * a; o[j] = lp[j] * fb[j]; }
            // Hadamard mix keeps the energy.
            const h0 = 0.5 * (o[0] + o[1] + o[2] + o[3]), h1 = 0.5 * (o[0] - o[1] + o[2] - o[3]);
            const h2 = 0.5 * (o[0] + o[1] - o[2] - o[3]), h3 = 0.5 * (o[0] - o[1] - o[2] + o[3]);
            const h = [h0, h1, h2, h3];
            let y = 0;
            for (let j = 0; j < 4; j++) { lines[j][pos[j]] = x + h[j]; y += lines[j][pos[j]] * (j % 2 ? -1 : 1); pos[j] = (pos[j] + 1) % lens[j]; }
            out[i] += y * R.mix * 0.5;
        }
    }

    // A sound at sample rate `sr`: a Float32Array (null: no such sound).
    function render(name, sr = 48000, seed = 1) {
        const S = SOUNDS[name];
        if (!S) return null;
        const rnd = rng(seed * 7919 + name.length);
        let len = Math.max(...S.layers.map(layerLen)) + 0.004;
        if (S.reverb) len += S.reverb.rt60;
        const n = Math.ceil(len * sr), dry = new Float32Array(n);
        for (const L of S.layers) {
            const jit = L.at > 0.05 ? (rnd() - 0.5) * 0.01 : 0;
            (L.k === 'noise' ? addNoise : L.k === 'modes' ? addModes : addThump)(dry, L, sr, rnd, jit);
        }
        const g = S.gain === undefined ? 1 : S.gain;
        if (S.reverb) { const tail = new Float32Array(n); addReverb(tail, dry, S.reverb, sr); for (let i = 0; i < n; i++) dry[i] += tail[i]; }
        if (g !== 1) for (let i = 0; i < n; i++) dry[i] *= g;
        return dry;
    }

    return { render, has: name => !!SOUNDS[name], names: Object.keys(SOUNDS) };
})();
