/** Небольшой WebGL-рендерер без сторонних библиотек. */
import { PATTERNS } from '../../../shared/domain.ts';
import { normals, type V3 } from './geometry.ts';
import type { Part } from './character.ts';

const VERT = `
attribute vec3 p; attribute vec3 n;
uniform mat4 uProj; uniform vec3 uScale; uniform float uYaw; uniform float uPitch; uniform vec3 uCenter; uniform float uDist;
varying vec3 vN; varying vec3 vP; varying vec3 vV;
mat3 ry(float a){ return mat3(cos(a),0.,-sin(a), 0.,1.,0., sin(a),0.,cos(a)); }
mat3 rx(float a){ return mat3(1.,0.,0., 0.,cos(a),sin(a), 0.,-sin(a),cos(a)); }
void main(){
  vec3 w = rx(uPitch) * ry(uYaw) * (p * uScale - uCenter);
  vec3 view = w - vec3(0., 0., uDist);
  vN = rx(uPitch) * ry(uYaw) * normalize(n / uScale); vP = p; vV = -view;
  gl_Position = uProj * vec4(view, 1.);
}`;

const FRAG = `
precision mediump float;
varying vec3 vN; varying vec3 vP; varying vec3 vV;
uniform vec3 uColor; uniform vec3 uAccent; uniform int uPattern; uniform vec2 uRange; uniform float uAlpha;
float hash(vec3 q){ return fract(sin(dot(q, vec3(127.1,311.7,74.7))) * 4375.85); }
float noise(vec3 q){ vec3 i=floor(q), f=fract(q); f=f*f*(3.-2.*f);
  return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x), mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x), mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z); }
void main(){
  vec3 N = normalize(vN), V = normalize(vV);
  if (dot(N, V) < 0.) N = -N;
  float h = clamp((vP.y - uRange.x) / max(uRange.y - uRange.x, .001), 0., 1.);
  vec3 c = uColor;
  float spec = .08, shine = 18.;
  if (uPattern == 1) c = mix(c, uAccent, step(.7, fract(vP.y * 24.)));
  else if (uPattern == 2) { float a = step(.62, fract(vP.x * 24.)), b = step(.62, fract(vP.y * 24.)); c = mix(c, uAccent, (a + b) * .45); }
  else if (uPattern == 3) { float k = noise(vP * 27.); c = mix(c, uAccent, step(.57, k)); c = mix(c, uColor * .45, step(.66, noise(vP * 36. + 7.))); }
  else if (uPattern == 4) c = mix(uAccent, uColor, smoothstep(.12, .78, h));
  else if (uPattern == 5) c = mix(c, uAccent, step(.54, h) * step(h, .68));
  else if (uPattern == 6) { c *= .86 + .28 * noise(vP * vec3(190., 60., 190.)); c = mix(c, uAccent, .35 * smoothstep(.55, .9, noise(vP * 8.)) * max(N.z, 0.)); }
  else if (uPattern == 7) { c = mix(c, uAccent, smoothstep(.2, .95, noise(N * 3.2 + vP * 5.))); spec = .85; shine = 42.; }
  vec3 key = normalize(vec3(.55, .65, .75)), fill = normalize(vec3(-.8, .15, .35));
  float d = max(dot(N, key), 0.), f = max(dot(N, fill), 0.);
  vec3 lit = c * (.34 + .12 * (N.y * .5 + .5) + .62 * d + .2 * f);
  lit += spec * pow(max(dot(N, normalize(key + V)), 0.), shine);
  float rim = pow(1. - max(dot(N, V), 0.), 3.);
  lit += rim * vec3(.2, .23, .3) * (.45 + .55 * max(-N.x, 0.));
  gl_FragColor = vec4(lit * uAlpha, uAlpha);
}`;

const rgb = (hex: string): V3 => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as V3;

interface Gpu { pos: WebGLBuffer; nor: WebGLBuffer; idx: WebGLBuffer; count: number; part: Part; range: [number, number] }
export interface Bounds { min: V3; max: V3 }

export class Stage {
  private gl: WebGLRenderingContext;
  private program: WebGLProgram;
  private meshes: Gpu[] = [];
  private scale: V3 = [1, 1, 1];
  bounds: Bounds = { min: [-1, 0, -1], max: [1, 2, 1] };

