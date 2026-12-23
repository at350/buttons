// Shared shader-surface pattern, inlined per file (components may not import anything).
// shade(canvas, pointerTarget, cssW, cssH, fragmentSrc, opts) -> state object `s`
// uniforms: u_time, u_res, u_mouse (0..1, y up), u_pt (last press point), u_hover (eased), u_press (1 -> 0), u_value (eased)
const VS = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
const UNI = ['u_time', 'u_res', 'u_mouse', 'u_pt', 'u_hover', 'u_press', 'u_value'];
function shade(cv, el, w, h, fs, o = {}) {
  const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
  cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
  const s = { t: 0, hover: 0, hoverT: 0, press: 0, value: 0, valueT: 0, mx: .5, my: .5, px: .5, py: .5, down: false };
  let gl = null, prog = null, U = null, raf = 0, lastT = 0, vis = false, dead = false, io = null, nearIo = null, lose = null, near = false, noGl = false, used = false, snap = false;
  const box = cv.parentElement || el; // observed instead of the canvas, which gets swapped for fresh ones
  const name = () => ((el.getRootNode().host || {}).dataset || {}).id || '';
  const setup = (c) => {
    gl = c.getContext('webgl', { alpha: true, antialias: false, premultipliedAlpha: true });
    if (!gl) return false;
    lose = gl.getExtension('WEBGL_lose_context');
    const sh = (type, src) => {
      const x = gl.createShader(type); gl.shaderSource(x, src); gl.compileShader(x);
      if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) { console.error('[shader]', name(), gl.getShaderInfoLog(x)); return null; }
      return x;
    };
    const v = sh(gl.VERTEX_SHADER, VS), f = sh(gl.FRAGMENT_SHADER, fs);
    if (!v || !f) return false;
    prog = gl.createProgram(); gl.attachShader(prog, v); gl.attachShader(prog, f); gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { console.error('[shader link]', name(), gl.getProgramInfoLog(prog)); return false; }
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const a = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
    U = {}; for (const n of UNI) U[n] = gl.getUniformLocation(prog, n);
    gl.viewport(0, 0, cv.width, cv.height);
    o.after && o.after(gl, prog);
    return true;
  };
  const draw = () => {
    if (!gl || gl.isContextLost()) return;
    gl.uniform1f(U.u_time, s.t); gl.uniform2f(U.u_res, cv.width, cv.height);
    gl.uniform2f(U.u_mouse, s.mx, s.my); gl.uniform2f(U.u_pt, s.px, s.py);
    gl.uniform1f(U.u_hover, s.hover); gl.uniform1f(U.u_press, s.press); gl.uniform1f(U.u_value, s.value);
    o.uniforms && o.uniforms(gl, prog, s);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  const ease = (a, b, k) => (Math.abs(b - a) < .002 ? b : a + (b - a) * k);
  const using = () => s.hoverT > 0 || s.hover !== s.hoverT || s.press > 0 || s.value !== s.valueT || s.down || (o.busy ? o.busy(s) : false);
  const still = matchMedia('(prefers-reduced-motion: reduce)'); // then a shader moves only while in use
  const loops = () => !!(o.idle && !still.matches && (!o.idleWhen || o.idleWhen(s))); // an idle loop, running while in view
  const idling = () => vis && loops();
  const busy = () => using() || idling();
  const tick = (now) => {
    raf = 0;
    const dt = Math.max(0, Math.min(.1, (now - lastT) / 1000)); // >= 0: a frame's timestamp can predate a kick() late in the last one
    if (o.idle && !s.hoverT && !s.down && dt < 1 / 30) { raf = requestAnimationFrame(tick); return; } // idle shaders: <= 30fps
    lastT = now; s.t += dt;
    s.hover = ease(s.hover, s.hoverT, Math.min(1, dt * 9));
    s.value = ease(s.value, s.valueT, Math.min(1, dt * (o.valueRate || 7)));
    s.press = Math.max(0, s.press - dt * (o.pressDecay || 1));
    o.step && o.step(s, dt);
    draw();
    if (busy()) raf = requestAnimationFrame(tick);
    else if (R.wait.size) pump(); // gone quiet: a waiting shader may take its slot
  };
  const kick = () => {
    if (dead) return;
    me.seen = performance.now();
    if (!gl && near && busy()) acquire(); // parked while wanted (hover, a toggle, an idle loop in view): take a slot back
    if (!raf && gl) { lastT = performance.now(); raf = requestAnimationFrame(tick); }
  };
  const pos = (e) => { const r = cv.getBoundingClientRect(); if (r.width) { s.mx = (e.clientX - r.left) / r.width; s.my = 1 - (e.clientY - r.top) / r.height; } };
  el.addEventListener('pointerenter', (e) => { pos(e); s.hoverT = 1; kick(); });
  el.addEventListener('pointerleave', () => { s.hoverT = 0; s.down = false; kick(); });
  el.addEventListener('pointermove', (e) => { pos(e); kick(); });
  el.addEventListener('pointerdown', (e) => { pos(e); s.down = true; s.press = 1; s.px = s.mx; s.py = s.my; kick(); });
  el.addEventListener('pointerup', () => { s.down = false; kick(); });
  el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { s.px = .5; s.py = .5; s.press = 1; kick(); } });
  el.addEventListener('focus', () => { if (el.matches(':focus-visible')) { s.hoverT = 1; kick(); } });
  el.addEventListener('blur', () => { if (!el.matches(':hover')) { s.hoverT = 0; kick(); } });
  // A WebGL context costs tens of ms to create and browsers keep only ~16 alive per page: past that Chrome
  // evicts the oldest, and a lost canvas paints a broken-image box. So every shade() copy on the page shares
  // one budget, and a canvas holds a context only within half a screen of the viewport. When the budget is full, the
  // holder least worth keeping is parked: its last frame goes to a 2D canvas that takes its place and its
  // context is lost on purpose, which frees the slot at once. A lost context is never restored: the next
  // acquire draws into a fresh <canvas>. A shader that finds every holder in use, or an idle loop in view that
  // was parked, waits in R.wait for the next slot that frees or holder that goes quiet. An eviction lowers the
  // budget; once 10 s pass without one, it grows back by one a second as shaders ask for slots.
  const R = (globalThis.__shadeCtx_v1 ||= { cap: 12, live: new Set(), wait: new Set(), calm: 0 });
  const me = { seen: 0, using, rank: () => me.seen + (vis ? (loops() ? 3e12 : 2e12) : loops() ? 1e12 : 0), // parked first: out of view, then in view; idle loops last in each
    park: () => { park(true); if (idling()) R.wait.add(me); }, // an idle loop in view wants its slot back
    gone: () => !!gl && gl.isContextLost(), drop: () => drop(), back: () => { if (near) acquire(); },
    want: () => (dead || gl || noGl || !near ? 0 : !snap ? 2 : busy() ? 1 : 0), take: () => acquire(snap) }; // 2: CSS fallback, 1: frozen snapshot
  const swap = (c) => { if (c !== cv) { if (cv.parentNode) cv.replaceWith(c); cv = c; } };
  const blank = () => { const c = cv.cloneNode(false); c.classList.add('nogl'); swap(c); used = snap = false; }; // no context: the CSS fallback shows
  const park = (keep) => {
    cancelAnimationFrame(raf); raf = 0; R.live.delete(me);
    if (!gl) return;
    let c = null;
    if (keep && !gl.isContextLost()) { draw(); c = cv.cloneNode(false); const x = c.getContext('2d'); if (x) x.drawImage(cv, 0, 0); else c = null; }
    if (lose && !gl.isContextLost()) lose.loseContext();
    gl = null;
    if (c) { swap(c); snap = true; c.addEventListener('contextlost', () => { if (c === cv && !dead) blank(); }); } else blank(); // a GPU reset wipes the snapshot too
  };
  const drop = () => { cancelAnimationFrame(raf); raf = 0; R.live.delete(me); gl = null; blank(); };
  const lost = (e) => { // the browser took it anyway (other WebGL in the process, a lower limit, a GPU reset)
    if (dead || e.currentTarget !== cv || !gl) return; // a canvas we parked ourselves
    const hit = [me, ...[...R.live].filter((x) => x !== me && x.gone())];
    const reset = hit.length > 1 && hit.length >= R.live.size; // a GPU reset takes every context at once, an eviction only the oldest
    for (const x of hit) x.drop();
    if (!reset) { R.cap = Math.max(2, Math.min(R.cap, R.live.size)); R.calm = performance.now() + 1e4; } // less room than the budget assumed, for now
    for (const x of hit) x.back(); // only once all are out, so none is picked as a victim while already lost
  };
  const acquire = (soft) => { // soft: it shows a snapshot, so it does not take the slot of an idle loop in view
    if (dead || gl || noGl) return;
    if (R.live.size >= R.cap && R.cap < 12 && performance.now() > R.calm) { R.cap++; R.calm = performance.now() + 1e3; } // no eviction for 10 s: one more, a second apart
    if (R.live.size >= R.cap) { // full: park the least recently seen holder not in use, idle loops last
      let v = null;
      for (const x of R.live) if (!x.using() && (!v || x.rank() < v.rank())) v = x;
      if (!v || (soft && v.rank() >= 3e12)) { R.wait.add(me); return; } // none to spare: wait for pump()
      v.park();
    }
    const c = used ? cv.cloneNode(false) : cv; // a canvas that had a context (or holds a snapshot) cannot take a new one
    if (!setup(c)) { if (gl && lose && !gl.isContextLost()) lose.loseContext(); gl = null; noGl = true; blank(); return; }
    c.classList.remove('nogl'); c.addEventListener('webglcontextlost', lost);
    draw(); swap(c); used = true; snap = false;
    R.wait.delete(me); R.live.add(me); kick();
  };
  const release = () => { if (gl) { park(false); pump(); } else if (snap) blank(); }; // out of range: drop the context or the snapshot
  const pump = () => { // a slot came free or a holder went quiet: offer it to the waiter that wants it most
    let w = null;
    for (const x of R.wait) if (!x.want()) R.wait.delete(x); else if (!w || x.want() > w.want()) w = x;
    if (w) w.take();
  };
  cv.classList.add('nogl'); // CSS fallback until the first frame
  if (typeof IntersectionObserver === 'function') {
    nearIo = new IntersectionObserver((en) => { // half a screen ahead, so a page jump finds most first frames drawn
      const e = en[en.length - 1], r = e.boundingClientRect; near = e.isIntersecting;
      if (!near) release();
      else if (r.bottom > 0 && r.top < innerHeight) acquire(); // in view: draw now
      else { R.wait.add(me); requestAnimationFrame(pump); } // just near: next frame, after the ones in view
    }, { rootMargin: '50% 0px' });
    nearIo.observe(box);
    io = new IntersectionObserver((en) => { vis = en[en.length - 1].isIntersecting; if (vis) kick(); }); // runs an idle loop, ranks a holder
    io.observe(box);
  } else { near = true; acquire(); }
  s.kick = kick; s.draw = draw;
  s.destroy = () => {
    dead = true; cancelAnimationFrame(raf); raf = 0; io && io.disconnect(); nearIo && nearIo.disconnect(); R.live.delete(me); R.wait.delete(me);
    if (gl) { if (lose && !gl.isContextLost()) lose.loseContext(); gl = null; pump(); }
  };
  return s;
}
// CRT: barrel-distorted tube; content is SMPTE colour bars + an OSD channel tag, drawn as 64 scanlines
// with a Gaussian beam whose width grows with brightness, through a staggered RGB slot mask (3 css px
// triads). Power-on/off squashes the raster to a bright line and then a dot, like a real tube.
const SW = 176, SH = 130;
const FS = `precision highp float;
uniform float u_time,u_hover,u_value;uniform vec2 u_res;uniform sampler2D u_tex;
float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
vec3 smpte(vec2 q){
 float b=floor(q.x*7.);
 if(q.y>.33){
  if(b<1.)return vec3(.75);if(b<2.)return vec3(.75,.75,0.);if(b<3.)return vec3(0.,.75,.75);if(b<4.)return vec3(0.,.75,0.);
  if(b<5.)return vec3(.75,0.,.75);if(b<6.)return vec3(.75,0.,0.);return vec3(0.,0.,.75);}
 if(q.y>.25){
  if(b<1.)return vec3(0.,0.,.75);if(b<2.)return vec3(.075);if(b<3.)return vec3(.75,0.,.75);if(b<4.)return vec3(.075);
  if(b<5.)return vec3(0.,.75,.75);if(b<6.)return vec3(.075);return vec3(.75);}
 float w=q.x*7./1.25;
 if(w<1.)return vec3(0.,.13,.3);if(w<2.)return vec3(1.);if(w<3.)return vec3(.2,0.,.42);if(q.x<5./7.)return vec3(.075);
 if(q.x<6./7.){float k=floor((q.x-5./7.)*21.);return vec3(k<1.?.03:k<2.?.075:.115);}
 return vec3(.075);}
void main(){
 float dpr=u_res.x/${SW}.;
 vec2 uv=gl_FragCoord.xy/u_res; vec2 c=uv*2.-1.; float ar=${SW}./${SH}.;
 float r2=dot(c*vec2(1.,1./ar),c*vec2(1.,1./ar));
 vec2 bc=c*(1.+.075*dot(c,c)); float px=2.5/u_res.y;
 float a=u_value;
 float hs=mix(.012,1.,smoothstep(0.,.32,a)), vs=mix(.006,1.,smoothstep(.3,1.,a));
 vec2 sc=bc/vec2(hs,vs); vec2 q=sc*.5+.5;
 float tube=smoothstep(1.+px,1.-px,max(abs(bc.x),abs(bc.y)));
 float ras=smoothstep(1.+px/vs,1.-px/vs,abs(sc.y))*smoothstep(1.+px/hs,1.-px/hs,abs(sc.x));
 // scanlines: sample content at the line centre, Gaussian beam profile
 float N=64.; float ln=q.y*N; float yc=(floor(ln)+.5)/N;
 vec2 cq=vec2(q.x+.0025*u_hover*sin(yc*40.+u_time*7.)*step(.82,fract(u_time*.37)),yc);
 vec3 img=smpte(cq);
 float osd=texture2D(u_tex,vec2(cq.x,yc)).a; img=mix(img,vec3(.25,1.,.4),osd);
 img+=(hash(vec2(floor(q.x*240.),floor(ln))+fract(u_time*3.1))-.5)*.05;
 img*=1.-.07*u_hover*smoothstep(.0,.2,sin(q.y*2.6-u_time*1.3)); // hum bar
 float L=dot(img,vec3(.3,.59,.11)); float f=fract(ln)-.5; float s=mix(.2,.36,L);
 vec3 beam=img*exp(-f*f/(2.*s*s))*1.55;
 // staggered slot mask, 3 css px per RGB triad
 vec2 fp=gl_FragCoord.xy/dpr; float row=floor(fp.y/3.); float fx=fp.x+mod(row,2.)*1.5;
 float k=mod(floor(fx),3.); vec3 m=vec3(k<.5?1.:.42,(k>.5&&k<1.5)?1.:.42,k>1.5?1.:.42);
 m*=step(.7,fract(fp.y/3.))>.5?.78:1.;
 vec3 col=beam*m*1.6;
 col*=1.+ (1./max(vs,.08)-1.)*.35; // the collapsing line runs hot
 col*=ras*smoothstep(0.,.02,a);
 col*=1.-.42*r2;
 // the glass: grey-green tube face, faint mask, window reflection
 vec3 glass=vec3(.055,.068,.062)*(1.-.5*r2)+m*.012;
 float refl=exp(-dot(bc-vec2(-.55,.55),bc-vec2(-.55,.55))*2.2)*.11+smoothstep(.55,.2,abs(bc.x+bc.y*.7+.35))*smoothstep(-.2,.9,bc.y)*.035;
 refl*=1.+.6*u_hover;
 col=(glass+col+refl*vec3(.9,.95,1.))*tube;
 gl_FragColor=vec4(col,1.);}`;

