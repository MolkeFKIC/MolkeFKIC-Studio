// TV Chain on the graphics card: the shared pieces of every compute kernel (gpu.ts, gpufront.ts).
export const WG = 64;
export const HEAD = /* wgsl */ `
struct P { n: u32, rows: u32, inLen: u32, taps: u32, f0: f32, f1: f32, f2: f32, f3: f32, f4: f32, f5: f32, f6: f32, f7: f32,
  f8: f32, f9: f32, f10: f32, f11: f32, f12: f32, f13: f32, f14: f32, f15: f32 };
@group(0) @binding(0) var<uniform> u: P;
fn car(r: vec4f, i: u32) -> vec2f { // (sin, cos) of the subcarrier at sample i: a quarter cycle per sample at 4 fsc
  switch (i & 3u) {
    case 0u: { return vec2f(r.x, r.y); }
    case 1u: { return vec2f(r.y, -r.x); }
    case 2u: { return vec2f(-r.x, -r.y); }
    default: { return vec2f(-r.y, r.x); }
  }
}
`;
export const R = (b: number, name: string, t = 'array<f32>') => `@group(0) @binding(${b}) var<storage, read> ${name}: ${t};`;
export const W = (b: number, name: string, t = 'array<f32>') => `@group(0) @binding(${b}) var<storage, read_write> ${name}: ${t};`;
export const MAIN = (body: string, count = 'u.n * u.rows') => `
@compute @workgroup_size(${WG}) fn main(@builtin(global_invocation_id) g3: vec3u) {
  let k = g3.x + g3.y * ${WG}u * 65535u;
  if (k >= ${count}) { return; }
  let row = k / u.n; let i = k % u.n;
  ${body}
}`;

