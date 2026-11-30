// Darkness outside your sight. The view draws what the local team sees
// into a top-down texture (white = seen); every world material is patched
// to look itself up there by world position and fade to a dim, cold,
// desaturated tone where it is not seen. The same patch tints the ground
// outside the safe zone red.
const VisShader = (() => {
    const uniforms = {
        uVis: { value: null },
        uMapSize: { value: 64 },
        uDark: { value: 0.3 },
        uZone: { value: new THREE.Vector3(32, 32, 999) },
        uTime: { value: 0 }
    };
    const DECL = `
        varying vec3 vVisPos;
        uniform sampler2D uVis; uniform float uMapSize; uniform float uDark;
        uniform vec3 uZone; uniform float uTime; uniform float uVisMin;
    `;
    const FRAG = `
        {
            vec2 vuv = vec2(vVisPos.x / uMapSize, 1.0 - vVisPos.z / uMapSize);
            float vis = max(texture2D(uVis, vuv).r, uVisMin);
            vec3 c = gl_FragColor.rgb;
            float l = dot(c, vec3(0.299, 0.587, 0.114));
            vec3 dark = mix(vec3(l), c, 0.3) * vec3(0.72, 0.82, 1.0) * uDark;
            c = mix(dark, c, vis);
            float zd = length(vVisPos.xz - uZone.xy) - uZone.z;
            if (zd > 0.0) {
                float stripe = 0.5 + 0.5 * sin((vVisPos.x + vVisPos.z) * 1.6 - uTime * 2.5);
                float k = clamp(zd * 0.6, 0.0, 1.0) * (0.75 + 0.25 * stripe);
                c = mix(c, c * vec3(1.35, 0.4, 0.45) + vec3(0.07, 0.0, 0.015), k);
            }
            gl_FragColor.rgb = c;
        }
    `;
    // Patch a built-in material in place; `visMin` keeps it at least that lit.
    function patch(mat, visMin = 0) {
        mat.onBeforeCompile = shader => {
            Object.assign(shader.uniforms, uniforms);
            shader.uniforms.uVisMin = { value: visMin };
            shader.vertexShader = 'varying vec3 vVisPos;\n' + shader.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
                vec4 visWp = vec4(transformed, 1.0);
                #ifdef USE_INSTANCING
                    visWp = instanceMatrix * visWp;
                #endif
                vVisPos = (modelMatrix * visWp).xyz;`);
            shader.fragmentShader = DECL + shader.fragmentShader.replace('#include <opaque_fragment>', '#include <opaque_fragment>\n' + FRAG);
        };
        mat.customProgramCacheKey = () => 'vis' + visMin;
        return mat;
    }
    const lambert = (params, visMin) => patch(new THREE.MeshLambertMaterial(params), visMin);
    return { uniforms, patch, lambert };
})();
