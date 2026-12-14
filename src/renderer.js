/*
 * Skyward: WebGL renderer with a sixth-generation-console look.
 * The scene is drawn into a small framebuffer (vertex positions snapped to its pixel
 * grid, affine texture mapping, per-vertex lighting, distance fog), then scaled up
 * with nearest-neighbour sampling and an ordered dither down to 15-bit colour.
 */
(function (S) {
  'use strict';

  var MAIN_VS = [
    'attribute vec3 a_pos;',
    'attribute vec3 a_nrm;',
    'attribute vec3 a_col;',
    'uniform mat4 u_vp;',
    'uniform mat4 u_model;',
    'uniform vec2 u_snap;',
    'uniform vec3 u_cam;',
    'uniform vec3 u_sunDir;',
    'uniform vec3 u_sunCol;',
    'uniform vec3 u_ambient;',
    'uniform float u_emissive;',
    'uniform float u_fogNear;',
    'uniform float u_fogFar;',
    'uniform float u_water;',
    'uniform float u_time;',
    'uniform float u_texMode;',
    'varying vec3 v_col;',
    'varying vec3 v_uvw;',
    'varying float v_fog;',
    'void main() {',
    '  vec4 w = u_model * vec4(a_pos, 1.0);',
    '  vec3 n = normalize((u_model * vec4(a_nrm, 0.0)).xyz);',
    '  if (u_water > 0.5) {',
    '    float k = u_time * 0.9;',
    '    w.y += sin(w.x * 0.045 + k) * 0.7 + cos(w.z * 0.038 + k * 1.3) * 0.7;',
    '    n = normalize(vec3(-cos(w.x * 0.045 + k) * 0.03, 1.0, sin(w.z * 0.038 + k * 1.3) * 0.03));',
    '  }',
    '  vec4 clip = u_vp * w;',
    '  if (u_snap.x > 0.0 && clip.w > 0.0) {',
    '    clip.xy = floor(clip.xy / clip.w * u_snap + 0.5) / u_snap * clip.w;',
    '  }',
    '  gl_Position = clip;',
    '  float diff = max(dot(n, u_sunDir), 0.0);',
    '  vec3 lit = a_col * (u_ambient + u_sunCol * diff);',
    '  if (u_water > 0.5) {',
    '    vec3 view = normalize(u_cam - w.xyz);',
    '    float spec = pow(max(dot(reflect(-u_sunDir, n), view), 0.0), 24.0);',
    '    lit += u_sunCol * spec * 0.6;',
    '  }',
    '  v_col = mix(lit, a_col, u_emissive);',
    '  vec2 uv = u_texMode > 0.5 ? w.xz / 9.0 : (a_pos.xz + a_pos.yy) * 0.35;',
    '  v_uvw = vec3(uv * clip.w, clip.w);',
    '  float d = length(w.xyz - u_cam);',
    '  v_fog = clamp((d - u_fogNear) / (u_fogFar - u_fogNear), 0.0, 1.0);',
    '}',
  ].join('\n');

  var MAIN_FS = [
    'precision mediump float;',
    'uniform sampler2D u_tex;',
    'uniform vec3 u_fogCol;',
    'uniform float u_texAmt;',
    'uniform float u_alpha;',
    'varying vec3 v_col;',
    'varying vec3 v_uvw;',
    'varying float v_fog;',
    'void main() {',
    '  vec2 uv = v_uvw.xy / v_uvw.z;', // affine: interpolated in screen space, like old hardware
    '  float t = texture2D(u_tex, uv).r;',
    '  vec3 c = v_col * mix(1.0, 0.72 + 0.56 * t, u_texAmt);',
    '  c = mix(c, u_fogCol, v_fog * v_fog * (3.0 - 2.0 * v_fog));',
    '  gl_FragColor = vec4(c, u_alpha);',
    '}',
  ].join('\n');

  var SKY_VS = [
    'attribute vec3 a_pos;',
    'uniform mat4 u_vp;',
    'uniform vec3 u_cam;',
    'varying vec3 v_dir;',
    'void main() {',
    '  v_dir = a_pos;',
    '  vec4 p = u_vp * vec4(a_pos * 3000.0 + u_cam, 1.0);',
    '  gl_Position = p.xyww;',
    '}',
  ].join('\n');

  var SKY_FS = [
    'precision mediump float;',
    'uniform vec3 u_horizon;',
    'uniform vec3 u_zenith;',
    'uniform vec3 u_sunDir;',
    'uniform vec3 u_sunCol;',
    'uniform float u_night;',
    'varying vec3 v_dir;',
    'float hash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }',
    'void main() {',
    '  vec3 d = normalize(v_dir);',
    '  float up = max(d.y, 0.0);',
    '  vec3 c = mix(u_horizon, u_zenith, pow(up, 0.55));',
    '  float s = max(dot(d, u_sunDir), 0.0);',
    '  c += u_sunCol * (pow(s, 900.0) * 3.0 + pow(s, 12.0) * 0.25);',
    '  if (u_night > 0.0 && d.y > 0.0) {',
    '    float star = step(0.9975, hash(floor(d * 260.0)));',
    '    c += vec3(star) * u_night * up;',
    '  }',
    '  gl_FragColor = vec4(c, 1.0);',
    '}',
  ].join('\n');

  var POINT_VS = [
    'attribute vec3 a_pos;',
    'attribute vec4 a_col;',
    'attribute float a_size;',
    'uniform mat4 u_vp;',
    'uniform float u_scale;',
    'varying vec4 v_col;',
    'void main() {',
    '  vec4 p = u_vp * vec4(a_pos, 1.0);',
    '  gl_Position = p;',
    '  gl_PointSize = clamp(a_size * u_scale / max(p.w, 1.0), 1.0, 64.0);',
    '  v_col = a_col;',
    '}',
  ].join('\n');

  var POINT_FS = [
    'precision mediump float;',
    'varying vec4 v_col;',
    'void main() { gl_FragColor = v_col; }', // square points: on purpose, it's the era
  ].join('\n');

  var POST_VS = [
    'attribute vec2 a_pos;',
    'varying vec2 v_uv;',
    'void main() { v_uv = a_pos * 0.5 + 0.5; gl_Position = vec4(a_pos, 0.0, 1.0); }',
  ].join('\n');

  var POST_FS = [
    'precision mediump float;',
    'uniform sampler2D u_scene;',
    'uniform vec2 u_res;',
    'uniform float u_dither;',
    'uniform float u_flash;',
    'varying vec2 v_uv;',
    'float bayer(vec2 p) {',
    '  vec2 q = mod(floor(p), 4.0);',
    '  float i = q.x + q.y * 4.0;',
    // 4x4 Bayer matrix, unrolled for GLSL ES 1.0
    '  if (i < 1.0) return 0.0; if (i < 2.0) return 8.0; if (i < 3.0) return 2.0; if (i < 4.0) return 10.0;',
    '  if (i < 5.0) return 12.0; if (i < 6.0) return 4.0; if (i < 7.0) return 14.0; if (i < 8.0) return 6.0;',
    '  if (i < 9.0) return 3.0; if (i < 10.0) return 11.0; if (i < 11.0) return 1.0; if (i < 12.0) return 9.0;',
    '  if (i < 13.0) return 15.0; if (i < 14.0) return 7.0; if (i < 15.0) return 13.0; return 5.0;',
    '}',
    'void main() {',
    '  vec3 c = texture2D(u_scene, v_uv).rgb;',
    '  if (u_dither > 0.5) {',
    '    float b = (bayer(v_uv * u_res) + 0.5) / 16.0 - 0.5;',
    '    c = floor(c * 31.0 + 0.5 + b) / 31.0;',
    '  }',
    '  c = mix(c, vec3(1.0, 0.85, 0.6), u_flash);',
    '  gl_FragColor = vec4(c, 1.0);',
    '}',
  ].join('\n');

  function compile(gl, type, src) {
    var sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh) + '\n' + src);
    return sh;
  }

  function program(gl, vs, fs) {
    var p = gl.createProgram();
    gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vs));
    gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    var info = { prog: p, attr: {}, uni: {} };
    var n = gl.getProgramParameter(p, gl.ACTIVE_ATTRIBUTES);
    for (var i = 0; i < n; i++) { var a = gl.getActiveAttrib(p, i); info.attr[a.name] = gl.getAttribLocation(p, a.name); }
    n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (i = 0; i < n; i++) { var u = gl.getActiveUniform(p, i); info.uni[u.name] = gl.getUniformLocation(p, u.name); }
    return info;
  }

  // --------------------------------------------------------------- meshes --

  /** Collects flat-shaded triangles: 9 floats per vertex (position, normal, colour). */
  function MeshBuilder() { this.data = []; }
  MeshBuilder.prototype.tri = function (a, b, c, col) {
    var n = S.V.norm(S.V.cross(S.V.sub(b, a), S.V.sub(c, a)));
    var d = this.data;
    [a, b, c].forEach(function (p) { d.push(p[0], p[1], p[2], n[0], n[1], n[2], col[0], col[1], col[2]); });
  };
  MeshBuilder.prototype.quad = function (a, b, c, d, col) { this.tri(a, b, c, col); this.tri(a, c, d, col); };
  /** Axis-aligned box from min to max, optionally transformed by fn(point) -> point. */
  MeshBuilder.prototype.box = function (min, max, col, fn) {
    fn = fn || function (p) { return p; };
    var x0 = min[0], y0 = min[1], z0 = min[2], x1 = max[0], y1 = max[1], z1 = max[2];
    var P = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]].map(fn);
    var faces = [[4, 5, 6, 7], [1, 0, 3, 2], [5, 1, 2, 6], [0, 4, 7, 3], [7, 6, 2, 3], [0, 1, 5, 4]];
    var shade = [1, 0.8, 0.9, 0.9, 1.05, 0.7]; // fake ambient occlusion per face
    for (var i = 0; i < 6; i++) {
      var f = faces[i];
      var c = [col[0] * shade[i], col[1] * shade[i], col[2] * shade[i]];
      this.quad(P[f[0]], P[f[1]], P[f[2]], P[f[3]], c);
    }
  };
  MeshBuilder.prototype.cone = function (base, radius, height, sides, col) {
    var top = [base[0], base[1] + height, base[2]];
    for (var i = 0; i < sides; i++) {
      var a0 = (i / sides) * Math.PI * 2, a1 = ((i + 1) / sides) * Math.PI * 2;
      var p0 = [base[0] + Math.cos(a0) * radius, base[1], base[2] + Math.sin(a0) * radius];
      var p1 = [base[0] + Math.cos(a1) * radius, base[1], base[2] + Math.sin(a1) * radius];
      var shade = 0.85 + 0.15 * Math.cos(a0);
      this.tri(p0, top, p1, [col[0] * shade, col[1] * shade, col[2] * shade]);
    }
  };
  MeshBuilder.prototype.count = function () { return this.data.length / 9; };

  function Renderer(canvas) {
    var gl = canvas.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'high-performance' }) ||
             canvas.getContext('experimental-webgl', { antialias: false, alpha: false });
    if (!gl) throw new Error('WebGL is not available in this browser.');
    this.gl = gl;
    this.canvas = canvas;
    this.main = program(gl, MAIN_VS, MAIN_FS);
    this.sky = program(gl, SKY_VS, SKY_FS);
    this.points = program(gl, POINT_VS, POINT_FS);
    this.post = program(gl, POST_VS, POST_FS);
    this.internalHeight = 270;
    this.retro = true;
    this.flash = 0;
    this.texture = this.makeDetailTexture();
    this.quadBuf = this.buffer(new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]));
    this.skyMesh = this.makeSkyDome();
    this.pointBuf = gl.createBuffer();
    this.fbo = null;
  }

  Renderer.prototype.buffer = function (data, target) {
    var gl = this.gl;
    var b = gl.createBuffer();
    gl.bindBuffer(target || gl.ARRAY_BUFFER, b);
    gl.bufferData(target || gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    return b;
  };

  /** Upload a MeshBuilder (or raw arrays) as a drawable mesh. */
  Renderer.prototype.mesh = function (builderOrData, indices) {
    var data = builderOrData instanceof MeshBuilder ? new Float32Array(builderOrData.data) : builderOrData;
    var m = { vbo: this.buffer(data), count: indices ? indices.length : data.length / 9, ibo: null };
    if (indices) m.ibo = this.buffer(indices, this.gl.ELEMENT_ARRAY_BUFFER);
    return m;
  };

  Renderer.prototype.free = function (m) {
    if (!m) return;
    this.gl.deleteBuffer(m.vbo);
    if (m.ibo) this.gl.deleteBuffer(m.ibo);
  };

  Renderer.prototype.makeDetailTexture = function () {
    var gl = this.gl;
    var size = 64;
    var px = new Uint8Array(size * size * 4);
    for (var y = 0; y < size; y++) {
      for (var x = 0; x < size; x++) {
        var n = S.noise.fbm(x / 8, y / 8, 99, 3) * 0.5 + S.noise.hash2(x, y, 5) * 0.5;
        // Fold to tile seamlessly enough at this resolution.
        var v = Math.max(0, Math.min(255, (n * 0.5 + 0.5) * 255)) | 0;
        var i = (y * size + x) * 4;
        px[i] = px[i + 1] = px[i + 2] = v; px[i + 3] = 255;
      }
    }
    var t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, px);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    return t;
  };

  Renderer.prototype.makeSkyDome = function () {
    var pts = [];
    var rings = 8, segs = 16;
    function dir(r, s) {
      var el = (r / rings) * Math.PI - Math.PI / 2, az = (s / segs) * Math.PI * 2;
      return [Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az)];
    }
    for (var r = 0; r < rings; r++) {
      for (var s = 0; s < segs; s++) {
        var a = dir(r, s), b = dir(r, s + 1), c = dir(r + 1, s + 1), d = dir(r + 1, s);
        pts.push.apply(pts, a.concat(b, c, a, c, d));
      }
    }
    return { vbo: this.buffer(new Float32Array(pts)), count: pts.length / 3 };
  };

  /** Size the window canvas and the low-res scene framebuffer. */
  Renderer.prototype.resize = function () {
    var gl = this.gl;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var w = Math.max(1, Math.floor(this.canvas.clientWidth * dpr));
    var h = Math.max(1, Math.floor(this.canvas.clientHeight * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    var ih = this.retro ? Math.min(this.internalHeight, h) : h;
    var iw = Math.max(1, Math.round(ih * (w / h)));
    if (this.fbo && this.fbo.w === iw && this.fbo.h === ih) return;
    if (this.fbo) {
      gl.deleteFramebuffer(this.fbo.fb); gl.deleteTexture(this.fbo.tex); gl.deleteRenderbuffer(this.fbo.depth);
    }
    var tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, iw, ih, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    var depth = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, iw, ih);
    var fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.fbo = { fb: fb, tex: tex, depth: depth, w: iw, h: ih };
  };

  Renderer.prototype.begin = function (frame) {
    var gl = this.gl;
    this.resize();
    this.frame = frame;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo.fb);
    gl.viewport(0, 0, this.fbo.w, this.fbo.h);
    gl.clearColor(frame.fogColor[0], frame.fogColor[1], frame.fogColor[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);

    // Sky dome first, without depth writes.
    var sky = this.sky;
    gl.useProgram(sky.prog);
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);
    gl.uniformMatrix4fv(sky.uni.u_vp, false, frame.viewProj);
    gl.uniform3fv(sky.uni.u_cam, frame.cam);
    gl.uniform3fv(sky.uni.u_horizon, frame.fogColor);
    gl.uniform3fv(sky.uni.u_zenith, frame.zenith);
    gl.uniform3fv(sky.uni.u_sunDir, frame.skySun || frame.sunDir);
    gl.uniform3fv(sky.uni.u_sunCol, frame.night > 0.5 ? [0, 0, 0] : frame.sunCol);
    gl.uniform1f(sky.uni.u_night, frame.night);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.skyMesh.vbo);
    gl.enableVertexAttribArray(sky.attr.a_pos);
    gl.vertexAttribPointer(sky.attr.a_pos, 3, gl.FLOAT, false, 12, 0);
    gl.drawArrays(gl.TRIANGLES, 0, this.skyMesh.count);
    gl.disableVertexAttribArray(sky.attr.a_pos);
    gl.depthMask(true);
    gl.enable(gl.CULL_FACE);

    var p = this.main;
    gl.useProgram(p.prog);
    gl.uniformMatrix4fv(p.uni.u_vp, false, frame.viewProj);
    gl.uniform2f(p.uni.u_snap, this.retro ? this.fbo.w / 2 : 0, this.retro ? this.fbo.h / 2 : 0);
    gl.uniform3fv(p.uni.u_cam, frame.cam);
    gl.uniform3fv(p.uni.u_sunDir, frame.sunDir);
    gl.uniform3fv(p.uni.u_sunCol, frame.sunCol);
    gl.uniform3fv(p.uni.u_ambient, frame.ambient);
    gl.uniform3fv(p.uni.u_fogCol, frame.fogColor);
    gl.uniform1f(p.uni.u_fogNear, frame.fogNear);
    gl.uniform1f(p.uni.u_fogFar, frame.fogFar);
    gl.uniform1f(p.uni.u_time, frame.time);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.uniform1i(p.uni.u_tex, 0);
    gl.enableVertexAttribArray(p.attr.a_pos);
    gl.enableVertexAttribArray(p.attr.a_nrm);
    gl.enableVertexAttribArray(p.attr.a_col);
  };

  var IDENTITY = S.M.identity();

  /** Draw a mesh. opts: model, texMode (1 = world-space terrain texture), texAmt, emissive, water, alpha, noCull. */
  Renderer.prototype.draw = function (mesh, opts) {
    var gl = this.gl, p = this.main;
    opts = opts || {};
    gl.uniformMatrix4fv(p.uni.u_model, false, opts.model || IDENTITY);
    gl.uniform1f(p.uni.u_texMode, opts.texMode || 0);
    gl.uniform1f(p.uni.u_texAmt, opts.texAmt === undefined ? 0.6 : opts.texAmt);
    gl.uniform1f(p.uni.u_emissive, opts.emissive || 0);
    gl.uniform1f(p.uni.u_water, opts.water ? 1 : 0);
    gl.uniform1f(p.uni.u_alpha, opts.alpha === undefined ? 1 : opts.alpha);
    if (opts.alpha !== undefined && opts.alpha < 1) {
      gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
    }
    if (opts.noCull) gl.disable(gl.CULL_FACE);
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.vbo);
    gl.vertexAttribPointer(p.attr.a_pos, 3, gl.FLOAT, false, 36, 0);
    gl.vertexAttribPointer(p.attr.a_nrm, 3, gl.FLOAT, false, 36, 12);
    gl.vertexAttribPointer(p.attr.a_col, 3, gl.FLOAT, false, 36, 24);
    if (mesh.ibo) {
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.ibo);
      gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_SHORT, 0);
    } else {
      gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
    }
    if (opts.noCull) gl.enable(gl.CULL_FACE);
    if (opts.alpha !== undefined && opts.alpha < 1) { gl.disable(gl.BLEND); gl.depthMask(true); }
  };

  /** Particles: array of {p:[x,y,z], c:[r,g,b,a], s:size}. */
  Renderer.prototype.drawPoints = function (list) {
    if (!list.length) return;
    var gl = this.gl, p = this.points;
    var data = new Float32Array(list.length * 8);
    for (var i = 0; i < list.length; i++) {
      var q = list[i], o = i * 8;
      data[o] = q.p[0]; data[o + 1] = q.p[1]; data[o + 2] = q.p[2];
      data[o + 3] = q.c[0]; data[o + 4] = q.c[1]; data[o + 5] = q.c[2]; data[o + 6] = q.c[3];
      data[o + 7] = q.s;
    }
    var main = this.main;
    gl.disableVertexAttribArray(main.attr.a_pos);
    gl.disableVertexAttribArray(main.attr.a_nrm);
    gl.disableVertexAttribArray(main.attr.a_col);
    gl.useProgram(p.prog);
    gl.uniformMatrix4fv(p.uni.u_vp, false, this.frame.viewProj);
    gl.uniform1f(p.uni.u_scale, this.fbo.h * 1.2);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.pointBuf);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(p.attr.a_pos);
    gl.enableVertexAttribArray(p.attr.a_col);
    gl.enableVertexAttribArray(p.attr.a_size);
    gl.vertexAttribPointer(p.attr.a_pos, 3, gl.FLOAT, false, 32, 0);
    gl.vertexAttribPointer(p.attr.a_col, 4, gl.FLOAT, false, 32, 12);
    gl.vertexAttribPointer(p.attr.a_size, 1, gl.FLOAT, false, 32, 28);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.drawArrays(gl.POINTS, 0, list.length);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.disableVertexAttribArray(p.attr.a_pos);
    gl.disableVertexAttribArray(p.attr.a_col);
    gl.disableVertexAttribArray(p.attr.a_size);
    gl.useProgram(main.prog);
    gl.enableVertexAttribArray(main.attr.a_pos);
    gl.enableVertexAttribArray(main.attr.a_nrm);
    gl.enableVertexAttribArray(main.attr.a_col);
  };

  /** Upscale the low-res frame to the window with nearest sampling and dithering. */
  Renderer.prototype.end = function () {
    var gl = this.gl, p = this.post, main = this.main;
    gl.disableVertexAttribArray(main.attr.a_pos);
    gl.disableVertexAttribArray(main.attr.a_nrm);
    gl.disableVertexAttribArray(main.attr.a_col);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.useProgram(p.prog);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.fbo.tex);
    gl.uniform1i(p.uni.u_scene, 0);
    gl.uniform2f(p.uni.u_res, this.fbo.w, this.fbo.h);
    gl.uniform1f(p.uni.u_dither, this.retro ? 1 : 0);
    gl.uniform1f(p.uni.u_flash, this.flash);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
    gl.enableVertexAttribArray(p.attr.a_pos);
    gl.vertexAttribPointer(p.attr.a_pos, 2, gl.FLOAT, false, 8, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.disableVertexAttribArray(p.attr.a_pos);
  };

  S.MeshBuilder = MeshBuilder;
  S.Renderer = Renderer;
})(window.Skyward = window.Skyward || {});
