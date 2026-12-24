// One view of the graves. The worn equipment on the graves and the equipment in
// the portrait are the same meshes. All transforms are relative to their graves.
import * as THREE from 'three';
import { LAYOUT } from '../core/types.ts';
import { CLASSES } from '../core/moves.ts';
import type { WeaponId } from '../rig/skeleton.ts';
import type { Game } from './flow.ts';
import { ARMS } from './text.ts';
import { ui } from './uiState.ts';
import { U } from '../render/shared.ts';
import { graveLight, looseEarth, portraitShade } from '../ui/graveLight.ts';
import { graveReach } from '../ui/grip.ts';
import { smooth } from './sim/math.ts';

type Command = number | 'left' | 'right' | 'ok' | 'back';
export const choice = {
  open: false, quiet: false, far: false, index: 0, hint: '', resting: false,
  send: (_: Command) => {},
  pick: (_x: number, _y: number, fallback: number) => fallback,
};
const graves = LAYOUT.weapons, middle = graves[1];
const eyeX = middle.x + 1.74, eyeZ = middle.z + 4.55, span = 8.85;
const pitch = -.31;
const view = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1,0,0),pitch);
const direction = new THREE.Euler(), aim = new THREE.Quaternion(), target = new THREE.Vector3();
const ideal = new THREE.Quaternion(), position = new THREE.Vector3();

function portraitDepth(i: number, aspect: number) {
  const shape = Math.max(.92, aspect / 2.16);
  return shape * (i === 1 ? 2.49 : i === 0 ? 1.99 : 1.42);
}

function offering(game: Game, id: WeaponId, i: number) {
  const node = game.p.world.weaponAnchor?.(id);
  if (!node) return;
  const home = node.position.clone(), rest = node.quaternion.clone(), size = node.scale.clone();
  const mesh = node.children[0] as THREE.Mesh | undefined;
  const metal = mesh?.material as THREE.MeshStandardMaterial | undefined;
  const colour = metal?.emissive?.clone();
  const shield = id === 'shield', left = id === 'bladeL', great = id === 'greatsword';
  // In the portrait, show the broad side and sight along the cutting edge.
  // Tip-to-pommel centred between heading and name. Cross the pair at the forte.
  const lean = shield ? -.11 : great ? .69 : left ? .54 : i === 0 ? -.25 : -.54;
  const offset = shield ? -.09 : i === 0 ? .32 : great ? 0 : left ? -.046 : .046;
  const centre = shield ? -.07 : i === 0 ? .40 : great ? .517 : left ? .225 : .30;
  const yaw = shield ? .39 : Math.PI / 2 - .06;
  const grave = graves[i];
  let lift = 0;
  return {
    i, id, node,
    reset() {
      lift = 0; node.scale.copy(size); node.position.copy(home); node.quaternion.copy(rest);
      if (colour && metal) metal.emissive.copy(colour);
    },
    pose(t: number, dt: number, focused: boolean, weight: number, aspect: number) {
      // Move along sight lines so the grips stay over the same graves on a wide phone.
      const portrait = portraitDepth(i, aspect);
      // Opens towards the lamp and never turns a blade's whole flat into shadow.
      const turn = shield ? Math.sin(t * 1.04 - .86) * .63 : .2 + Math.sin(t * 1.04 - .1) * .56;
      lift = THREE.MathUtils.clamp(lift + (focused ? dt / (great ? .34 : .28) : -dt / .19), 0, 1);
      const k = smooth(0, 1, lift) * weight;
      const prominence = smooth(0,1,lift) ** .72;
      // Keep every displayed point clear of the earth, even behind the
      // highest cairn. Project the distant rack at the same apparent size.
      const scaledDepth = THREE.MathUtils.lerp(great ? 4.95 : i === 0 ? 3.91 : 2.88, portrait, prominence);
      const d = Math.min(3.9,scaledDepth), scale = d / scaledDepth;
      node.scale.copy(size).multiplyScalar(1 + (scale - 1) * weight);
      const leanNow = great ? THREE.MathUtils.lerp(.33,lean,prominence) : lean;
      ideal.setFromEuler(direction.set(shield ? -.05 : Math.PI, yaw + turn * prominence, leanNow, 'ZXY'));
      const selected = ((i - 2) * .19 + (1 - i) * .022);
      const shown = THREE.MathUtils.lerp((i - 2) * .19, selected, prominence) * span;
      target.set(0,-centre,0).applyQuaternion(ideal).multiplyScalar(scale);
      target.x += shown * d / 4.45 + offset * scale;
      target.y -= (-.013 + (great ? .19 : .36) * (1 - prominence)) * scale;
      target.z -= d;
      target.applyQuaternion(view);
      target.x += eyeX - grave.x; target.y += 2.74; target.z += eyeZ - grave.z;
      ideal.premultiply(view);
      node.position.copy(home).lerp(target, weight);
      node.position.y += .13 * Math.sin(lift * Math.PI) * weight;
      node.quaternion.copy(rest).slerp(ideal, weight);
      if (metal && colour) {
        // A warm bounce off the water keeps the flat legible as it turns
        // away from the lamp. Keep the highlight itself directional.
        const bounce = smooth(-.05,.74,-turn);
        const a = (shield ? .03 : .04) * (weight-k)
          + (shield ? .008 : .006 + .03*bounce) * k;
        metal.emissive.setRGB(colour.r+a, colour.g+a*.78, colour.b+a*.51);
      }
    },
  };
}

