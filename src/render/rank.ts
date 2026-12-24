// The distant ranks use the same six baked men as the nearest soldiers: their own stance, their own kneel.
// Section centres at a joint belong to that joint's bone, so the outline
// follows the knee, shoulder and elbow through the whole kneel.
import * as THREE from 'three';

type Section = [bone: number, x: number, y: number, z: number, width: number, depth: number];
type Joint = { a: [number, number, number]; b: [number, number, number] };

/** `joints`: limb rest positions, `map`: bone number in the baked texture for each of the 16 parts below */
export function distantRank(gear: 'shield' | 'cloak' | 'none', joints: Record<number, Joint>, map: number[]) {
  const positions: number[] = [], normals: number[] = [], bones: number[] = [], surfaces: number[] = [], indices: number[] = [];
  function profile(sides: number, rows: Section[]) {
    const base = positions.length / 3;
    for (let j = 0; j < rows.length; j++) {
      const [bone, x, y, z, w, d] = rows[j];
      const slope = (rows[Math.max(0, j - 1)][4] - rows[Math.min(rows.length - 1, j + 1)][4]) / Math.max(.08, 2 * w);
      for (let i = 0; i < sides; i++) {
        const a = (i + .5) * 2 * Math.PI / sides, c = Math.cos(a), s = Math.sin(a);
        positions.push(x + w * c, y, z + d * s);
        normals.push(c, slope, s);
        bones.push(map[bone], map[bone], 255, 0);
        surfaces.push(0, Math.round(150 + Math.max(0, s) * 62), j === rows.length - 1 ? 180 : 59, 0);
        if (!j) continue;
        const v = base + j * sides, k = (i + 1) % sides;
        indices.push(v + i - sides, v + i, v + k, v + i - sides, v + k, v + k - sides);
      }
    }
  }
  profile(6, [[0,0,.51,0,.27,.21],[0,0,.96,0,.18,.16],[1,0,1.38,0,.34,.18],[1,0,1.51,0,.20,.13]]);
  profile(5, [[2,0,1.47,0,.12,.11],[2,0,1.70,0,.16,.15],[2,0,1.83,0,.10,.09],[2,0,1.86,0,.005,.004]]);
  for (const b of [7,9]) profile(3, [[b+1,...joints[b+1].b,.09,.10],[b+1,...joints[b].b,.095,.095],[b,...joints[b].a,.13,.11]]);
  for (const b of [3,5]) profile(3, [[b+1,...joints[b+1].b,.075,.065],[b+1,...joints[b].b,.091,.09],[b,...joints[b].a,.14,.13]]);
  if (gear === 'cloak') profile(4, [[15,0,.36,-.26,.43,.05],[1,0,1.46,-.13,.34,.08]]);
  else if (gear === 'shield') profile(4, [[13,.39,.34,.26,.04,.03],[13,.39,.83,.26,.37,.11],[13,.39,1.24,.26,.34,.09]]);
  profile(3, [[14,-.36,-.08,.31,.021,.021],[14,-.36,3.09,.31,.021,.021],[14,-.36,3.32,.31,.054,.027],[14,-.36,3.62,.31,.003,.003]]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute('bone', new THREE.Uint8BufferAttribute(bones, 4));
  g.setAttribute('surf', new THREE.Uint8BufferAttribute(surfaces, 4));
  g.setIndex(indices); return g;
}
