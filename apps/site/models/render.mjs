/*
 * Draws the still models as pictures: node models/render.mjs [name …] [--draft]
 * Needs Playwright with Chromium on the computer. The page itself never loads this folder.
 */
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { icons } from '../../../design/icons/generated/icons.ts';
import { FRAGMENT, VERTEX } from './shader.js';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT ?? 'playwright');
/**
 * Frames that move a value from 0 to `to`. The frames in `still` can stay on the screen and are
 * sharp. The others are blurred along their way, like frames of a film.
 */
const film = (key, count, to, still = []) =>
  Array.from({ length: count }, (_, i) => ({
    [key]: (i / (count - 1)) * to,
    blur: [0, count - 1, ...still].includes(i) ? 0 : to / (count - 1),
  }));
const MODELS = {
  /* The page itself moves the suitcase over its ground, which has a high and a low version. */
  suitcase: {
    model: 0, width: 880, height: 720, turn: [-0.42, 0.2], zoom: 1.2,
    shots: [{ part: 1 }, { part: 2 }, { part: 2, lift: 0.2 }],
  },
  phone: {
    model: 1, width: 880, height: 720, turn: [-0.3, 0.2], zoom: 1.12,
    shots: film('go', 12, 1),
  },
  padlock: {
    model: 2, width: 880, height: 720, turn: [-0.38, 0.18], zoom: 1.2,
    shots: film('go', 16, 1),
  },
  /* All four doors at one angle in each frame. The page picks a frame for each door. */
  cabinet: {
    model: 3, width: 960, height: 960, turn: [0, 0.12], zoom: 0.97,
    shots: film('swing', 24, 1.95, [2, 21]),
  },
}; // prettier-ignore
const draft = process.argv.includes('--draft');
const only = process.env.ONLY?.split(',').map(Number);
const wanted = process.argv.slice(2).filter((name) => name in MODELS);
const out = new URL('../src/models/', import.meta.url);
await mkdir(out, { recursive: true });

/** The signs on the doors of the cabinet, in the order of its cells. */
const SIGNS = ['suitcase', 'mail', 'photo', 'receipt'].map((name) => icons[name].solid);

const draw = ({ model, width, height, turn, zoom, shot, frames, vertex, fragment, signs }) => {
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  const gl = canvas.getContext('webgl2', { preserveDrawingBuffer: true });
  gl.getExtension('EXT_color_buffer_float');
  const program = (body) => {
    const p = gl.createProgram();
    for (const [type, text] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, body]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, text);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    } // prettier-ignore
    gl.linkProgram(p);
    return p;
  };
  const trace = program(fragment);
  const show = program(`#version 300 es
  precision highp float; in vec2 at; out vec4 o; uniform sampler2D picture; float hash(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
  void main(){ vec4 v=texture(picture,at); if(v.a<.002){ o=vec4(0.); return; } vec3 c=v.rgb/v.a, over=max(c-.62,0.); c=min(c,.62)+.38*(1.-exp(-over/.38)); c=mix(c*12.92,1.055*pow(max(c,1e-5),vec3(1./2.4))-.055,step(.0031308,c)); float n=hash(floor(gl_FragCoord.xy))+hash(floor(gl_FragCoord.xy)+53.7)-1., l=dot(c,vec3(.3,.6,.1)); c+=n*.030*l*(1.-l); o=vec4(clamp(c,0.,1.)*v.a,v.a); }`);
  gl.bindVertexArray(gl.createVertexArray());
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, width, height);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  const film = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, film);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  gl.getExtension('EXT_float_blend');
  gl.viewport(0, 0, width, height);
  gl.useProgram(trace);
  const at = (name) => gl.getUniformLocation(trace, name);
  gl.uniform1i(at('model'), model);
  gl.uniform1f(at('aspect'), width / height);
  gl.uniform1f(at('zoom'), zoom);
  gl.uniform1i(at('part'), shot.part ?? 0);
  for (const key of ['swing', 'go', 'lift']) gl.uniform1f(at(key), shot[key] ?? 0);
  gl.uniform2f(at('size'), width, height);
  gl.uniform2f(at('turn'), ...turn);
  /* Turn each sign into distances, so it can be carved. */
  const cell = 128;
  const field = new Float32Array(cell * cell * 4);
  signs.forEach((path, n) => {
    const c = new OffscreenCanvas(cell, cell).getContext('2d');
    c.scale(cell / 24, cell / 24);
    c.fill(new Path2D(path));
    const ink = c.getImageData(0, 0, cell, cell).data;
    const isIn = (x, y) => ink[(y * cell + x) * 4 + 3] > 127;
    const reach = 9;
    for (let y = 0; y < cell; y++)
      for (let x = 0; x < cell; x++) {
        const own = isIn(x, y);
        let least = reach;
        for (let j = Math.max(0, y - reach); j <= Math.min(cell - 1, y + reach); j++)
          for (let i = Math.max(0, x - reach); i <= Math.min(cell - 1, x + reach); i++)
            if (isIn(i, j) !== own) least = Math.min(least, Math.hypot(i - x, j - y) - 0.5);
        field[y * cell * 4 + n * cell + x] = ((own ? -1 : 1) * least) / cell;
      }
  });
  gl.getExtension('OES_texture_float_linear');
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, cell * 4, cell, 0, gl.RED, gl.FLOAT, field);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.uniform1i(at('signs'), 1);
  gl.activeTexture(gl.TEXTURE0);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA);
  const spread = (i) => [((i * 0.7548776662) % 1) - 0.5, ((i * 0.5698402909) % 1) - 0.5];
  const dot = new Float32Array(4);
  for (let i = 0; i < frames; i++) {
    const [x, y] = spread(i);
    const [a, b] = spread(i + 7);
    gl.uniform2f(at('shift'), x * 1.3, y * 1.3);
    gl.uniform3f(at('lamp'), -0.62 + a * 0.4, 1.05, 0.72 + b * 0.4);
    if (shot.blur) {
      const key = shot.go === undefined ? 'swing' : 'go';
      gl.uniform1f(at(key), shot[key] + (((i * 0.6180339887) % 1) - 0.5) * shot.blur);
    }
    gl.blendColor(0, 0, 0, 1 / (i + 1));
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.FLOAT, dot);
  }
  gl.disable(gl.BLEND);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.useProgram(show);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  const error = gl.getError();
  if (error) throw new Error(`WebGL error ${error}`);
  return canvas.toDataURL('image/png');
};
const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
for (const name of wanted.length ? wanted : Object.keys(MODELS)) {
  const { shots, ...model } = MODELS[name];
  const half = draft ? 0.5 : 1;
  for (const [i, shot] of shots.entries()) {
    if (only && !only.includes(i)) continue;
    const page = await browser.newPage();
    const url = await page.evaluate(draw, {
      ...model,
      width: model.width * half,
      height: model.height * half,
      shot,
      frames: draft ? 6 : 32,
      vertex: VERTEX,
      fragment: FRAGMENT,
      signs: SIGNS,
    });
    await page.close();
    const data = Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
    const file = `${name}-${i}`;
    await writeFile(new URL(`${process.env.OUT ?? out}${file}.png`), data);
    console.log(file);
  }
}
await browser.close();
