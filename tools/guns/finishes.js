// Only for tools/bake_guns.cjs: the guns' finishes as flat colours, by the
// name the builders ask for (Materials.gun). A little lighter than the real
// thing, so a black rifle still reads on the dark floor from above.
const Materials = (() => {
    const FINISH = {
        metal: 0x7a7e86, blued: 0x5c6068, black: 0x43464d, tan: 0x9a8459, olive: 0x5c6644, bakelite: 0xb0562a, plum: 0x7a3324,
        akBlack: 0x4a4d53, steel: 0xa9afb8, brass: 0xe0b45e, hull: 0xb83226, lens: 0x2a4a6e, wood: 0xa8703c, walnut: 0x8a5a34,
        anodBlack: 0x4b4f58, nitride: 0x5a5e66, nickel: 0xc2c6cc, rubber: 0x35363b, fiber: 0xff6a20, slide: 0x646872, stipple: 0x3f4147,
        paint: 0xf0ede4, copper: 0xc98050
    };
    const cache = {};
    const gun = name => cache[name] || (cache[name] = Object.assign(new THREE.MeshBasicMaterial({ color: FINISH[name] ?? FINISH.metal }), { name }));
    return { gun, GUN_TILE: 0.1, FINISH };
})();
