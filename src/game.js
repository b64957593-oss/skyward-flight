/* Skyward: the game loop, cameras, sky, rings, particles, HUD and menus. */
(function (S) {
  'use strict';

  var V = S.V, Q = S.Q, M = S.M, W = S.world;
  var $ = function (id) { return document.getElementById(id); };
  var CAMERAS = ['Chase', 'Cockpit', 'Wing', 'Orbit', 'Fly-by'];
  var RESOLUTIONS = [180, 240, 270, 360, 480];
  var SETTINGS_KEY = 'skyward.settings';
  var DAY_LENGTH = 1200; // seconds for a full day

  function smoothstep(a, b, x) { var t = S.clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
  function mix3(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }

  // ---------------------------------------------------------------- setup --

  var canvas = $('view');
  var renderer;
  try {
    renderer = new S.Renderer(canvas);
  } catch (err) {
    $('fatal').hidden = false;
    $('fatal-msg').textContent = err.message;
    return;
  }

  var settings = { invert: false, retro: true, res: 2, sound: true, hud: true, map: true, best: 0 };
  try { Object.assign(settings, JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {}); } catch (e) { /* defaults */ }
  function saveSettings() { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch (e) { /* private mode */ } }

  var world = new S.World(renderer, 6);
  var plane = new S.Plane(renderer);
  var input = new S.Input(canvas, $('touch'));
  var audio = new S.Audio();
  input.invertPitch = settings.invert;
  renderer.retro = settings.retro;
  renderer.internalHeight = RESOLUTIONS[settings.res];
  audio.muted = !settings.sound;

  var state = {
    started: false, paused: true, help: false,
    camera: 0, lookBack: false, camQ: Q.identity(), camPos: null, flyby: null, orbit: 0,
    timeOfDay: 0.36, clock: 0,
    score: 0, rings: 0, combo: 0, comboTimer: 0,
    autopilot: null,
    particles: [],
    message: null, messageTimer: 0,
    crashTimer: 0,
    warn: '',
    lastFrame: performance.now(), accumulator: 0,
    fps: 60, mapTimer: 0, loading: true,
  };

  // -------------------------------------------------------------- helpers --

  function say(text, seconds, tone) {
    var el = $('message');
    el.textContent = text;
    el.className = 'message show' + (tone ? ' ' + tone : '');
    state.messageTimer = seconds || 2.5;
  }

  function emit(p, v, life, color, size, n, spread) {
    for (var i = 0; i < (n || 1); i++) {
      var sp = spread || 0;
      state.particles.push({
        p: [p[0] + (Math.random() - 0.5) * sp, p[1] + (Math.random() - 0.5) * sp, p[2] + (Math.random() - 0.5) * sp],
        v: [v[0] + (Math.random() - 0.5) * sp * 4, v[1] + (Math.random() - 0.5) * sp * 4, v[2] + (Math.random() - 0.5) * sp * 4],
        life: life * (0.7 + Math.random() * 0.6), max: life, c: color.slice(), s: size,
      });
    }
    if (state.particles.length > 1500) state.particles.splice(0, state.particles.length - 1500);
  }

  // ------------------------------------------------------------- actions --

  function handleAction(a) {
    if (typeof a === 'object' && a.throttle !== undefined) { plane.throttle = a.throttle; return; }
    switch (a) {
      case 'start': if (state.paused && !state.help) setPaused(false); break;
      case 'pause':
        if (state.help) { toggleHelp(false); break; }
        setPaused(!state.paused);
        break;
      case 'help': toggleHelp(!state.help); break;
      case 'gear':
        if (plane.onGround && plane.gearTarget === 1) { say("The gear stays down on the ground"); break; }
        plane.gearTarget = plane.gearTarget ? 0 : 1;
        audio.click();
        say(plane.gearTarget ? 'Gear down' : 'Gear up', 1.4);
        break;
      case 'flaps': plane.flaps = (plane.flaps + 1) % 3; audio.click(); say('Flaps ' + ['up', 'takeoff', 'landing'][plane.flaps], 1.4); break;
      case 'flapsUp': plane.flaps = Math.max(0, plane.flaps - 1); audio.click(); say('Flaps ' + ['up', 'takeoff', 'landing'][plane.flaps], 1.4); break;
      case 'camera': state.camera = (state.camera + 1) % CAMERAS.length; state.flyby = null; say(CAMERAS[state.camera] + ' camera', 1.2); break;
      case 'cameraBack': state.camera = (state.camera + CAMERAS.length - 1) % CAMERAS.length; state.flyby = null; say(CAMERAS[state.camera] + ' camera', 1.2); break;
      case 'lookBack': state.lookBack = !state.lookBack; break;
      case 'reset': respawn(); break;
      case 'autopilot':
        if (plane.onGround || plane.crashed) { say('Autopilot works in the air'); break; }
        state.autopilot = state.autopilot ? null : { alt: plane.pos[1] };
        say(state.autopilot ? 'Autopilot on: holding ' + Math.round(plane.pos[1]) + ' m' : 'Autopilot off', 1.8);
        break;
      case 'time': state.timeOfDay = (state.timeOfDay + 0.125) % 1; say(timeLabel(), 1.5); break;
      case 'sound': settings.sound = !settings.sound; audio.setMuted(!settings.sound); saveSettings(); say(settings.sound ? 'Sound on' : 'Sound off', 1.2); syncSettings(); break;
      case 'invert': settings.invert = input.invertPitch = !settings.invert; saveSettings(); say(settings.invert ? 'Pitch inverted' : 'Pitch normal', 1.4); syncSettings(); break;
      case 'retro': settings.retro = renderer.retro = !settings.retro; saveSettings(); say(settings.retro ? 'Retro filter on' : 'Retro filter off', 1.4); syncSettings(); break;
      case 'resDown': setRes(settings.res - 1); break;
      case 'resUp': setRes(settings.res + 1); break;
      case 'hud': settings.hud = !settings.hud; saveSettings(); $('hud').hidden = !settings.hud; syncSettings(); break;
      case 'map': settings.map = !settings.map; saveSettings(); $('minimap').hidden = !settings.map; syncSettings(); break;
    }
  }

  function setRes(i) {
    settings.res = S.clamp(i, 0, RESOLUTIONS.length - 1);
    renderer.internalHeight = RESOLUTIONS[settings.res];
    saveSettings();
    say('Render height ' + RESOLUTIONS[settings.res] + ' px', 1.4);
    syncSettings();
  }

  function timeLabel() {
    var hours = state.timeOfDay * 24;
    var h = Math.floor(hours), m = Math.floor((hours - h) * 60);
    return 'Time ' + String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
  }

  function respawn() {
    plane.reset();
    state.autopilot = null;
    state.crashTimer = 0;
    state.camPos = null;
    state.camQ = Q.identity();
    renderer.flash = 0;
    say('Back at the airfield. Throttle up and pull back at 130 km/h', 3.5);
  }

  function setPaused(p) {
    state.paused = p;
    $('menu').hidden = !p;
    if (p && document.pointerLockElement) document.exitPointerLock();
    if (!p) { state.started = true; audio.start(); state.lastFrame = performance.now(); $('menu-title').textContent = 'Paused'; $('start').textContent = 'Resume'; }
  }

  function toggleHelp(show) {
    state.help = show;
    if (show && !state.paused) setPaused(true);
    $('help').hidden = !show;
    $('menu').hidden = show || !state.paused;
    if (!show) $('start').focus(); else $('close-help').focus();
  }

  // ------------------------------------------------------------- update --

  function autopilotControls(ctl) {
    var manual = Math.abs(ctl.pitch) + Math.abs(ctl.roll) + Math.abs(ctl.yaw) > 0.3;
    if (manual) { state.autopilot = null; say('Autopilot off', 1.2); return; }
    var att = plane.attitude();
    ctl.roll = S.clamp(-att.bank * 2.2, -1, 1);
    var targetVs = S.clamp((state.autopilot.alt - plane.pos[1]) * 0.15, -8, 8);
    ctl.pitch = S.clamp((targetVs - plane.v[1]) * 0.12 - att.pitch * 0.6, -0.6, 0.6);
  }

  function collectRings() {
    var p = plane.pos;
    world.rings().forEach(function (ring) {
      var d = V.sub(p, ring.p);
      if (Math.abs(d[0]) > 30 || Math.abs(d[1]) > 30 || Math.abs(d[2]) > 30) return;
      var local = Q.rotate(Q.axisAngle([0, 1, 0], -ring.yaw), d);
      if (Math.abs(local[2]) < 7 && Math.hypot(local[0], local[1]) < 15) {
        world.collected.add(ring.id);
        state.combo = state.comboTimer > 0 ? state.combo + 1 : 1;
        state.comboTimer = 25;
        var points = 100 * state.combo;
        state.score += points;
        state.rings++;
        audio.ring(state.combo);
        emit(ring.p, [0, 0, 0], 1.2, [1, 0.75, 0.3, 1], 4, 40, 18);
        say('+' + points + (state.combo > 1 ? '  (combo ×' + state.combo + ')' : ''), 1.6, 'good');
      }
    });
  }

  function handlePlaneEvents() {
    plane.events.splice(0).forEach(function (e) {
      if (e.type === 'crash') {
        audio.crash();
        renderer.flash = 0.9;
        emit(plane.pos, [0, 6, 0], 2.2, [1, 0.55, 0.15, 1], 6, 120, 6);
        emit(plane.pos, [0, 4, 0], 5, [0.25, 0.25, 0.25, 0.9], 9, 80, 8);
        state.crashTimer = 4;
        state.autopilot = null;
        state.combo = 0;
        say(e.text + '. Respawning…', 4, 'bad');
      } else if (e.type === 'landing') {
        var bonus = e.runway ? Math.max(0, Math.round(300 - e.sink * 60)) : Math.max(0, Math.round(120 - e.sink * 25));
        if (bonus) state.score += bonus;
        audio.landing();
        emit(plane.pos, [0, 1, 0], 1.2, [0.7, 0.65, 0.55, 0.7], 5, 25, 4);
        say(e.text + (bonus ? '  +' + bonus : ''), 3, 'good');
      } else if (e.type === 'liftoff') {
        if (state.started && plane.speed() > 20) say('Airborne. Gear up with G', 2.4);
      }
    });
  }

  function update(dt) {
    var ctl = input.poll(dt);
    ctl.actions.forEach(function (a) {
      if (!state.started && !state.help && a !== 'help') { setPaused(false); return; }
      handleAction(a);
    });
    if (state.paused || state.help) { audio.update(plane, true); return; }

    state.clock += dt;
    state.timeOfDay = (state.timeOfDay + dt / DAY_LENGTH) % 1;

    if (ctl.throttleSet !== null) plane.throttle = ctl.throttleSet;
    plane.throttle = S.clamp(plane.throttle + ctl.throttle * dt, 0, 1);
    if (input.setThrottleFill) input.setThrottleFill(plane.throttle);
    if (state.autopilot) autopilotControls(ctl);
    state.look = { x: ctl.lookX, y: ctl.lookY };

    // Fixed-step physics for stable behaviour at any frame rate.
    state.accumulator += dt;
    var step = 1 / 120;
    while (state.accumulator >= step) {
      plane.step(step, ctl);
      state.accumulator -= step;
    }
    handlePlaneEvents();
    if (!plane.crashed) collectRings();

    if (plane.crashed) {
      state.crashTimer -= dt;
      if (Math.random() < 0.5) emit(plane.pos, [0, 8, 0], 3.5, [0.2, 0.2, 0.2, 0.7], 8, 1, 4);
      if (state.crashTimer <= 0) respawn();
    }
    if (state.comboTimer > 0) { state.comboTimer -= dt; if (state.comboTimer <= 0) state.combo = 0; }
    renderer.flash = Math.max(0, renderer.flash - dt * 1.5);

    // Effects: exhaust when boosting, wingtip vapour when pulling hard.
    var a = plane.axes();
    if (plane.boosting && !plane.crashed) {
      var tail = V.addScaled(V.addScaled(plane.pos, a.fwd, -2.6), a.up, -0.7);
      emit(tail, V.scale(plane.v, 0.6), 0.5, [1, 0.6, 0.2, 0.9], 3, 2, 0.4);
      emit(tail, V.scale(plane.v, 0.5), 1.6, [0.55, 0.55, 0.55, 0.5], 5, 1, 0.6);
    }
    if (!plane.onGround && plane.gForce > 3 && plane.speed() > 50) {
      [-5.6, 5.6].forEach(function (x) {
        emit(V.add(plane.pos, V.add(V.scale(a.right, x), V.scale(a.fwd, -0.5))), V.scale(plane.v, 0.9), 0.8, [1, 1, 1, 0.55], 2, 1, 0);
      });
    }
    for (var i = state.particles.length - 1; i >= 0; i--) {
      var q = state.particles[i];
      q.life -= dt;
      if (q.life <= 0) { state.particles.splice(i, 1); continue; }
      q.p = V.addScaled(q.p, q.v, dt);
      q.v = V.scale(q.v, Math.exp(-1.2 * dt));
      q.v[1] += 0.6 * dt;
      q.c[3] = Math.min(q.c[3], q.life / q.max);
    }

    // Warnings.
    state.warn = '';
    if (!plane.crashed && !plane.onGround) {
      var ahead = V.addScaled(plane.pos, plane.v, 4);
      var gAhead = Math.max(W.heightAt(ahead[0], ahead[2]), W.SEA);
      var landingConfig = plane.gear > 0.9 && plane.speed() < 55;
      if (ahead[1] < gAhead + 8 && plane.v[1] < -3 && !landingConfig) state.warn = 'Pull up';
      else if (plane.stalled) state.warn = 'Stall';
    }

    if (state.messageTimer > 0) {
      state.messageTimer -= dt;
      if (state.messageTimer <= 0) $('message').className = 'message';
    }

    audio.update(plane, false);
  }

  // ------------------------------------------------------------- camera --

  function cameraFor(dt, aspect) {
    var a = plane.axes();
    var look = state.look || { x: 0, y: 0 };
    var lookX = look.x + (state.lookBack ? Math.PI : 0);
    state.camQ = Q.slerp(state.camQ, plane.q, 1 - Math.exp(-5 * dt));
    var cq = state.camQ;
    var eye, target, up = [0, 1, 0], fov = 1.15, hideBody = false;
    var mode = CAMERAS[state.camera];
    var lookQ = Q.mul(Q.axisAngle([0, 1, 0], -lookX), Q.axisAngle([1, 0, 0], -look.y));

    if (mode === 'Chase') {
      var off = Q.rotate(Q.mul(cq, lookQ), [0, 4.2, 17]);
      eye = V.add(plane.pos, off);
      target = V.add(plane.pos, Q.rotate(Q.mul(cq, lookQ), [0, 1.6, -18]));
      up = V.norm(V.lerp(Q.rotate(cq, [0, 1, 0]), [0, 1, 0], 0.55));
    } else if (mode === 'Cockpit') {
      eye = V.add(plane.pos, Q.rotate(plane.q, [0, 1.05, -0.7]));
      target = V.add(eye, Q.rotate(Q.mul(plane.q, lookQ), [0, -0.02, -1]));
      up = Q.rotate(plane.q, [0, 1, 0]);
      fov = 1.3;
      hideBody = true;
    } else if (mode === 'Wing') {
      eye = V.add(plane.pos, Q.rotate(plane.q, [-7.2, 1.4, 2.2]));
      target = V.add(plane.pos, Q.rotate(Q.mul(plane.q, lookQ), [0, 0.6, -22]));
      up = Q.rotate(plane.q, [0, 1, 0]);
    } else if (mode === 'Orbit') {
      state.orbit += dt * 0.25;
      var yaw = state.orbit + lookX, pitch = 0.25 + look.y;
      eye = V.add(plane.pos, [Math.sin(yaw) * Math.cos(pitch) * 28, Math.sin(pitch) * 28, Math.cos(yaw) * Math.cos(pitch) * 28]);
      target = plane.pos;
    } else {
      if (!state.flyby || V.len(V.sub(state.flyby, plane.pos)) > 320) {
        var dir = V.len(plane.v) > 5 ? V.norm(plane.v) : a.fwd;
        var side = V.norm(V.cross(dir, [0, 1, 0]));
        state.flyby = V.add(V.add(plane.pos, V.scale(dir, 240)), V.add(V.scale(side, 35), [0, 6, 0]));
        var g = Math.max(W.heightAt(state.flyby[0], state.flyby[2]), W.SEA);
        state.flyby[1] = Math.max(state.flyby[1], g + 4);
      }
      eye = state.flyby;
      target = plane.pos;
      fov = S.clamp(0.9 - V.len(V.sub(eye, plane.pos)) / 900, 0.35, 0.9);
    }

    // Keep the camera above ground and water.
    var floor = Math.max(W.heightAt(eye[0], eye[2]), W.SEA) + 1.5;
    if (eye[1] < floor) eye = [eye[0], floor, eye[2]];
    if (mode === 'Chase' && plane.crashed) eye = V.add(plane.pos, [18, 12, 18]);

    var view = M.lookAt(eye, target, up);
    var proj = M.perspective(fov, aspect, 0.5, 4200);
    return { eye: eye, fwd: V.norm(V.sub(target, eye)), viewProj: M.multiply(proj, view), hideBody: hideBody, mode: mode };
  }

  function skyFor(t) {
    var ang = (t - 0.25) * Math.PI * 2;
    var el = Math.sin(ang);
    var az = Math.cos(ang);
    var sunDir = V.norm([az * 0.85, el, 0.45]);
    var day = smoothstep(0.02, 0.35, el), night = smoothstep(0.02, -0.22, el);
    var golden = Math.max(0, 1 - day - night);
    var horizon = mix3(mix3([0.62, 0.72, 0.79], [0.94, 0.6, 0.42], golden), [0.05, 0.07, 0.13], night);
    var zenith = mix3(mix3([0.3, 0.5, 0.76], [0.32, 0.38, 0.6], golden), [0.01, 0.02, 0.06], night);
    var sunCol = mix3(mix3([1, 0.95, 0.85], [1, 0.66, 0.42], golden), [0.16, 0.2, 0.32], night);
    var ambient = mix3(mix3([0.44, 0.47, 0.52], [0.4, 0.34, 0.36], golden), [0.1, 0.12, 0.2], night);
    var lightDir = night > 0.5 ? V.norm([-sunDir[0], 0.6, -sunDir[2]]) : (el < 0.05 ? V.norm([sunDir[0], 0.05, sunDir[2]]) : sunDir);
    return { sunDir: lightDir, skySun: sunDir, horizon: horizon, zenith: zenith, sunCol: sunCol, ambient: ambient, night: night };
  }

  // ---------------------------------------------------------------- HUD --

  var overlay = $('overlay');
  var octx = overlay.getContext('2d');
  var mapCanvas = $('minimap');
  var mctx = mapCanvas.getContext('2d');

  function fmt(n) { return Math.round(n).toLocaleString(); }

  function drawHud(cam) {
    var att = plane.attitude();
    var kmh = plane.speed() * 3.6;
    var agl = plane.pos[1] - Math.max(W.heightAt(plane.pos[0], plane.pos[2]), W.SEA) - 1.8 * plane.gear;
    $('spd').textContent = fmt(kmh);
    $('alt').textContent = fmt(plane.pos[1]);
    $('agl').textContent = fmt(Math.max(0, agl)) + ' m above ground';
    var vs = plane.v[1];
    $('vs').textContent = (vs >= 0 ? '+' : '−') + Math.abs(vs).toFixed(1) + ' m/s';
    $('thr-fill').style.width = Math.round(plane.throttle * 100) + '%';
    $('thr').textContent = Math.round(plane.throttle * 100) + '%';
    $('boost-fill').style.width = Math.round(plane.boostFuel * 100) + '%';
    $('boost-fill').classList.toggle('active', plane.boosting);
    setLamp('lamp-gear', plane.gear > 0.95 ? 'Gear down' : plane.gear < 0.05 ? 'Gear up' : 'Gear moving', plane.gear > 0.95);
    setLamp('lamp-flaps', 'Flaps ' + ['up', 'takeoff', 'landing'][plane.flaps], plane.flaps > 0);
    setLamp('lamp-brake', 'Brakes', plane.braking);
    setLamp('lamp-ap', state.autopilot ? 'Autopilot ' + Math.round(state.autopilot.alt) + ' m' : 'Autopilot off', !!state.autopilot);
    $('score').textContent = fmt(state.score);
    $('rings').textContent = state.rings + (state.rings === 1 ? ' ring' : ' rings');
    $('combo').textContent = state.combo > 1 ? 'Combo ×' + state.combo : '';
    $('clock').textContent = timeLabel().slice(5);
    $('cam-name').textContent = CAMERAS[state.camera] + ' camera';
    var warn = $('warn');
    warn.textContent = state.warn;
    warn.hidden = !state.warn;

    // Canvas layer: compass tape, horizon (cockpit) and the arrow to the nearest ring.
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var w = overlay.clientWidth, h = overlay.clientHeight;
    if (overlay.width !== Math.round(w * dpr)) { overlay.width = Math.round(w * dpr); overlay.height = Math.round(h * dpr); }
    octx.setTransform(dpr, 0, 0, dpr, 0, 0);
    octx.clearRect(0, 0, w, h);
    if (!settings.hud) return;
    octx.font = '600 13px system-ui, -apple-system, "Segoe UI", sans-serif';
    octx.textAlign = 'center';
    octx.lineWidth = 2;
    var ink = 'rgba(242,240,230,0.95)', shade = 'rgba(10,14,20,0.55)';

    // Compass.
    var cw = Math.min(360, w - 40), cx = w / 2, cy = 34;
    var deg = att.heading * 180 / Math.PI;
    octx.save();
    octx.beginPath(); octx.rect(cx - cw / 2, cy - 22, cw, 44); octx.clip();
    for (var d = Math.floor(deg / 5) * 5 - 60; d <= deg + 60; d += 5) {
      var x = cx + (d - deg) * (cw / 120);
      var norm = ((d % 360) + 360) % 360;
      var major = norm % 30 === 0;
      octx.strokeStyle = shade; octx.beginPath(); octx.moveTo(x + 1, cy + 9); octx.lineTo(x + 1, cy + (major ? 1 : 5)); octx.stroke();
      octx.strokeStyle = ink; octx.beginPath(); octx.moveTo(x, cy + 8); octx.lineTo(x, cy + (major ? 0 : 4)); octx.stroke();
      if (major) {
        var label = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[norm] || String(norm / 10);
        octx.fillStyle = shade; octx.fillText(label, x + 1, cy - 5);
        octx.fillStyle = ink; octx.fillText(label, x, cy - 6);
      }
    }
    octx.restore();
    octx.fillStyle = '#FFB547';
    octx.beginPath(); octx.moveTo(cx, cy + 12); octx.lineTo(cx - 6, cy + 20); octx.lineTo(cx + 6, cy + 20); octx.fill();

    // Cockpit horizon and pitch ladder.
    if (cam.mode === 'Cockpit' && !state.lookBack) {
      octx.save();
      octx.translate(w / 2, h / 2);
      octx.rotate(-att.bank);
      var pxPerRad = h / 1.3;
      octx.translate(0, att.pitch * pxPerRad);
      octx.strokeStyle = 'rgba(242,240,230,0.7)';
      octx.lineWidth = 1.5;
      for (var p = -30; p <= 30; p += 10) {
        var y = -p * Math.PI / 180 * pxPerRad;
        var half = p === 0 ? 160 : 50;
        octx.beginPath();
        if (p === 0) { octx.moveTo(-half, y); octx.lineTo(half, y); }
        else { octx.moveTo(-half, y); octx.lineTo(-18, y); octx.moveTo(18, y); octx.lineTo(half, y); }
        octx.stroke();
        if (p) { octx.fillStyle = 'rgba(242,240,230,0.8)'; octx.fillText(String(p), half + 16, y + 4); }
      }
      octx.restore();
      octx.strokeStyle = '#FFB547'; octx.lineWidth = 2;
      octx.beginPath(); octx.moveTo(w / 2 - 30, h / 2); octx.lineTo(w / 2 - 10, h / 2); octx.lineTo(w / 2, h / 2 + 8);
      octx.lineTo(w / 2 + 10, h / 2); octx.lineTo(w / 2 + 30, h / 2); octx.stroke();
    }

    // Nearest ring marker.
    var best = null, bestD = 2600;
    world.rings().forEach(function (r) { var dd = V.len(V.sub(r.p, plane.pos)); if (dd < bestD) { bestD = dd; best = r; } });
    if (best && !plane.crashed) {
      var vp = cam.viewProj, rp = best.p;
      var clip = [vp[0] * rp[0] + vp[4] * rp[1] + vp[8] * rp[2] + vp[12], vp[1] * rp[0] + vp[5] * rp[1] + vp[9] * rp[2] + vp[13], 0,
        vp[3] * rp[0] + vp[7] * rp[1] + vp[11] * rp[2] + vp[15]];
      var nx = clip[0] / Math.abs(clip[3]), ny = clip[1] / Math.abs(clip[3]);
      var onScreen = clip[3] > 0 && Math.abs(nx) < 0.92 && Math.abs(ny) < 0.85;
      var label = fmt(bestD) + ' m';
      if (onScreen) {
        var sx = (nx * 0.5 + 0.5) * w, sy = (0.5 - ny * 0.5) * h;
        octx.strokeStyle = '#FFB547'; octx.lineWidth = 2;
        octx.strokeRect(sx - 12, sy - 12, 24, 24);
        octx.fillStyle = shade; octx.fillText(label, sx + 1, sy + 29);
        octx.fillStyle = ink; octx.fillText(label, sx, sy + 28);
      } else {
        if (clip[3] < 0) { nx = -nx; ny = -ny; }
        var ang = Math.atan2(-ny, nx);
        var r = Math.min(w, h) * 0.38;
        var ax = w / 2 + Math.cos(ang) * r, ay = h / 2 + Math.sin(ang) * r;
        octx.save(); octx.translate(ax, ay); octx.rotate(ang);
        octx.fillStyle = '#FFB547';
        octx.beginPath(); octx.moveTo(14, 0); octx.lineTo(-8, -9); octx.lineTo(-4, 0); octx.lineTo(-8, 9); octx.fill();
        octx.restore();
        octx.fillStyle = shade; octx.fillText(label, ax + 1, ay + 25);
        octx.fillStyle = ink; octx.fillText(label, ax, ay + 24);
      }
    }
  }

  function setLamp(id, text, on) {
    var el = $(id);
    if (el.textContent !== text) el.textContent = text;
    el.classList.toggle('on', on);
  }

  function drawMinimap() {
    if (!settings.map) return;
    var size = 48, span = 3200;
    var img = mctx.createImageData(size, size);
    var cx = plane.pos[0], cz = plane.pos[2];
    for (var j = 0; j < size; j++) {
      for (var i = 0; i < size; i++) {
        var x = cx + (i / size - 0.5) * span, z = cz + (j / size - 0.5) * span;
        var hgt = W.heightAt(x, z);
        var c = hgt < W.SEA ? [0.16, 0.34, 0.47] : W.terrainColor(x, z, hgt, 0.95);
        if (W.runwayDistance(x, z) < 20) c = [0.25, 0.25, 0.27];
        var shadeK = hgt < W.SEA ? 1 : S.clamp(0.75 + (W.heightAt(x - 30, z - 30) - hgt) * -0.004, 0.6, 1.25);
        var o = (j * size + i) * 4;
        img.data[o] = c[0] * 255 * shadeK; img.data[o + 1] = c[1] * 255 * shadeK; img.data[o + 2] = c[2] * 255 * shadeK; img.data[o + 3] = 255;
      }
    }
    var tmp = drawMinimap.tmp || (drawMinimap.tmp = document.createElement('canvas'));
    tmp.width = tmp.height = size;
    tmp.getContext('2d').putImageData(img, 0, 0);
    var W2 = mapCanvas.width;
    mctx.imageSmoothingEnabled = false;
    mctx.drawImage(tmp, 0, 0, W2, W2);
    world.rings().forEach(function (r) {
      var rx = ((r.p[0] - cx) / span + 0.5) * W2, rz = ((r.p[2] - cz) / span + 0.5) * W2;
      if (rx < 0 || rz < 0 || rx > W2 || rz > W2) return;
      mctx.fillStyle = '#1b1f24'; mctx.fillRect(rx - 3, rz - 3, 6, 6);
      mctx.fillStyle = '#FFB547'; mctx.fillRect(rx - 2, rz - 2, 4, 4);
    });
    var hd = plane.attitude().heading;
    mctx.save();
    mctx.translate(W2 / 2, W2 / 2); mctx.rotate(hd);
    mctx.fillStyle = '#F2F0E6'; mctx.strokeStyle = '#1b1f24'; mctx.lineWidth = 2;
    mctx.beginPath(); mctx.moveTo(0, -8); mctx.lineTo(6, 6); mctx.lineTo(0, 3); mctx.lineTo(-6, 6); mctx.closePath();
    mctx.stroke(); mctx.fill();
    mctx.restore();
  }

  // ---------------------------------------------------------------- loop --

  function frame(now) {
    var dt = Math.min((now - state.lastFrame) / 1000, 0.1);
    state.lastFrame = now;
    state.fps = state.fps * 0.95 + (1 / Math.max(dt, 1e-3)) * 0.05;

    var remaining = world.update(plane.pos, state.loading ? 45 : 6, 3);
    if (state.loading) {
      $('loading-bar').style.width = Math.round(100 * (1 - remaining / 29)) + '%';
      if (remaining === 0) { state.loading = false; $('loading').hidden = true; $('menu').hidden = false; }
    }

    if (!state.loading) update(dt);

    var aspect = canvas.clientWidth / Math.max(canvas.clientHeight, 1);
    var cam = cameraFor(state.paused ? 0 : dt, aspect);
    var sky = skyFor(state.timeOfDay);
    renderer.begin({
      viewProj: cam.viewProj, cam: cam.eye, time: state.clock,
      fogColor: sky.horizon, zenith: sky.zenith, sunDir: sky.sunDir, sunCol: sky.sunCol, ambient: sky.ambient,
      night: sky.night, fogNear: 500, fogFar: world.view * W.CHUNK * 0.92, skySun: sky.skySun,
    });
    // The sky shader draws the sun from skySun; terrain is lit by sunDir (moonlight at night).
    world.draw(cam.eye, cam.fwd, state.clock, sky.night);
    if (!plane.crashed) plane.draw(renderer, cam.hideBody && !state.lookBack);
    renderer.drawPoints(state.particles);
    renderer.end();

    drawHud(cam);
    state.mapTimer -= dt;
    if (state.mapTimer <= 0) { drawMinimap(); state.mapTimer = 0.35; }
    requestAnimationFrame(frame);
  }

  // ---------------------------------------------------------------- menus --

  function syncSettings() {
    $('opt-invert').checked = settings.invert;
    $('opt-retro').checked = settings.retro;
    $('opt-sound').checked = settings.sound;
    $('opt-hud').checked = settings.hud;
    $('opt-map').checked = settings.map;
    $('opt-res').value = String(settings.res);
    $('hud').hidden = !settings.hud;
    $('minimap').hidden = !settings.map;
  }

  $('start').addEventListener('click', function () { setPaused(false); });
  $('open-help').addEventListener('click', function () { toggleHelp(true); });
  $('close-help').addEventListener('click', function () { toggleHelp(false); });
  $('respawn').addEventListener('click', function () { respawn(); setPaused(false); });
  $('opt-invert').addEventListener('change', function (e) { settings.invert = input.invertPitch = e.target.checked; saveSettings(); });
  $('opt-retro').addEventListener('change', function (e) { settings.retro = renderer.retro = e.target.checked; saveSettings(); });
  $('opt-sound').addEventListener('change', function (e) { settings.sound = e.target.checked; audio.setMuted(!settings.sound); saveSettings(); });
  $('opt-hud').addEventListener('change', function (e) { settings.hud = e.target.checked; saveSettings(); syncSettings(); });
  $('opt-map').addEventListener('change', function (e) { settings.map = e.target.checked; saveSettings(); syncSettings(); });
  $('opt-res').addEventListener('change', function (e) { setRes(Number(e.target.value)); });
  document.addEventListener('visibilitychange', function () { if (document.hidden && state.started && !state.paused) setPaused(true); });
  window.addEventListener('keydown', function () { audio.start(); }, { once: true });
  window.addEventListener('pointerdown', function () { audio.start(); }, { once: true });

  syncSettings();
  window.SkywardDebug = { state: state, plane: plane, world: world, renderer: renderer, handleAction: handleAction };
  requestAnimationFrame(function (t) { state.lastFrame = t; frame(t); });
})(window.Skyward);
