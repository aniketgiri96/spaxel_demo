import * as THREE from 'three';
import { PALETTE } from './palette';

/**
 * Instanced cube shader. Each instance is either a solid, lit cube (aFill = 1) or an outline-only
 * cube (aFill = 0). Depth is written, so cells never blend into a translucent pile.
 *
 * `uProbe` is the world point under the cursor: cells near it glow, so the scene reacts wherever the
 * pointer goes without rebuilding any instance data.
 */
export function createCellMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: true,
    side: THREE.FrontSide,
    uniforms: {
      uHighlight: { value: new THREE.Color(PALETTE.highlighter) },
      uProbe: { value: new THREE.Vector3() },
      /** Radius of the cursor highlight in mm; 0 switches it off. */
      uProbeRadius: { value: 0 },
      /** 1 = draw each cell as a lit sphere (splat view) instead of a cube. */
      uSplat: { value: 0 },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aColor;
      attribute float aAlpha;
      attribute float aFill;
      varying vec3 vLocal;
      varying vec3 vView;
      varying vec3 vWorld;
      varying vec3 vColor;
      varying float vAlpha;
      varying float vFill;
      varying vec3 vRo;
      void main() {
        vLocal = position;
        vColor = aColor;
        vAlpha = aAlpha;
        vFill = aFill;
        // Camera position in the instance's local cube space (instances are axis-aligned, uniformly scaled).
        vRo = (cameraPosition - instanceMatrix[3].xyz) / instanceMatrix[0][0];
        vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vWorld = world.xyz;
        vec4 mv = viewMatrix * world;
        vView = mv.xyz;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uHighlight;
      uniform vec3 uProbe;
      uniform float uProbeRadius;
      uniform float uSplat;
      varying vec3 vRo;
      varying vec3 vLocal;
      varying vec3 vView;
      varying vec3 vWorld;
      varying vec3 vColor;
      varying float vAlpha;
      varying float vFill;
      void main() {
        if (uSplat > 0.5) {
          // Sphere impostor: intersect the view ray with a sphere inscribed in the instance cube.
          vec3 rd = normalize(vLocal - vRo);
          float b = dot(vRo, rd);
          float h = b * b - (dot(vRo, vRo) - 0.25);
          if (h < 0.0 || vAlpha < 0.03) discard;
          vec3 n = normalize(vRo + rd * (-b - sqrt(h)));
          float lit = max(dot(n, normalize(vec3(0.35, 0.8, 0.5))), 0.0);
          float rim = pow(1.0 - max(dot(n, -rd), 0.0), 3.0);
          vec3 c = vColor * (0.34 + 0.78 * lit) + vec3(0.55, 0.75, 1.0) * rim * 0.12;
          float d = distance(vWorld, uProbe);
          if (uProbeRadius > 0.0) c = mix(c, uHighlight, 0.6 * (1.0 - smoothstep(uProbeRadius * 0.5, uProbeRadius, d)));
          gl_FragColor = vec4(c, vAlpha);
          #include <colorspace_fragment>
          return;
        }
        vec3 a = abs(vLocal) * 2.0;
        float hi = max(a.x, max(a.y, a.z));
        float lo = min(a.x, min(a.y, a.z));
        float mid = a.x + a.y + a.z - hi - lo;
        float w = fwidth(mid) * 1.4;
        float edge = smoothstep(1.0 - w, 1.0, mid);
        float alpha = vAlpha * mix(vFill, 1.0, edge);
        if (alpha < 0.03) discard;
        vec3 n = normalize(cross(dFdx(vView), dFdy(vView)));
        float lit = max(dot(n, normalize(vec3(0.35, 0.7, 0.62))), 0.0);
        vec3 face = vColor * (0.5 + 0.5 * lit);
        float glow = uProbeRadius > 0.0 ? 1.0 - smoothstep(0.35 * uProbeRadius, uProbeRadius, distance(vWorld, uProbe)) : 0.0;
        face = mix(face, uHighlight, glow * 0.6 * vFill);
        vec3 line = mix(vColor * 1.25, vColor * 0.42, vFill);
        gl_FragColor = vec4(mix(face, line, edge), alpha);
        #include <colorspace_fragment>
      }
    `,
  });
}
