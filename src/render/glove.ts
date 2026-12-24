// Glove leather. The hands in tools/people/hands are cut like a glove: surf.x = GLOVE, uv.y = shade in the creases, surf.y = where it is rubbed,
// surf.w = how much it is folded there; surf.z = how far the nearest seam is, ±6 mm of a real hand round one half, + on the back and - in the palm. Seams and stitches are drawn from that number.
/** the slot in the detail arrays and in a mesh's surf.x */
export const GLOVE = 19;
export function wearGlove(s: { fragmentShader: string }, scale = 1, tone = 1) {
  const at = 'float sl=max(uSilt'; if (!s.fragmentShader.includes(at)) throw new Error('glove: the surface shader has changed');
  s.fragmentShader = s.fragmentShader.replace(at, `if(L==${GLOVE}){
    unkCloth=0.; me=0.; float sd=(vBleach-.5)*12., palm=smoothstep(.6,-2.5,sd), rub=saturate(edge*.8+smoothstep(.62,.80,mk.g)*.7)*(.45+.75*fine);
    alb=mix(vec3(.033,.0160,.0082),vec3(.0125,.0072,.0045),smoothstep(.30,.68,big*.75+fine*.25)); { float g=d.albedo.g*2.; alb*=g*g*g; }
    alb=mix(alb,vec3(.070,.043,.025)*(d.albedo.g*2.),saturate(rub)*(.50-.30*palm));                     // rubbed dry over the knuckles
    alb=mix(alb,vec3(.0125,.0085,.0062),palm*(.40+.40*fine)); ro=mix(.66,.47,palm*fine)+.20*(.5-d.h)+.10*rub;   // the palm is dark and shines from use
    alb*=mix(1.,.22,saturate((1.-occ)*1.35-.08))*${tone.toFixed(2)}; d.dn*=1.-.35*rub;
    #ifndef UNK_MOBILE
      vec3 q=vRest*${scale.toFixed(4)}; float px=length(fwidth(q))*700., near=1.-smoothstep(.55,1.7,px), side=abs(sd), run=(abs(q.x)-q.y)*.7071+q.z*.8;
      float cut=(1.-smoothstep(.10,.50+px*.6,side))*near, stitch=(1.-smoothstep(.22,.40+px*.4,abs(sd-1.45)))*(1.-smoothstep(.30,.37,abs(fract(run/.0034)-.5)))*near;
      // creases run across the finger and over the wrist, never two alike
      { float wk=vBlack*near, n1=unkN3(q*95.), n2=unkN3(q*vec3(310.,310.,150.)+3.), ph=(abs(q.x)-q.y)*.7071*1150.+n1*10.+n2*3.4, c=.5+.5*cos(ph), live=smoothstep(.40,.72,n2*.45+n1*.55)*wk, fold=c*c*c*c*live;
        vec3 across=vec3(q.x<0.?-.7071:.7071,-.7071,0.); d.dn+=across*(sin(ph)*c*c*c*2.2*live); alb*=1.-.55*fold; ro+=.14*fold; alb=mix(alb,alb*1.55+vec3(.006,.004,.002),(1.-c)*(1.-c)*live*.35); }
      alb*=1.-.80*cut; ro+=.2*cut; occ*=1.-.5*cut; alb*=1.-.35*near*(1.-smoothstep(.4,.95,abs(sd-1.45))); alb=mix(alb,vec3(.080,.058,.036)*(.45+.7*fine),stitch*.85); ro=mix(ro,.78,stitch); d.dn*=1.-.6*stitch;
    #endif
  }
  ` + at);
}
