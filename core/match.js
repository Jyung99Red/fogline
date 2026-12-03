// An online match: a few rounds, one map each in gameConfig.mapOrder (small,
// medium, large). Each round the side left standing wins it; the first side
// to match.wins round wins takes the match. With no such side after
// match.rounds rounds, the most round wins, then kills, then damage decide.
// A side is a slot in free-for-all and a team in 2v2 (slots 0-1 against
// 2-3), the same number as the soldiers' `team`. No DOM.
const Match = (() => {
    const C = () => gameConfig.match;
    const sideOf = (mode, slot) => (mode === 'duo' ? (slot < 2 ? 0 : 1) : slot);

    // slots: four { kind: 'human' | 'ai' | 'empty', name }.
    function create(mode, slots) {
        const sides = [];
        slots.forEach((s, slot) => {
            if (!s || s.kind === 'empty') return;
            const id = sideOf(mode, slot);
            let side = sides.find(x => x.id === id);
            if (!side) sides.push(side = { id, slots: [], wins: 0, kills: 0, damage: 0 });
            side.slots.push(slot);
        });
        return { mode, sides, round: 0, rounds: [], done: false, champion: null };
    }
    const mapFor = round => gameConfig.mapOrder[round % gameConfig.mapOrder.length];
    // Enough sides to play: at least two.
    const playable = (mode, slots) => create(mode, slots).sides.length >= 2;

    // A round is over. winner: the side left standing (-1: nobody); units:
    // [{ team, kills, damage }] of every soldier in it.
    function record(m, { winner, units }) {
        if (m.done) return m;
        const side = m.sides.find(s => s.id === winner);
        if (side) side.wins++;
        for (const u of units) {
            const s = m.sides.find(x => x.id === u.team);
            if (s) { s.kills += u.kills || 0; s.damage += u.damage || 0; }
        }
        m.rounds.push({ map: mapFor(m.round), winner: side ? winner : -1 });
        m.round++;
        const clinched = m.sides.find(s => s.wins >= C().wins);
        if (clinched || m.round >= C().rounds) { m.done = true; m.champion = (clinched || standings(m)[0]).id; }
        return m;
    }
    // The sides, best first.
    function standings(m) {
        return [...m.sides].sort((a, b) => b.wins - a.wins || b.kills - a.kills || b.damage - a.damage || a.id - b.id);
    }
    return { sideOf, create, mapFor, playable, record, standings };
})();
