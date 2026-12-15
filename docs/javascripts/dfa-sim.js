/*
 * DFA simulator widget.
 *
 * Usage in any Markdown page (raw HTML, blank line before and after):
 *
 *   <div class="dfa-sim" data-dfa='{
 *     "title": "Even number of 1s",
 *     "alphabet": ["0", "1"],
 *     "states": { "q_even": {"x": 60, "y": 90}, "q_odd": {"x": 260, "y": 90} },
 *     "start": "q_even",
 *     "accept": ["q_even"],
 *     "delta": { "q_even": {"0": "q_even", "1": "q_odd"},
 *                "q_odd":  {"0": "q_odd",  "1": "q_even"} },
 *     "examples": ["110", "1101"]
 *   }'></div>
 *
 * State names like "q_even" render as q with subscript "even".
 * A state may add "loop": "up" | "down" | "left" | "right" to choose which
 * side its self-loop is drawn on (default "up").
 * Coordinates are in SVG units; the diagram scales to fit the page.
 */
(function () {
  "use strict";
  var NS = "http://www.w3.org/2000/svg";
  var R = 26;          // state radius
  var STEP_MS = 650;   // autoplay speed

  function svgEl(tag, attrs, parent) {
    var e = document.createElementNS(NS, tag);
    for (var k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }

  function htmlEl(tag, cls, parent, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
  }

  // "q_even" -> q<sub>even</sub>, inside an SVG <text> or an HTML element.
  function stateLabel(name, parent, isSvg) {
    var i = name.indexOf("_");
    var main = i < 0 ? name : name.slice(0, i);
    var sub = i < 0 ? "" : name.slice(i + 1);
    if (isSvg) {
      parent.appendChild(document.createTextNode(main));
      if (sub) {
        var t = svgEl("tspan", { "baseline-shift": "sub", "font-size": "0.72em" }, parent);
        t.textContent = sub;
      }
    } else {
      parent.appendChild(document.createTextNode(main));
      if (sub) htmlEl("sub", null, parent, sub);
    }
  }

  function init(root, idx) {
    var spec;
    try {
      spec = JSON.parse(root.getAttribute("data-dfa"));
    } catch (err) {
      root.textContent = "DFA widget: invalid JSON (" + err.message + ")";
      return;
    }
    var names = Object.keys(spec.states);
    var accept = {};
    (spec.accept || []).forEach(function (s) { accept[s] = true; });
    var markerId = "dfa-arrow-" + idx;
    var markerOnId = "dfa-arrow-on-" + idx;

    root.textContent = "";
    if (spec.title) htmlEl("div", "dfa-sim__title", root, spec.title);

    // ---------- Diagram ----------
    var xs = names.map(function (n) { return spec.states[n].x; });
    var ys = names.map(function (n) { return spec.states[n].y; });
    var minX = Math.min.apply(null, xs) - R - 50;
    var maxX = Math.max.apply(null, xs) + R + 20;
    var minY = Math.min.apply(null, ys) - R - 60;
    var maxY = Math.max.apply(null, ys) + R + 25;
    names.forEach(function (n) {
      var s = spec.states[n];
      if (s.loop === "down") maxY = Math.max(maxY, s.y + R + 70);
      if (s.loop === "right") maxX = Math.max(maxX, s.x + R + 70);
      if (s.loop === "left") minX = Math.min(minX, s.x - R - 70);
    });
    var svg = svgEl("svg", {
      "class": "dfa-sim__svg",
      viewBox: [minX, minY, maxX - minX, maxY - minY].join(" "),
      role: "img",
      "aria-label": "State transition diagram" + (spec.title ? " for " + spec.title : "")
    }, root);
    svg.style.maxWidth = (maxX - minX) * 1.4 + "px";

    var defs = svgEl("defs", {}, svg);
    [[markerId, "dfa-sim__arrowhead"], [markerOnId, "dfa-sim__arrowhead dfa-sim__arrowhead--on"]].forEach(function (m) {
      var mk = svgEl("marker", { id: m[0], viewBox: "0 0 10 10", refX: 9, refY: 5,
        markerWidth: 7, markerHeight: 7, orient: "auto-start-reverse" }, defs);
      svgEl("path", { d: "M0,0 L10,5 L0,10 z", "class": m[1] }, mk);
    });

    // Group transitions by (from, to) so parallel symbols share one arrow.
    var edges = {};
    names.forEach(function (from) {
      var row = spec.delta[from] || {};
      Object.keys(row).forEach(function (sym) {
        var key = from + "\u0000" + row[sym];
        (edges[key] = edges[key] || { from: from, to: row[sym], syms: [] }).syms.push(sym);
      });
    });

    var edgeEls = {};
    var edgeLayer = svgEl("g", {}, svg);
    Object.keys(edges).forEach(function (key) {
      var e = edges[key];
      var a = spec.states[e.from], b = spec.states[e.to];
      var g = svgEl("g", { "class": "dfa-sim__edge" }, edgeLayer);
      var d, lx, ly;
      if (e.from === e.to) {
        // Self-loop drawn "up" in local coords, then rotated to the state's "loop" side.
        var ang = { up: 0, right: 90, down: 180, left: 270 }[a.loop || "up"] * Math.PI / 180;
        var pt = function (px, py) {
          return [a.x + px * Math.cos(ang) - py * Math.sin(ang), a.y + px * Math.sin(ang) + py * Math.cos(ang)];
        };
        var p0 = pt(-11, -R + 2), c1 = pt(-38, -R - 48), c2 = pt(38, -R - 48), p1 = pt(11, -R + 2);
        var lp = pt(0, -R - 42);
        d = "M" + p0 + " C" + c1 + " " + c2 + " " + p1;
        lx = lp[0]; ly = lp[1] + (a.loop === "down" ? 10 : 0);
      } else {
        var dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy);
        var nx = -dy / len, ny = dx / len;
        var bend = edges[e.to + "\u0000" + e.from] ? 28 : 0;  // curve if there is a reverse edge
        var cx = (a.x + b.x) / 2 + nx * bend, cy = (a.y + b.y) / 2 + ny * bend;
        var sa = Math.hypot(cx - a.x, cy - a.y), sb = Math.hypot(cx - b.x, cy - b.y);
        var x1 = a.x + (cx - a.x) / sa * R, y1 = a.y + (cy - a.y) / sa * R;
        var x2 = b.x + (cx - b.x) / sb * (R + 1), y2 = b.y + (cy - b.y) / sb * (R + 1);
        d = "M" + x1 + "," + y1 + " Q" + cx + "," + cy + " " + x2 + "," + y2;
        lx = (a.x + b.x) / 2 + nx * (bend / 2 + 12);
        ly = (a.y + b.y) / 2 + ny * (bend / 2 + 12) + 4;
      }
      g._path = svgEl("path", { d: d, "class": "dfa-sim__edge-path", "marker-end": "url(#" + markerId + ")" }, g);
      var label = svgEl("text", { x: lx, y: ly, "text-anchor": "middle", "class": "dfa-sim__edge-label" }, g);
      label.textContent = e.syms.join(", ");
      edgeEls[key] = g;
    });

    // Start arrow
    var s0 = spec.states[spec.start];
    svgEl("path", { d: "M" + (s0.x - R - 40) + "," + s0.y + " L" + (s0.x - R - 1) + "," + s0.y,
      "class": "dfa-sim__edge-path", "marker-end": "url(#" + markerId + ")" }, svg);

    var nodeEls = {};
    names.forEach(function (n) {
      var p = spec.states[n];
      var g = svgEl("g", { "class": "dfa-sim__state" + (accept[n] ? " dfa-sim__state--accept" : "") }, svg);
      svgEl("circle", { cx: p.x, cy: p.y, r: R }, g);
      if (accept[n]) svgEl("circle", { cx: p.x, cy: p.y, r: R - 5, "class": "dfa-sim__inner" }, g);
      var t = svgEl("text", { x: p.x, y: p.y + 5, "text-anchor": "middle" }, g);
      stateLabel(n, t, true);
      nodeEls[n] = g;
    });

    // ---------- Controls ----------
    var controls = htmlEl("div", "dfa-sim__controls", root);
    var lab = htmlEl("label", null, controls, "Input string ");
    var input = htmlEl("input", null, lab);
    input.type = "text";
    input.spellcheck = false;
    input.autocomplete = "off";
    input.placeholder = "e.g. " + ((spec.examples || [])[0] || spec.alphabet.join(""));
    var btnReset = htmlEl("button", null, controls, "Reset");
    var btnStep = htmlEl("button", null, controls, "Step");
    var btnRun = htmlEl("button", null, controls, "Run");

    if (spec.examples && spec.examples.length) {
      var ex = htmlEl("div", "dfa-sim__examples", root, "Try: ");
      spec.examples.forEach(function (w) {
        var b = htmlEl("button", "dfa-sim__chip", ex, w === "" ? "ε" : w);
        b.addEventListener("click", function () { input.value = w; reset(); });
      });
    }

    var tape = htmlEl("div", "dfa-sim__tape", root);
    var trace = htmlEl("div", "dfa-sim__trace", root);
    var status = htmlEl("div", "dfa-sim__status", root);
    status.setAttribute("aria-live", "polite");

    // ---------- Simulation ----------
    var w = "", pos = 0, cur = spec.start, path = [], lastEdge = null, timer = null, error = null;

    function reset() {
      stop();
      w = input.value.trim();
      pos = 0;
      cur = spec.start;
      path = [spec.start];
      lastEdge = null;
      error = null;
      for (var i = 0; i < w.length; i++) {
        if (spec.alphabet.indexOf(w[i]) < 0) {
          error = "'" + w[i] + "' is not in Σ = {" + spec.alphabet.join(", ") + "}.";
          break;
        }
      }
      render();
    }

    function done() { return error || pos >= w.length; }

    function step() {
      if (done()) return false;
      var sym = w[pos];
      var next = (spec.delta[cur] || {})[sym];
      if (next === undefined) {
        error = "δ(" + cur + ", " + sym + ") is undefined, so the machine halts and rejects.";
        render();
        return false;
      }
      lastEdge = cur + "\u0000" + next;
      cur = next;
      pos++;
      path.push(sym, next);
      render();
      return !done();
    }

    function stop() {
      if (timer) clearInterval(timer);
      timer = null;
      btnRun.textContent = "Run";
    }

    function run() {
      if (timer) { stop(); return; }
      if (done()) reset();
      btnRun.textContent = "Pause";
      timer = setInterval(function () { if (!step()) stop(); }, STEP_MS);
    }

    function render() {
      names.forEach(function (n) {
        nodeEls[n].classList.toggle("dfa-sim__state--on", n === cur && !error);
      });
      Object.keys(edgeEls).forEach(function (k) {
        var on = k === lastEdge;
        edgeEls[k].classList.toggle("dfa-sim__edge--on", on);
        edgeEls[k]._path.setAttribute("marker-end", "url(#" + (on ? markerOnId : markerId) + ")");
      });

      tape.textContent = "";
      if (w === "") {
        htmlEl("span", "dfa-sim__cell dfa-sim__cell--empty", tape, "ε");
      }
      for (var i = 0; i < w.length; i++) {
        var cls = "dfa-sim__cell" + (i < pos ? " dfa-sim__cell--read" : i === pos && !done() ? " dfa-sim__cell--head" : "");
        htmlEl("span", cls, tape, w[i]);
      }

      trace.textContent = "";
      path.forEach(function (item, j) {
        if (j % 2 === 0) {
          var s = htmlEl("span", "dfa-sim__trace-state", trace);
          stateLabel(item, s, false);
        } else {
          htmlEl("span", "dfa-sim__trace-arrow", trace, " —" + item + "→ ");
        }
      });

      status.className = "dfa-sim__status";
      status.textContent = "";
      if (error) {
        status.classList.add("dfa-sim__status--reject");
        status.textContent = error;
      } else if (pos >= w.length) {
        var ok = !!accept[cur];
        status.classList.add(ok ? "dfa-sim__status--accept" : "dfa-sim__status--reject");
        status.appendChild(document.createTextNode((ok ? "Accepted" : "Rejected") + ": final state "));
        stateLabel(cur, status, false);
        status.appendChild(document.createTextNode(ok ? " ∈ F" : " ∉ F"));
      } else {
        status.appendChild(document.createTextNode("In state "));
        stateLabel(cur, status, false);
        status.appendChild(document.createTextNode(", next symbol '" + w[pos] + "'"));
      }
      btnStep.disabled = !!done();
    }

    input.addEventListener("input", reset);
    input.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); step(); } });
    btnReset.addEventListener("click", reset);
    btnStep.addEventListener("click", function () { stop(); step(); });
    btnRun.addEventListener("click", run);

    if (spec.examples && spec.examples.length) input.value = spec.examples[0];
    reset();
  }

  function initAll() {
    var roots = document.querySelectorAll(".dfa-sim");
    for (var i = 0; i < roots.length; i++) init(roots[i], i);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", initAll);
  else initAll();
})();
