/* Unified Job Manager face (Phase 6). The decisions (state machine, queues, priorities, limits, retries, resume rules, resource pressure) are made by the
   Rust core (li-background, ops bg_*); this file runs the work where it already runs (JavaScript here, the native services behind the app) and
   reports back. It never replaces an engine: conversion, OCR, TTS, translation and indexing keep their own code, they are only scheduled and observed.
   Without the native core a job simply runs at once (no queueing, no persistence), exactly like before. */
(function () {
  'use strict';
  var KEY = 'li-jobs-v1', jobs = {}, sig = { readerActive: false, audioActive: false }, subs = [], timer = null, pumping = false, again = false, saveT = null, lastProg = {}, reg = {}, local = [], seq = 0;

  function core() { return !!(window.LiCore && window.LiCore.available && window.LiCore.available() && window.LiCore.doc); }
  function call(op, req) { return window.LiCore.doc(Object.assign({ op: op }, req || {})); }
  function note(ev) { subs.slice().forEach(function (f) { try { f(ev); } catch (e) { } }); }
  // cheap samples, taken only when work is dispatched (never on a timer)
  function sample() {
    var r = { readerActive: !!sig.readerActive, audioActive: !!sig.audioActive, cores: (navigator && navigator.hardwareConcurrency) || 4 };
    try { if (navigator.deviceMemory) r.memGB = navigator.deviceMemory; var m = window.performance && window.performance.memory; if (m && m.jsHeapSizeLimit) { r.heapUsed = m.usedJSHeapSize; r.heapLimit = m.jsHeapSizeLimit; } } catch (e) { }
    return r;
  }
  function cancelled(msg) { var e = new Error(msg || 'cancelled'); e.cancelled = true; return e; }
  function save() {
    if (!core() || saveT) return;
    saveT = setTimeout(function () { saveT = null; call('bg_snapshot').then(function (s) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { } }).catch(function () { }); }, 600);
  }
  function wake() { if (timer) return; timer = setTimeout(function () { timer = null; pump(); }, 4000); }

  function ctxFor(id, job) {
    return {
      id: id, signal: job.ctrl.signal, input: job.spec.input, checkpoint: job.checkpointIn,
      isCancelled: function () { return job.ctrl.signal.aborted; },
      progress: function (done, total, stage) {
        var now = Date.now(), last = lastProg[id] || 0; if (now - last < 150 && done < total) return; lastProg[id] = now;
        job.view = Object.assign(job.view || {}, { done: done, total: total, stage: stage || '' }); note({ type: 'progress', id: id, done: done, total: total, stage: stage || '' });
        return call('bg_update', { id: id, event: 'progress', done: done, total: total, stage: stage || '' }).catch(function () { });
      },
      save: function (cp) { return call('bg_update', { id: id, event: 'checkpoint', checkpoint: cp }).then(save).catch(function () { }); },
      cleanup: function (path) { return call('bg_update', { id: id, event: 'cleanup', paths: [path] }).catch(function () { }); },
      // a safe stopping point: throws when cancelled, waits while paused
      tick: function () {
        if (job.ctrl.signal.aborted) return Promise.reject(cancelled());
        if (!job.pauseReq) return Promise.resolve();
        return call('bg_update', { id: id, event: 'paused' }).catch(function () { }).then(function () { note({ type: 'paused', id: id }); return new Promise(function (res) { job.suspended = res; }); }).then(function () { if (job.ctrl.signal.aborted) throw cancelled(); });
      }
    };
  }

  function exec(id) {
    var job = jobs[id]; if (!job) return;
    if (job.suspended) { var r = job.suspended; job.suspended = null; r(); return; }
    var fn = job.fn; if (!fn) { var rg = reg[job.kind]; fn = rg && rg.resume ? rg.resume(job.view || {}) : null; }
    if (!fn) { call('bg_update', { id: id, event: 'fail', error: 'no-runner' }).catch(function () { }); finish(id, new Error('no-runner')); return; }
    note({ type: 'start', id: id });
    Promise.resolve().then(function () { return fn(ctxFor(id, job)); }).then(function (out) {
      return call('bg_update', { id: id, event: 'done', output: out && typeof out === 'object' && JSON.stringify(out).length < 2000 ? out : null }).catch(function () { }).then(function () { finish(id, null, out); });
    }, function (err) {
      if ((err && err.cancelled) || job.ctrl.signal.aborted) return call('bg_update', { id: id, event: 'cancelled' }).catch(function () { }).then(function () { finish(id, err && err.cancelled ? err : cancelled()); });
      return call('bg_update', { id: id, event: 'fail', error: String(err && err.message || err).slice(0, 180), transient: !!(err && err.transient) }).then(function (v) {
        if (v && v.state === 'queued') { note({ type: 'retry', id: id }); setTimeout(pump, 1100); return; }
        finish(id, err);
      }, function () { finish(id, err); });
    });
  }
  function finish(id, err, out) {
    var job = jobs[id]; delete jobs[id]; delete lastProg[id]; if (!job) return;
    note({ type: err ? (err.cancelled ? 'cancelled' : 'failed') : 'done', id: id, error: err && String(err.message || err) });
    if (err) job.reject(err); else job.resolve(out);
    save(); pump();
  }
  function pump() {
    if (!core()) return; if (pumping) { again = true; return; } pumping = true;
    call('bg_next', { res: sample() }).then(function (r) { (r.start || []).forEach(exec); if (r.deferred > 0) wake(); }).catch(function () { }).then(function () { pumping = false; if (again) { again = false; pump(); } });
  }

  window.LiJobs = {
    /* spec: {kind, key?, priority: interactive|high|normal|low|idle, heavy?, resumable?, fp?, input?, maxRetries?, dedupe?}; fn(ctx) -> promise */
    run: function (spec, fn) {
      if (!core()) {      // no native core: run immediately, track only for display
        var lid = 'l' + (++seq), rec = { id: lid, kind: spec.kind, state: 'running', progress: 0 }; local.push(rec); if (local.length > 30) local.shift(); var job = { ctrl: new AbortController(), spec: spec, kind: spec.kind };
        return Promise.resolve().then(function () { return fn(ctxFor2(lid, job, rec)); }).then(function (o) { rec.state = 'done'; rec.progress = 1; return o; }, function (e) { rec.state = e && e.cancelled ? 'cancelled' : 'failed'; throw e; });
      }
      return call('bg_submit', { kind: spec.kind, key: spec.key || '', priority: spec.priority || 'normal', class: spec.heavy ? 'heavy' : 'light', resumable: !!spec.resumable, fp: spec.fp || '', input: spec.input || null, maxRetries: spec.maxRetries || 0, dedupe: spec.dedupe || 'join' }).then(function (r) {
        if (jobs[r.id]) return jobs[r.id].promise;          // joined an identical running or queued job
        var job = { fn: fn, kind: spec.kind, spec: spec, ctrl: new AbortController(), view: { id: r.id, kind: spec.kind, input: spec.input } };
        job.promise = new Promise(function (res, rej) { job.resolve = res; job.reject = rej; }); jobs[r.id] = job; note({ type: 'queued', id: r.id, kind: spec.kind });
        if (spec.resumable) save(); pump(); return job.promise;
      });
    },
    cancel: function (id) { var j = jobs[id]; if (j) { j.ctrl.abort(); if (j.suspended) { var r = j.suspended; j.suspended = null; r(); } }
      return core() ? call('bg_cancel', { id: id }).then(function (v) { if (v.state === 'cancelled' && jobs[id]) finish(id, cancelled()); return v; }) : Promise.resolve(null); },
    pause: function (id) { var j = jobs[id]; if (j) j.pauseReq = true; return call('bg_pause', { id: id }); },
    resume: function (id) { var j = jobs[id]; if (j) j.pauseReq = false; return call('bg_resume', { id: id }).then(function (v) { pump(); return v; }); },
    pauseQueue: function (kind, on) { return call('bg_pause_queue', { kind: kind, on: !!on }).then(function (v) { if (!on) pump(); return v; }); },
    list: function (f) { return core() ? call('bg_list', f || {}).then(function (r) { return r.jobs; }) : Promise.resolve(local.slice()); },
    get: function (id) { return call('bg_get', { id: id }); },
    on: function (f) { subs.push(f); return function () { subs = subs.filter(function (x) { return x !== f; }); }; },
    /* activity signals from the reader and the audio services; they only change what may start beside them */
    signal: function (s) { var ch = false; Object.keys(s || {}).forEach(function (k) { if (sig[k] !== !!s[k]) { sig[k] = !!s[k]; ch = true; } }); if (ch) pump(); },
    resource: function () { return core() ? call('bg_resource', { res: sample() }) : Promise.resolve(null); },
    register: function (kind, h) { reg[kind] = h; },
    /* after a restart: validated resumable work goes back to the queue, the rest is marked failed with its reason; nothing starts without validation */
    restore: function () {
      if (!core()) return Promise.resolve(null); var snap = null; try { snap = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { }
      if (!snap || snap.v !== 1) return Promise.resolve(null);
      var fps = {}; return Promise.all((snap.jobs || []).filter(function (j) { return j.resumable && j.state !== 'done' && j.state !== 'failed' && j.state !== 'cancelled' && reg[j.kind] && reg[j.kind].fp; }).map(function (j) {
        return Promise.resolve(reg[j.kind].fp(j)).then(function (f) { fps[j.id] = f; }, function () { });
      })).then(function () { return call('bg_restore', { snapshot: snap, fps: fps }); }).then(function (r) {
        (r.failed || []).forEach(function (f) { var kind = ((snap.jobs || []).filter(function (j) { return j.id === f.id; })[0] || {}).kind; if (f.cleanup && f.cleanup.length && reg[kind] && reg[kind].cleanup) { try { reg[kind].cleanup(f.cleanup); } catch (e) { } } });
        (r.resumed || []).forEach(function (id) { var j = (snap.jobs || []).filter(function (x) { return x.id === id; })[0] || {}; jobs[id] = { fn: null, kind: j.kind, spec: { kind: j.kind, input: j.input }, ctrl: new AbortController(), checkpointIn: j.checkpoint, view: j, promise: Promise.resolve(), resolve: function () { }, reject: function () { } }; });
        pump(); save(); return r;
      });
    },
    _state: function () { return { active: Object.keys(jobs).length, local: local.length }; }
  };
  function ctxFor2(id, job, rec) { var c = ctxFor(id, job); c.progress = function (d, t) { rec.progress = t ? Math.min(0.99, d / t) : 0; }; c.save = c.cleanup = function () { return Promise.resolve(); }; c.tick = function () { return job.ctrl.signal.aborted ? Promise.reject(cancelled()) : Promise.resolve(); }; return c; }
})();