export class Choosing {
  private arms: NonNullable<ReturnType<typeof offering>>[] = [];
  private game: Game;
  private reach: ReturnType<typeof graveReach>;
  private shade: ReturnType<typeof portraitShade>;
  private earth: ReturnType<typeof looseEarth>;
  private beams: ReturnType<typeof graveLight>;
  private cloak?: THREE.Object3D;
  private lamp?: THREE.PointLight;
  private lit = false;
  private lampHome = new THREE.Vector3();
  private lampColour = new THREE.Color();
  private lightX = middle.x;
  private away = true;
  private t = 0;
  private out = 0;
  private taking = false;
  private atFire = false;
  private trial = 0;
  private tried = false;
  private held = false;
  private waitForNeutral = false;
  constructor(game: Game) {
    this.game = game;
    this.reach = graveReach(game.p.player);
    this.earth = looseEarth(game.p.stage);
    this.beams = graveLight(game.p.stage);
    this.shade = portraitShade(game.p.stage);
    const scene = game.p.stage.scene;
    this.cloak = scene.getObjectByName('cloth-cloak');
    // The watchfire is well outside its attenuation radius here. Use its
    // existing light slot so entering the field never recompiles a shader.
    scene.traverse(o => {
      if (o instanceof THREE.PointLight && Math.abs(o.position.z - LAYOUT.fire.z) < .1) {
        this.lamp = o; this.lampHome.copy(o.position); this.lampColour.copy(o.color);
      }
    });
    ARMS.forEach(({ id }, i) => {
      const c = CLASSES[id];
      for (const w of [c.right, c.left]) if (w) {
        const arm = offering(game, w, i);
        if (arm) this.arms.push(arm);
      }
    });
    choice.send = cmd => this.command(cmd);
    // The greatsword can cross the column boundary. Direct hits on the steel
    // take precedence over the generous column targets and the gap between them.
    const ray = new THREE.Raycaster(), cursor = new THREE.Vector2();
    const hits: THREE.Intersection[] = [];
    choice.pick = (x, y, fallback) => {
      if (!choice.open || y > .80 || this.t < .72) return fallback;
      ray.setFromCamera(cursor.set(x * 2 - 1, 1 - y * 2), game.p.stage.camera);
      let best = Infinity, found = fallback;
      for (const arm of this.arms) {
        hits.length = 0;
        ray.intersectObject(arm.node, true, hits);
        if (hits.length && hits[0].distance < best) { best = hits[0].distance; found = arm.i; }
      }
      return found;
    };
  }

  reset() {
    choice.open = choice.quiet = choice.resting = this.taking = false;
    this.away = true; choice.far = false; choice.hint = ''; this.out = this.trial = 0;
    this.shade(0,0,0); this.earth(this.arms,-1,0,0);
    this.game.p.player.root.visible = true;
    for (const arm of this.arms) arm.reset();
  }

  approach(near: boolean, use: boolean) {
    const g = this.game, p = g.sim.player;
    if (!near && Math.hypot(p.x - middle.x, p.z - middle.z) > 4.6) this.away = true;
    if (near && (use || (!g.cls && this.away))) { this.open(false); return true; }
    return false;
  }

