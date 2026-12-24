import * as THREE from 'three';
import { WEAPONS, type WeaponId } from '../rig/skeleton.ts';
import { LAYOUT, type Stage } from '../core/types.ts';

// Three banks of dust moving through the suspended silt. One draw,
// no texture, only visible on the approach. The feet sit on the burial mounds.
export function graveLight(stage: Stage) {
  const time = { value: 0 }, strength = { value: 0 };
  const mat = new THREE.ShaderMaterial({
    transparent:true, depthWrite:false, blending:THREE.AdditiveBlending,
    uniforms: { time, strength },
    vertexShader: `
      varying vec2 p; varying float seed;
      void main(){
        seed = float(gl_InstanceID)*7.71;
        p=uv;
        vec4 q=modelViewMatrix*instanceMatrix*vec4(0.,0.,0.,1.);
        q.xy+=vec2(position.x*1.78+uv.y*(.21+.09*sin(seed)),uv.y*(2.43+.27*cos(seed)));
        gl_Position=projectionMatrix*q;
      }`,
    fragmentShader: `
      varying vec2 p; varying float seed;
      uniform float time, strength;
      float hash(float a) { return fract(sin(a*117.13+seed)*873.1); }
      void main(){
        float x=p.x-.5,y=p.y;
        float fall=smoothstep(.0,.08,y)*(1.-smoothstep(.16,1.,y));
        float w=x+.014*sin(y*7.+seed+time*.3)+.018*sin(y*12.-time*.4);
        float smoke=.86+.14*sin(w*26.+y*11.+seed-time*.58);
        float ray=(.20*exp(-w*w*47.)+.18*exp(-w*w*280.))*smoke;
        ray+=.064*exp(-pow(abs(w-.085+.05*y),2.)*360.);
        float glint=0.;
        for(int j=0;j<11;j++){
          float a=float(j)+1.,age=fract(time*(.11+.08*hash(a))+hash(a+61.));
          vec2 mote=vec2((hash(a+8.)-.5)*.35+.04*sin(a+age*6.),age*.88);
          vec2 d=(vec2(x,y)-mote)*vec2(1.,1.24);
          float r=dot(d,d);
          glint+=(.38*exp(-r*3900.)+.10*exp(-r*510.))*sin(age*3.14);
        }
        gl_FragColor=vec4(vec3(1.,.57,.23)*(ray*fall+glint),strength);
      }`,
  });
  const beams = new THREE.InstancedMesh(new THREE.PlaneGeometry(), mat, 3);
  beams.name='grave-light'; beams.frustumCulled=false;
  LAYOUT.weapons.forEach((g,i)=>beams.setMatrixAt(i,new THREE.Matrix4().makeTranslation(g.x,.13,g.z+.2)));
  stage.scene.add(beams);
  return (t:number, power:number) => {
    time.value=t; strength.value=power;
    beams.visible=power>0 || t===0;
  };
}

// Let the exposure fall off behind the steel. This graduated negative fill
// sits just behind the selected mesh, so neither edge nor hilt is darkened.
export function portraitShade(stage: Stage) {
  const amount = { value: 0 }, centre = { value: .31 };
  const material = new THREE.ShaderMaterial({
    transparent:true, depthWrite:false,
    uniforms:{ amount, centre },
    vertexShader:`
      varying vec2 uvp;
      void main(){
        uvp=uv;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      varying vec2 uvp;
      uniform float amount, centre;
      void main(){
        vec2 p=uvp-vec2(centre,.5);
        float stop=1.-smoothstep(.48,1.,length(p*vec2(3.,1.6)));
        gl_FragColor=vec4(.002,.002,.003,amount*(.17+.38*stop)*smoothstep(.15,.32,uvp.y));
      }`,
  });
  const shade = new THREE.Mesh(new THREE.PlaneGeometry(),material);
  shade.name='portrait-shade'; shade.frustumCulled=false;
  stage.scene.add(shade);
  return (i:number, power:number, depth:number) => {
    shade.visible = power > 0;
    if (!shade.visible) return;
    const camera = stage.camera;
    amount.value=power; centre.value=.15+.16*i;
    const h = 2 * depth * Math.tan(THREE.MathUtils.degToRad(camera.fov*.5));
    shade.position.copy(camera.position); shade.quaternion.copy(camera.quaternion);
    shade.translateZ(-depth); shade.scale.set(camera.aspect*h,h,1);
  };
}


