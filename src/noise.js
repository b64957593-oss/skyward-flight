/* Skyward: deterministic 2D noise. Same seed, same world, every time. */
(function (S) {
  'use strict';

  /** Integer hash -> [0, 1). */
  function hash2(x, y, seed) {
    var h = (x | 0) * 374761393 + (y | 0) * 668265263 + (seed | 0) * 982451653;
    h = (h ^ (h >>> 13)) * 1274126177;
    h = h ^ (h >>> 16);
    return (h >>> 0) / 4294967296;
  }

  var GRAD = [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7071, 0.7071], [-0.7071, 0.7071], [0.7071, -0.7071], [-0.7071, -0.7071]];
  function grad(ix, iy, seed, x, y) {
    var g = GRAD[(hash2(ix, iy, seed) * 8) | 0];
    return g[0] * (x - ix) + g[1] * (y - iy);
  }
  function fade(t) { return t * t * t * (t * (t * 6 - 15) + 10); }

  /** Gradient (Perlin) noise in roughly [-1, 1]. */
  function perlin(x, y, seed) {
    var x0 = Math.floor(x), y0 = Math.floor(y);
    var sx = fade(x - x0), sy = fade(y - y0);
    var a = grad(x0, y0, seed, x, y), b = grad(x0 + 1, y0, seed, x, y);
    var c = grad(x0, y0 + 1, seed, x, y), d = grad(x0 + 1, y0 + 1, seed, x, y);
    return 1.4 * ((a + (b - a) * sx) + ((c + (d - c) * sx) - (a + (b - a) * sx)) * sy);
  }

  function fbm(x, y, seed, octaves) {
    var sum = 0, amp = 0.5, freq = 1, norm = 0;
    for (var i = 0; i < octaves; i++) {
      sum += perlin(x * freq, y * freq, seed + i * 31) * amp;
      norm += amp;
      amp *= 0.5;
      freq *= 2.03;
    }
    return sum / norm;
  }

  /** Ridged noise: sharp crests for mountain ranges. */
  function ridged(x, y, seed, octaves) {
    var sum = 0, amp = 0.5, freq = 1, norm = 0;
    for (var i = 0; i < octaves; i++) {
      var n = 1 - Math.abs(perlin(x * freq, y * freq, seed + i * 17));
      sum += n * n * amp;
      norm += amp;
      amp *= 0.5;
      freq *= 2.1;
    }
    return sum / norm;
  }

  S.noise = { hash2: hash2, perlin: perlin, fbm: fbm, ridged: ridged };
})(window.Skyward = window.Skyward || {});
