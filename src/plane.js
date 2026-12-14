/*
 * Skyward: the aircraft. A light single-engine plane with an arcade-leaning flight model:
 * thrust, lift from angle of attack (with stall), induced and parasitic drag, flaps,
 * gear, air brakes, weathervane stability, ground roll, landings and crashes.
 * Local axes: forward is -Z, up is +Y, right is +X. Units are metres and seconds.
 */
(function (S) {
  'use strict';

  var V = S.V, Q = S.Q;
  var W = S.world;

  var CFG = {
    thrust: 6.2,          // m/s² at full throttle, sea level
    boost: 8,             // extra m/s² with the afterburner (yes, on a prop plane; it's a game)
    lift: 0.0083,
    drag: 0.00066,
    induced: 0.0009,
    stallAoa: 0.28,
    gearUp: 0.7,          // belly to origin
    gearDown: 1.8,        // wheels to origin
  };

  function buildModel(renderer) {
    var cream = [0.9, 0.86, 0.74], red = [0.76, 0.2, 0.16], dark = [0.18, 0.24, 0.3], grey = [0.35, 0.36, 0.38];
    var mb = new S.MeshBuilder();
    function taper(z0, z1, endScale, lift) {
      return function (p) {
        var t = Math.max(0, Math.min(1, (p[2] - z0) / (z1 - z0)));
        var s = 1 + (endScale - 1) * t;
        return [p[0] * s, p[1] * s + lift * t, p[2]];
      };
    }
    mb.box([-0.55, -0.5, -4.0], [0.55, 0.55, -2.6], red, taper(-2.6, -4.0, 0.75, 0));
    mb.box([-0.66, -0.65, -2.6], [0.66, 0.72, 1.0], cream);
    mb.box([-0.66, -0.62, 1.0], [0.66, 0.7, 4.3], cream, taper(1.0, 4.3, 0.35, 0.35));
    mb.box([-0.67, -0.2, -2.0], [0.67, 0.05, 3.0], red, taper(1.0, 4.3, 0.37, 0.35)); // cheat line
    mb.box([-0.46, 0.7, -1.5], [0.46, 1.25, 0.6], dark, taper(-1.5, 0.6, 0.7, -0.15));
    function dihedral(p) { return [p[0], p[1] + Math.abs(p[0]) * 0.06, p[2]]; }
    mb.box([-5.6, -0.13, -1.35], [5.6, 0.11, 0.35], cream, dihedral);
    mb.box([-5.75, -0.14, -1.36], [-4.9, 0.12, 0.36], red, dihedral);
    mb.box([4.9, -0.14, -1.36], [5.75, 0.12, 0.36], red, dihedral);
    mb.box([-2.1, 0.3, 3.4], [2.1, 0.42, 4.25], cream);
    mb.box([-0.07, 0.42, 3.1], [0.07, 2.1, 4.3], cream, function (p) { return [p[0], p[1], p[2] + (p[1] - 0.42) * 0.45]; });
    mb.box([-0.08, 1.6, 3.3], [0.08, 2.15, 4.55], red, function (p) { return [p[0], p[1], p[2] + (p[1] - 1.6) * 0.45]; });
    var body = renderer.mesh(mb);

    var prop = new S.MeshBuilder();
    prop.box([-1.15, -0.1, -0.04], [1.15, 0.1, 0.04], [0.14, 0.14, 0.15]);
    prop.box([-0.22, -0.22, -0.32], [0.22, 0.22, 0.05], red);
    var propMesh = renderer.mesh(prop);

    var gear = new S.MeshBuilder();
    [-1.35, 1.35].forEach(function (x) {
      gear.box([x - 0.08, -1.25, -1.0], [x + 0.08, -0.5, -0.85], grey);
      gear.box([x - 0.16, -1.8, -1.22], [x + 0.16, -1.15, -0.62], [0.1, 0.1, 0.1]);
    });
    gear.box([-0.06, -0.95, 3.75], [0.06, -0.45, 3.85], grey);
    gear.box([-0.1, -1.05, 3.62], [0.1, -0.85, 3.98], [0.1, 0.1, 0.1]);
    var gearMesh = renderer.mesh(gear);

    var shadow = new S.MeshBuilder();
    shadow.quad([-5.5, 0, -1.3], [-5.5, 0, 0.3], [5.5, 0, 0.3], [5.5, 0, -1.3], [0, 0, 0]);
    shadow.quad([-0.7, 0, -4], [-0.7, 0, 4.2], [0.7, 0, 4.2], [0.7, 0, -4], [0, 0, 0]);
    shadow.quad([-2, 0, 3.4], [-2, 0, 4.2], [2, 0, 4.2], [2, 0, 3.4], [0, 0, 0]);
    var shadowMesh = renderer.mesh(shadow);

    return { body: body, prop: propMesh, gear: gearMesh, shadow: shadowMesh };
  }

  function Plane(renderer) {
    this.model = buildModel(renderer);
    this.reset();
  }

  Plane.prototype.reset = function () {
    this.pos = [0, W.RUNWAY_H + CFG.gearDown, W.RUNWAY_HALF_L - 40];
    this.q = Q.identity();              // facing north (-Z), down the runway
    this.v = [0, 0, 0];
    this.throttle = 0;
    this.gear = 1; this.gearTarget = 1;
    this.flaps = 1;                     // 0 up, 1 takeoff, 2 landing
    this.boostFuel = 1;
    this.boosting = false;
    this.braking = false;
    this.onGround = true;
    this.crashed = false;
    this.crashReason = '';
    this.stalled = false;
    this.aoa = 0;
    this.gForce = 1;
    this.propAngle = 0;
    this.events = [];                   // messages for the game: {type, text}
    this.airborneTime = 0;
  };

  Plane.prototype.axes = function () {
    return { fwd: Q.rotate(this.q, [0, 0, -1]), up: Q.rotate(this.q, [0, 1, 0]), right: Q.rotate(this.q, [1, 0, 0]) };
  };

  Plane.prototype.speed = function () { return V.len(this.v); };

  /** Euler-ish readouts for the HUD: heading (0 = north, clockwise), pitch and bank in radians. */
  Plane.prototype.attitude = function () {
    var a = this.axes();
    var heading = Math.atan2(a.fwd[0], -a.fwd[2]);
    if (heading < 0) heading += Math.PI * 2;
    var pitch = Math.asin(S.clamp(a.fwd[1], -1, 1));
    var bank = Math.atan2(-a.right[1], a.up[1]);
    return { heading: heading, pitch: pitch, bank: bank };
  };

  Plane.prototype.crash = function (reason) {
    if (this.crashed) return;
    this.crashed = true;
    this.crashReason = reason;
    this.v = [0, 0, 0];
    this.throttle = 0;
    this.events.push({ type: 'crash', text: reason });
  };

  /**
   * Advance the simulation. ctl: { pitch, roll, yaw } in [-1, 1] (pitch + is nose up,
   * roll + is right wing down, yaw + is nose right), boost and brake booleans.
   */
  Plane.prototype.step = function (dt, ctl) {
    if (this.crashed) return;
    var a = this.axes();
    var v = this.v;
    var s = V.len(v);
    var vf = V.dot(v, a.fwd), vu = V.dot(v, a.up), vr = V.dot(v, a.right);
    var density = S.clamp(1 - this.pos[1] / 9000, 0.3, 1);

    this.gear = S.damp(this.gear, this.gearTarget, 2.2, dt);
    this.propAngle += (8 + this.throttle * 60) * dt;

    // Aerodynamics.
    var aoa = s > 2 ? Math.atan2(-vu, Math.max(vf, 0.5)) : 0;
    var slip = s > 2 ? Math.atan2(vr, Math.max(vf, 0.5)) : 0;
    var absA = Math.abs(aoa);
    var cl = absA < CFG.stallAoa ? aoa * 5.2 : Math.sign(aoa) * Math.max(0.25, 1.46 - (absA - CFG.stallAoa) * 4);
    cl += this.flaps * 0.17 * (s > 5 ? 1 : 0);
    this.aoa = aoa;
    this.stalled = !this.onGround && absA > CFG.stallAoa + 0.02 && s > 8;

    var wantBoost = ctl.boost && this.boostFuel > 0.02;
    this.boosting = wantBoost;
    this.boostFuel = S.clamp(this.boostFuel + (wantBoost ? -0.14 : 0.035) * dt, 0, 1);
    this.braking = ctl.brake;

    var thrust = (this.throttle * CFG.thrust + (wantBoost ? CFG.boost : 0)) * (0.55 + 0.45 * density);
    var dragK = CFG.drag + CFG.induced * cl * cl + this.flaps * 0.00028 + this.gear * 0.00022 +
      (ctl.brake && !this.onGround ? 0.0026 : 0);
    var acc = V.scale(a.fwd, thrust);
    acc = V.addScaled(acc, a.up, cl * s * s * CFG.lift * density);
    acc = V.addScaled(acc, v, -s * dragK * density);
    acc = V.addScaled(acc, a.right, -vr * 1.1);
    acc[1] -= 9.81;
    this.gForce = V.dot(V.add(acc, [0, 9.81, 0]), a.up) / 9.81;
    this.v = v = V.addScaled(v, acc, dt);

    // Control and stability.
    if (!this.onGround) {
      var eff = S.clamp(s / 45, 0.1, 1.25);
      var buffet = this.stalled ? (Math.random() - 0.5) * 0.6 : 0;
      // Auto-trim: stability settles on the angle of attack that holds level flight at this speed.
      var neededCl = 9.81 / Math.max(CFG.lift * s * s * density, 1e-3) - this.flaps * 0.17;
      var trimAoa = S.clamp(neededCl / 5.2, 0, 0.2);
      var pitchRate = ctl.pitch * 1.45 * eff - (aoa - trimAoa) * 2.2 * eff + buffet;
      var rollRate = ctl.roll * 2.7 * eff + buffet * 0.5;
      var yawRate = ctl.yaw * 0.65 * eff + slip * 1.6 * eff;
      if (this.stalled) pitchRate -= 0.45; // the nose drops when the wing lets go
      var dq = Q.mul(Q.mul(Q.axisAngle([1, 0, 0], pitchRate * dt), Q.axisAngle([0, 0, 1], -rollRate * dt)), Q.axisAngle([0, 1, 0], -yawRate * dt));
      this.q = Q.normalize(Q.mul(this.q, dq));
      this.airborneTime += dt;
    }

    this.pos = V.addScaled(this.pos, v, dt);
    this.ground(dt, ctl);
  };

  Plane.prototype.ground = function (dt, ctl) {
    var p = this.pos;
    var h = W.heightAt(p[0], p[2]);
    var water = h < W.SEA;
    var floor = water ? W.SEA : h;
    var offset = CFG.gearUp + (CFG.gearDown - CFG.gearUp) * this.gear;
    var a = this.axes();

    if (p[1] - offset > floor + 0.05) {
      if (this.onGround) { this.onGround = false; this.airborneTime = 0; this.events.push({ type: 'liftoff' }); }
      // Wingtips and nose can still clip a slope.
      if (p[1] - 1.2 < floor && !this.onGround) { /* belly clearance handled below */ }
      return;
    }

    var s = this.speed();
    if (!this.onGround) {
      var sink = -this.v[1];
      var n = W.normalAt(p[0], p[2]);
      if (water) return this.crash(s > 15 ? 'Ditched in the water' : 'Splashdown');
      if (a.fwd[1] < -0.22 || sink > 20) return this.crash('Flew into the ground');
      if (a.up[1] < 0.86) return this.crash('Caught a wingtip');
      if (sink > 7.5) return this.crash('Hard landing (' + sink.toFixed(1) + ' m/s sink)');
      if (this.gear < 0.9 && s > 12) return this.crash('Belly landing: the gear was up');
      if (n[1] < 0.9 && s > 12) return this.crash('Landed on a slope');
      if (this.airborneTime > 2) {
        var onRunway = W.runwayDistance(p[0], p[2]) < 1;
        var grade = sink < 1.2 ? 'Butter' : sink < 2.5 ? 'Smooth' : sink < 4.5 ? 'Firm' : 'Rough';
        this.events.push({ type: 'landing', text: grade + ' landing' + (onRunway ? ' on the runway' : ''), sink: sink, runway: onRunway });
      }
    }

    // Rolling on the ground. Only stop it sinking: rising lift must be free to carry it off.
    this.onGround = true;
    if (p[1] < floor + offset) p[1] = floor + offset;
    var heading = Math.atan2(-a.fwd[0], -a.fwd[2]);
    var pitch = Math.asin(S.clamp(a.fwd[1], -1, 1));
    var hf = [-Math.sin(heading), 0, -Math.cos(heading)];
    var along = V.dot(this.v, hf);
    var friction = 0.35 + (ctl.brake ? 7 : 0) + (this.gear < 0.9 ? 6 : 0);
    var slowed = Math.max(Math.abs(along) - friction * dt, 0) * Math.sign(along);
    this.v = [hf[0] * slowed, Math.max(this.v[1], 0), hf[2] * slowed];

    var steer = (ctl.yaw + ctl.roll * 0.6) * 0.9 * S.clamp(Math.abs(along) / 6, 0, 1);
    heading -= steer * dt;
    if (ctl.pitch > 0.1 && along > 24) pitch = Math.min(pitch + ctl.pitch * 0.6 * dt, 0.28);
    else pitch = S.damp(pitch, 0, 3, dt);
    this.q = Q.mul(Q.axisAngle([0, 1, 0], heading), Q.axisAngle([1, 0, 0], pitch));
  };

  Plane.prototype.draw = function (renderer, hideBody) {
    var a = this.axes();
    if (!hideBody) {
      renderer.draw(this.model.body, { model: S.M.compose(this.pos, this.q, 1), texAmt: 0.2 });
      var hub = V.addScaled(this.pos, a.fwd, 4.05);
      renderer.draw(this.model.prop, { model: S.M.compose(hub, Q.mul(this.q, Q.axisAngle([0, 0, 1], this.propAngle)), 1), texAmt: 0 });
      if (this.gear > 0.05) {
        var tuck = V.addScaled(this.pos, a.up, (1 - this.gear) * 1.1);
        renderer.draw(this.model.gear, { model: S.M.compose(tuck, this.q, 1), texAmt: 0 });
      }
    }
    // Blob shadow on the ground below.
    var gh = Math.max(W.heightAt(this.pos[0], this.pos[2]), W.SEA);
    var height = this.pos[1] - gh;
    if (height < 250 && !this.crashed) {
      var yaw = Math.atan2(-a.fwd[0], -a.fwd[2]);
      var alpha = 0.45 * (1 - height / 250);
      renderer.draw(this.model.shadow, {
        model: S.M.compose([this.pos[0], gh + 0.4, this.pos[2]], Q.axisAngle([0, 1, 0], yaw), 1),
        alpha: alpha, texAmt: 0, emissive: 1, noCull: true,
      });
    }
  };

  S.Plane = Plane;
  S.PLANE_CFG = CFG;
})(window.Skyward = window.Skyward || {});
