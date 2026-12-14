/*
 * Skyward: input. Keyboard, mouse (pointer-lock flight and free look), gamepads and
 * touch all feed one control state, so every device can fly the plane on its own.
 */
(function (S) {
  'use strict';

  // One-press actions. Keyboard codes, so layouts other than QWERTY still work by position.
  var ACTION_KEYS = {
    KeyG: 'gear', KeyF: 'flaps', KeyC: 'camera', KeyV: 'cameraBack', KeyP: 'pause', Escape: 'pause',
    KeyH: 'help', F1: 'help', KeyR: 'reset', KeyT: 'autopilot', KeyN: 'time', KeyU: 'sound', KeyX: 'invert',
    KeyI: 'retro', Minus: 'resDown', Equal: 'resUp', KeyZ: 'hud', KeyM: 'map', KeyL: 'lookBack',
    Enter: 'start', NumpadEnter: 'start',
  };

  function Input(canvas, touchRoot) {
    this.canvas = canvas;
    this.keys = {};
    this.actions = [];
    this.mouse = { dx: 0, dy: 0, locked: false, lookDrag: false, lookX: 0, lookY: 0, wheel: 0 };
    this.mouseFlight = { x: 0, y: 0 };
    this.invertPitch = false;
    this.lastDevice = 'keyboard';
    this.touch = { stick: null, x: 0, y: 0, throttle: null, buttons: {} };
    this.padPrev = {};
    this.bind(touchRoot);
  }

  Input.prototype.bind = function (touchRoot) {
    var self = this;
    window.addEventListener('keydown', function (e) {
      if (e.target && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
      self.lastDevice = 'keyboard';
      if (!e.repeat && ACTION_KEYS[e.code]) {
        self.actions.push(ACTION_KEYS[e.code]);
        if (e.code !== 'Escape' || !self.mouse.locked) e.preventDefault();
      }
      if (!e.repeat && /^Digit[0-9]$/.test(e.code)) {
        var d = Number(e.code.slice(5));
        self.actions.push({ throttle: d === 0 ? 1 : (d - 1) / 9 });
      }
      if (/^(Arrow|Space|Shift|Control|Key[WASDQEBRF])/.test(e.code)) e.preventDefault();
      self.keys[e.code] = true;
    });
    window.addEventListener('keyup', function (e) { self.keys[e.code] = false; });
    window.addEventListener('blur', function () { self.keys = {}; });

    // Click the view to fly with the mouse (pointer lock). Right-drag looks around.
    this.canvas.addEventListener('click', function () {
      if (!self.mouse.locked && self.canvas.requestPointerLock && !self.isTouch) self.canvas.requestPointerLock();
    });
    document.addEventListener('pointerlockchange', function () {
      self.mouse.locked = document.pointerLockElement === self.canvas;
      self.mouseFlight.x = self.mouseFlight.y = 0;
    });
    this.canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    this.canvas.addEventListener('mousedown', function (e) { if (e.button === 2) self.mouse.lookDrag = true; });
    window.addEventListener('mouseup', function (e) { if (e.button === 2) self.mouse.lookDrag = false; });
    window.addEventListener('mousemove', function (e) {
      if (self.mouse.locked) {
        self.lastDevice = 'mouse';
        // Virtual stick: mouse movement deflects it; it re-centres slowly on its own.
        self.mouseFlight.x = S.clamp(self.mouseFlight.x + e.movementX / 260, -1, 1);
        self.mouseFlight.y = S.clamp(self.mouseFlight.y + e.movementY / 260, -1, 1);
      } else if (self.mouse.lookDrag) {
        self.mouse.lookX = S.clamp(self.mouse.lookX + e.movementX / 300, -Math.PI, Math.PI);
        self.mouse.lookY = S.clamp(self.mouse.lookY + e.movementY / 300, -1.2, 1.2);
      }
    });
    this.canvas.addEventListener('wheel', function (e) {
      e.preventDefault();
      self.mouse.wheel += e.deltaY > 0 ? -0.05 : 0.05;
    }, { passive: false });

    if (touchRoot) this.bindTouch(touchRoot);
  };

  Input.prototype.bindTouch = function (root) {
    var self = this;
    var stick = root.querySelector('[data-stick]');
    var knob = root.querySelector('[data-knob]');
    var throttle = root.querySelector('[data-throttle]');
    var fill = root.querySelector('[data-throttle-fill]');
    this.isTouch = window.matchMedia('(pointer: coarse)').matches;
    root.hidden = !this.isTouch;
    window.addEventListener('touchstart', function () {
      if (!self.isTouch) { self.isTouch = true; root.hidden = false; }
      self.lastDevice = 'touch';
    }, { passive: true });

    function stickMove(e) {
      var r = stick.getBoundingClientRect();
      var x = ((e.clientX - r.left) / r.width) * 2 - 1, y = ((e.clientY - r.top) / r.height) * 2 - 1;
      var l = Math.hypot(x, y);
      if (l > 1) { x /= l; y /= l; }
      self.touch.x = x; self.touch.y = y;
      var travel = r.width * 0.25;
      knob.style.transform = 'translate(' + x * travel + 'px,' + y * travel + 'px)';
    }
    stick.addEventListener('pointerdown', function (e) { stick.setPointerCapture(e.pointerId); self.touch.stick = e.pointerId; stickMove(e); });
    stick.addEventListener('pointermove', function (e) { if (self.touch.stick === e.pointerId) stickMove(e); });
    function stickEnd() { self.touch.stick = null; self.touch.x = self.touch.y = 0; knob.style.transform = ''; }
    stick.addEventListener('pointerup', stickEnd);
    stick.addEventListener('pointercancel', stickEnd);

    function throttleMove(e) {
      var r = throttle.getBoundingClientRect();
      self.touch.throttle = S.clamp(1 - (e.clientY - r.top) / r.height, 0, 1);
    }
    throttle.addEventListener('pointerdown', function (e) { throttle.setPointerCapture(e.pointerId); throttleMove(e); });
    throttle.addEventListener('pointermove', function (e) { if (e.buttons) throttleMove(e); });
    this.setThrottleFill = function (t) { fill.style.height = Math.round(t * 100) + '%'; };

    root.querySelectorAll('[data-hold]').forEach(function (b) {
      var name = b.getAttribute('data-hold');
      b.addEventListener('pointerdown', function (e) { e.preventDefault(); self.touch.buttons[name] = true; });
      ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (ev) {
        b.addEventListener(ev, function () { self.touch.buttons[name] = false; });
      });
    });
    root.querySelectorAll('[data-action]').forEach(function (b) {
      b.addEventListener('click', function () { self.actions.push(b.getAttribute('data-action')); });
    });
  };

  function deadzone(v, dz) { return Math.abs(v) < dz ? 0 : (v - Math.sign(v) * dz) / (1 - dz); }

  /** Read everything for this frame. Returns axes plus the one-press actions since last frame. */
  Input.prototype.poll = function (dt) {
    var k = this.keys;
    var key = function () { for (var i = 0; i < arguments.length; i++) if (k[arguments[i]]) return 1; return 0; };
    var c = {
      pitch: key('KeyS', 'ArrowDown') - key('KeyW', 'ArrowUp'),
      roll: key('KeyD', 'ArrowRight') - key('KeyA', 'ArrowLeft'),
      yaw: key('KeyE') - key('KeyQ'),
      throttle: (key('ShiftLeft', 'ShiftRight', 'PageUp') - key('ControlLeft', 'ControlRight', 'PageDown')) * 0.6,
      throttleSet: null,
      boost: !!key('Space'),
      brake: !!key('KeyB'),
      lookX: 0, lookY: 0,
      actions: this.actions.splice(0),
    };

    // Mouse flight: the virtual stick drifts back to centre.
    if (this.mouse.locked) {
      c.roll += this.mouseFlight.x;
      c.pitch += this.mouseFlight.y;
      var back = Math.exp(-1.6 * dt);
      this.mouseFlight.x *= back;
      this.mouseFlight.y *= back;
    }
    if (this.mouse.wheel) { c.throttle += this.mouse.wheel / Math.max(dt, 1e-3); this.mouse.wheel = 0; }
    if (this.mouse.lookDrag || this.mouse.lookX || this.mouse.lookY) {
      c.lookX = this.mouse.lookX; c.lookY = this.mouse.lookY;
      if (!this.mouse.lookDrag) { this.mouse.lookX *= Math.exp(-4 * dt); this.mouse.lookY *= Math.exp(-4 * dt); }
    }

    // Gamepads (standard mapping).
    var pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (var i = 0; i < pads.length; i++) {
      var g = pads[i];
      if (!g || !g.connected) continue;
      var ax = g.axes, bt = function (n) { return g.buttons[n] ? g.buttons[n].value : 0; };
      var lx = deadzone(ax[0] || 0, 0.12), ly = deadzone(ax[1] || 0, 0.12);
      var rx = deadzone(ax[2] || 0, 0.15), ry = deadzone(ax[3] || 0, 0.15);
      var any = lx || ly || rx || ry || g.buttons.some(function (b) { return b.pressed; });
      if (any) this.lastDevice = 'gamepad';
      c.roll += lx; c.pitch += ly;
      c.yaw += bt(5) - bt(4);
      c.throttle += (bt(7) - bt(6)) * 0.6;
      c.lookX += rx * Math.PI * 0.9; c.lookY += ry * 1.1;
      if (bt(0) > 0.5) c.boost = true;
      if (bt(1) > 0.5) c.brake = true;
      var prev = this.padPrev[i] || {};
      var edges = { 2: 'gear', 3: 'camera', 9: 'pause', 8: 'help', 12: 'flaps', 13: 'flapsUp', 14: 'autopilot', 15: 'hud', 10: 'reset', 11: 'lookBack' };
      var now = {};
      for (var b in edges) {
        now[b] = bt(b) > 0.5;
        if (now[b] && !prev[b]) c.actions.push(edges[b]);
      }
      this.padPrev[i] = now;
    }

    // Touch.
    if (this.isTouch) {
      c.roll += this.touch.x;
      c.pitch += this.touch.y;
      if (this.touch.throttle !== null) { c.throttleSet = this.touch.throttle; this.touch.throttle = null; }
      if (this.touch.buttons.boost) c.boost = true;
      if (this.touch.buttons.brake) c.brake = true;
      if (this.touch.buttons.yawL) c.yaw -= 1;
      if (this.touch.buttons.yawR) c.yaw += 1;
    }

    if (this.invertPitch) c.pitch = -c.pitch;
    c.pitch = S.clamp(c.pitch, -1, 1);
    c.roll = S.clamp(c.roll, -1, 1);
    c.yaw = S.clamp(c.yaw, -1, 1);
    return c;
  };

  S.Input = Input;
})(window.Skyward = window.Skyward || {});