  private open(fire: boolean) {
    const g = this.game, input = g.p.input;
    this.atFire = fire; this.away = false; this.t = this.out = 0;
    choice.index = Math.max(0, ARMS.findIndex(a => a.id === g.cls));
    choice.open = choice.quiet = true; choice.resting = false; choice.hint = '';
    this.held = Math.abs(input.mx) > .4;
    input.menuOpen = true; input.wantLock = false; input.release(); input.map.clear(); input.nav.length = 0;
    g.sim.player.control = false; g.lockOn = false; g.read = -1;
    ui.banner = ui.item = ui.prompt = ui.message = null;
    g.p.world.setWeaponTaken(null); g.snd('uiSelect');
  }

  private command(cmd: Command) {
    const g = this.game, p = g.sim.player, input = g.p.input;
    if (g.paused) return;
    if (!choice.open) {
      if (choice.resting && g.sit === 2 && cmd === 'ok') this.open(true);
      return;
    }
    if (cmd !== 'ok' && cmd !== 'back') {
      const next = typeof cmd === 'number' ? cmd : (choice.index + (cmd === 'left' ? 2 : 1)) % 3;
      if (choice.index !== next) { choice.index = next; g.snd('uiMove'); }
      return;
    }
    choice.open = false; input.map.clear(); input.menuOpen = false;
    input.wantLock = true; void input.take(); g.snd(cmd === 'ok' ? 'uiSelect' : 'uiBack');
    const id = ARMS[choice.index].id, take = cmd === 'ok' && g.cls !== id;
    g.p.world.setWeaponTaken(g.cls);
    if (this.atFire) {
      if (take) g.take(id);
      this.reset(); this.waitForNeutral = true; return;
    }
    if (!take) { this.out = Math.max(.001, .58 * Math.min(1, this.t / .74)); p.control = true; return; }
    // Cut on the reach. Set stance before play so the clip attaches the right
    // pair of props, but leave the grave occupied until the hand actually closes.
    const grave = graves[choice.index];
    this.taking = true; this.t = 0; this.shade(0,0,0); this.earth(this.arms,-1,0,0);
    for (const arm of this.arms) arm.reset();
    p.x = grave.x + (id === 'sns' ? .16 : id === 'tb' ? .025 : -.11);
    p.z = grave.z + (id === 'sns' ? .69 : id === 'tb' ? .73 : .53); p.yaw = Math.PI;
    p.setClass(id); p.script('takeWeapon', .12);
    g.cam.snap(p.x, p.z, Math.PI + .48); g.cam.stopShot(0);
    g.p.dress.resetCloth?.();
  }

  // Called before the normal menu consumes navigation edges.
  navigate() {
    const g = this.game, input = g.p.input;
    if (this.held && Math.abs(input.mx) < .35) this.held = false;
    for (const n of input.nav) {
      if (n === 'left' || n === 'right') {
        if (!this.held || input.device !== 'pad') this.command(n);
      } else if (n === 'back' || n === 'ok') { this.command(n); break; }
    }
    input.nav.length = 0; input.lookX = input.lookY = 0;
  }

  step() {
    if (choice.open) return true;
    if (this.out > 0) return true;
    if (!this.taking) return false;
    const g = this.game, p = g.sim.player;
    if (!p.scripted) {
      if (g.cls !== p.cls) g.take(ARMS[choice.index].id);
      p.end(.2); p.control = true; choice.quiet = this.taking = false; this.tried = false; this.trial = g.time + 7;
    }
    return true;
  }

  contact() {
    if (this.taking) this.reach.solve(this.arms,choice.index,this.game.sim.player.run?.t ?? 0);
  }

  rest(use: boolean) {
    const g = this.game;
    choice.resting = !!g.cls;
    if (Math.abs(g.p.input.mx) < .35) this.waitForNeutral = false;
    if (choice.resting && !use && !this.waitForNeutral && Math.abs(g.p.input.mx) > .6) this.open(true);
  }

