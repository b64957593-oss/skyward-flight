/* Skyward: the endless procedural world, streamed in chunks around the player. */
(function (S) {
  'use strict';

  var N = S.noise;
  var CHUNK = 400;          // metres per chunk side
  var RES = 40;             // quads per chunk side (10 m grid)
  var STEP = CHUNK / RES;
  var RUNWAY_H = 22;        // airfield elevation
  var RUNWAY_HALF_W = 18;
  var RUNWAY_HALF_L = 420;
  var SEA = 0;

  function smoothstep(a, b, x) { var t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }

  function runwayDistance(x, z) {
    var dx = Math.max(Math.abs(x) - RUNWAY_HALF_W, 0);
    var dz = Math.max(Math.abs(z) - RUNWAY_HALF_L, 0);
    return Math.sqrt(dx * dx + dz * dz);
  }

  /** Terrain height in metres. Sea level is 0. */
  function heightAt(x, z) {
    var home = Math.exp(-(x * x + z * z) / (2 * 1800 * 1800)) * 0.55;
    var continent = N.fbm(x / 2600, z / 2600, 1, 4) + home;
    var land = smoothstep(-0.12, 0.22, continent);
    var hills = N.fbm(x / 520, z / 520, 7, 4) * 48;
    // Mountains, but kept back from the airfield so the first climb-out is over open valley.
    var homeDist = Math.sqrt(x * x + z * z);
    var mountainMask = smoothstep(0.02, 0.4, N.fbm(x / 3600 + 40, z / 3600 - 17, 23, 3)) * smoothstep(900, 2600, homeDist);
    var ridge = N.ridged(x / 1300, z / 1300, 13, 5);
    var h = -45 + land * (72 + hills + ridge * ridge * ridge * 1250 * mountainMask);
    var blend = smoothstep(90, 650, runwayDistance(x, z));
    return h * blend + RUNWAY_H * (1 - blend);
  }

  function normalAt(x, z) {
    var e = 2;
    var hl = heightAt(x - e, z), hr = heightAt(x + e, z), hd = heightAt(x, z - e), hu = heightAt(x, z + e);
    return S.V.norm([hl - hr, 2 * e, hd - hu]);
  }

  function terrainColor(x, z, h, ny) {
    var v = N.perlin(x / 90, z / 90, 3) * 0.06;
    if (h < -1.5) return [0.42 + v, 0.46 + v, 0.40];                    // sea bed
    if (h < 3.5) return [0.80 + v, 0.73 + v, 0.52];                     // beach
    var snowLine = 620 + N.perlin(x / 300, z / 300, 8) * 110;
    if (h > snowLine && ny > 0.55) return [0.92, 0.93, 0.96];           // snow
    if (ny < 0.74 || h > snowLine - 160) return [0.47 + v, 0.43 + v, 0.39 + v]; // rock
    var dry = smoothstep(-0.2, 0.4, N.fbm(x / 1100, z / 1100, 41, 2));
    var forest = forestDensity(x, z);
    var g = [0.33 + dry * 0.22, 0.49 + dry * 0.06, 0.20 + dry * 0.06];
    if (forest > 0.15) g = [g[0] * 0.78, g[1] * 0.82, g[2] * 0.8];
    return [g[0] + v, g[1] + v, g[2] + v * 0.5];
  }

  function forestDensity(x, z) { return N.fbm(x / 700 + 9, z / 700 - 3, 51, 3); }

  // ------------------------------------------------------------------ chunk --

  function buildTerrain(renderer, cx, cz) {
    var x0 = cx * CHUNK, z0 = cz * CHUNK;
    var W = RES + 3; // one extra sample each side for normals
    var H = new Float32Array(W * W);
    for (var j = 0; j < W; j++) {
      for (var i = 0; i < W; i++) H[j * W + i] = heightAt(x0 + (i - 1) * STEP, z0 + (j - 1) * STEP);
    }
    var V = RES + 1;
    var data = new Float32Array(V * V * 9);
    var minH = Infinity, maxH = -Infinity;
    for (j = 0; j < V; j++) {
      for (i = 0; i < V; i++) {
        var h = H[(j + 1) * W + (i + 1)];
        var nx = H[(j + 1) * W + i] - H[(j + 1) * W + i + 2];
        var nz = H[j * W + i + 1] - H[(j + 2) * W + i + 1];
        var n = S.V.norm([nx, 2 * STEP, nz]);
        var x = x0 + i * STEP, z = z0 + j * STEP;
        var c = terrainColor(x, z, h, n[1]);
        var o = (j * V + i) * 9;
        data[o] = x; data[o + 1] = h; data[o + 2] = z;
        data[o + 3] = n[0]; data[o + 4] = n[1]; data[o + 5] = n[2];
        data[o + 6] = c[0]; data[o + 7] = c[1]; data[o + 8] = c[2];
        if (h < minH) minH = h;
        if (h > maxH) maxH = h;
      }
    }
    var idx = new Uint16Array(RES * RES * 6);
    var k = 0;
    for (j = 0; j < RES; j++) {
      for (i = 0; i < RES; i++) {
        var a = j * V + i, b = a + 1, c2 = a + V, d = c2 + 1;
        idx[k++] = a; idx[k++] = c2; idx[k++] = b;
        idx[k++] = b; idx[k++] = c2; idx[k++] = d;
      }
    }
    var mesh = renderer.mesh(data, idx);
    mesh.minH = minH; mesh.maxH = maxH;
    return mesh;
  }

  function rotY(center, yaw) {
    var c = Math.cos(yaw), s = Math.sin(yaw);
    return function (p) {
      var x = p[0], z = p[2];
      return [center[0] + x * c - z * s, center[1] + p[1], center[2] + x * s + z * c];
    };
  }

  var ROOFS = [[0.62, 0.22, 0.18], [0.32, 0.30, 0.42], [0.45, 0.30, 0.20], [0.25, 0.38, 0.45]];
  var WALLS = [[0.88, 0.85, 0.78], [0.82, 0.76, 0.62], [0.75, 0.78, 0.80]];

  function addHouse(mb, x, z, yaw, seed) {
    var w = 7 + N.hash2(seed, 1, 3) * 6, d = 6 + N.hash2(seed, 2, 3) * 5, hgt = 4 + N.hash2(seed, 3, 3) * 3;
    var base = Math.min(heightAt(x - w / 2, z - d / 2), heightAt(x + w / 2, z + d / 2), heightAt(x, z)) - 1;
    var t = rotY([x, base, z], yaw);
    var wall = WALLS[(N.hash2(seed, 4, 3) * WALLS.length) | 0];
    var roof = ROOFS[(N.hash2(seed, 5, 3) * ROOFS.length) | 0];
    mb.box([-w / 2, 0, -d / 2], [w / 2, hgt + 1, d / 2], wall, t);
    var top = hgt + 1 + d * 0.45;
    var P = [[-w / 2 - 0.6, hgt + 1, -d / 2 - 0.6], [w / 2 + 0.6, hgt + 1, -d / 2 - 0.6], [w / 2 + 0.6, top, 0], [-w / 2 - 0.6, top, 0],
      [-w / 2 - 0.6, hgt + 1, d / 2 + 0.6], [w / 2 + 0.6, hgt + 1, d / 2 + 0.6]].map(t);
    mb.quad(P[0], P[3], P[2], P[1], roof);
    mb.quad(P[4], P[5], P[2], P[3], [roof[0] * 0.8, roof[1] * 0.8, roof[2] * 0.8]);
    mb.tri(P[0], P[4], P[3], wall);
    mb.tri(P[1], P[2], P[5], wall);
  }

  function addTree(mb, x, z, h, seed) {
    var size = 0.8 + N.hash2(seed, 7, 9) * 0.7;
    var trunk = [0.36, 0.26, 0.17];
    mb.box([x - 0.5, h - 1, z - 0.5], [x + 0.5, h + 3 * size, z + 0.5], trunk);
    if (h > 220 || N.hash2(seed, 8, 9) < 0.55) {
      var g = [0.16, 0.34 + N.hash2(seed, 9, 9) * 0.08, 0.17];
      mb.cone([x, h + 2 * size, z], 4.2 * size, 8 * size, 6, g);
      mb.cone([x, h + 6 * size, z], 3.1 * size, 7 * size, 6, [g[0] * 1.1, g[1] * 1.1, g[2] * 1.1]);
    } else {
      var leaf = [0.26 + N.hash2(seed, 10, 9) * 0.1, 0.44, 0.18];
      var s = 3.4 * size;
      mb.box([-s, h + 3 * size, -s], [s, h + 3 * size + s * 1.8, s], leaf, rotY([x, 0, z], seed % 7));
    }
  }

  function addCloud(mb, x, y, z, seed) {
    var parts = 3 + ((N.hash2(seed, 11, 2) * 4) | 0);
    for (var i = 0; i < parts; i++) {
      var ox = (N.hash2(seed, i, 12) - 0.5) * 160, oz = (N.hash2(seed, i, 13) - 0.5) * 100;
      var sx = 40 + N.hash2(seed, i, 14) * 70, sy = 18 + N.hash2(seed, i, 15) * 22, sz = 30 + N.hash2(seed, i, 16) * 50;
      mb.box([x + ox - sx, y - sy / 2 + i * 3, z + oz - sz], [x + ox + sx, y + sy / 2 + i * 3, z + oz + sz], [0.97, 0.97, 0.98]);
    }
  }

  function buildProps(renderer, cx, cz) {
    var mb = new S.MeshBuilder();
    var x0 = cx * CHUNK, z0 = cz * CHUNK;
    var seed = (cx * 73856093) ^ (cz * 19349663);

    // Trees on a jittered grid, where the forest map and the ground allow it.
    var G = 14;
    for (var j = 0; j < G; j++) {
      for (var i = 0; i < G; i++) {
        var x = x0 + (i + N.hash2(seed + i, j, 1)) * (CHUNK / G);
        var z = z0 + (j + N.hash2(seed + j, i, 2)) * (CHUNK / G);
        var dense = forestDensity(x, z);
        var chance = dense > 0.15 ? 0.75 : dense > 0 ? 0.12 : 0.03;
        if (N.hash2(i * 31 + seed, j, 4) > chance) continue;
        var h = heightAt(x, z);
        if (h < 4 || h > 520 || runwayDistance(x, z) < 160) continue;
        if (normalAt(x, z)[1] < 0.82) continue;
        addTree(mb, x, z, h, seed + i * 97 + j);
      }
    }

    // A village, sometimes, on flat lowland.
    if (N.hash2(cx, cz, 21) < 0.2) {
      var vx = x0 + CHUNK * (0.3 + N.hash2(cx, cz, 22) * 0.4), vz = z0 + CHUNK * (0.3 + N.hash2(cx, cz, 23) * 0.4);
      var vh = heightAt(vx, vz);
      if (vh > 5 && vh < 260 && runwayDistance(vx, vz) > 400) {
        var houses = 5 + ((N.hash2(cx, cz, 24) * 9) | 0);
        var street = N.hash2(cx, cz, 25) * Math.PI;
        for (var k = 0; k < houses; k++) {
          var along = (k - houses / 2) * 16 + (N.hash2(k, cz, 26) - 0.5) * 6;
          var side = (k % 2 ? 1 : -1) * (12 + N.hash2(k, cx, 27) * 10);
          var hx = vx + Math.cos(street) * along - Math.sin(street) * side;
          var hz = vz + Math.sin(street) * along + Math.cos(street) * side;
          if (normalAt(hx, hz)[1] > 0.88 && heightAt(hx, hz) > 3) addHouse(mb, hx, hz, street + (k % 2 ? 0 : Math.PI), seed + k);
        }
      }
    }

    return mb.count() ? renderer.mesh(mb) : null;
  }

  /** Clouds get their own mesh: they're drawn partly self-lit so their undersides don't go black. */
  function buildClouds(renderer, cx, cz) {
    if (N.hash2(cx, cz, 31) >= 0.45) return null;
    var mb = new S.MeshBuilder();
    addCloud(mb, cx * CHUNK + N.hash2(cx, cz, 32) * CHUNK, 520 + N.hash2(cx, cz, 33) * 380,
      cz * CHUNK + N.hash2(cx, cz, 34) * CHUNK, (cx * 73856093) ^ (cz * 19349663));
    return renderer.mesh(mb);
  }

  function buildRings(cx, cz) {
    var rings = [];
    var count = N.hash2(cx, cz, 41) < 0.55 ? 1 : 0;
    if (N.hash2(cx, cz, 42) < 0.15) count++;
    for (var k = 0; k < count; k++) {
      var x = cx * CHUNK + (0.15 + N.hash2(cx + k, cz, 43) * 0.7) * CHUNK;
      var z = cz * CHUNK + (0.15 + N.hash2(cx, cz + k, 44) * 0.7) * CHUNK;
      var ground = Math.max(heightAt(x, z), SEA);
      rings.push({ id: cx + ',' + cz + ',' + k, p: [x, ground + 70 + N.hash2(cx, cz + k, 45) * 230, z], yaw: N.hash2(cx + k, cz, 46) * Math.PI * 2 });
    }
    return rings;
  }

  // ------------------------------------------------------------- airfield --

  function buildAirfield(renderer) {
    var mb = new S.MeshBuilder();
    var y = RUNWAY_H + 0.15;
    var asphalt = [0.24, 0.24, 0.26], paint = [0.92, 0.92, 0.86], grassEdge = [0.3, 0.42, 0.22];
    mb.quad([-RUNWAY_HALF_W - 4, y - 0.05, -RUNWAY_HALF_L - 20], [-RUNWAY_HALF_W - 4, y - 0.05, RUNWAY_HALF_L + 20],
      [RUNWAY_HALF_W + 4, y - 0.05, RUNWAY_HALF_L + 20], [RUNWAY_HALF_W + 4, y - 0.05, -RUNWAY_HALF_L - 20], grassEdge);
    mb.quad([-RUNWAY_HALF_W, y, -RUNWAY_HALF_L], [-RUNWAY_HALF_W, y, RUNWAY_HALF_L], [RUNWAY_HALF_W, y, RUNWAY_HALF_L], [RUNWAY_HALF_W, y, -RUNWAY_HALF_L], asphalt);
    var py = y + 0.05;
    for (var z = -RUNWAY_HALF_L + 60; z < RUNWAY_HALF_L - 60; z += 40) {
      mb.quad([-0.6, py, z], [-0.6, py, z + 20], [0.6, py, z + 20], [0.6, py, z], paint);
    }
    [-1, 1].forEach(function (end) {
      for (var i = -6; i <= 6; i += 2) {
        var x = i * 2.2;
        var zA = end * (RUNWAY_HALF_L - 8), zB = end * (RUNWAY_HALF_L - 38);
        var z0 = Math.min(zA, zB), z1 = Math.max(zA, zB);
        mb.quad([x - 0.7, py, z0], [x - 0.7, py, z1], [x + 0.7, py, z1], [x + 0.7, py, z0], paint);
      }
    });
    // Hangars, tower and a windsock beside the strip.
    var hx = 70;
    [[-160, [0.58, 0.6, 0.62]], [-110, [0.62, 0.55, 0.48]]].forEach(function (h) {
      mb.box([hx - 18, RUNWAY_H - 1, h[0] - 14], [hx + 18, RUNWAY_H + 12, h[0] + 14], h[1]);
      mb.quad([hx - 18.5, RUNWAY_H + 12, h[0] + 14.5], [hx + 18.5, RUNWAY_H + 12, h[0] + 14.5], [hx + 18.5, RUNWAY_H + 17, h[0]], [hx - 18.5, RUNWAY_H + 17, h[0]], [0.4, 0.42, 0.45]);
      mb.quad([hx - 18.5, RUNWAY_H + 17, h[0]], [hx + 18.5, RUNWAY_H + 17, h[0]], [hx + 18.5, RUNWAY_H + 12, h[0] - 14.5], [hx - 18.5, RUNWAY_H + 12, h[0] - 14.5], [0.36, 0.38, 0.4]);
      mb.box([hx - 18.1, RUNWAY_H - 1, h[0] - 10], [hx - 17.9, RUNWAY_H + 9, h[0] + 10], [0.2, 0.22, 0.25]);
    });
    mb.box([hx - 4, RUNWAY_H - 1, -40], [hx + 4, RUNWAY_H + 22, -32], [0.85, 0.84, 0.8]);
    mb.box([hx - 6, RUNWAY_H + 22, -42], [hx + 6, RUNWAY_H + 27, -30], [0.25, 0.35, 0.42]);
    mb.box([hx - 6.5, RUNWAY_H + 27, -42.5], [hx + 6.5, RUNWAY_H + 28, -29.5], [0.8, 0.8, 0.78]);
    mb.box([40, RUNWAY_H, 60], [40.4, RUNWAY_H + 8, 60.4], [0.8, 0.8, 0.8]);
    mb.box([40.2, RUNWAY_H + 6.5, 60], [44, RUNWAY_H + 8, 60.4], [0.95, 0.45, 0.15]);
    return renderer.mesh(mb);
  }

  function buildRingMesh(renderer) {
    var mb = new S.MeshBuilder();
    var R = 16, r = 1.6, seg = 16, side = 4;
    function pt(i, j) {
      var a = (i / seg) * Math.PI * 2, b = (j / side) * Math.PI * 2;
      var rr = R + Math.cos(b) * r;
      return [Math.cos(a) * rr, Math.sin(a) * rr, Math.sin(b) * r];
    }
    for (var i = 0; i < seg; i++) {
      for (var j = 0; j < side; j++) {
        mb.quad(pt(i, j), pt(i + 1, j), pt(i + 1, j + 1), pt(i, j + 1), [1, 0.71, 0.28]);
      }
    }
    return renderer.mesh(mb);
  }

  function buildWater(renderer) {
    var n = 48, cell = 90;
    var data = [];
    var half = (n * cell) / 2;
    var col = [0.16, 0.34, 0.47];
    for (var j = 0; j < n; j++) {
      for (var i = 0; i < n; i++) {
        var x0 = i * cell - half, z0 = j * cell - half, x1 = x0 + cell, z1 = z0 + cell;
        [[x0, z0], [x0, z1], [x1, z0], [x1, z0], [x0, z1], [x1, z1]].forEach(function (p) {
          data.push(p[0], SEA, p[1], 0, 1, 0, col[0], col[1], col[2]);
        });
      }
    }
    var m = renderer.mesh(new Float32Array(data));
    m.cell = cell;
    return m;
  }

  // ---------------------------------------------------------------- World --

  function World(renderer, viewChunks) {
    this.r = renderer;
    this.view = viewChunks || 6;
    this.chunks = new Map();
    this.airfield = buildAirfield(renderer);
    this.ringMesh = buildRingMesh(renderer);
    this.water = buildWater(renderer);
    this.collected = new Set();
  }

  World.prototype.key = function (cx, cz) { return cx + ',' + cz; };

  /**
   * Stream chunks around a point: build the nearest missing ones within a time budget
   * (milliseconds), drop far ones. Returns how many are still missing within `nearRadius`.
   */
  World.prototype.update = function (pos, budgetMs, nearRadius) {
    var pcx = Math.floor(pos[0] / CHUNK), pcz = Math.floor(pos[2] / CHUNK);
    var R = this.view;
    var missing = [];
    for (var dz = -R; dz <= R; dz++) {
      for (var dx = -R; dx <= R; dx++) {
        if (dx * dx + dz * dz > R * R + 1) continue;
        var k = this.key(pcx + dx, pcz + dz);
        if (!this.chunks.has(k)) missing.push([dx * dx + dz * dz, pcx + dx, pcz + dz]);
      }
    }
    missing.sort(function (a, b) { return a[0] - b[0]; });
    var t0 = performance.now();
    var built = 0;
    for (var i = 0; i < missing.length; i++) {
      var cx = missing[i][1], cz = missing[i][2];
      this.chunks.set(this.key(cx, cz), {
        cx: cx, cz: cz,
        terrain: buildTerrain(this.r, cx, cz),
        props: buildProps(this.r, cx, cz),
        clouds: buildClouds(this.r, cx, cz),
        rings: buildRings(cx, cz),
      });
      built++;
      if (performance.now() - t0 > budgetMs) break; // keep frames smooth
    }
    var near = nearRadius || R;
    var nearMissing = 0;
    for (i = built; i < missing.length; i++) if (missing[i][0] <= near * near + 1) nearMissing++;
    var self = this;
    this.chunks.forEach(function (c, k) {
      var ddx = c.cx - pcx, ddz = c.cz - pcz;
      if (ddx * ddx + ddz * ddz > (R + 2) * (R + 2)) {
        self.r.free(c.terrain); self.r.free(c.props); self.r.free(c.clouds);
        self.chunks.delete(k);
      }
    });
    return nearMissing;
  };

  /** Rings near a point that haven't been collected yet. */
  World.prototype.rings = function () {
    var out = [];
    var collected = this.collected;
    this.chunks.forEach(function (c) {
      c.rings.forEach(function (r) { if (!collected.has(r.id)) out.push(r); });
    });
    return out;
  };

  World.prototype.draw = function (cam, camFwd, time, night) {
    var r = this.r;
    var visible = 0;
    this.chunks.forEach(function (c) {
      var cx = (c.cx + 0.5) * CHUNK - cam[0], cz = (c.cz + 0.5) * CHUNK - cam[2];
      var dist = Math.sqrt(cx * cx + cz * cz);
      // Skip chunks well behind the camera.
      if (dist > CHUNK * 1.5 && (cx * camFwd[0] + cz * camFwd[2]) / dist < -0.55) return;
      r.draw(c.terrain, { texMode: 1, texAmt: 0.55 });
      if (c.props) r.draw(c.props, { texAmt: 0.25 });
      if (c.clouds) r.draw(c.clouds, { texAmt: 0.1, emissive: 0.45 * (1 - (night || 0) * 0.85) });
      visible++;
    });
    r.draw(this.airfield, { texMode: 1, texAmt: 0.35 });
    var pulse = 0.55 + Math.sin(time * 4) * 0.25;
    var self = this;
    this.rings().forEach(function (ring) {
      var q = S.Q.axisAngle([0, 1, 0], ring.yaw);
      r.draw(self.ringMesh, { model: S.M.compose(ring.p, q, 1), emissive: pulse, texAmt: 0, noCull: true });
    });
    var cell = this.water.cell;
    var wx = Math.round(cam[0] / cell) * cell, wz = Math.round(cam[2] / cell) * cell;
    r.draw(this.water, { model: S.M.compose([wx, 0, wz], [0, 0, 0, 1], 1), water: true, texAmt: 0.15, texMode: 1, alpha: 0.86 });
    return visible;
  };

  S.World = World;
  S.world = { heightAt: heightAt, normalAt: normalAt, CHUNK: CHUNK, RUNWAY_H: RUNWAY_H, RUNWAY_HALF_L: RUNWAY_HALF_L,
    RUNWAY_HALF_W: RUNWAY_HALF_W, SEA: SEA, terrainColor: terrainColor, runwayDistance: runwayDistance };
})(window.Skyward = window.Skyward || {});
