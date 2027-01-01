import { seeded } from './math';

export type Program = { use: () => void; at: (name: string) => WebGLUniformLocation | null };

/**
 * Hands a program to the driver without waiting for it. A large one can take longer than a frame,
 * so ask `ready` now and then, and call `finish` once it is.
 */
export const prepareProgram = (
  gl: WebGL2RenderingContext,
  vs: string,
  fs: string,
  attributes: string[] = [],
): { ready: () => boolean; finish: () => Program } => {
  const program = gl.createProgram();
  const parallel = gl.getExtension('KHR_parallel_shader_compile');
  const shaders: WebGLShader[] = [];
  for (const [type, body] of [
    [gl.VERTEX_SHADER, vs],
    [gl.FRAGMENT_SHADER, fs],
  ] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(
      shader,
      `#version 300 es\nprecision highp float; precision highp sampler2D;\n${body}`,
    );
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    shaders.push(shader);
  }
  attributes.forEach((name, place) => gl.bindAttribLocation(program, place, name));
  gl.linkProgram(program);
  const finish = (): Program => {
    if (!gl.getProgramParameter(program, gl.LINK_STATUS))
      throw new Error(
        shaders.map((shader) => gl.getShaderInfoLog(shader)).join('') ||
          (gl.getProgramInfoLog(program) ?? 'link'),
      );
    const found = new Map<string, WebGLUniformLocation | null>();
    return {
      use: () => gl.useProgram(program),
      at: (name) => {
        if (!found.has(name)) found.set(name, gl.getUniformLocation(program, name));
        return found.get(name) ?? null;
      },
    };
  };
  return {
    ready: () =>
      !parallel || gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR) === true,
    finish,
  };
};

/** A program that the driver may still be working on. Only its first use waits for it. */
export const createProgram = (...given: Parameters<typeof prepareProgram>): Program => {
  const { finish } = prepareProgram(...given);
  let program: Program | undefined;
  const get = () => (program ??= finish());
  return { use: () => get().use(), at: (name) => get().at(name) };
};

export const dataTexture = (
  gl: WebGL2RenderingContext,
  width: number,
  height: number,
  data: Float32Array | null,
  half = false,
) => {
  const texture = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  const format = half ? gl.RGBA16F : gl.RGBA32F;
  gl.texImage2D(gl.TEXTURE_2D, 0, format, width, height, 0, gl.RGBA, gl.FLOAT, data);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return texture;
};

/** A tile of random grays that repeats, read by `soft` in shaders.ts. */
export const noiseTile = (gl: WebGL2RenderingContext) => {
  const random = seeded(4242);
  const texture = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  const grays = Uint8Array.from({ length: 256 * 256 }, () => Math.floor(random() * 256));
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 256, 256, 0, gl.RED, gl.UNSIGNED_BYTE, grays);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  return texture;
};

export const bind = (
  gl: WebGL2RenderingContext,
  program: Program,
  textures: Record<string, WebGLTexture>,
) =>
  Object.entries(textures).forEach(([name, texture], unit) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1i(program.at(name), unit);
  });

export const rgb = (hex: string): [number, number, number] => [
  parseInt(hex.slice(1, 3), 16) / 255,
  parseInt(hex.slice(3, 5), 16) / 255,
  parseInt(hex.slice(5, 7), 16) / 255,
];
