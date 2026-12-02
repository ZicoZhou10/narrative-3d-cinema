import * as THREE from 'three';

export function clamp(x, a, b) {
  return Math.max(a, Math.min(b, x));
}

export function escHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function smoothstep(e0, e1, x) {
  const t = clamp((x - e0) / Math.max(1e-6, e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function setAspectCompensatedFov(cam, baseFov, aspect) {
  if (
    cam._lastAsp !== undefined &&
    Math.abs(cam._lastAsp - aspect) < 1e-5 &&
    Math.abs(cam._lastBaseFov - baseFov) < 1e-4
  ) {
    return;
  }
  cam._lastAsp = aspect;
  cam._lastBaseFov = baseFov;
  cam.aspect = aspect;
  if (aspect < 1.0) {
    const k = clamp((1.0 - aspect) / 0.56, 0, 1);
    cam.fov = baseFov * lerp(1.0, 1.62, k);
  } else {
    cam.fov = baseFov;
  }
  cam.updateProjectionMatrix();
}

export function focalLengthToFovDeg(focalMm) {
  const f = clamp(Number(focalMm) || 35, 18, 120);
  return (2 * Math.atan(24 / (2 * f)) * 180) / Math.PI;
}

export const SceneRegistry = {
  _builders: new Map(),
  _plugins: [],
  math: {
    clamp,
    lerp,
    smoothstep,
    mulberry32,
    setAspectCompensatedFov,
    focalLengthToFovDeg,
    THREE,
  },
  register(name, builderFn) {
    if (typeof builderFn !== 'function') {
      throw new Error(`SceneRegistry.register(${name}): builderFn must be a function`);
    }
    this._builders.set(name, builderFn);
  },
  has(name) {
    return this._builders.has(name);
  },
  build(name, ctx) {
    const fn = this._builders.get(name);
    if (!fn) {
      throw new Error(`SceneRegistry.build: unknown scene_builder "${name}"`);
    }
    return fn(ctx);
  },
  registerPlugin(plugin) {
    if (plugin && !this._plugins.includes(plugin)) {
      this._plugins.push(plugin);
    }
    return plugin;
  },
  getPlugins() {
    return this._plugins;
  },
  invokeHook(hookName, payload) {
    let result = null;
    for (const p of this._plugins) {
      if (p && typeof p[hookName] === 'function') {
        const res = p[hookName](payload);
        if (res !== undefined && res !== null) result = res;
      }
    }
    return result;
  },
};