// Silt detaches along the buried third of the cutting edge. Take each birth
// position once, in world space, so turning the blade will not turn the fall.
export function looseEarth(stage: Stage) {
  const material = new THREE.ShaderMaterial({
    vertexShader: `
      varying float light;
      void main(){
        vec3 n=normalize(mat3(instanceMatrix)*normal);
        light=.14+.86*max(dot(n,vec3(.65,.74,.17)),0.);
        gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);
      }`,
    fragmentShader: `
      varying float light;
      void main(){ gl_FragColor=vec4(vec3(.24,.122,.046)*light,1.); }`,
  });
  const soil = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1), material, 28);
  soil.name='grave-silt'; soil.frustumCulled=false; soil.visible=false;
  soil.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.86,.76), new THREE.ShaderMaterial({
    transparent:true, depthWrite:false,
    vertexShader:`
      varying vec2 p;
      void main(){p=uv-.5; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`
      varying vec2 p;
      void main(){
        vec2 u=p*vec2(1.9,2.);
        gl_FragColor=vec4(.004,.003,.002,.46*exp(-dot(u,u)*5.));
      }`,
  }));
  shadow.name='steel-shadow'; shadow.visible=false; shadow.rotation.set(-Math.PI/2,0,-.29);
  stage.scene.add(soil,shadow);
  const grain = Array.from({length:soil.count}, () => new THREE.Vector3());
  const bit = new THREE.Object3D();
  let time=0, active=-1;
  const noise = (i:number) => THREE.MathUtils.euclideanModulo(Math.sin(i*21.18)*1389.384,1);
  return (arms: {i:number; id:WeaponId; node:THREE.Object3D}[], index:number, dt:number, entry:number) => {
    if (active!==index) { active=index; time=0; }
    soil.visible=false; shadow.visible=false;
    if (index<0) return;
    let right, left;
    for (const arm of arms) if (arm.i===index) {
      if (!right) right=arm; else left=arm;
    }
    if (!right) return;
    right.node.getWorldPosition(shadow.position);
    shadow.position.y=.091; shadow.position.x-=.36; shadow.position.z-=.51;
    shadow.visible=entry>.36;
    if (entry<.48 || time>1.1) return;
    const old=time; time+=dt;
    let count=0;
    for (let i=0;i<grain.length;i++) {
      const born=.066+noise(i+3)*.28, t=time-born;
      if(t<0 || t>.72) continue;
      const arm=left && (i&1) ? left : right;
      const a=grain[i], r=noise(i+59);
      if(old<born) {
        const shield=arm.id==='shield';
        const y=shield ? -.27 : WEAPONS[arm.id].tip*(.58+.41*r);
        a.set((noise(i)-.5)*(shield ? .36 : .043),y,.027);
        arm.node.localToWorld(a);
      }
      const y=a.y+.21*t-4.905*t*t;
      if (y<.052) continue;
      bit.position.set(a.x+(noise(i+7)-.5)*t*.58,y,a.z+(noise(i+5)-.5)*t*.47);
      bit.rotation.set(t*(6+5*r),i*2.87,t*9+i);
      const size=.005+.018*noise(i+13)**3;
      bit.scale.set(size,size*(.63+r),size*.69);
      bit.updateMatrix(); soil.setMatrixAt(count++,bit.matrix);
    }
    soil.count=count; soil.visible=count>0;
    if(count) soil.instanceMatrix.needsUpdate=true;
  };
}