export default {
  id: 'sh-crt-toggle',
  credit: 'CRT power toggle in GLSL — SMPTE colour bars on a barrel-distorted tube, Gaussian-beam scanlines through an RGB slot mask; power-off collapses the raster to a line and a dot (Lucide power icon)',
  size: 'auto',
  css: `
    :host { display: inline-block; }
    .tv { position: relative; display: grid; grid-template-columns: ${SW}px 1fr; gap: 10px; align-items: center; width: 240px; height: 150px; max-width: 100%; padding: 10px 10px 10px 10px; border-radius: 16px; background: linear-gradient(180deg, #3a3a3d, #232325 60%, #1b1b1d); box-shadow: inset 0 1px 0 rgba(255,255,255,.14), inset 0 -2px 0 rgba(0,0,0,.4), 0 1px 2px rgba(0,0,0,.25), 0 10px 22px -12px rgba(0,0,0,.6); isolation: isolate; }
    .scr { position: relative; width: ${SW}px; height: ${SH}px; border-radius: 16px / 20px; overflow: hidden; background: #0e1110; box-shadow: 0 0 0 2px #0a0a0b, 0 0 0 3px rgba(255,255,255,.07); }
    .scr::after { content: ''; position: absolute; inset: 0; border-radius: inherit; box-shadow: inset 0 0 12px 3px rgba(0,0,0,.75); pointer-events: none; }
    .cv { position: absolute; inset: 0; width: 100%; height: 100%; display: block; pointer-events: none; }
    .cv.nogl { background: repeating-linear-gradient(0deg, #0c0e0d 0 2px, #141816 2px 4px); }
    .side { display: grid; justify-items: center; align-content: space-between; height: 100%; padding: 4px 0 2px; }
    .grille { width: 30px; height: 62px; border-radius: 4px; background: repeating-linear-gradient(180deg, #0d0d0e 0 3px, #2f2f32 3px 6px); box-shadow: inset 0 1px 2px rgba(0,0,0,.6), 0 1px 0 rgba(255,255,255,.06); }
    .led { width: 5px; height: 5px; border-radius: 50%; background: #4a1512; box-shadow: inset 0 0 1px rgba(0,0,0,.6); transition: background .2s, box-shadow .2s; }
    .pw { width: 32px; height: 32px; border-radius: 50%; border: 0; padding: 0; display: grid; place-items: center; cursor: pointer; color: #9a9aa0; background: radial-gradient(circle at 50% 30%, #4b4b50, #1e1e21 70%); box-shadow: 0 2px 0 #0b0b0c, 0 3px 6px rgba(0,0,0,.5), inset 0 1px 0 rgba(255,255,255,.18); transition: transform .08s, box-shadow .08s, color .2s; }
    .pw svg { width: 15px; height: 15px; }
    .pw:hover { color: #d4d4d8; }
    .pw:active { transform: translateY(2px); box-shadow: 0 0 0 #0b0b0c, 0 1px 3px rgba(0,0,0,.5), inset 0 1px 0 rgba(255,255,255,.1); }
    .pw[aria-pressed="true"] { color: #e8e8ec; }
    .tv.on .led { background: #ff3b2f; box-shadow: 0 0 6px 1px rgba(255,59,47,.7); }
    .pw:focus-visible { outline: 2px solid #ff3b2f; outline-offset: 2px; }
  `,
  html: `<div class="tv"><div class="scr"><canvas class="cv"></canvas></div><div class="side"><span class="grille"></span><span class="led"></span><button class="pw" type="button" aria-pressed="false" aria-label="Power"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2v10"/><path d="M18.4 6.6a9 9 0 1 1-12.77.04"/></svg></button></div></div>`,
  init(root) {
    const tv = root.querySelector('.tv'), cv = root.querySelector('.cv'), pw = root.querySelector('.pw');
    const s = shade(cv, tv, SW, SH, FS, {
      idle: true, idleWhen: (st) => st.valueT > 0, valueRate: 3.2,
      after(gl, prog) {
        const t = document.createElement('canvas'); t.width = SW * 2; t.height = SH * 2;
        const c = t.getContext('2d'); c.fillStyle = '#fff'; c.textBaseline = 'top';
        c.font = '700 26px "JetBrains Mono", ui-monospace, monospace'; c.fillText('CH 03', SW * 2 - 150, 30);
        const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, t);
        gl.uniform1i(gl.getUniformLocation(prog, 'u_tex'), 0);
      },
    });
    pw.addEventListener('click', () => {
      const on = pw.getAttribute('aria-pressed') !== 'true';
      pw.setAttribute('aria-pressed', String(on)); tv.classList.toggle('on', on); s.valueT = on ? 1 : 0; s.kick();
    });
    return () => s.destroy();
  },
};