  constructor(readonly canvas: HTMLCanvasElement, preserve = false) {
    const gl = canvas.getContext('webgl', { alpha: true, antialias: true, preserveDrawingBuffer: preserve });
    if (!gl) throw new Error('WebGL недоступен');
    this.gl = gl;
    const program = gl.createProgram()!;
    for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
      gl.attachShader(program, s);
    }
    gl.linkProgram(program);
    this.program = program;
    gl.useProgram(program);
    gl.enable(gl.DEPTH_TEST);
  }

  setParts(parts: Part[], scale: V3 = [1, 1, 1]) {
    const gl = this.gl;
    this.clearMeshes();
    this.scale = scale;
    const min: V3 = [9, 9, 9], max: V3 = [-9, -9, -9];
    const buffer = (target: number, data: ArrayBufferView) => { const b = gl.createBuffer()!; gl.bindBuffer(target, b); gl.bufferData(target, data as BufferSource, gl.STATIC_DRAW); return b; };
    this.meshes = parts.map((part) => {
      const range: [number, number] = [9, -9];
      const p = part.mesh.pos;
      for (let i = 0; i < p.length; i++) {
        const k = i % 3, v = p[i]! * scale[k]!;
        if (v < min[k]!) min[k] = v; if (v > max[k]!) max[k] = v;
        if (k === 1) { range[0] = Math.min(range[0], p[i]!); range[1] = Math.max(range[1], p[i]!); }
      }
      return {
        pos: buffer(gl.ARRAY_BUFFER, new Float32Array(p)), nor: buffer(gl.ARRAY_BUFFER, normals(part.mesh)),
        idx: buffer(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(part.mesh.idx)), count: part.mesh.idx.length, part, range,
      };
    });
    this.bounds = { min, max };
  }

  /** yaw — поворот модели; center и height задают кадр. */
  render(yaw: number, frame: { center: V3; height: number; width: number; pitch?: number }) {
    const gl = this.gl, w = this.canvas.width, h = this.canvas.height;
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const fov = 0.42, aspect = w / h, tan = Math.tan(fov / 2), near = 0.05, far = 60;
    const dist = Math.max(frame.height / (2 * tan), frame.width / (2 * tan * aspect));
    const u = (name: string) => gl.getUniformLocation(this.program, name);
    gl.uniformMatrix4fv(u('uProj'), false, [1 / (tan * aspect), 0, 0, 0, 0, 1 / tan, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0]);
    gl.uniform3fv(u('uScale'), this.scale);
    gl.uniform3fv(u('uCenter'), frame.center);
    gl.uniform1f(u('uDist'), dist);
    gl.uniform1f(u('uYaw'), yaw);
    gl.uniform1f(u('uPitch'), frame.pitch ?? 0.04);
    gl.uniform1f(u('uAlpha'), 1);
    const aPos = gl.getAttribLocation(this.program, 'p'), aNor = gl.getAttribLocation(this.program, 'n');
    gl.enableVertexAttribArray(aPos); gl.enableVertexAttribArray(aNor);
    const color = u('uColor'), accent = u('uAccent'), pattern = u('uPattern'), range = u('uRange');
    for (const m of this.meshes) {
      gl.bindBuffer(gl.ARRAY_BUFFER, m.pos); gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, m.nor); gl.vertexAttribPointer(aNor, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, m.idx);
      gl.uniform3fv(color, rgb(m.part.color)); gl.uniform3fv(accent, rgb(m.part.accent));
      gl.uniform1i(pattern, PATTERNS.indexOf(m.part.pattern)); gl.uniform2fv(range, m.range);
      gl.drawElements(gl.TRIANGLES, m.count, gl.UNSIGNED_SHORT, 0);
    }
  }

  private clearMeshes() {
    for (const m of this.meshes) for (const b of [m.pos, m.nor, m.idx]) this.gl.deleteBuffer(b);
    this.meshes = [];
  }

  dispose() { this.clearMeshes(); this.gl.getExtension('WEBGL_lose_context')?.loseContext(); }
}