  light() {
    const lamp = this.lamp, g = this.game;
    // The arena is black water and needs the fill. The road is not.
    U.unkLift.value = 1.65 - .85 * smooth(24, 32, g.sim.player.z);
    this.beams(g.time, choice.open ? .32 : !g.cls && !this.taking && (g.state === 'field' || g.state === 'wake') ? 1.8 : 0);
    if (!lamp) return;
    const distance = Math.abs(g.sim.player.z - middle.z);
    if (!choice.open && (distance > 10 || g.state !== 'field' && g.state !== 'wake')) {
      if (this.lit) {
        lamp.position.copy(this.lampHome); lamp.color.copy(this.lampColour); this.lit = false;
      }
      return;
    }
    this.lit = true;
    const active = choice.open || this.taking;
    const focus = active ? graves[choice.index] : middle;
    this.lightX += (focus.x - this.lightX) * .24;
    lamp.color.setRGB(1,.77,.46);
    lamp.position.set(choice.open ? 5.48 : this.lightX + .72, choice.open ? 4.45 : active ? 2.6 : 1.92, middle.z + (choice.open ? 4.88 : 1.18));
    // It is there for the weapons. A man standing beside it must not burn out,
    // so it falls with the square of his distance.
    const P = g.sim.player, near = Math.hypot(lamp.position.x - P.x, lamp.position.y - 1.35, lamp.position.z - P.z);
    const spare = choice.open ? 1 : Math.min(1, Math.max(.08, (near / 3.2) ** 2));
    lamp.intensity = (choice.open ? choice.index === 2 ? 95 : 135 : active ? 22 : 32) * spare * (choice.open ? 1 : 1 - smooth(6,10,distance));
  }

  present(dt: number) {
    const g = this.game, p = g.sim.player, c = g.p.stage.camera;
    if (g.sit !== 2 || p.run?.name !== 'sitIdle') choice.resting = false;
    choice.far = g.state === 'field' && p.z > 30;
    if (g.state !== 'field') { choice.hint = ''; return; }
    if (p.run?.tag === 'attack' && this.trial > g.time) { this.trial = g.time; this.tried = true; }
    const active = choice.open || this.out > 0;
    choice.hint = active || this.taking || !p.control || ui.message || ui.prompt && !g.cls ? ''
      : !g.cls ? p.z < middle.z ? 'Return to the three graves to choose a weapon' : 'Approach the three graves to choose a weapon'
      : (ui.prompt && g.spot?.kind !== 'cairn') ? '' : g.time < this.trial ? 'practice'
      : this.tried && this.trial && g.time < this.trial + 4 && p.z > 58 ? 'technique'
      : this.trial && g.time < this.trial + 9 && p.z > 39 ? 'Follow the path to the Watchfire' : '';
    if (active) {
      if (choice.open) this.t += dt;
      const k = this.atFire ? 1 : choice.open ? smooth(0, .74, this.t) : smooth(0, .58, this.out);
      p.actor.root.visible = k < .32;
      if (this.cloak) this.cloak.visible = p.actor.root.visible;
      const grade = g.p.stage.grade;
      grade.dof = .105 * k;
      grade.focus = portraitDepth(choice.index, c.aspect);
      position.set(eyeX, 2.74, eyeZ);
      c.position.lerp(position, k); c.quaternion.slerp(view, k);
      c.fov = THREE.MathUtils.lerp(c.fov, THREE.MathUtils.radToDeg(2 * Math.atan(span / (8.90 * c.aspect))), k);
      c.updateProjectionMatrix();
      this.shade(choice.index,k,4.12);
      g.p.stage.focus.set(middle.x, 0, middle.z);
      for (const arm of this.arms) arm.pose(this.t, dt, choice.open && arm.i === choice.index, k, c.aspect);
      this.earth(this.arms,choice.open ? choice.index : -1,dt,k);
      if (this.out > 0 && (this.out -= dt) <= 0) { for (const arm of this.arms) arm.reset(); this.shade(0,0,0); this.earth(this.arms,-1,0,0); p.actor.root.visible = true; choice.quiet = false; }
    } else if (this.taking) {
      const t = p.run?.t ?? 0, grave = graves[choice.index], id = ARMS[choice.index].id;
      p.actor.root.visible = true;
      if (t >= .68 && g.cls !== id && p.actor.weaponObject(CLASSES[id].right).visible) g.take(id);
      this.reach.present(this.arms,choice.index);
      // Hold the hands and the buried edge in profile, then release the camera.
      const k = 1 - smooth(1.02, 1.98, t);
      g.p.stage.grade.focus = 2.21; g.p.stage.grade.dof = .29 * k;
      position.set(grave.x + 1.77, 1.22 + t * .25, grave.z + 1.70 + .22 * t);
      target.set(grave.x, (id === 'gs' ? 1.17 : .90) + .23 * smooth(.7, 1.34, t), grave.z + .40);
      const q = aim.copy(c.quaternion);
      c.position.lerp(position, k); c.lookAt(target); c.quaternion.slerp(q, 1 - k);
      c.fov = THREE.MathUtils.lerp(c.fov, 42, k); c.updateProjectionMatrix();
    }
  }
}
