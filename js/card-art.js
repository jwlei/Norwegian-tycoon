// The card art: "Heirloom", a traditional French-suited pack with double-ended engraved courts, in 28 editions.
//
// How it fits together
//   geometry   paths as lists of absolute commands; smooth curves, ribbons, line patterns cut to a shape
//   GLYPH/SUIT the index characters and the four suit signs, drawn as outlines
//   Plate      an engraving plate: collects the marks of one figure by the name of their paint
//   COURTS     the twelve figures, drawn once each with named paints ("red", "gold", "hair"...)
//   STYLES     data only: paper, line weights and what each paint looks like
//   ORNAMENT   what a style adds around the figures: grounds, backdrops, frames
// Figures are engraved once and then only coloured per style, because the style menu shows many styles at a time.
// A new style is one entry in STYLES and one in ORNAMENT.
class CardArt {
    // Complete SVG text of a card face; an unknown style gives the normal one
    static face(suit, rank, style) { return this.#press.face(suit, rank, style); }
    // 0 is the red back, 1 the blue
    static back(variant) { return this.#press.back(variant); }
    static get styles() { return this.#press.styles; }

    // Everything below is private to the card art
    static #press = (() => {
        "use strict";
        // ---------------------------------------------------------------- numbers and paths
        const TAU = Math.PI * 2;
        const short = value => String(Math.round(value * 100) / 100).replace(/^(-?)0\./, "$1.");
        const lerp = (a, b, t) => a + (b - a) * t;
        const pairs = text => text.trim().split(/\s+/).map(p => p.split(",").map(Number));

        // "M0,0C1,1 2,2 3,3" (absolute M L H V C Q Z) -> [["M",0,0],["C",1,1,2,2,3,3]]. The drawings below repeat
        // the same few texts, so each is read once.
        const parsed = new Map();
        const parse = text => {
            if (parsed.has(text)) { return parsed.get(text); }
            const out = []; let x = 0, y = 0;
            for (const [, cmd, args] of text.matchAll(/([MLHVCQZ])([^MLHVCQZ]*)/g)) {
                if (cmd === "Z") { out.push(["Z"]); continue; }
                const v = (args.match(/-?(?:\d+\.?\d*|\.\d+)/g) || []).map(Number), step = { M: 2, L: 2, H: 1, V: 1, C: 6, Q: 4 }[cmd];
                for (let i = 0; i < v.length; i += step) {
                    const a = v.slice(i, i + step);
                    const next = cmd === "H" ? ["L", a[0], y] : cmd === "V" ? ["L", x, a[0]]
                        : cmd === "Q" ? ["C", lerp(x, a[0], 2 / 3), lerp(y, a[1], 2 / 3), lerp(a[2], a[0], 2 / 3), lerp(a[3], a[1], 2 / 3), a[2], a[3]] : [cmd, ...a];
                    out.push(next); x = next[next.length - 2]; y = next[next.length - 1];
                }
            }
            parsed.set(text, out);
            return out;
        };
        const path = d => typeof d === "string" ? parse(d) : d;
        const each = (d, fn) => path(d).map(command => {
            const out = [command[0]];
            for (let i = 1; i < command.length; i += 2) { const p = fn(command[i], command[i + 1]); out.push(p[0], p[1]); }
            return out;
        });
        // Move, scale, turn (degrees) and mirror a path: at({x, y, s, r, flip})
        const at = ({ x = 0, y = 0, s = 1, sy = Math.abs(s), r = 0, flip = false }) => {
            const c = Math.cos(r * TAU / 360), n = Math.sin(r * TAU / 360), sx = flip ? -s : s;
            return (px, py) => { const a = px * sx, b = py * sy; return [x + a * c - b * n, y + a * n + b * c]; };
        };
        const place = (d, where) => each(d, at(where));

        // Absolute commands -> compact relative path text, in whole steps of 1/FINE unit: integers are the
        // shortest way to write a path, and rounding errors do not add up. Draw it inside a scale(1/FINE) group.
        const FINE = 16;
        const pack = d => {
            // digit: the text so far ends in a digit, so a following positive number needs a space
            let out = "", x = 0, y = 0, sx = 0, sy = 0, last = "", digit = false;
            for (const c of path(d)) {
                const cmd = c[0], n = c.length;
                if (cmd === "Z") { out += "z"; last = "z"; digit = false; x = sx; y = sy; continue; }
                const dx = Math.round(c[n - 2] * FINE - x), dy = Math.round(c[n - 1] * FINE - y);
                let letter = cmd === "M" ? "m" : cmd === "C" ? "c" : dy ? dx ? "l" : "v" : "h";
                if (!dx && !dy && (cmd === "L" || (cmd === "M" && out && last !== "z"))) { continue; }
                if (letter !== last || letter === "m") { out += out ? letter : "M"; digit = false; }
                const write = v => { out += digit && v >= 0 ? " " + v : v; digit = true; };
                if (letter === "c") { for (let i = 1; i < 5; i++) { write(Math.round(c[i] * FINE - (i % 2 ? x : y))); } }
                if (letter !== "v") { write(dx); }
                if (letter !== "h") { write(dy); }
                last = letter; x += dx; y += dy;
                if (cmd === "M") { sx = x; sy = y; }
            }
            return out;
        };

        // The way back, for the pixel style: packed text -> absolute commands
        const unpack = text => {
            const out = []; let x = 0, y = 0, sx = 0, sy = 0;
            for (const [, cmd, args] of text.matchAll(/([a-zM])([^a-zM]*)/g)) {
                if (cmd === "z") { out.push(["Z"]); x = sx; y = sy; continue; }
                const v = (args.match(/-?\d+/g) || []).map(n => n / FINE);
                for (let i = 0; i < v.length;) {
                    if (cmd === "c") { out.push(["C", x + v[i], y + v[i + 1], x + v[i + 2], y + v[i + 3], x += v[i + 4], y += v[i + 5]]); i += 6; continue; }
                    if (cmd !== "v") { x += v[i++]; }
                    if (cmd !== "h") { y += v[i++]; }
                    if (cmd === "m" || cmd === "M") { sx = x; sy = y; }
                    out.push([cmd === "m" || cmd === "M" ? "M" : "L", x, y]);
                }
            }
            return out;
        };

        // Smooth curve through points (Catmull-Rom). With join, the curve continues the current subpath.
        const smooth = (points, { closed = false, join = false } = {}) => {
            const n = points.length, out = [[join ? "L" : "M", points[0][0], points[0][1]]];
            for (let i = 0; i < (closed ? n : n - 1); i++) {
                const a = closed ? points[(i + n - 1) % n] : points[Math.max(0, i - 1)], b = points[i], c = points[(i + 1) % n], d = closed ? points[(i + 2) % n] : points[Math.min(n - 1, i + 2)];
                out.push(["C", b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6, c[0] - (d[0] - b[0]) / 6, c[1] - (d[1] - b[1]) / 6, c[0], c[1]]);
            }
            if (closed) { out.push(["Z"]); }
            return out;
        };
        const poly = (points, closed = true) => [...points.map((p, i) => [i ? "L" : "M", ...p]), ...(closed ? [["Z"]] : [])];
        const oval = (x, y, rx, ry = rx) => { const k = .5523; return [["M", x - rx, y], ["C", x - rx, y - ry * k, x - rx * k, y - ry, x, y - ry], ["C", x + rx * k, y - ry, x + rx, y - ry * k, x + rx, y],
            ["C", x + rx, y + ry * k, x + rx * k, y + ry, x, y + ry], ["C", x - rx * k, y + ry, x - rx, y + ry * k, x - rx, y], ["Z"]]; };
        const lozenge = (x, y, rx, ry = rx) => poly([[x, y - ry], [x + rx, y], [x, y + ry], [x - rx, y]]);

        const dot = (x, y) => [["M", x, y], ["L", x + 1 / FINE, y]];     // a round pen touching the paper once

        const cubic = (a, b, c, d, t) => { const u = 1 - t; return u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d; };
        const flatten = (d, steps = 8) => {
            const lines = []; let line, x = 0, y = 0;
            for (const c of path(d)) {
                if (c[0] === "Z") { continue; }
                if (c[0] === "M") { lines.push(line = [[c[1], c[2]]]); }
                else if (c[0] === "L") { line.push([c[1], c[2]]); }
                else { for (let i = 1; i <= steps; i++) { line.push([cubic(x, c[1], c[3], c[5], i / steps), cubic(y, c[2], c[4], c[6], i / steps)]); } }
                x = c[c.length - 2]; y = c[c.length - 1];
            }
            return lines;
        };

        // ---------------------------------------------------------------- line patterns cut to a region
        // window: a convex polygon (clockwise on screen) outside which nothing will be seen
        const crop = (loop, window) => window.reduce((pts, a, i) => {
            const b = window[(i + 1) % window.length], side = p => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
            return pts.flatMap((p, j) => {
                const q = pts[(j + 1) % pts.length], u = side(p), v = side(q), mid = () => [lerp(p[0], q[0], u / (u - v)), lerp(p[1], q[1], u / (u - v))];
                return u >= 0 ? (v >= 0 ? [q] : [mid()]) : (v >= 0 ? [mid(), q] : []);
            });
        }, loop);
        const region = (d, window) => {
            const loops = flatten(d).map(l => window ? crop(l, window) : l).filter(l => l.length > 2);
            const edges = [], ts = []; let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
            for (const l of loops) {
                for (let i = 0; i < l.length; i++) {
                    const a = l[i], b = l[(i + 1) % l.length];
                    x0 = Math.min(x0, a[0]); x1 = Math.max(x1, a[0]); y0 = Math.min(y0, a[1]); y1 = Math.max(y1, a[1]);
                    if (a[0] !== b[0] || a[1] !== b[1]) { edges.push(a[0], a[1], b[0], b[1]); }
                }
            }
            const has = (x, y) => {
                let odd = false;
                for (let i = 0; i < edges.length; i += 4) {
                    const ay = edges[i + 1], by = edges[i + 3];
                    if ((ay > y) !== (by > y) && x < (edges[i + 2] - edges[i]) * (y - ay) / (by - ay) + edges[i]) { odd = !odd; }
                }
                return odd;
            };
            // Whether a disc is wholly inside (1), wholly outside (-1) or cut by the contour (0)
            const disc = (x, y, reach) => {
                for (let i = 0; i < edges.length; i += 4) {
                    const ax = edges[i], ay = edges[i + 1], ex = edges[i + 2] - ax, ey = edges[i + 3] - ay;
                    const t = Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey))), dx = ax + ex * t - x, dy = ay + ey * t - y;
                    if (dx * dx + dy * dy <= reach * reach) { return 0; }
                }
                return has(x, y) ? 1 : -1;
            };
            // Parts of the segment p-q that lie inside, pulled back a hair from the contour
            const cut = (p, q, gap = .12) => {
                const px = p[0], py = p[1], dx = q[0] - px, dy = q[1] - py, out = [];
                if (Math.max(px, q[0]) < x0 || Math.min(px, q[0]) > x1 || Math.max(py, q[1]) < y0 || Math.min(py, q[1]) > y1) { return out; }
                const len = Math.hypot(dx, dy); let odd = false;
                ts.length = 0;
                for (let i = 0; i < edges.length; i += 4) {
                    const ax = edges[i] - px, ay = edges[i + 1] - py, bx = edges[i + 2] - px, by = edges[i + 3] - py;
                    // Which side of the line through p and q the two ends of this edge are on
                    const u = dx * ay - dy * ax, v = dx * by - dy * bx;
                    if ((u > 0) === (v > 0)) { continue; }
                    const t = ((ax + (bx - ax) * u / (u - v)) * dx + (ay + (by - ay) * u / (u - v)) * dy) / (len * len);
                    if (t <= 0) { odd = !odd; } else if (t < 1) { ts.push(t); }
                }
                ts.sort((a, b) => a - b); ts.push(1);
                let from = 0;
                for (const to of ts) {
                    if (odd) {
                        const a = from > 0 ? from + gap / len : 0, b = to < 1 ? to - gap / len : 1;
                        if ((b - a) * len > .15) { out.push([[px + dx * a, py + dy * a], [px + dx * b, py + dy * b]]); }
                    }
                    odd = !odd; from = to;
                }
                return out;
            };
            return { has, disc, cut, x0, x1, y0, y1 };
        };
        // Polyline cut to a region; touching pieces stay one line
        const trace = (r, points) => {
            const out = [];
            for (let i = 1; i < points.length; i++) for (const [a, b] of r.cut(points[i - 1], points[i])) {
                const end = out[out.length - 1];
                if (!end || Math.hypot(end[1] - a[0], end[2] - a[1]) > .01) out.push(["M", ...a]);
                out.push(["L", ...b]);
            }
            return out;
        };
        const steps = (from, to, gap) => { const out = []; for (let v = Math.ceil(from / gap) * gap; v <= to; v += gap) out.push(v); return out; };
        const OCTAGON = [0, 1, 2, 3, 4, 5, 6, 7].map(i => [Math.cos(i * TAU / 8), Math.sin(i * TAU / 8)]);
        // Motifs in a brick pattern, only where they fit whole
        const scatter = (r, dx, dy, reach, draw) => steps(r.y0, r.y1, dy).flatMap((y, row) => steps(r.x0 - dx, r.x1 + dx, dx).flatMap(x0 => {
            const x = x0 + (Math.round(y / dy) % 2 ? dx / 2 : 0);
            const side = r.disc(x, y, reach);
            return side > 0 || (!side && OCTAGON.every(([a, b]) => r.has(x + reach * a, y + reach * b))) ? draw(x, y) : [];
        }));
        // Small motifs that repeat by reference
        const MOTIF = {
            e: "M0,-1C.1,-.2 .5,.4 .8,1C.4,.8 .2,.8 0,1.1C-.2,.8 -.4,.8 -.8,1C-.5,.4 -.1,-.2 0,-1Z",
            f: "M0,-1.2C.6,-.5 .5,0 .2,.4C.6,-.2 1.2,-.1 1.2,.5C.9,.4 .6,.5 .4,.8L.3,1.2H-.3L-.4,.8C-.6,.5 -.9,.4 -1.2,.5C-1.2,-.1 -.6,-.2 -.2,.4C-.5,0 -.6,-.5 0,-1.2Z",
            q: "M0,-.4C-.9,-1.5 .9,-1.5 0,-.4C1.1,-1.3 1.1,.5 0,0C1.1,.9 -.4,1.6 0,.2C-.4,1.6 -1.1,.9 0,0C-1.1,.5 -1.1,-1.3 0,-.4Z"
        };
        // Each returns [path, isLine]; "motif" instead lists [id, x, y]; g is the pitch
        const PATTERN = {
            none: () => [[], true],
            stripe: (r, g = 1.3, angle = 90) => {
                const c = Math.cos(angle * TAU / 360), s = Math.sin(angle * TAU / 360), out = [];
                const ds = [[r.x0, r.y0], [r.x1, r.y0], [r.x0, r.y1], [r.x1, r.y1]].map(([x, y]) => y * c - x * s);
                for (const v of steps(Math.min(...ds), Math.max(...ds), g)) out.push(...trace(r, [[-s * v - c * 200, c * v - s * 200], [-s * v + c * 200, c * v + s * 200]]));
                return [out, true];
            },
            lattice: (r, g = 2, angle = 52) => [[...PATTERN.stripe(r, g, angle)[0], ...PATTERN.stripe(r, g, -angle)[0]], true],
            chevron: (r, g = 1.6, w = 2.4, h = 1.9) => [steps(r.y0 - h, r.y1 + h, g).flatMap(y => trace(r, steps(r.x0 - w, r.x1 + w, w).map(x => [x, y + (Math.round(x / w) % 2 ? h : 0)]))), true],
            scale: (r, g = 2.2) => [steps(r.y0 - g, r.y1 + g, g * .62).flatMap(y => {
                const odd = Math.round(y / (g * .62)) % 2 ? g / 2 : 0;
                return steps(r.x0 - g, r.x1 + g, g).flatMap(x => { const l = x + odd, m = l + g / 2, e = l + g, d = y + g * .95;
                    const side = r.disc(m, y + g * .3, g * .62);
                    if (side < 0) { return []; }
                    return side || [l, m, e].every((q, i) => r.has(q, i === 1 ? y + g * .72 : y)) ? [["M", l, y], ["C", l + g * .06, d, e - g * .06, d, e, y]]
                        : trace(r, flatten([["M", l, y], ["C", l + g * .06, d, e - g * .06, d, e, y]], 4)[0]); });
            }), true],
            lozenge: (r, g = 3, h = g * 1.25) => [scatter(r, g, h / 2 * 1.1, g * .3, (x, y) => lozenge(x, y, g * .27, h * .3)), false],
            ermine: (r, g = 3.2) => [scatter(r, g, g * .72, .7, (x, y) => [["e", x, y]]), "motif"],
            sprig: (r, g = 3.6) => [scatter(r, g, g * .7, .8, (x, y) => [["f", x, y]]), "motif"],
            flower: (r, g = 3.6) => [scatter(r, g, g * .6, .7, (x, y) => [["q", x, y]]), "motif"],
            dot: (r, g = 1.8) => [scatter(r, g, g * .56, .4, dot), "dot"]
        };

        // ---------------------------------------------------------------- ribbons: hair, sleeves, borders
        // A ribbon follows a spine of points with a half-width at each. on(t, f): t along (0..1), f across (-1..1)
        const ribbon = (spine, widths) => {
            const pts = typeof spine === "string" ? pairs(spine) : spine, w = [].concat(widths);
            const line = flatten(smooth(pts), 10)[0], dist = [0];
            for (let i = 1; i < line.length; i++) dist.push(dist[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
            const length = dist[dist.length - 1];
            const on = (t, f = 0) => {
                const goal = Math.max(0, Math.min(1, t)) * length; let i = 1; while (i < line.length - 1 && dist[i] < goal) { i++; }
                const u = (goal - dist[i - 1]) / (dist[i] - dist[i - 1] || 1), a = line[Math.max(0, i - 2)], b = line[Math.min(line.length - 1, i + 1)];
                const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1, k = Math.max(0, Math.min(1, t)) * (w.length - 1), j = Math.min(w.length - 2, Math.floor(k));
                const half = w.length < 2 ? w[0] : (e => lerp(w[j], w[j + 1], e))((v => v * v * (3 - 2 * v))(k - j));
                return [lerp(line[i - 1][0], line[i][0], u) - dy / l * half * f, lerp(line[i - 1][1], line[i][1], u) + dx / l * half * f];
            };
            const count = Math.max(2, Math.round((pts.length - 1) * 1.4));
            const along = (f, from = 0, to = 1, n = count) => Array.from({ length: n + 1 }, (_, i) => on(lerp(from, to, i / n), f));
            const slice = (from, to, f = 1, bulge = 0) => {
                const n = Math.max(1, Math.round(count * (to - from))), a = along(-f, from, to, n), b = along(f, to, from, n), d = bulge / length;
                const cap = (t, from_, to_) => bulge ? [["C", ...on(t + d, from_ * .5), ...on(t + d, to_ * .5), ...on(t, to_)]] : [["L", ...on(t, to_)]];
                return [...smooth(a), ...cap(to, -f, f), ...smooth(b).slice(1), ...cap(from, f, -f), ["Z"]];
            };
            return { on, along, slice, length, get outline() { return slice(0, 1); } };
        };

        // ---------------------------------------------------------------- index characters and suits
        // Condensed serif numerals on a 171-unit height, [outline, width]; counters are cut out with evenodd.
        const SIX = "M83,38C83,47 77,54 68,54C59,54 53,47 53,38C53,30 57,24 64,22C61,13 56,8 48,8C32,8 25,34 25,80C31,70 40,65 51,65C75,65 90,85 90,117C90,150 71,171 45,171C15,171 0,142 0,88C0,34 18,0 49,0C70,0 83,15 83,38ZM46,74C32,74 25,90 25,114C25,146 31,163 46,163C59,163 65,147 65,117C65,89 59,74 46,74Z";
        const GLYPH = {
            1: ["M46,0H57L93,163H101V171H58V163H67L59,123H29L20,163H32V171H0V163H11ZM31,114H57L44,50Z", 101],
            2: ["M4,42C4,16 22,0 48,0C74,0 90,18 90,44C90,72 70,92 46,114C32,127 22,137 17,147C28,141 38,142 50,146C62,150 74,150 80,140C83,135 84,130 84,124H91C91,154 82,171 64,171C50,171 42,160 26,160C16,160 10,164 7,171H0C0,140 18,122 38,101C54,84 64,68 64,44C64,20 58,8 44,8C32,8 24,13 21,21C30,22 36,29 36,39C36,50 29,57 20,57C10,57 4,51 4,42Z", 91],
            3: ["M5,36C5,14 22,0 45,0C70,0 84,15 84,38C84,58 72,72 56,78C76,83 89,98 89,123C89,153 70,171 43,171C17,171 0,156 0,133C0,121 7,113 17,113C27,113 34,120 34,130C34,139 29,146 21,148C25,157 32,163 42,163C56,163 63,149 63,122C63,96 54,83 36,83H30V75H36C52,75 59,62 59,39C59,18 54,8 42,8C34,8 27,12 23,19C31,21 36,27 36,36C36,46 29,53 20,53C11,53 5,46 5,36Z", 89],
            4: ["M55,0H71V115H96V125H71V163H85V171H31V163H45V125H0V115ZM45,115V36L10,115Z", 96],
            5: ["M12,0H82C82,16 76,24 62,24H20L19,72C27,64 37,60 48,60C74,60 90,80 90,112C90,148 70,171 41,171C16,171 0,157 0,135C0,123 7,115 17,115C27,115 34,122 34,132C34,141 29,147 21,149C25,158 32,163 41,163C57,163 64,146 64,114C64,84 57,70 43,70C32,70 24,77 19,88H11Z", 90],
            6: [SIX, 90],
            7: ["M3,0H89V10C69,60 55,110 55,171H27C27,120 45,70 73,23H30C18,23 12,31 11,50H3Z", 90],
            8: ["M45,0C70,0 84,15 84,40C84,58 75,71 60,79C79,88 90,102 90,125C90,153 71,171 45,171C19,171 0,153 0,126C0,105 10,91 27,83C13,74 6,61 6,42C6,16 20,0 45,0ZM45,8C32,8 27,20 27,37C27,55 38,66 54,75C62,68 65,56 65,40C65,19 58,8 45,8ZM32,87C24,95 21,108 21,126C21,150 30,163 45,163C60,163 68,151 68,131C68,110 54,99 32,87Z", 90],
            9: [each(SIX, (x, y) => [90 - x, 171 - y]), 90],
            10: ["M23,0H34V163H46V171H0V163H11V24C8,27 4,29 0,30V21C10,18 18,10 23,0ZM82,0C101,0 111,32 111,85C111,139 101,171 82,171C63,171 53,139 53,85C53,32 63,0 82,0ZM82,8C74,8 73,34 73,85C73,137 74,163 82,163C90,163 91,137 91,85C91,34 90,8 82,8Z", 111],
            11: ["M36,0H98V8H82V118C82,152 66,171 38,171C14,171 0,158 0,138C0,126 7,118 17,118C27,118 33,125 33,134C33,142 29,148 22,150C26,159 32,163 39,163C52,163 57,150 57,122V8H36Z", 92],
            12: ["M48,0C78,0 96,30 96,78C96,112 87,138 72,149C78,160 88,164 100,153L104,159C95,181 72,182 60,165C57,160 55,157 51,156C50,156 49,156 48,156C18,156 0,126 0,78C0,30 18,0 48,0ZM48,8C32,8 26,30 26,78C26,126 32,148 48,148C64,148 70,126 70,78C70,30 64,8 48,8Z", 100],
            13: ["M0,0H50V8H39V93L75,8H64V0H100V8H87L61,67L95,163H104V171H60V163H69L47,99L39,117V163H50V171H0V163H13V8H0Z", 104]
        };
        const SUIT = [null,
            "M0,-10C1.5,-6 9,-1.9 9,3.3C9,6.1 7,7.8 4.8,7.8C3,7.8 1.5,6.8 .7,5.2C.9,7.7 2,9.3 4.5,9.6V10H-4.5V9.6C-2,9.3 -.9,7.7 -.7,5.2C-1.5,6.8 -3,7.8 -4.8,7.8C-7,7.8 -9,6.1 -9,3.3C-9,-1.9 -1.5,-6 0,-10Z",
            "M0,9.9C-1.6,5.4 -9.3,1 -9.3,-4.5C-9.3,-7.8 -7,-9.7 -4.6,-9.7C-2.4,-9.7 -.6,-8.3 0,-5.8C.6,-8.3 2.4,-9.7 4.6,-9.7C7,-9.7 9.3,-7.8 9.3,-4.5C9.3,1 1.6,5.4 0,9.9Z",
            "M-1.7,-1C-3.5,-1.7 -4.7,-3.4 -4.7,-5.3C-4.7,-7.9 -2.6,-10 0,-10C2.6,-10 4.7,-7.9 4.7,-5.3C4.7,-3.4 3.5,-1.7 1.7,-1L1.7,-.8C2.5,-1.6 3.7,-2.1 4.9,-2.1C7.5,-2.1 9.6,0 9.6,2.6C9.6,5.2 7.5,7.2 4.9,7.2C3.2,7.2 1.7,6.4 .8,5C1,7.6 2.1,9.3 4.6,9.6V10H-4.6V9.6C-2.1,9.3 -1,7.6 -.8,5C-1.7,6.4 -3.2,7.2 -4.9,7.2C-7.5,7.2 -9.6,5.2 -9.6,2.6C-9.6,0 -7.5,-2.1 -4.9,-2.1C-3.7,-2.1 -2.5,-1.6 -1.7,-.8Z",
            "M0,-10.4C1.9,-6.4 4.6,-3 7.8,0C4.6,3 1.9,6.4 0,10.4C-1.9,6.4 -4.6,3 -7.8,0C-4.6,-3 -1.9,-6.4 0,-10.4Z"];

        // ---------------------------------------------------------------- the engraving plate
        // Collects the marks that make up a figure. Marks name their paint, not a colour, so one engraving serves every
        // style: { kind, paint, d } and, where it matters, ink (drawn in another paint's colour), width (in card units)
        // or heavy (times the style's fine line), cloth (a woven pattern, which plain styles leave out)
        // and strand (a line in hair, which the light drawing leaves out).
        class Plate {
            constructor(window) { this.window = window; this.marks = []; this.motifs = new Set(); this.twins = 0; }
            // Draws the right-hand side of something symmetrical around x 40 and mirrors it
            twin(draw) {
                const { marks, window } = this, low = Math.max(...window.map(p => p[1]));
                this.marks = []; this.window = [[FRAME.x0, FRAME.y0], [FRAME.x1, FRAME.y0], [FRAME.x1, low], [FRAME.x0, low]];
                draw(this);
                marks.push({ kind: "twin", id: `t${++this.twins}`, marks: this.marks });
                this.marks = marks; this.window = window;
                return this;
            }
            // Lines and solids of one colour that follow each other share an element
            add(kind, d, paint, { ink, width, heavy, cloth, strand } = {}) {
                const text = pack(d), last = this.marks[this.marks.length - 1];
                if (!text) { return this; }
                if (kind !== "shape" && last && last.kind === kind && last.paint === paint && last.ink === ink && last.width === width && last.heavy === heavy && last.cloth === cloth && last.strand === strand) { last.d += text; }
                else { this.marks.push({ kind, paint, d: text, ink, width, heavy, cloth, strand }); }
                return this;
            }
            // Outlined shape; pattern is [name, ...arguments] from PATTERN
            shape(d, paint, pattern, { width, ink } = {}) {
                this.add("shape", d, paint, { width });
                if (pattern) {
                    this.weave(d, paint, pattern, ink);
                    // Folded paper has a crease instead; it is worked out only if it is asked for
                    this.marks.push({ kind: "crease", paint, outline: d, window: this.window });
                }
                return this;
            }
            weave(d, paint, [name, ...rest], ink) {
                const [marks, kind] = PATTERN[name](region(d, this.window), ...rest);
                if (kind !== "motif") { return this.add(kind ? "line" : "solid", marks, paint, { ink, cloth: true, width: kind === "dot" ? .5 : undefined }); }
                if (marks.length) {
                    marks.forEach(([id]) => this.motifs.add(id));
                    this.marks.push({ kind: "strew", paint, ink, cloth: true, d: marks.map(([id, x, y]) => `<use href="#${id}" x="${Math.round(x * FINE)}" y="${Math.round(y * FINE)}"/>`).join("") });
                }
                return this;
            }
            // Fine engraved line, in the ink of the paint it lies on
            line(d, on = "skin", options) { return this.add("line", d, on, options); }
            solid(d, on, options) { return this.add("solid", d, on, options); }

            // A lock of hair: tapered, with strands that follow it
            lock(points, widths, paint, strands = 3, { from = 0, to = .94, width } = {}) {
                const spine = typeof points === "string" ? pairs(points) : points, r = ribbon(spine, widths);
                this.shape(r.outline, paint, null, width && { width });
                const lines = []; for (let i = 1; i <= strands; i++) lines.push(...smooth(r.along(i / (strands + 1) * 2 - 1, from + (i % 2) * .05, to - (i % 3) * .07, Math.max(2, spine.length - 1))));
                return this.line(lines, paint, { strand: true });
            }
            // A sleeve or rope: bands in the given paints, optionally patterned, and rounded across
            sleeve(spine, widths, paints, bands, { bulge = 1, pattern } = {}) {
                const r = ribbon(spine, widths);
                for (let i = 0; i < bands; i++) this.shape(r.slice(i / bands, (i + 1) / bands, 1, bulge), paints[i % paints.length], pattern && pattern[i % pattern.length]);
                return r;
            }
            // Embroidered border along a curve; cut replaces its outline
            trim(spine, half, paint, motif = "zigzag", pitch = 1.8, cut) {
                const r = ribbon(spine, half), n = Math.max(2, Math.round(r.length / pitch)), marks = [];
                this.shape(cut || r.outline, paint);
                if (motif === "zigzag") return this.line(poly(Array.from({ length: n * 2 }, (_, i) => r.on(i / (n * 2 - 1), i % 2 ? .6 : -.6)), false), paint);
                for (let i = 0; i < n; i++) {
                    const t = (i + .5) / n, w = .4 / n;
                    if (motif === "bead") marks.push(...dot(...r.on(t)));
                    else if (motif === "lozenge") marks.push(...poly([r.on(t - w), r.on(t, .62), r.on(t + w), r.on(t, -.62)]));
                    else marks.push(["M", ...r.on(motif === "cord" ? t - w : t, -1)], ["L", ...r.on(motif === "cord" ? t + w : t, 1)]);
                }
                return motif === "lozenge" ? this.solid(marks, paint) : this.line(marks, paint, motif === "bead" ? { width: half * 1.1 } : {});
            }
            // Folds: lines blended between two curves with the same number of points
            folds(a, b, count, on, options) {
                const p = pairs(a), q = pairs(b), lines = [];
                for (let i = 1; i <= count; i++) lines.push(...smooth(p.map((v, j) => [lerp(v[0], q[j][0], i / (count + 1)), lerp(v[1], q[j][1], i / (count + 1))])));
                return this.line(lines, on, options);
            }
            beads(points, radius, paint) { return this.shape(points.flatMap(([x, y]) => oval(x, y, radius)), paint); }

            // -------------------------------------------------------- heads
            face({ view = "turned", x = 40, y = 26.5, s = .62, flip = false, lips = false, stern = 0, paint = "skin" }) {
                const f = FACE[view], put = d => place(d, { x, y, s, flip }), brow = d => each(d, (a, b) => [a, b - stern * (view === "front" ? 1 - Math.abs(a) / 5 : (a + 4) / 8)]);
                this.shape(put(f.head), paint);
                this.solid(put(f.white), "eye").solid(put(f.iris), "eye", { ink: "hairline" });
                if (lips) { this.solid(put(f.lips), "lips"); }
                return this.line([...put(f.lid), ...put(brow(f.brow))], paint, { heavy: 1.8 }).line([...put(f.detail), ...put(lips ? f.part : f.mouth)], paint);
            }
            moustache({ x = 40, y = 30.6, s = 1, paint = "hair", droop = 2.4, reach = 6 }) {
                for (const side of [-1, 1]) this.lock([[x, y - .2], [x + side * reach * .45 * s, y + .5], [x + side * reach * .85 * s, y + droop * .8], [x + side * reach * 1.12 * s, y + droop * .3]], [.5, 1.05 * s, .75 * s, .12], paint, 2);
                return this;
            }

            // -------------------------------------------------------- crowns: a jewelled band with ornaments behind it
            crown({ x = 40, y = 17.4, w = 7.2, kind = "fleur", cap = "red", band = "gold", jewel = "red", h = 1.35 }) {
                const X = v => x + v * w, dip = v => y + 1.25 * (1 - v * v), motif = CROWN[kind];
                const lining = [["M", X(-.98), y], ["C", X(-1.08), y - 3.4, X(-.6), y - motif.cap, x, y - motif.cap], ["C", X(.6), y - motif.cap, X(1.08), y - 3.4, X(.98), y], ["Z"]];
                this.shape(lining, cap, ["stripe", 1.2, 90]);
                motif.draw(this, { x, y, w, X, dip, h, band, jewel });
                const r = ribbon([[X(-1), y - .1], [X(-.5), dip(.5)], [x, dip(0)], [X(.5), dip(.5)], [X(1), y - .1]], h);
                this.shape(r.outline, band);
                this.solid([0, .5, 1].flatMap(t => { const [a, b] = r.on(.08 + t * .84); return lozenge(a, b, 1, h * .62); }), band, { ink: jewel });
                this.line([.29, .71].flatMap(t => { const [a, b] = r.on(t); return [-1.2, 0, 1.2].flatMap(o => dot(a + o, b)); }), band, { width: .6 });
                return this;
            }

            // -------------------------------------------------------- arms and hands
            // A raised hand with its cuff, and a sleeve that comes up from the elbow at "to"
            arm({ x, y, flip = false, hand = "fist", to, paints = ["ivory"], bands = 1, cuff = "gold", motif = "bead", pattern, s = .95, wide = [3.4, 5.4, 6.4], folds = 0 }) {
                const side = flip ? -1 : 1, wx = x + (hand === "fist" ? 3.7 : 5.3) * s * side, wy = y + 6.6 * s;
                const mid = [lerp(wx, to[0], .5) + side * 1.4, lerp(wy, to[1], .5)], r = this.sleeve([[wx, wy + 1.2], mid, to], wide, paints, bands, { pattern, bulge: 1.2 });
                if (folds) this.line(Array.from({ length: folds }, (_, i) => smooth(r.along((i + 1) / (folds + 1) * 1.7 - .85, .12, i % 2 ? .95 : .7, 4))).flat(), paints[0]);
                this[hand]({ x, y, flip, s });
                const dx = to[0] - wx, dy = to[1] - wy, l = Math.hypot(dx, dy), nx = -dy / l * 3.9, ny = dx / l * 3.9;
                return this.trim([[wx - nx, wy - ny + .6], [wx + dx / l * .7, wy + dy / l * .7 + .6], [wx + nx, wy + ny + .6]], 1.35, cuff, motif, 1.7);
            }
            fist({ x, y, s = .95, r = 0, flip = false }) {
                const put = d => place(d, { x, y, s, r, flip });
                return this.shape(put("M2.2,-4.4H-1.8C-3.5,-4.4 -3.5,-2.3 -2,-2.2C-3.8,-2.2 -3.8,0 -2.1,0C-3.7,0 -3.6,2.2 -1.9,2.2C-3.2,2.2 -3.1,4.3 -1.5,4.3H1L1.5,7.4H6L5.9,1.5C6,-.6 5.6,-2.4 4.6,-3.5C3.9,-4.2 3.1,-4.4 2.2,-4.4Z"), "skin")
                    .shape(put("M4.2,-3.6C3.2,-5.4 1,-6.2 -.8,-6C-2,-5.8 -1.9,-4.6 -.8,-4.4C.4,-4.2 1.6,-3.8 2.4,-2.8"), "skin").line(put("M-2,-2.2H1.6M-2.1,0H1.8M-1.9,2.2H1.6"), "skin");
            }
            // Open hand carrying something from below; (x, y) is the hollow of the palm
            palm({ x, y, s = .95, r = 0, flip = false }) {
                const put = d => place(d, { x, y, s, r, flip });
                return this.shape(put("M-5.4,-3.8C-6.4,-4.4 -7,-3.2 -6.2,-2.2C-4.8,-.4 -2.6,1.4 -.4,2.4C1,4 1.6,5.6 1.8,8H6.6C7,4.6 7.4,1.8 7.4,-.6C7.8,-2 7.8,-3.6 7,-4.2C6.2,-4.6 5.6,-3.8 5.4,-2.4L4.6,-.4C1.4,-.4 -2.8,-2 -5.4,-3.8Z"), "skin").line(put("M-5.2,-2.6C-3,-.6 -.4,.6 2,1M-3.8,-.8C-2,.6 -.2,1.6 1.6,2M4.6,-.4C4.4,.6 3.6,1.4 2.8,1.6"), "skin");
            }
            pinch({ x, y, s = .95, r = 0, flip = false }) {
                const put = d => place(d, { x, y, s, r, flip });
                return this.shape(put("M7.4,8C7.6,4 6.8,.6 5,-1.6C3.6,-3.2 1.6,-3.6 0,-2.6C-1,-1.9 -.6,-.8 .5,-1C1.5,-1.3 2.4,-.9 2.8,0C1.4,-.5 -.9,.1 -1.4,1.1C-1.6,2 -.6,2.3 .2,1.9C-.4,2.4 -.9,3.3 0,3.9C.8,4.3 1.6,3.8 2.1,3.3C1.4,4 1.2,5 2,5.5C2.6,5.8 3,5.4 3.3,5L3.4,8Z"), "skin")
                    .line(put("M.2,1.9C1.2,1.2 2.2,1.2 3.2,1.6M2.1,3.3C2.6,2.9 3.2,2.8 3.8,3M2.8,0C3.4,.4 3.8,.9 4,1.6"), "skin");
            }
        }

        // Heads in a box of about 20 x 28 around the middle of the face, turned to the viewer's left.
        // The parts are kept apart because each has its own line weight.
        const FACE = {
            turned: {
                head: "M-7,-14C-8,-10 -8.5,-7.4 -8.1,-4.8C-7.9,-3.6 -7.3,-3 -7.4,-1.8C-7.5,-.4 -8.1,.6 -7.9,2.4C-7.7,5.2 -6.8,7.8 -5.9,10C-4.8,12.8 -2.9,14.3 -.9,14.3C2,14.3 5.6,11.2 7.6,7.6C8.9,5.2 9.6,1 9.6,-4L9.4,-14Z",
                white: "M-7.1,-1.9C-6.3,-3.5 -4.5,-3.6 -3.6,-1.9C-4.6,-1 -6.1,-1 -7.1,-1.9ZM-.4,-1.7C.9,-3.7 3.8,-3.9 5.4,-1.9C3.9,-.6 1.3,-.5 -.4,-1.7Z",
                iris: [...oval(-5.4, -2.2, .85, 1.05), ...oval(2.3, -2.3, 1.05, 1.2)],
                lid: "M-7.3,-1.7C-6.4,-3.6 -4.4,-3.7 -3.5,-1.9M-.6,-1.6C.8,-3.8 3.8,-4 5.8,-1.7",
                detail: "M-6.6,-1.4C-5.8,-.9 -4.7,-.9 -3.9,-1.5M.4,-1.2C1.6,-.4 3.5,-.4 4.8,-1.4M-6.8,-3.7C-6,-4.6 -4.6,-4.6 -3.8,-3.7M.2,-3.6C1.6,-4.9 3.8,-4.9 5.4,-3.8M-2.3,-5C-1.9,-2 -4.2,1.2 -4.9,3C-5.3,4.2 -4.2,4.9 -3.2,4.5C-2.5,5 -1.3,4.8 -1,3.9C-.9,3.3 -1.1,2.8 -1.4,2.5M-3.7,11C-2.9,11.6 -1.6,11.6 -.8,11",
                brow: "M-7.6,-5C-6.8,-6.3 -4.7,-6.7 -3.4,-5.6M-2.2,-5C-.6,-7.2 4,-7.6 7,-5",
                mouth: "M-5.2,8.1C-4.3,8.5 -3.7,7.9 -3.1,8.2C-2.2,7.9 -.8,8.5 .8,8M-3.8,10C-3,10.3 -2.2,10.3 -1.4,10",
                lips: "M-5.1,8.2C-4.3,7 -3.7,6.8 -3.1,7.3C-2.3,6.8 -.9,7.2 .5,8.3C-1,10.2 -3.8,10.4 -5.1,8.2Z", part: "M-5.1,8.2C-3.9,8.5 -3.6,8.2 -3.1,8.4C-2.4,8.1 -1,8.4 .5,8.3"
            },
            front: {
                head: "M-8.6,-14C-9.4,-9 -9.3,-4 -8.8,0C-8.3,4.6 -6.6,8.6 -4.4,11.4C-3,13.4 -1.6,14.3 0,14.3C1.6,14.3 3,13.4 4.4,11.4C6.6,8.6 8.3,4.6 8.8,0C9.3,-4 9.4,-9 8.6,-14Z",
                white: "M-6.7,-1.7C-5.5,-3.7 -3,-3.7 -1.7,-1.6C-3.1,-.6 -5.4,-.6 -6.7,-1.7ZM6.7,-1.7C5.5,-3.7 3,-3.7 1.7,-1.6C3.1,-.6 5.4,-.6 6.7,-1.7Z",
                iris: [...oval(-4.2, -2.2, 1, 1.15), ...oval(4.2, -2.2, 1, 1.15)],
                lid: "M-7.1,-1.5C-5.6,-3.9 -2.9,-3.9 -1.5,-1.5M7.1,-1.5C5.6,-3.9 2.9,-3.9 1.5,-1.5",
                detail: "M-6,-1.1C-4.9,-.4 -3.4,-.4 -2.3,-1.1M6,-1.1C4.9,-.4 3.4,-.4 2.3,-1.1M-6.5,-3.7C-5.3,-4.8 -3.2,-4.8 -2,-3.6M6.5,-3.7C5.3,-4.8 3.2,-4.8 2,-3.6M-1.3,-5C-.8,-2 -1.7,1.4 -2.1,2.7C-2.6,4 -1.9,4.6 -.9,4.5C-.4,5 .4,5 .9,4.5C1.9,4.6 2.6,4 2.1,2.7M-1.4,11.2C-.6,11.7 .6,11.7 1.4,11.2",
                brow: "M-7.7,-4.9C-6.2,-7 -3.2,-7 -1.3,-5.1M7.7,-4.9C6.2,-7 3.2,-7 1.3,-5.1",
                mouth: "M-3.1,8.1C-2,8.5 -.8,7.9 0,8.2C.8,7.9 2,8.5 3.1,8.1M-1.4,9.8C-.6,10.2 .6,10.2 1.4,9.8",
                lips: "M-2.9,8.2C-1.9,7 -.7,6.7 0,7.3C.7,6.7 1.9,7 2.9,8.2C1.6,10.4 -1.6,10.4 -2.9,8.2Z", part: "M-2.9,8.2C-1.5,8.5 -.6,8.2 0,8.5C.6,8.2 1.5,8.5 2.9,8.2"
            },
            profile: {
                head: "M4,-14C-2,-14 -6.2,-11.6 -6.5,-7.4C-6.6,-6 -6.2,-5.2 -6.6,-4C-7.4,-1.8 -9.2,.6 -10,2.4C-10.4,3.5 -9.4,4.2 -7.9,4.2C-7.7,5 -8.6,5.7 -8.7,6.5C-8.7,7.1 -7.9,7.4 -7.4,7.6C-8.1,7.9 -8.4,8.5 -8.1,9.1C-7.6,9.7 -7.3,9.8 -7.5,10.6C-8.1,12 -7.4,13.8 -5.4,14.2C-2.4,14.7 2,12.6 6,8.4C9,4.6 9.6,-1 9.6,-6L9,-14Z",
                white: "M-5.9,-1.6C-5.1,-3.2 -3,-3.2 -1.4,-1.6C-3,-.6 -4.8,-.6 -5.9,-1.6Z",
                iris: oval(-4.7, -2, .8, 1.1),
                lid: "M-6.1,-1.6C-5.1,-3.4 -2.8,-3.5 -.9,-1.5",
                detail: "M-5.5,-1.1C-4.4,-.5 -3,-.5 -1.9,-1.2M-5.4,-3.7C-4.4,-4.6 -2.6,-4.6 -1.2,-3.5M-7.9,4.2C-7.1,4.3 -6.4,3.7 -6.5,2.7M-6.7,10.6C-6.1,11 -5.4,10.9 -5,10.6",
                brow: "M-6.3,-5C-4.8,-6.7 -2,-6.8 .4,-5",
                mouth: "M-7.4,7.6C-6.4,7.7 -5.4,7.8 -4.5,8.4",
                lips: "M-7.8,6C-6.6,6.4 -5.4,7 -4.6,7.9C-5.4,9 -6.8,9.6 -7.9,9.3C-8.3,8.5 -8,7.9 -7.4,7.6C-8.6,7.2 -8.9,6.6 -7.8,6Z", part: "M-7.4,7.6C-6.4,7.7 -5.4,7.7 -4.6,7.9"
            }
        };

        const FLEUR = "M0,-5C1.4,-3.4 1.5,-1.8 .6,-.4C1.6,-2.5 4,-2.5 3.9,-.7C3.8,.5 2.6,.5 2.4,-.2C1.8,-.2 1.4,.4 1.2,1.2H-1.2C-1.4,.4 -1.8,-.2 -2.4,-.2C-2.6,.5 -3.8,.5 -3.9,-.7C-4,-2.5 -1.6,-2.5 -.6,-.4C-1.5,-1.8 -1.4,-3.4 0,-5Z";
        const TREFOIL = "M-.7,1.4L-.5,-.2C-2.6,.5 -3.4,-2.2 -1.2,-2.4C-2.2,-4.6 2.2,-4.6 1.2,-2.4C3.4,-2.2 2.6,.5 .5,-.2L.7,1.4Z";
        const LEAF = "M-.8,1.4L-.6,0C-1.2,.7 -2.9,.8 -3.2,-.6C-3.4,-1.9 -2.2,-2.6 -1.3,-2.1C-2.2,-3.3 -1,-4.4 0,-5.2C1,-4.4 2.2,-3.3 1.3,-2.1C2.2,-2.6 3.4,-1.9 3.2,-.6C2.9,.8 1.2,.7 .6,0L.8,1.4Z";
        const CROWN = {
            fleur: { cap: 5, draw(k, { X, dip, band }) {
                for (const v of [-.95, .95, 0]) k.shape(place(FLEUR, { x: X(v), y: dip(v) - 2.4, s: v ? .82 : 1.12, r: v * 14 }), band);
                k.beads([-.5, .5].map(v => [X(v), dip(v) - 3]), .8, "ivory");
            } },
            trefoil: { cap: 4.6, draw(k, { X, dip, band }) {
                for (const v of [-1, 1, -.52, .52, 0]) k.shape(place(TREFOIL, { x: X(v), y: dip(v) - 2.6, s: v ? .95 : 1.25, r: v * 16 }), band);
            } },
            leaf: { cap: 5, draw(k, { X, dip, band }) {
                for (const v of [-1, 1, 0]) k.shape(place(LEAF, { x: X(v), y: dip(v) - 2, s: v ? .95 : 1.25, r: v * 16 }), band);
                k.beads([-.5, .5].map(v => [X(v), dip(v) - 2.6]), .75, "ivory");
            } },
            spike: { cap: 3.6, draw(k, { x, X, y, dip, band }) {
                const p = []; for (let i = 0; i <= 10; i++) { const v = -1 + i / 5; p.push(i % 2 ? [X(v * 1.1), dip(v) - 6.4 + Math.abs(v)] : [X(v * 1.02), dip(v) - 2]); }
                k.shape(poly([[X(-1), y + .5], ...p, [X(1), y + .5]]), band);
                k.beads(p.filter((_, i) => i % 2), .7, "ivory");
            } },
            arched: { cap: 6.6, draw(k, { x, y, X, dip, band }) {
                k.trim([[X(-.98), y - 1], [X(-1.02), y - 4.6], [X(-.5), y - 7.2], [x, y - 7]], .8, band, "bead", 1.7);
                k.trim([[X(.98), y - 1], [X(1.02), y - 4.6], [X(.5), y - 7.2], [x, y - 7]], .8, band, "bead", 1.7);
                k.trim([[x, y], [x, y - 3], [x, y - 7]], .8, band, "bead", 1.7);
                for (const v of [-.52, .52]) k.shape(place(FLEUR, { x: X(v), y: dip(v) - 1.8, s: .62 }), band);
            } }
        };

        // ---------------------------------------------------------------- the twelve courts
        // Upper half only, on card coordinates; the frame spans x 16.5-63.5 and starts at y 6.5.
        // slope: how much the dividing band falls per unit to the left; pip: which side the large suit stands on.
        const FRAME = { x0: 16.5, x1: 63.5, y0: 6.5, y1: 113.5 };
        // Points given for the right-hand side of the figure, mirrored around x 40 when side is -1
        const beside = (text, side, y = 0) => pairs(text).map(([a, b]) => [40 + side * a, b + y]);
        const BOTH = [-1, 1];
        const COURTS = {
            // King of spades: frontal and stern, long forked beard, ermine cape, upright sword
            "1-13": { slope: -.2, pip: -1, band: ["gold", "lozenge"], draw(k) {
                k.shape("M33,42H47V74H33Z", "red", ["chevron", 1.8, 2.33, 1.6]);
                k.twin(() => {
                    k.shape("M46,40C52,39 60,41 65,46V74H48Z", "blue", ["sprig", 4.2]);
                    k.trim("46.8,43 48.4,52 48.6,61 48,72", 1.5, "gold", "lozenge", 2.2);
                    k.shape("M42,36L49,35C56,35.6 61,37.4 65,40V51C60,47 54,46 48,47.4C46,47.9 44,47 43.4,45Z", "ermine", ["ermine", 3.5]);
                    k.lock("46.6,17 49.4,22.5 48.2,28.5 51,34 49.4,39 52.4,42 54.8,39.8", [1.4, 2.4, 2.6, 2.6, 2, 1, .04], "hair", 3);
                });
                k.face({ view: "front", stern: 1.2, y: 26.6, s: .68 });
                k.twin(() => k.lock("45.9,29 47,34.5 45,40 46.6,44.6 43.7,47.4", [.05, 1.9, 2, 1.3, .04], "hair", 2).lock("42.3,34 43.6,39.5 41.7,45 43.2,49.6 40.4,53", [1.6, 2.5, 2.1, 1.3, .04], "hair", 3));
                k.moustache({ y: 31.3, reach: 6.2 });
                k.crown({ kind: "fleur", y: 17.2, w: 7.8 });
                sword(k, 57.2, 8.4, 47);
                k.arm({ x: 57, y: 49.4, to: [52, 70], paints: ["red"], pattern: [["stripe", 1.7, 62]] });
            } },
            // Queen of spades: frontal, pleated veil under a tall crown, sceptre
            "1-12": { slope: -.16, pip: -1, band: ["blue", "lozenge"], draw(k) {
                k.shape("M36,39C27,40 19,44 15,51V76H40Z", "black", ["flower", 4.2]).shape("M44,39C53,40 61,44 65,51V76H40Z", "black", ["flower", 4.2]);
                k.shape("M34,40H46L49,74H31Z", "gold", ["lattice", 2.4, 55]);
                for (const side of BOTH) k.trim(beside("6.4,41 8.4,50 9.4,60 9.6,74", side), 1.5, "red", "lozenge", 2.2);
                for (const side of BOTH) {
                    k.shape([["M", 40, 14], ...parse(side < 0 ? "M40,14C30,15 28.4,22 28.6,29C28.8,35 26.4,40 23.4,43.6C28,46 33,45 36,42.6C33.8,38 33.6,32 33.8,24L40,18Z" : "M40,14C50,15 51.6,22 51.4,29C51.2,35 53.6,40 56.6,43.6C52,46 47,45 44,42.6C46.2,38 46.4,32 46.2,24L40,18Z").slice(1)], "ivory");
                    k.folds(`${40 + side * 4},16 ${40 + side * 11},24 ${40 + side * 11},34 ${40 + side * 16},43.6`, `${40 + side * 4},17 ${40 + side * 6.6},25 ${40 + side * 6.2},36 ${40 + side * 4.4},42.8`, 4, "ivory");
                }
                k.shape("M36.4,32V39C36.4,41 35.4,42 34,42.6C37,46 43,46 46,42.6C44.6,42 43.6,41 43.6,39V32Z", "skin");
                k.face({ view: "front", lips: true, y: 27.4, s: .62 });
                k.shape("M34.2,24C34.4,20.6 37,19 40,19C43,19 45.6,20.6 45.8,24C46.6,21 46,17 44,16H36C34,17 33.4,21 34.2,24Z", "raven").folds("40,16 36.6,18 34.4,23", "40,16 43.4,18 45.6,23", 5, "raven");
                k.trim("33.8,42.2 40,46 46.2,42.2", 1, "gold", "bead", 1.5).shape(lozenge(40, 48.4, 1.6, 2.2), "red");
                k.crown({ kind: "spike", y: 17, w: 6.6, cap: "blue" });
                sceptre(k, 57.4, 14, "fleur");
                k.arm({ x: 57.2, y: 50, to: [53, 72], paints: ["ivory", "gold"], bands: 6 });
            } },
            // Knave of spades: turned to his right, plumed velvet cap, bobbed hair, halberd
            "1-11": { slope: .14, pip: -1, band: ["red", "zigzag"], draw(k) {
                halberd(k, 57.6);
                k.shape("M36,37C27,38 19,42 15,48V76H40Z", "red", ["lozenge", 3.6]).shape("M44,37C53,38 61,42 65,48V76H40Z", "blue", ["stripe", 1.7, 118]);
                k.shape("M35,38L40,43L45,38L47,74H33Z", "gold", ["chevron", 1.9, 2, 1.7]);
                for (const side of BOTH) k.trim(beside("6,38.6 7.6,47 8.2,57 8.4,74", side), 1.4, "ivory", "cord", 1.7);
                for (const side of BOTH) k.lock(beside("5.4,19 8.6,24 8.4,30 10.4,34.6 14,35.8 14.8,32.6 12.6,32", side), [1.6, 2.8, 3, 2.6, 1.7, .9, .04], "raven", 3);
                k.shape("M36.6,31V36.6C36.6,38 35.6,39 34.2,39.6L40,44.4L45.8,39.6C44.4,39 43.4,38 43.4,36.6V31Z", "skin");
                k.face({ y: 26.6, s: .66 });
                k.trim("33.6,39.2 40,44.8 46.4,39.2", 1.1, "gold", "bead", 1.6);
                k.shape("M31,18.4C29.6,13 34,10.2 40,10.2C47,10.2 51.4,13 49.6,18.4C44,16.8 36,16.8 31,18.4Z", "blue").folds("33.4,17.4 33,14 40,10.6", "48,17.4 48,14 40,10.6", 4, "blue");
                k.trim("30.4,18.6 40,17.2 50.2,18.6", 1.5, "gold", "lozenge", 2);
                plume(k, "47.6,18 51.6,14 51.4,10 47,9", "ivory");
                k.arm({ x: 57.4, y: 49, to: [54, 70], paints: ["black", "gold"], bands: 7 });
            } },

            // King of hearts: turned to the sceptre on his right hand, curled golden beard, closed crown
            "2-13": { slope: .2, pip: 1, band: ["blue", "bead"], draw(k) {
                k.shape("M35,40H45L48,74H32Z", "ivory", ["stripe", 1.4, 90]);
                k.twin(() => {
                    k.shape("M44,38C53,37.4 60,39 65,43V76H48Z", "red", ["flower", 4.4]);
                    k.shape("M43,37.4L51,36.4C52.8,44 53.4,56 53,74H47.6C47.6,60 46.6,48 43,37.4Z", "ermine", ["ermine", 3.8]);
                    k.lock("46,18 49.8,22.6 49,28 51.6,32.6 50.6,37", [1.4, 2.4, 2.4, 2.2, .04], "gold", 3).lock("49,31.4 51.6,36.2 55.2,37.6 56.4,35", [.05, 1.6, 1.2, .04], "gold", 2);
                });
                k.face({ y: 26.2, s: .68 });
                for (const [a, b, h] of [[-4.6, 31, 1], [4.2, 31, 1.1], [-2.8, 34.4, 1.1], [2.4, 34.6, 1.15], [-.3, 35.6, 1.25]])
                    k.lock(pairs(`0,0 ${a * .35},4 ${a * .2},8 ${a * .7},11.4`).map(([x, y]) => [40 + a + x * h - .6, b + y * h]), [1.3, 2, 1.7, .04], "gold", 2);
                k.moustache({ x: 38.2, y: 31.2, reach: 5, paint: "gold", droop: 1.4 });
                k.crown({ kind: "arched", y: 17.8, w: 7.8, cap: "blue" }).shape(cross(40, 9.7, 1.5), "gold");
                k.trim("28.4,53 40,57 51.6,51", 1.1, "gold", "bead", 1.7);
                sceptre(k, 22.8, 14, "orb");
                k.arm({ x: 23, y: 49.6, flip: true, to: [27, 74], paints: ["blue"], pattern: [["scale", 3.1]] });
            } },
            // Queen of hearts: turned to her left, loose wavy hair, a rose
            "2-12": { slope: .16, pip: 1, band: ["gold", "lozenge"], draw(k) {
                k.shape("M34.5,38L40,47L45.5,38L49,72H31Z", "blue", ["scale", 3]);
                k.twin(() => {
                    k.shape("M45.5,38C53,39 61,43 65,50V76H49Z", "red", ["lozenge", 3.6]);
                    k.trim("46.2,38.6 48.4,48 49.4,60 49.4,74", 1.5, "ermine", "bar", 1.6);
                    k.lock("45.6,18 49.8,23 48.6,29.4 51.8,35.6 49.8,41.6 52.8,47.4 50.4,53", [1.2, 2.7, 3.1, 2.9, 2.7, 1.8, .04], "gold", 4);
                });
                k.shape("M36.2,32V37.6C36,39.4 35,40 33.6,40.6C37,44 43,44 46.4,40.6C45,40 44,39.4 43.8,37.6V32Z", "skin");
                k.face({ flip: true, lips: true, y: 26, s: .63 });
                k.lock("40.6,16.4 35.6,18.6 33,23 32.8,29", [.5, 1.7, 1.5, .04], "gold", 2).lock("41,16.4 45.4,17.8 47,21 47.4,26", [.4, 1.2, 1, .04], "gold", 2);
                k.trim("33.6,40.4 40,44 46.4,40.4", 1, "gold", "bead", 1.5).shape(lozenge(40, 46.6, 1.5, 2), "red");
                k.crown({ kind: "leaf", y: 16.4, w: 6.8, cap: "blue" });
                rose(k, 23.4, 25);
                k.arm({ x: 24.2, y: 50.4, flip: true, hand: "pinch", to: [27, 74], paints: ["ivory", "gold"], bands: 6 });
            } },
            // Knave of hearts: profile, broad turned-up hat, tight curls, a laurel branch
            "2-11": { slope: .1, pip: 1, band: ["gold", "bead"], draw(k) {
                k.shape("M36,37C30,36.6 27.4,36 24.4,38C19,39.4 17,43 15,48V74H40Z", "gold", ["stripe", 2.4, 114]).shape("M44,37C53,38 61,42 65,48V74H40Z", "blue", ["lattice", 3.3, 55]);
                k.shape("M34,38H47L49,72H31Z", "red", ["scale", 3.2]);
                for (const side of BOTH) k.trim(beside("7,39 9.2,48 9.8,58 9.8,72", side), 1.4, "black", "lozenge", 2.7);
                for (const [a, b] of [[1.6, 17], [4.4, 19.6], [6, 23.4], [6.6, 27.6], [5.4, 31.6]]) k.lock(pairs("0,0 2.6,1.6 4.8,.6 6,2.6 4.6,4.4 3,3.2").map(([x, y]) => [40 + a + x, b + y]), [1.7, 2, 1.7, 1.4, 1, .04], "gold", 2);
                k.shape("M37,32L36.6,38C36.4,40 37,41 38,41.6H45.6C44.6,38 44.6,34 45,30Z", "skin");
                k.face({ view: "profile", y: 26.6, s: .66 });
                for (const [a, b] of [[-3.6, 18.4], [.6, 19]]) k.lock(pairs("0,0 2.4,2.2 5,1.6 5.4,4 3.6,4.6").map(([x, y]) => [40 + a + x, b + y]), [1, 1.7, 1.5, 1, .04], "gold", 2);
                ruff(k, 40.4, 40, 8);
                k.shape("M33,16.6C32.6,11.6 36,9 41,9C46.6,9 50,11.6 50,16.6Z", "red").folds("34.4,16 34.6,12 41,9.4", "48.6,16 48.6,12 41,9.4", 4, "red");
                k.shape("M28.4,15.4C31,19.6 36,20.4 41.6,20C47,19.8 50.6,17.8 51.6,13.6C48.6,15.6 45,16 41,16C36,16 31.6,16.4 28.4,15.4Z", "blue").folds("29.6,16.2 36,18.4 42,18.4 51,14.8", "29.6,16 36,16.8 42,16.8 51,14.6", 1, "blue");
                k.beads([[33.4, 18], [40.6, 18.2], [47.4, 17.4]], .8, "gold");
                laurel(k, 23, 13, 50);
                k.arm({ x: 23.6, y: 50.4, flip: true, hand: "pinch", to: [27, 72], paints: ["red", "ivory"], bands: 7 });
            } },

            // King of clubs: profile to his left, dark pointed beard, trefoil crown, the orb
            "3-13": { slope: -.2, pip: -1, band: ["red", "lozenge"], draw(k) {
                k.shape("M36,37C27,38 19,42 15,48V70H40Z", "gold", ["lozenge", 3.8]).shape("M44,37C53,38 61,42 65,48V76H40Z", "red", ["lattice", 3.3, 52]);
                k.shape("M33,38H46L49,74H31Z", "blue", ["sprig", 4.2]);
                for (const side of BOTH) k.trim(beside("7,39 9,48 9.6,58 9.4,74", side), 1.5, "ivory", "zigzag", 1.9);
                k.lock("35,17 29.8,21.6 30.4,28 27,34 28,40.6 23.6,45", [1.6, 3, 3.1, 2.9, 2.2, .04], "raven", 4).lock("36.4,18 33.4,24 33.8,30 31.4,36 32.4,42.4 30.4,47", [1.6, 2.8, 3, 2.7, 1.9, .04], "raven", 3);
                k.face({ view: "profile", flip: true, y: 26.2, s: .68 });
                k.lock("35.6,17.6 34,22 35,27.4 33.4,32", [.8, 1.7, 1.7, .04], "raven", 2);
                k.lock("36.6,30 39,35.4 42.4,40 45.6,44.4 50,45.4", [1.4, 3.2, 3.3, 2, .04], "raven", 4).lock("41.6,33.6 44.6,37 47.4,40.6 51.4,41", [1.2, 2.3, 1.7, .04], "raven", 3);
                k.lock("46.4,30.4 43.4,31 41,33.4 38,33.2", [.5, 1.2, .9, .04], "raven", 2);
                k.crown({ kind: "trefoil", y: 17.2, w: 7.6 });
                k.trim("30.6,43 40,50 49.6,48", 1.2, "gold", "lozenge", 2);
                orb(k, 56.4, 42);
                k.arm({ x: 55.6, y: 51.6, hand: "palm", to: [53, 74], paints: ["ermine"], pattern: [["ermine", 3.2]] });
            } },
            // Queen of clubs: turned to the lily in her left hand, hair in a net with side braids
            "3-12": { slope: -.16, pip: -1, band: ["gold", "zigzag"], draw(k) {
                k.shape("M36,38C27,39 19,43 15,50V72H40Z", "blue", ["scale", 3.3]).shape("M44,38C53,39 61,43 65,50V76H40Z", "gold", ["chevron", 2.3, 2.4, 1.9]);
                k.shape("M34,40H46L49.6,74H30.4Z", "red", ["flower", 4.2]);
                for (const side of BOTH) k.shape(poly(beside("3.6,40 8,37.6 12.4,46 13,60 12.6,74 8.4,74 8,58", side)), "ivory", ["dot", 2.2]);
                k.shape("M36.4,32V38.6C36.2,40.4 35.2,41 33.8,41.6C37,45 43,45 46.2,41.6C44.8,41 43.8,40.4 43.6,38.6V32Z", "skin");
                k.face({ view: "profile", flip: true, lips: true, y: 26.6, s: .64 });
                k.shape("M41.6,17C35,15.4 29.6,18.6 29.4,24.6C29.4,30 33.4,32.4 36.8,31C38.6,27 38.4,22.4 41.6,17Z", "raven", ["lattice", 2.6, 48], { ink: "gold" });
                braid(k, "32,29 29.6,36 31,44 29,53", 2.3, "raven");
                k.trim("42.4,17.2 38.8,22.4 38.4,27 36.8,31.4", 1, "gold", "bead", 1.6);
                k.trim("33.4,41.4 40,45 46.6,41.4", 1, "gold", "bead", 1.5).beads([[40, 47.6]], 1.2, "ivory");
                k.crown({ kind: "leaf", y: 16.6, x: 40.4, w: 6.8, cap: "red" });
                lily(k, 56.6, 22);
                k.arm({ x: 55.8, y: 50.6, hand: "pinch", to: [53, 74], paints: ["black", "ivory"], bands: 6 });
            } },
            // Knave of clubs: turned to his left, tall cap with slashed brim, lance with pennon
            "3-11": { slope: -.1, pip: 1, band: ["blue", "bead"], draw(k) {
                lance(k, 22.6);
                k.shape("M36,37C27,38 19,42 15,48V74H40Z", "gold", ["stripe", 1.8, 118]).shape("M44,37C53,38 61,42 65,48V74H40Z", "red", ["sprig", 4]);
                k.shape("M35,38L40,44L45,38L48,74H32Z", "black", ["lattice", 2.6, 55]);
                for (const side of BOTH) k.shape(poly(beside("4.8,37.4 11.6,36.4 15.4,41.4 9.6,48 7.6,74 5.8,74", side)), "blue").folds(side < 0 ? "34.6,39 29,45.6 32.6,58 33.6,72" : "45.4,39 51,45.6 47.4,58 46.4,72", side < 0 ? "35,40 32.6,46.6 34,58 34,72" : "45,40 47.4,46.6 46,58 46,72", 2, "blue");
                for (const side of BOTH) k.lock(beside("5.6,20 8.8,24.4 7.8,29.6 10,33.6 8.4,37.4", side), [1.6, 2.7, 2.8, 2.4, .04], "raven", 3);
                k.shape("M36.6,31V36.6C36.6,38 35.6,39 34.4,39.4L40,44.8L45.6,39.4C44.4,39 43.4,38 43.4,36.6V31Z", "skin");
                k.face({ flip: true, y: 26.6, s: .66 });
                k.trim("34,38.8 40,45.2 46,38.8", 1.1, "ivory", "bar", 1.3);
                k.shape("M32.4,16C31.4,12 33,8.6 36,8.2C40,9.4 46,9 48.6,8.4C49.6,11 49,14 47.6,16Z", "gold", ["stripe", 1.6, 90]);
                k.shape("M29.6,19.6C28.4,16.6 29.4,14.6 31.4,14.4C37,16.4 43,16.4 48.6,14.4C50.6,14.6 51.6,16.6 50.4,19.6C44,17.6 36,17.6 29.6,19.6Z", "red").folds("30.2,18.2 40,16.6 49.8,18.2", "31,15.4 40,16 49,15.4", 1, "red");
                k.line(BOTH.concat(0).flatMap(v => poly([[40 + v * 5.4, 15.4], [40 + v * 5.6, 18]], false)), "red", { width: .9, ink: "ivory" });
                k.shape(place(TREFOIL, { x: 40, y: 13.4, s: .9 }), "blue");
                k.arm({ x: 22.8, y: 49.4, flip: true, to: [26, 72], paints: ["red", "ivory"], bands: 7 });
            } },

            // King of diamonds: turned to his left, squared auburn beard, pointed crown, battle axe
            "4-13": { slope: .2, pip: 1, band: ["gold", "bead"], draw(k) {
                axe(k, 22.8);
                k.shape("M33,40H47L49,74H31Z", "gold", ["scale", 3.1]);
                k.twin(() => {
                    k.shape("M47,38C53,38 60,40 65,44V76H49Z", "black", ["lozenge", 3.6]);
                    k.trim("47,42 49.4,50 49.8,60 49.6,74", 1.6, "red", "lozenge", 2.2);
                    k.shape("M48,36C55,36.4 60,37.6 64.6,40.6L60.8,48.6L56.4,45.8L52,50.4L48,47.8L44,52L40,48.4V38Z", "blue", ["dot", 2.1]);
                    k.lock("46.4,18 49.4,23 48.8,28.6 51.4,33 55,34.6 56.6,32", [1.4, 2.4, 2.6, 2.2, 1.2, .04], "auburn", 3);
                });
                k.face({ flip: true, stern: .8, y: 26.2, s: .68 });
                for (const a of [-4.9, 4.9, -2.5, 2.5, 0]) k.lock([[40.4 + a * .9, 32.4 + (Math.abs(a) > 4 ? -3 : 1)], [40.4 + a * 1.15, 37], [40.4 + a, 41.6], [40.4 + a * .9, 47.4 - Math.abs(a) * .4]], [Math.abs(a) > 4 ? .1 : 1.2, 1.7, 1.6, .5], "auburn", 2);
                k.moustache({ x: 41.6, y: 31, reach: 7, droop: 4, paint: "auburn" });
                k.crown({ kind: "spike", y: 17.4, w: 7.6, cap: "blue" });
                k.arm({ x: 23, y: 49.6, flip: true, to: [27, 74], paints: ["red"], pattern: [["chevron", 1.9, 2, 1.6]] });
            } },
            // Queen of diamonds: turned to the mirror in her right hand, horned headdress, auburn hair
            "4-12": { slope: .16, pip: 1, band: ["red", "bead"], draw(k) {
                k.shape("M36,38C27,39 19,43 15,50V76H40Z", "blue", ["flower", 4]).shape("M44,38C53,39 61,43 65,49V70H40Z", "blue", ["flower", 4]);
                k.shape("M34,39L40,50L46,39L49,72H31Z", "ivory", ["lattice", 2.5, 55]);
                k.twin(() => k.trim("45.6,39.4 48,48 49.6,60 49.6,74", 1.9, "gold", "zigzag", 2).lock("47,24 49.4,30 48,36 50.4,42 48.6,48", [1.6, 2.2, 2.3, 1.9, .04], "auburn", 3));
                k.shape("M36.4,32V37.6C36.2,39.6 35.2,40.4 33.6,41L40,47.6L46.4,41C44.8,40.4 43.8,39.6 43.6,37.6V32Z", "skin");
                k.face({ lips: true, y: 26.4, s: .63 });
                k.twin(() => k.shape("M40,18.4C42.6,18.6 45,20.6 46.4,25L47.6,20L40,16Z", "auburn").shape("M40,12C44.6,10 51,11.4 52,16.4C52.8,20.6 51.6,25 49.4,29C47.4,27.4 46.2,24.6 45.4,20.6C44,18.8 42,18 40,18Z", "red", ["lattice", 2.5, 50]).trim("40,17.6 45,19.4 47.2,24 49.4,29.4", .95, "gold", "bead", 1.6));
                k.line(smooth([[35.6, 39.6], [40, 43], [44.4, 39.6]]), "skin").shape(lozenge(40, 44, 1.2, 1.6), "red");
                k.crown({ kind: "trefoil", y: 14, w: 4.6, h: 1.1, cap: "blue" });
                mirror(k, 23.4, 22);
                k.arm({ x: 23.6, y: 50, flip: true, to: [27, 74], paints: ["gold", "red"], bands: 6 });
            } },
            // Knave of diamonds: frontal, flat bonnet with badge, straight auburn hair, mace
            "4-11": { slope: -.12, pip: -1, band: ["ivory", "lozenge"], draw(k) {
                mace(k, 57.4, 1.2);
                k.shape("M36,37C27,38 19,42 15,48V74H40Z", "red", ["chevron", 2.2, 2.6, 2]).shape("M44,37C53,38 61,42 65,48V74H40Z", "gold", ["flower", 4.3]);
                k.shape("M34,39H46L47,74H33Z", "blue", ["lozenge", 3.2]);
                for (const side of BOTH) k.trim(beside("6.6,39 7.4,48 7.8,58 7.8,74", side), 1.3, "gold", "bar", 1.5);
                for (const side of BOTH) k.lock(beside("5.4,19 8.6,23 9,29 9.4,34 6.4,36.8 4.8,34", side), [1.6, 2.6, 2.6, 2.4, 1.5, .04], "auburn", 4);
                k.shape("M36.6,32V38H43.4V32Z", "skin");
                k.face({ view: "front", y: 26.6, s: .65 });
                k.lock("40,18.4 36.6,19.4 34.8,23", [.4, 1.5, .04], "auburn", 2).lock("40,18.4 43.4,19.4 45.2,23", [.4, 1.5, .04], "auburn", 2);
                k.shape("M34.6,37.4L40,42L45.4,37.4C48,38.4 50.4,40.4 51.6,43L43,49.4L40,44.6L37,49.4L28.4,43C29.6,40.4 32,38.4 34.6,37.4Z", "ivory").line("M34.4,39L30.6,43L36.8,47.4L40,42.8L43.2,47.4L49.4,43L45.6,39", "ivory").beads([[40, 47]], 1.1, "gold");
                k.shape("M27.6,15.4C27.6,11.6 33,9.4 40,9.4C47,9.4 52.4,11.6 52.4,15.4C52.4,17.4 47,18 40,18C33,18 27.6,17.4 27.6,15.4Z", "black").folds("29.4,15.6 40,11 50.6,15.6", "32,16.8 40,15.6 48,16.8", 2, "black");
                k.trim("33.2,18.4 40,17.2 46.8,18.4", 1.2, "gold", "bead", 1.7).shape(lozenge(40, 13.6, 2, 2.6), "red").beads([[40, 13.6]], .7, "gold");
                k.arm({ x: 57.2, y: 49.4, to: [54, 72], paints: ["blue", "ivory"], bands: 7 });
            } }
        };

        // ---------------------------------------------------------------- attributes and trimmings
        const cross = (x, y, s) => place("M-.5,2L-.4,.5L-2,.8V-.8L-.4,-.5L-.7,-2.2H.7L.4,-.5L2,-.8V.8L.4,.5L.5,2Z", { x, y, s: s * .7 });
        const rod = (k, x, top, half = .8, paint = "gold") => k.shape(poly([[x - half, top], [x + half, top], [x + half, 72], [x - half, 72]]), paint);
        const sword = (k, x, top, guard) => {
            k.shape(poly([[x, top], [x + 1.7, top + 4], [x + 1.5, guard], [x - 1.5, guard], [x - 1.7, top + 4]]), "steel").line(poly([[x, top + 5], [x, guard]], false), "steel", { width: .3 });
            k.shape(poly([[x - .9, guard], [x + .9, guard], [x + .9, guard + 14], [x - .9, guard + 14]]), "black");
            k.shape(ribbon([[x - 6, guard - 1.6], [x - 4.6, guard - .1], [x, guard - .4], [x + 4.6, guard - .1], [x + 6, guard - 1.6]], [1.1, .7, .9, .7, 1.1]).outline, "gold").shape(lozenge(x, guard - .4, 1.5, 1.5), "red");
        };
        const sceptre = (k, x, y, top) => {
            rod(k, x, y + 4);
            if (top === "fleur") k.shape(place(FLEUR, { x, y: y + 2.4, s: 1.35 }), "gold");
            else { k.shape(oval(x, y + 1, 3.6), "blue").trim([[x - 3.6, y + 1], [x, y + 1.8], [x + 3.6, y + 1]], .8, "gold", "bead", 1.5).trim([[x, y - 2.4], [x, y + 1]], .7, "gold", "bead", 1.5).shape(cross(x, y - 4.2, 1.6), "gold"); }
            k.beads([[x, y + 6.4], [x, y + 9]], 1.25, "gold").shape(poly([[x - 1.7, y + 7.2], [x + 1.7, y + 7.2], [x + 1.7, y + 8.2], [x - 1.7, y + 8.2]]), "red");
        };
        const halberd = (k, x) => {
            rod(k, x, 18, .8, "black");
            k.shape(poly([[x, 7.6], [x + 1.3, 14], [x + .9, 19], [x - .9, 19], [x - 1.3, 14]]), "steel");
            k.shape(place("M-.8,0C-3,.4 -5,-.6 -6.6,-2.6C-7.2,1.6 -7.2,6 -6.2,10C-4.8,8 -3,7 -.8,7.4ZM.8,1L5.2,2.6L.8,5.4Z", { x, y: 17.6 }), "steel").line(place("M-5.6,-.2C-6,3 -5.9,5.6 -5.4,8", { x, y: 17.6 }), "steel");
            k.shape(poly([[x - 1.2, 17], [x + 1.2, 17], [x + 1.2, 26], [x - 1.2, 26]]), "gold", ["stripe", 1.6, 0]);
        };
        const lance = (k, x) => {
            rod(k, x, 17, .8, "black");
            k.shape(poly([[x, 7.6], [x + 1.9, 13], [x + .8, 17.4], [x - .8, 17.4], [x - 1.9, 13]]), "steel").line(poly([[x, 9.6], [x, 17]], false), "steel");
            k.shape(`M${x},19C${x + 3},17.6 ${x + 5},20.6 ${x + 8.6},19.4L${x + 6},23L${x + 8.6},27C${x + 5},28.2 ${x + 3},25.4 ${x},27Z`, "red").solid(lozenge(x + 3, 23, 1.2, 1.8), "red");
            k.beads([[x, 18.2], [x, 27.8]], 1.1, "gold");
        };
        const axe = (k, x) => {
            rod(k, x, 9.4, .85, "gold");
            k.shape(place("M.8,-1.4C3,-1.8 5,-3.6 6.6,-6C8.6,-1.6 8.6,5.6 6.6,10C5,7.6 3,5.8 .8,5.4ZM-.8,-.6L-5,-2.4V6.4L-.8,4.6Z", { x, y: 14.6 }), "steel").line(place("M6,-3.4C7.2,.4 7.2,3.6 6,7.4M1.6,0H3.6M1.6,4H3.6M2.6,-.8V4.8", { x, y: 14.6 }), "steel");
            k.beads([[x, 9.4]], 1.3, "gold").trim([[x, 12.2], [x, 21]], 1.2, "red", "bar", 1.6);
        };
        const mace = (k, x, y) => {
            rod(k, x, y + 18);
            for (const v of [-1, 1]) k.shape(place("M0,-6C2.4,-5.6 4.4,-3.4 4.6,-1L3,.4L4.4,2C3.8,4.4 2,6.4 0,7Z", { x, y: y + 14.8, flip: v < 0 }), "steel").line(place("M1.4,-4.4C2.4,-1.4 2.4,2 1.4,5.2", { x, y: y + 14.8, flip: v < 0 }), "steel");
            k.shape(place("M-.9,-6.4H.9L1.1,7H-1.1Z", { x, y: y + 14.8 }), "gold").beads([[x, y + 7.9]], 1.1, "gold").trim([[x - 2, y + 22.6], [x + 2, y + 22.6]], .9, "red", "bar", 1);
        };
        const orb = (k, x, y) => {
            k.shape(oval(x, y, 6), "blue").line(smooth([[x - 4.4, y + 1.8], [x - 2.6, y + 4], [x, y + 4.8]]), "blue");
            k.trim([[x - 5.8, y - 1], [x, y + .8], [x + 5.8, y - 1]], 1.1, "gold", "bead", 1.7).trim([[x, y - 5.8], [x, y - 3], [x, y]], 1, "gold", "bead", 1.7);
            k.shape(cross(x, y - 8.6, 2.2), "gold");
        };
        const stem = (k, x, y, leaves) => {
            k.line(smooth([[x, y + 4], [x + .6, y + 14], [x + .4, y + 40]]), "stem", { width: .95, ink: "stem" });
            const spots = leaves.map(([dy, side]) => ({ x: x + .5, y: y + dy, s: .85, flip: side < 0 }));
            k.shape(spots.flatMap(p => place("M0,0C1,-2.6 4,-3.6 6.4,-2.6C5.6,-.2 2.6,1.2 0,0Z", p)), "stem").line(spots.flatMap(p => place("M.4,-.1C2,-1.4 4,-2.2 5.4,-2.3", p)), "stem");
        };
        const rose = (k, x, y) => {
            stem(k, x, y, [[11, -1], [15, 1]]);
            const petal = "M0,0C-3.2,-1 -3.4,-5.4 -1.4,-6.2C-.6,-6.4 -.3,-5.9 0,-5.5C.3,-5.9 .6,-6.4 1.4,-6.2C3.4,-5.4 3.2,-1 0,0Z", five = [0, 1, 2, 3, 4];
            k.shape(five.flatMap(i => place("M0,-6.6L.7,-4H-.7Z", { x, y, s: .98, r: 36 + i * 72 })), "stem");
            k.shape(five.flatMap(i => place(petal, { x, y, s: .92, r: i * 72 })), "red").shape(five.flatMap(i => place(petal, { x, y, s: .52, r: 36 + i * 72 })), "ivory").beads([[x, y]], 1.1, "gold");
        };
        const lily = (k, x, y) => {
            stem(k, x, y + 2, [[12, 1], [16, -1]]);
            for (const [r, s] of [[-62, .8], [62, .8], [-32, .95], [32, .95], [0, 1.05]]) k.shape(place("M0,1C-2.4,-1.4 -2.6,-5 0,-9.6C2.6,-5 2.4,-1.4 0,1Z", { x, y: y + 4, s, r }), "ivory").line(place("M0,-.4V-6.4", { x, y: y + 4, s, r }), "ivory");
            k.shape(place("M-1.8,0C-1,-1.6 1,-1.6 1.8,0L.6,2.6H-.6Z", { x, y: y + 4.6 }), "stem");
        };
        const laurel = (k, x, top, foot) => {
            k.line(smooth([[x - .4, top + 1], [x + .8, lerp(top, foot, .5)], [x + .4, foot + 6]]), "stem", { width: .7, ink: "stem" });
            const spots = [0, 1, 2, 3, 4, 5].flatMap(i => BOTH.map(side => ({ x: x + .2, y: top + 6 + i * 4.7, s: .98, flip: side < 0 })));
            k.shape(spots.flatMap(p => place("M0,0C.2,-2.6 2,-4.6 4.8,-5.2C4.8,-2.4 2.8,-.2 0,0Z", p)), "stem").line(spots.flatMap(p => place("M.6,-.8L3.4,-3.8", p)), "stem");
            k.shape(place("M0,0C-1.6,-2 -1.4,-4.4 0,-6C1.4,-4.4 1.6,-2 0,0Z", { x: x - .4, y: top + 2 }), "stem").beads([[x - 1.6, top + 11.6], [x + 2, top + 16.4], [x - 1.4, top + 21]], .75, "red");
        };
        const mirror = (k, x, y) => {
            rod(k, x, y + 8, .9);
            k.shape(oval(x, y, 5.8, 7.8), "gold").shape(oval(x, y, 4, 5.9), "steel").line(poly([[x - 2.4, y + 1], [x + 1.6, y - 3.8]], false).concat(poly([[x - 1.8, y + 3.2], [x + 2.6, y - 2]], false)), "steel");
            k.line(Array.from({ length: 18 }, (_, i) => dot(x + 4.9 * Math.cos(i * TAU / 18), y + 6.85 * Math.sin(i * TAU / 18))).flat(), "gold", { width: .7 });
            k.shape(place(FLEUR, { x, y: y - 8.4, s: .7 }), "gold").shape(lozenge(x, y + 9.4, 1.9, 1.6), "red");
        };
        const plume = (k, spine, paint) => {
            const r = ribbon(spine, [.6, 2.4, 2.4, .4]), barbs = [];
            k.shape(r.outline, paint).line(smooth(r.along(0, 0, .95)), paint, { width: .3 });
            for (let i = 1; i < 9; i++) for (const f of BOTH) barbs.push(["M", ...r.on(i / 10, 0)], ["L", ...r.on(i / 10 + .1, f * .8)]);
            k.line(barbs, paint);
        };
        const braid = (k, spine, half, paint) => {
            const r = ribbon(spine, [half, half, half * .9, half * .6]), n = 12, marks = [];
            k.shape(r.outline, paint);
            for (let i = 0; i < n; i++) { const t = i / n, side = i % 2 ? 1 : -1, bow = w => marks.push(["M", ...r.on(t + w, side)], ["C", ...r.on(t + w + .02, side * .4), ...r.on(t + w + .06, -side * .1), ...r.on(t + w + .13, -side * .35)]); bow(0); bow(.045); }
            k.line(marks, paint);
        };
        const ruff = (k, x, y, half) => {
            const p = []; for (let i = 0; i <= 14; i++) { const v = i / 7 - 1; p.push([x + v * half, y + 2.6 - v * v * 2 + (i % 2 ? 1 : -.4)]); }
            const top = [[x + half * .8, y - 2.4], [x, y - .6], [x - half * .8, y - 2.4]];
            k.shape([...smooth(p), ...smooth(top, { join: true }), ["Z"]], "ivory");
            k.line(p.filter((_, i) => i % 2 === 0 && i && i < 14).flatMap(([a, b]) => [["M", a, b], ["L", lerp(a, x, .28), y - .7]]), "ivory");
        };

        // ---------------------------------------------------------------- styles
        // paper: one colour or gradient stops. suits: [black suits, red suits]. line, weight, fine: contour colour and
        // width, and the width of engraved lines. bare: no woven patterns. crease: patterns become folds. clipped: the backdrop is cut to the frame.
        // sign: how the suit signs are drawn when they are not flat. pip: size of the pips.
        // cloth: name -> [fill, ink on it, contour if not the style's line]; "$" is the colour of the card's suit.
        const STYLES = {
            normal: {
                paper: "#fdf9ec", rim: "#cdbd96", suits: ["#17161c", "#b81f2c"], line: "#17161c", weight: .42, fine: .2, panel: "#fdf9ec", frame: "#1d3673",
                cloth: { red: ["#b9202d", "#f3cf72"], blue: ["#1d3673", "#f0c862"], gold: ["#ecb73f", "#17161c"], black: ["#17161c", "#ecb73f"], ivory: ["#fdf9ec", "#17161c"], skin: ["#fbeeda", "#17161c"],
                    hair: ["#f3e7c6", "#5b4a33"], auburn: ["#b4582a", "#17161c"], steel: ["#e7e6e0", "#17161c"], stem: ["#1d3673", "#f0c862"] }
            },
            // Green Haze: a herbarium by night, leaf green and old gold
            botanical: {
                paper: ["#143b2a", "#071c16"], rim: "#b8a15b", suits: ["#a4e594", "#f0b455"], line: "#07150e", weight: .42, fine: .19, panel: "#1b4732", frame: "#b8a15b",
                cloth: { red: ["#9c5a26", "#f5dc98"], blue: ["#2e7d50", "#cdeeb0"], gold: ["#d0ad55", "#10261a"], black: ["#0a2016", "#c7a85e"], ivory: ["#eef0d4", "#1d4a33"], skin: ["#f0e3c4", "#10261a"],
                    hair: ["#cfd6a8", "#3a5a35"], raven: ["#123524", "#a4c878"], auburn: ["#a9702f", "#1d2a12"], steel: ["#b5d2bf", "#1d4a33"], stem: ["#5cb060", "#e4f7c4"] }
            },
            // A copperplate print: one black ink, and greys made of lines
            monochrome: {
                paper: ["#fafafa", "#ececec"], rim: "#555555", suits: ["#141414", "#5c5c5c"], line: "#141414", weight: .42, fine: .19, panel: "#f4f4f4", frame: "#141414",
                cloth: { red: ["#6e6e6e", "#f4f4f4"], blue: ["#3a3a3a", "#dedede"], gold: ["#cfcfcf", "#141414"], black: ["#141414", "#d2d2d2"], ivory: ["#ffffff", "#141414"], skin: ["#fbfbfb", "#141414"],
                    hair: ["#ededed", "#555555"], auburn: ["#9a9a9a", "#141414"], steel: ["#e4e4e4", "#141414"], stem: ["#4a4a4a", "#ededed"], eye: ["#ffffff", "#ffffff"] }
            },
            // Only the drawing: one thin line, white paper and the suit colour as the single accent
            minimalist: {
                paper: "#ffffff", rim: "#c5cdd2", suits: ["#22313b", "#b62b42"], line: "#22313b", weight: .32, fine: .19, panel: "#ffffff", pip: .6, bare: true,
                cloth: { red: ["$", "#ffffff"], blue: ["#ffffff", "#8c99a1"], gold: ["#ffffff", "#22313b"], black: ["#e9edef", "#22313b"], ivory: ["#ffffff", "#8c99a1"], skin: ["#ffffff", "#22313b"],
                    hair: ["#ffffff", "#8c99a1"], raven: ["#ffffff", "#5f6d76"], auburn: ["#ffffff", "#8c99a1"], steel: ["#ffffff", "#8c99a1"], stem: ["#8c99a1", "#ffffff"], lips: ["$", "$"] }
            },
            // Black lacquer inlaid with gold leaf
            "onyx-gold": {
                paper: ["#171717", "#070707"], rim: "#aa8439", suits: ["#d6b45a", "#f2805c"], line: "#cda94f", weight: .36, fine: .19, panel: "#0b0b0a", frame: "#d6b45a",
                cloth: { red: ["#5e1c12", "#eebc78"], blue: ["#24211b", "#cda94f"], gold: ["#d6b45a", "#14110a"], black: ["#080808", "#cda94f"], ivory: ["#f2e3b6", "#1a1508"], skin: ["#f2e3b6", "#1a1508"],
                    hair: ["#b9943f", "#1a1508"], raven: ["#1b1813", "#d6b45a"], auburn: ["#8a4a20", "#f2d79a"], steel: ["#c9c2b2", "#1a1508"], stem: ["#6d5a26", "#f2e3b6"], hairline: "#1a1508" }
            },
            // A bundle of letters: blush paper, copperplate handwriting and a wax seal
            "love-notes": {
                paper: ["#fff6f4", "#f6e1e9"], rim: "#c77a91", suits: ["#4c2350", "#c21f4c"], line: "#54233f", weight: .4, fine: .19, panel: "#fffaf6", frame: "#c77a91",
                cloth: { red: ["#c4375b", "#ffe6e0"], blue: ["#7b5a8c", "#f8e6f2"], gold: ["#ecc39c", "#54233f"], black: ["#5c2343", "#f4c8cf"], ivory: ["#fffaf6", "#54233f"], skin: ["#fdece2", "#54233f"],
                    hair: ["#f0dccb", "#8a5a5e"], auburn: ["#b56e55", "#54233f"], steel: ["#eee0e6", "#54233f"], stem: ["#7f8f6a", "#fdf3e4"] }
            },
            // Ink and wash: sumi greys and madder rose on paper, with a flowering branch
            "cherry-blossom": {
                paper: "#f7f0e5", rim: "#c9b3a6", suits: ["#302c34", "#a93552"], line: "#2e282f", weight: .38, fine: .2, panel: "#fbf6ec", frame: "#8b7a78", clipped: true,
                cloth: { red: ["#b04f6c", "#fbeae4"], blue: ["#66758f", "#eef0ee"], gold: ["#e0c69a", "#5a4a40"], black: ["#4d4850", "#e6d2b4"], ivory: ["#fdf9f1", "#6a5f60"], ermine: ["#fdf9f1", "#4d4850"], skin: ["#fbeee1", "#3a343a"],
                    hair: ["#e2dbd0", "#7a7070"], auburn: ["#9a7466", "#3a2c2a"], steel: ["#dfe0de", "#5a5860"], stem: ["#7d8f78", "#f3f0e2"], hairline: "#302c34", lips: ["#b33f5c", "#b33f5c"] }
            },
            // Cut and folded paper: flat planes with white edges and pressed creases
            origami: {
                paper: ["#fff8ec", "#ecdfc9"], rim: "#b9a88d", suits: ["#1f535c", "#a8323d"], line: "#fffaf0", weight: .44, fine: .22, panel: "#e9dcc5", crease: true,
                cloth: { red: ["#bf4b55", "#98323d"], blue: ["#3a7881", "#265a63"], gold: ["#dfb163", "#b98940"], black: ["#3b4a50", "#6b7d84"], ivory: ["#fffaf0", "#d3c2a5"], skin: ["#f3d6b8", "#4a3a30"],
                    hair: ["#cfc0a8", "#ab9778"], raven: ["#3b4a50", "#62757c"], auburn: ["#b0714a", "#8b5434"], steel: ["#b9c6c6", "#8ea0a1"], stem: ["#6b9468", "#4d7450"], hairline: "#3a2c26", lips: ["#a8323d", "#a8323d"] }
            },
            // Umber and oxblood engraving on burnished gold stock
            gold: {
                paper: ["#f9e29a", "#e3b148", "#f3d077", "#d9a540"], rim: "#8a5a16", suits: ["#2b1606", "#810c12"], line: "#2b1606", weight: .42, fine: .2, panel: "#f8e3a2", frame: "#6b3f0c",
                cloth: { red: ["#8f1b1a", "#f7d67c"], blue: ["#5b3710", "#f7d67c"], gold: ["#e2a933", "#2b1606"], black: ["#2b1606", "#e9b645"], ivory: ["#fdf0c4", "#5b3710"], ermine: ["#fdf0c4", "#2b1606"], skin: ["#fbe8b6", "#2b1606"],
                    hair: ["#f3d88e", "#6b3f0c"], auburn: ["#a45a1c", "#2b1606"], steel: ["#fdf0c4", "#5b3710"], stem: ["#5b3710", "#f7d67c"], eye: ["#fff8dc", "#fff8dc"] }
            },
            // The minute of totality: a black sun, its corona across the whole card
            "solar-eclipse": {
                paper: ["#1f1b1d", "#0a0a0d"], rim: "#a65d40", suits: ["#efe0c4", "#fb8443"], line: "#0b090b", weight: .42, fine: .19, panel: "#1d1516", frame: "#d07a45", clipped: true,
                cloth: { red: ["#a83a20", "#ffcf8a"], blue: ["#54434c", "#eec194"], gold: ["#e89a3c", "#1a0f0a"], black: ["#120e10", "#e08a48"], ivory: ["#f2e2c4", "#2a1714"], skin: ["#f5dcbb", "#1f1210"],
                    hair: ["#c4a581", "#3a241a"], raven: ["#352221", "#d28550"], auburn: ["#94431f", "#ffd9a0"], steel: ["#c0b3aa", "#2a1714"], stem: ["#8a7434", "#f7e2a8"] }
            },
            // Carved in stone: pale statues and rosso inlay on black veined marble
            "marble-noir": {
                paper: ["#26282e", "#101217"], rim: "#8b929e", suits: ["#d9e1ec", "#f0938c"], line: "#15171c", weight: .4, fine: .19, panel: "#34373f", frame: "#a9b0bb",
                cloth: { red: ["#9a5452", "#f3ddd6"], blue: ["#5f6b7c", "#e2e9f2"], gold: ["#bfb7a8", "#1c1e24"], black: ["#191b21", "#aab3c0"], ivory: ["#eff1f4", "#3a3f49"], skin: ["#e9ebee", "#23262d"],
                    hair: ["#c6cbd3", "#4a505b"], raven: ["#4a505b", "#c6cbd3"], auburn: ["#94898a", "#23262d"], steel: ["#d3dae3", "#3a3f49"], stem: ["#74808a", "#eff1f4"] }
            },
            // Cathedral window: jewel glass in lead, set in a dark wall
            "stained-glass": {
                paper: "#1c1a22", rim: "#4a4552", suits: ["#14204a", "#a80f28"], line: "#0e0c10", weight: .78, fine: .24, panel: "#dfe8d6", frame: "#0e0c10",
                cloth: { red: ["#b80f2c", "#ffb26b"], blue: ["#1546b0", "#9fd0ff"], gold: ["#f2ac1e", "#5a2c00"], black: ["#0f6b4c", "#a9e8b0"], ivory: ["#f6efd2", "#4a3a2a"], ermine: ["#f6efd2", "#2a2018"], skin: ["#f6d9ae", "#3a2014"],
                    hair: ["#e9dcae", "#6a5030"], raven: ["#3b2416", "#e0a860"], auburn: ["#c8571c", "#3a1206"], steel: ["#b9d6e6", "#24445a"], stem: ["#1f8a4c", "#d3f0a0"], eye: ["#fff8e6", "#fff"], hairline: "#2a1610" }
            },
            // Cut stone: the card is one great facetted gem
            crystal: {
                paper: ["#f2feff", "#cad8f8"], rim: "#749cbf", suits: ["#1a427a", "#971c60"], line: "#2c5590", weight: .34, fine: .18, panel: "#f6fcff", frame: "#5d8fc4",
                cloth: { red: ["#b765a6", "#fdf0fb"], blue: ["#4f84c9", "#effaff"], gold: ["#b4e3f0", "#2c5590"], black: ["#2c5590", "#d5f3ff"], ivory: ["#ffffff", "#5d8fc4"], skin: ["#f9f8ff", "#234578"],
                    hair: ["#dcecfb", "#5d8fc4"], raven: ["#3d639c", "#d5f3ff"], auburn: ["#988bd6", "#f6f2ff"], steel: ["#d3f3f9", "#2c5590"], stem: ["#4a9bb0", "#f0fdff"] }
            },
            // Chased silver: beaded borders and barleycorn turning on polished plate
            silver: {
                paper: ["#f8fbff", "#c6d1dd", "#eff4f9", "#b6c3d1"], rim: "#65788d", suits: ["#1f2c44", "#8c1f3c"], line: "#233044", weight: .42, fine: .19, panel: "#e6ecf3", frame: "#4d6078",
                cloth: { red: ["#8a3348", "#f1dfe4"], blue: ["#3f5779", "#e3ecf6"], gold: ["#aebccb", "#1b2636"], black: ["#233044", "#d3deea"], ivory: ["#fbfdff", "#3c4d64"], skin: ["#f6f4f2", "#233044"],
                    hair: ["#d3dbe4", "#5a6b80"], auburn: ["#868d9b", "#1b2636"], steel: ["#dfe7ef", "#3c4d64"], stem: ["#587a80", "#eef5f5"] }
            },
            // Hologram: rainbow interference lines on pearl. The page lets a moving sheen run over it.
            holo: {
                paper: ["#f7f0ff", "#dcf0ff", "#ffeaf5", "#e2fbf2", "#e8e4ff"], rim: "#9a93d8", suits: ["#23306e", "#b01f55"], line: "#2b2a63", weight: .38, fine: .19, panel: "#fbf9ff", frame: "#8a7fe0",
                cloth: { red: ["#c9417b", "#ffe3ef"], blue: ["#4a5fc0", "#d9f3ff"], gold: ["#d7c0f7", "#2b2a63"], black: ["#2b2a63", "#b9f0e4"], ivory: ["#ffffff", "#5a56a8"], skin: ["#fdf1f3", "#2b2a63"],
                    hair: ["#e6e0fb", "#7a72c4"], auburn: ["#a678d0", "#fbf0ff"], steel: ["#c4f1e9", "#2b2a63"], stem: ["#3f9f92", "#e2fff6"] }
            },
            // A grimoire: riveted book corners, a summoning circle and a spine of signs
            spellbook: {
                paper: ["#2e2446", "#161224"], rim: "#a78bcc", suits: ["#bfb6ff", "#ff8bab"], line: "#120d20", weight: .42, fine: .19, panel: "#33284f", frame: "#a78bcc",
                cloth: { red: ["#a5336c", "#f9d2e4"], blue: ["#5546ac", "#d3c9ff"], gold: ["#c8a462", "#1a1230"], black: ["#150f26", "#b79be0"], ivory: ["#efe5d3", "#33284f"], skin: ["#f2dfcf", "#1d1430"],
                    hair: ["#c3b6de", "#4a3a70"], raven: ["#231a3a", "#a78bcc"], auburn: ["#93496a", "#f9d2e4"], steel: ["#b2b0d6", "#231a3a"], stem: ["#4f8f7a", "#dcf5e4"] }
            },
            // Celestial atlas: the court as constellation figures in gold line on a midnight chart
            cosmic: {
                paper: "#0c1636", rim: "#a98a4a", suits: ["#efe3bd", "#f0795c"], line: "#d8b96e", weight: .34, fine: .2, panel: "#101d47", frame: "#d8b96e",
                cloth: { red: ["#6b2440", "#e9b77c"], blue: ["#1b3272", "#b9c6ea"], gold: ["#c59a45", "#0c1636"], black: ["#080f28", "#d8b96e"], ivory: ["#e9ddb9", "#0c1636"], skin: ["#efe3c4", "#0c1636"],
                    hair: ["#b9b08f", "#0c1636"], raven: ["#1c2136", "#d8b96e"], auburn: ["#9a5a3e", "#f0d79c"], steel: ["#a9b8d8", "#0c1636"], stem: ["#3c6a78", "#efe3bd"], hairline: "#0c1636", lips: ["#a8384a", "#a8384a"] }
            },
            // A mission chart: grid, transfer orbits and a rocket on its way up
            "space-explorer": {
                paper: ["#182742", "#0a1124"], rim: "#7899cb", suits: ["#93d6f5", "#ff8b85"], line: "#0a1226", weight: .4, fine: .19, panel: "#142a4c", frame: "#7899cb",
                cloth: { red: ["#c43f48", "#ffe0d8"], blue: ["#2f6db5", "#d3edff"], gold: ["#e8a04f", "#0f1a30"], black: ["#0b142a", "#7fb4e0"], ivory: ["#edf4f9", "#1d3a62"], skin: ["#f3dfcc", "#0f1a30"],
                    hair: ["#b6c8d8", "#33507a"], raven: ["#1c2f50", "#93b8dc"], auburn: ["#b0633a", "#ffe6c8"], steel: ["#c0d2e6", "#1d3a62"], stem: ["#4f9f9a", "#dcf7f0"] }
            },
            // A tarot trump: the moon above the court, her phases down the margin
            "tarot-moon": {
                paper: ["#2b2643", "#151424"], rim: "#b99c6c", suits: ["#ead69b", "#f39bb6"], line: "#121020", weight: .42, fine: .19, panel: "#332d55", frame: "#c9ab74",
                cloth: { red: ["#8c3f60", "#f2dcab"], blue: ["#465594", "#ead69b"], gold: ["#cdb074", "#1a1730"], black: ["#141226", "#cdb074"], ivory: ["#efe6d0", "#332d55"], skin: ["#f0e0ce", "#1a1730"],
                    hair: ["#bfbacc", "#4c4670"], raven: ["#211d38", "#a99a8a"], auburn: ["#94594e", "#f2dcab"], steel: ["#aeb6d2", "#1f1b38"], stem: ["#5f8a80", "#e4f0dc"] }
            },
            // Tracery: bone, oxblood and tarnished brass under pointed arches
            gothic: {
                paper: ["#2d202b", "#110e17"], rim: "#b69e78", suits: ["#e9e1d4", "#f5899a"], line: "#0d0911", weight: .5, fine: .19, panel: "#3f303f", frame: "#b69e78",
                cloth: { red: ["#8c2236", "#ecd0a6"], blue: ["#50506f", "#ddd2bd"], gold: ["#b69e78", "#1a121c"], black: ["#17111b", "#b69e78"], ivory: ["#e9e1d4", "#2a1f2a"], skin: ["#efe4d4", "#1a121c"],
                    hair: ["#b0a7a0", "#3d3038"], raven: ["#241b2a", "#a08f94"], auburn: ["#7e4034", "#ecd0a6"], steel: ["#b2b8c4", "#2a1f2a"], stem: ["#5f7a62", "#e0e6cf"] }
            },
            // A paper theatre: scenery cut in layers, each a little further back
            parallax: {
                paper: ["#eff6ff", "#c9d0f0"], rim: "#7e8cce", suits: ["#1d3a80", "#a0265f"], line: "#1f2c5c", weight: .4, fine: .19, panel: "#f6f9ff", frame: "#4f61b0",
                cloth: { red: ["#b03f78", "#fbe6f2"], blue: ["#3a5bb0", "#dfe9ff"], gold: ["#a3b4ee", "#1f2c5c"], black: ["#26336b", "#c4d2ff"], ivory: ["#ffffff", "#4f61b0"], skin: ["#fbf0ee", "#1f2c5c"],
                    hair: ["#d4dcf6", "#6877bb"], auburn: ["#8670b8", "#f2ecff"], steel: ["#dfe6fb", "#33447f"], stem: ["#4b86a8", "#eaf7ff"] }
            },
            // Caravanserai: dunes and a low sun behind a scalloped arch
            "desert-caravan": {
                paper: ["#f7e5c4", "#e4ca99"], rim: "#a67850", suits: ["#46301f", "#9f2818"], line: "#46291a", weight: .42, fine: .19, panel: "#fbeed3", frame: "#9a5a30",
                cloth: { red: ["#b5452c", "#f9dfa6"], blue: ["#28707a", "#f3dfae"], gold: ["#de9f3c", "#46291a"], black: ["#46291a", "#ecbd6c"], ivory: ["#fcf3de", "#6b4526"], skin: ["#ecc59b", "#3a2014"],
                    hair: ["#ead9b8", "#8a6238"], raven: ["#2f1f16", "#c78f50"], auburn: ["#9a5529", "#fbe3b4"], steel: ["#ddd2bd", "#46291a"], stem: ["#6f7f3f", "#f5edc4"] }
            },
            // A cabinet of butterflies: pinned specimens and climbing tendrils on lavender paper
            "butterfly-garden": {
                paper: ["#f8f1f6", "#e2e5f1"], rim: "#9380a7", suits: ["#364a80", "#b03064"], line: "#3b3352", weight: .38, fine: .19, panel: "#fcf9fc", frame: "#9380a7",
                cloth: { red: ["#b65a88", "#fdeaf2"], blue: ["#6680bd", "#eef3ff"], gold: ["#dcc292", "#3b3352"], black: ["#4b4168", "#e4d6f0"], ivory: ["#fffdfd", "#6a5f88"], skin: ["#fcece1", "#3b3352"],
                    hair: ["#e8dfd2", "#8a7a80"], auburn: ["#ab7560", "#3b2a32"], steel: ["#dfe2ee", "#4b4168"], stem: ["#6a9a7c", "#f0f7e8"] }
            },
            // Sixteen-bit: the same court set square by square
            pixel: {
                paper: ["#24334d", "#141e30"], rim: "#89a6cf", suits: ["#7af2ce", "#ff7c98"], line: "#0e1524", weight: .42, fine: .19, panel: "#273857", frame: "#89a6cf", pixels: true,
                cloth: { red: ["#d8415f", "#ffb0a8"], blue: ["#3f6fd0", "#a8d0ff"], gold: ["#f2c14e", "#a8691e"], black: ["#1b2436", "#6f86ac"], ivory: ["#f4f4ea", "#9aa8bc"], skin: ["#f4cba0", "#8a4a38"],
                    hair: ["#d5dce5", "#8f9db2"], raven: ["#1b2436", "#4a5f84"], auburn: ["#b5643c", "#7a3a24"], steel: ["#b9c9dd", "#6f86ac"], stem: ["#4fbf7a", "#227a50"], hairline: "#0e1524", eye: ["#ffffff", "#0e1524"] }
            },
            // Light drawing: single precise tubes on black glass; every paint is a line colour
            neon: {
                paper: "#07070e", rim: "#5a4bd0", suits: ["#5fdcff", "#ff4f7d"], line: "#ccddee", weight: .8, fine: .3, panel: "#090a14", frame: "#5a4bd0", lit: true, bare: true, sign: { fill: "#0b0c18", width: .8, halo: 2.6 },
                cloth: { red: ["#560f2a", "#ff4477", "#ff4477"], blue: ["#0c2f6b", "#44aaff", "#44aaff"], gold: ["#54380a", "#ffbb44", "#ffbb44"], black: ["#1c1246", "#9977ff", "#9977ff"], ivory: ["#2a3750", "#ccddee", "#ccddee"], skin: ["#c78c90", "#2a0c1c", "#ffe2cf"],
                    hair: ["#33607f", "#aaddee", "#aaddee"], raven: ["#3a2290", "#aa88ff", "#aa88ff"], auburn: ["#7a2c10", "#ff8855", "#ff8855"], steel: ["#28506e", "#aaddff", "#aaddff"], stem: ["#0a4a2c", "#44dd99", "#44dd99"], eye: ["#ffffff", "#ffffff"], hairline: ["#1c0814", "#1c0814", "#1c0814"], lips: ["#ff4477", "#ff4477", "#ff4477"] }
            },
            // Circuit board heraldry: acid yellow and green plates on black
            cyberpunk: {
                paper: ["#121d15", "#060b08"], rim: "#e8ef35", suits: ["#4dff88", "#fff34d"], line: "#060b08", weight: .42, fine: .22, panel: "#0e1b13", frame: "#a3ff45",
                cloth: { red: ["#a3ff45", "#16301a"], blue: ["#1c6a3c", "#a3ff45"], gold: ["#fff34d", "#1f2408"], black: ["#0a130d", "#fff34d", "#6fbf3a"], ivory: ["#e6ffdc", "#1c4a2c"], skin: ["#dff7cf", "#0a130d"],
                    hair: ["#8fd98a", "#174a2a"], raven: ["#12331f", "#8fe06a", "#4f9f45"], auburn: ["#c9b51e", "#1f2408"], steel: ["#8fe0b8", "#0e3a26"], stem: ["#38b060", "#e6ffdc"], lips: ["#1c6a3c", "#1c6a3c"] }
            },
            // A misprint on purpose: the plates have slipped, and bands of the print with them
            glitched: {
                paper: ["#221f38", "#111423"], rim: "#d087e8", suits: ["#7cf4ed", "#ff85ce"], line: "#0d0b18", weight: .42, fine: .19, panel: "#1c1933", frame: "#a6a0cf", slip: ["#4ffff0", "#ff55b8"],
                cloth: { red: ["#d64f90", "#ffe0f2"], blue: ["#3f55b8", "#bfe8ff"], gold: ["#c6a0f2", "#1c1433"], black: ["#17132b", "#7cf4ed"], ivory: ["#f0efff", "#3b3566"], skin: ["#f2e2f6", "#1c1433"],
                    hair: ["#a6e0e6", "#2f5a70"], raven: ["#2b2450", "#c6a0f2"], auburn: ["#8d5cc6", "#f0dcff"], steel: ["#aecbff", "#2b2450"], stem: ["#3fae9f", "#dcfff6"] }
            },
            // The observatory's brass: a graduated ring, an armillary sphere and the planets in their order
            "astronomy-atlas": {
                paper: ["#1a2c3e", "#0b141e"], rim: "#c7a761", suits: ["#bcdaf6", "#f7a257"], line: "#0a121a", weight: .42, fine: .19, panel: "#1f3a50", frame: "#d3ad5a",
                cloth: { red: ["#a0452c", "#f6d598"], blue: ["#2a6787", "#d3e9f4"], gold: ["#d3ad5a", "#14202c"], black: ["#0b1620", "#d3ad5a"], ivory: ["#f0e8d3", "#1f3a50"], skin: ["#f3e1c5", "#14202c"],
                    hair: ["#bfbcad", "#44505a"], raven: ["#17283a", "#c2a870"], auburn: ["#9a6136", "#f6d598"], steel: ["#b1c6d4", "#1a2c3e"], stem: ["#4e8f80", "#e0f2e4"] }
            }
        };
        // Paints that follow from the others unless a style says otherwise
        const paintOf = (style, name) => {
            const c = style.cloth;
            if (c[name]) { return typeof c[name] === "string" ? [c[name], c[name]] : c[name]; }
            return name === "ermine" ? c.ivory : name === "raven" ? c.black : name === "lips" ? [c.red[0], c.red[0]] : name === "hairline" ? [style.line, style.line] : ["#fff", "#fff"];
        };

        // ---------------------------------------------------------------- SVG helpers
        const FINELY = `transform="scale(${1 / FINE})"`, HALF = `transform="rotate(180 40 60)"`;
        const round = (v, digits) => String(+v.toFixed(digits)).replace(/^(-?)0\./, "$1.");
        const lines = (d, stroke, width, more = "") => `<path ${FINELY} fill="none" stroke="${stroke}" stroke-width="${round(width * FINE, 1)}"${more} d="${pack(d)}"/>`;
        const area = (d, fill, more = "") => `<path ${FINELY} fill="${fill}"${more} d="${pack(d)}"/>`;
        const edged = (d, fill, stroke, width) => area(d, fill, ` stroke="${stroke}" stroke-width="${round(width * FINE, 1)}"`);
        const both = (id, content) => `<g id="${id}">${content}</g><use href="#${id}" ${HALF}/>`;
        const make = (n, fn) => Array.from({ length: n }, (_, i) => fn(i));
        const merge = (n, fn) => make(n, fn).flat();
        const line = (...points) => poly(points, false);
        const box = (x0, y0, x1, y1) => poly([[x0, y0], [x1, y0], [x1, y1], [x0, y1]]);
        const frameBox = (grow = 0) => box(FRAME.x0 - grow, FRAME.y0 - grow, FRAME.x1 + grow, FRAME.y1 + grow);
        const roundBox = (x, y, w, h, r) => { const k = r * .45; return [["M", x + r, y], ["L", x + w - r, y], ["C", x + w - k, y, x + w, y + k, x + w, y + r], ["L", x + w, y + h - r], ["C", x + w, y + h - k, x + w - k, y + h, x + w - r, y + h],
            ["L", x + r, y + h], ["C", x + k, y + h, x, y + h - k, x, y + h - r], ["L", x, y + r], ["C", x, y + k, x + k, y, x + r, y], ["Z"]]; };
        const around = (x, y, r, turn) => [x + r * Math.cos(turn * TAU), y + r * Math.sin(turn * TAU)];
        // Closed engine-turned curve: a circle (or oval) whose radius swings n times
        const rosette = (x, y, rx, ry, swing, n, phase = 0, per = 4) => smooth(make(n * per, i => {
            const a = i / (n * per) * TAU, r = 1 + swing * Math.cos(n * a + phase); return [x + rx * r * Math.cos(a), y + ry * r * Math.sin(a)];
        }), { closed: true });
        const rays = (x, y, r0, r1, n, phase = 0) => merge(n, i => line(around(x, y, r0, (i + phase) / n), around(x, y, typeof r1 === "function" ? r1(i) : r1, (i + phase) / n)));
        const flames = (x, y, r0, r1, n, wide) => merge(n, i => poly([around(x, y, r0, (i - wide) / n), around(x, y, i % 2 ? r1 : lerp(r0, r1, .55), i / n), around(x, y, r0, (i + wide) / n)]));
        // The lit part of a moon; lit runs from 0 (new) to 1 (full), side is where the light falls
        const moon = (x, y, r, lit, side = 1) => { const o = 1.333 * r * side, i = o * (1 - 2 * lit); return [["M", x, y - r], ["C", x + o, y - r, x + o, y + r, x, y + r], ["C", x + i, y + r, x + i, y - r, x, y - r], ["Z"]]; };
        const pointed = (x0, x1, foot, spring, top) => { const m = (x0 + x1) / 2, h = spring - top; return [["M", x0, foot], ["L", x0, spring], ["C", x0, spring - h * .55, lerp(x0, m, .55), top + h * .18, m, top], ["C", lerp(x1, m, .55), top + h * .18, x1, spring - h * .55, x1, spring], ["L", x1, foot]]; };
        const specks = (list, colour, width) => lines(list.flatMap(([x, y]) => dot(x, y)), colour, width, ` stroke-linecap="round"`);
        const starry = (list, colour) => area(list.flatMap(([x, y, r]) => poly(make(8, i => { const a = i * TAU / 8 - TAU / 4, q = i % 2 ? r * .3 : r; return [x + q * Math.cos(a), y + q * Math.sin(a)]; }))), colour);
        // The margin under the index, x 4-14.6 and y 39-113, and its twin beside the other index
        const margin = content => both("w", content);
        // Content drawn once, and again at each of the given offsets
        const repeat = (id, content, offsets) => `<g id="${id}">${content}</g>` + offsets.map(([x, y]) => `<use href="#${id}"${x ? ` x="${round(x, 2)}"` : ""}${y ? ` y="${round(y, 2)}"` : ""}/>`).join("");
        const down = (n, pitch) => make(n, i => [0, (i + 1) * pitch]);
        // Leaves out the strokes of a path of single lines that would leave the picture
        const within = (d, grow = -.4) => d.filter((_, i, all) => [all[i - i % 2], all[i - i % 2 + 1]].every(([, x, y]) => x > FRAME.x0 - grow && x < FRAME.x1 + grow && y > FRAME.y0 - grow && y < FRAME.y1 + grow));
        // The same drawing in all four corners of the frame, given for the upper left one
        const corners = d => [path(d), each(d, (x, y) => [80 - x, y]), each(d, (x, y) => [x, 120 - y]), each(d, (x, y) => [80 - x, 120 - y])].flat();

        // Half a flourish around (0, 0): a stem that runs to the right into three counter-turning scrolls with leaves
        const flourish = () => {
            const stems = [], leaf = [], put = (x, y, r, s) => leaf.push(...place("M0,0C.3,-1.5 1.6,-2.6 3.4,-2.6C3.4,-1 1.9,.3 0,0Z", { x, y, r, s }));
            for (const [lead, x, y, r, turn, sweep] of [[[[.4, .8], [3, 2]], 7, -1.3, 3.4, 90, -480], [[[8.6, 1.8], [11.4, .4]], 15, 2.2, 2.5, -90, 440], [[[16.4, .2], [18.4, 1]], 20.4, -.9, 1.7, 90, -400]]) {
                stems.push(...smooth([...lead, ...make(10, i => around(x, y, r * (1 - .8 * i / 9), (turn + sweep * i / 9) / 360))]));
            }
            for (const [x, y, r, s] of [[2.6, 1.7, 20, .8], [5, 2.1, 85, .7], [10.2, .4, -30, .8], [9.8, -3.2, -20, .75], [5.6, -4.4, -95, .75], [11.6, .5, -60, .7], [17, .8, 40, .75], [16.4, 4.3, 60, .7], [21.8, -1.8, 0, .6]]) { put(x, y, r, s); }
            return `<g id="v"><path ${FINELY} fill="none" stroke-width="${.45 * FINE}" stroke-linecap="round" d="${pack(stems)}"/><path ${FINELY} stroke="none" d="${pack(leaf)}"/></g>`;
        };
        // Whole flourishes, each {x, y, s, up}; the drawing itself is spelled out once per card
        const flourishes = (list, colour) => `<g fill="${colour}" stroke="${colour}">${list.flatMap(({ x, y, s, up }) => [s, -s].map(sx => `<use href="#v" transform="matrix(${short(sx)} 0 0 ${short(up ? -s : s)} ${short(x)} ${short(y)})"/>`)).join("")}</g>`;

        // ---------------------------------------------------------------- ornaments
        // ground: under every card. court: behind the figures, with the side the large suit stands on. pips, ace: behind
        // number cards and aces. frame: over the figures. Anything behind index or pips stays close to the paper's tone.
        const leafOn = (x, y, s, r, flip) => place("M0,0C.2,-2.6 2,-4.6 4.8,-5.2C4.8,-2.4 2.8,-.2 0,0Z", { x, y, s, r, flip });
        const branch = strength => {
            const bark = strength ? "#6f625f" : "#dccdc2", pink = strength ? "#e9b9c2" : "#f3dcdc", ink = strength ? "#b9798a" : "#e6bfc4", five = d => merge(5, i => place(d, { r: i * 72 }));
            const bough = ribbon("77,30 69.4,24 63,14 50,8.6 41,9", [1.3, 1, .8, .5, .1]), twig = ribbon("70,24 69,33 72,42", [.6, .4, .05]), spur = ribbon("63,14 65,8 70,5", [.5, .35, .05]);
            return area(strength ? bough.outline : [...bough.outline, ...twig.outline, ...spur.outline], bark) +
                `<g id="u" transform="translate(63.4 13.4)scale(.8)">${edged(five("M0,0C-2.6,-1.4 -3,-4.6 -1,-6L0,-5.2L1,-6C3,-4.6 2.6,-1.4 0,0Z"), pink, ink, .25)}${lines(five("M0,-.6V-2.8"), ink, .24, ` stroke-linecap="round"`)}</g>` +
                // The first flower again, turned, smaller and further along the branch
                [[70, 33, .88, 30], [52, 9, .78, 50], [71.6, 23, .7, 12]].slice(strength ? 1 : 0).map(([x, y, s, r]) => `<use href="#u" transform="translate(${x} ${y})rotate(${r})scale(${s})translate(-63.4 -13.4)"/>`).join("") +
                edged([...oval(71.6, 42, .9), ...oval(69.6, 5.4, .9), ...oval(43, 8, .8)], pink, ink, .2);
        };
        // A butterfly seen from above: the right-hand wings, mirrored
        const butterfly = (x, y, s, r, [wing, spot, ink]) => {
            const pair = d => [...place(d, { x, y, s, r }), ...place(d, { x, y, s: s, r, flip: true })];
            return edged(pair("M.6,-1C2,-6.4 7,-9.6 10.4,-8.4C12,-6.4 9.6,-1 5.2,.2C8.6,.6 9.4,4 7.4,6.6C5,8.6 2,5.6 .6,2Z"), wing, ink, .26 * s) +
                lines(pair("M.8,-.6C3.4,-4 6.4,-6.6 9.4,-7.2M1,0C4,-1.6 7,-3.4 9.4,-5.4M1,1C3.6,2 5.6,3.6 6.8,5.4M5.2,.2L1,.4"), ink, .16 * s) + area(pair("M8.4,-7.2C9.6,-7.2 9.8,-6.2 9,-5.4C8,-5.6 7.8,-6.6 8.4,-7.2ZM6.4,3.6C7.4,3.4 7.6,4.4 7,5.2C6,5.2 5.8,4.2 6.4,3.6Z"), spot) +
                area(place("M0,-3.4C.9,-2 .8,3 0,5.4C-.8,3 -.9,-2 0,-3.4Z", { x, y, s, r }), ink) + lines(pair("M.1,-3C.6,-5.4 1.6,-6.8 2.8,-7.6"), ink, .18 * s);
        };
        const ORNAMENT = {
            normal: { frame: s => lines(frameBox(), s.frame, .6) + lines(frameBox(.85), s.frame, .16) },
            botanical: (() => {
                // A finger-shaped leaf of seven toothed blades
                const blade = "M0,0C-1.6,-3 -2,-6.4 -1.7,-9L-2.4,-9.6L-1.5,-10.6L-1.9,-12.4L-1,-13.4L-1,-15.4L0,-18L1,-15.4L1,-13.4L1.9,-12.4L1.5,-10.6L2.4,-9.6L1.7,-9C2,-6.4 1.6,-3 0,0Z", slim = "M0,0C-2.4,-5 -2.4,-11 0,-17C2.4,-11 2.4,-5 0,0Z", fan = [[0, 1.5], [33, 1.3], [-33, 1.3], [66, .98], [-66, .98], [104, .56], [-104, .56]];
                const leaf = (x, y, s, d) => fan.flatMap(([r, q]) => place(d, { x, y, s: s * q, r }));
                const frond = [...leafOn(9.4, 109, .96, 12), ...leafOn(9.4, 109, .96, -12, true)];
                return {
                    ground: () => margin(repeat("a", area(frond, "#2f6b45"), down(11, -5.8)) + lines(line([9.4, 112.6], [9.4, 41]), "#8f9a56", .4)),
                    pips: () => area(leaf(40, 70, 1.02, blade), "#17402d") + lines([...leaf(40, 70, 1.02, "M0,-1V-16M0,-5L-1.5,-7.4M0,-5L1.5,-7.4M0,-8.4L-1.5,-11M0,-8.4L1.5,-11"), ...line([40, 70], [40.6, 84])], "#28593d", .24),
                    court: () => both("d", area(leaf(40, 24, .78, slim), "#235a3e")),
                    frame: s => lines(frameBox(), s.frame, .55) + lines(frameBox(1), "#5cb060", .24)
                };
            })(),
            monochrome: {
                pips: () => lines([...frameBox(-.6), ...frameBox(.6)], "#a8a8a8", .16),
                // Ruled tone with a clear oval around the figure, as in an old engraving
                court: () => both("d", lines(PATTERN.stripe(region([...box(16.5, 6.5, 63.5, 60), ...oval(40, 60, 17, 48).filter(c => c[0] !== "Z")]), 1.06, 0)[0], "#a2a2a2", .26)),
                frame: s => lines(frameBox(), s.frame, .9) + lines(frameBox(1.1), s.frame, .18)
            },
            minimalist: {},
            "onyx-gold": {
                ground: s => lines(roundBox(3.3, 3.3, 73.4, 113.4, 6.2), "#8a6b30", .22) + margin(lines(merge(6, i => make(3, j => [["M", 9.4 - 4.6 + j * 1.2, 50 + i * 11], ["C", 9.4 - 4.6 + j * 1.2, 44.4 + i * 11 + j * 1.3, 9.4 + 4.6 - j * 1.2, 44.4 + i * 11 + j * 1.3, 9.4 + 4.6 - j * 1.2, 50 + i * 11]]).flat()).concat(merge(6, i => line([9.4, 50 + i * 11], [9.4, 53 + i * 11]))), "#8a6b30", .26)),
                pips: () => lines([...rays(40, 60, 17, i => 22 + (i % 2) * 5, 48), ...oval(40, 60, 16.4), ...oval(40, 60, 15.6), ...frameBox()], "#4c3b1a", .26),
                court: () => lines([...rays(40, 22, 13, i => 40 + i % 2 * 12, 36, .5), ...rays(40, 98, 13, i => 40 + i % 2 * 12, 36, .5)].filter((_, i, all) => all[i - i % 2][2] > 6.6 && all[i - i % 2 + 1][2] < 113.4 && all[i - i % 2 + 1][2] > 6.5 && all[i - i % 2 + 1][1] > 16.5 && all[i - i % 2 + 1][1] < 63.5), "#4c3b1a", .22),
                frame: s => lines(frameBox(), s.frame, .8) + lines([...frameBox(1.1), ...corners([.9, 1.8, 2.7].flatMap(v => line([16.5, 12 + v * 1.6], [16.5 + 4 - v, 6.5 + 4 - v], [22 + v * 1.6, 6.5])))], s.frame, .22)
            },
            "love-notes": (() => {
                // Handwriting: loops that never quite repeat
                const script = (x0, x1, y, seed) => smooth(make(Math.round((x1 - x0) / .82), i => [x0 + i * .82 + (i % 2 ? .45 : -.25), y + (i % 2 ? -.8 - ((i * 7 + seed) % 5 === 1 ? 1.5 : 0) : .5 + ((i * 5 + seed) % 7 === 2 ? 1.3 : 0))])), heart = (x, y, s) => place(SUIT[2], { x, y, s });
                return {
                    ground: () => margin(repeat("a", lines([script(5, 14, 43, 0), script(5, 12, 47.6, 3)].flat(), "#e3b6c6", .26), down(5, 9.2)) + edged(rosette(9.4, 104, 4.4, 4.4, .06, 9, 0, 2), "#c4375b", "#9c2446", .3) + area(heart(9.4, 104.3, .2), "#f6c3cd")),
                    // The back of an envelope
                    pips: () => lines([...frameBox(), ...line([16.5, 6.5], [40, 58], [63.5, 6.5]), ...line([16.5, 113.5], [40, 62], [63.5, 113.5])], "#ecccd6", .4) + lines(line([17.6, 6.5], [40, 55.6], [62.4, 6.5]), "#f3dde4", .3),
                    court: () => lines([...line([16.5, 6.5], [40, 58], [63.5, 6.5]), ...line([16.5, 113.5], [40, 62], [63.5, 113.5])], "#ecccd6", .4),
                    // Perforated like a stamp
                    frame: s => lines(frameBox(.5), s.frame, .3) + both("g", specks([...make(17, i => [17.3 + i * 2.8375, 5]), ...make(38, i => [15, 7.5 + i * 2.8378])], s.frame, .8))
                };
            })(),
            "cherry-blossom": {
                pips: () => both("b", branch(0)),
                court: (s, side) => `<g clip-path="url(#k)"${side > 0 ? ` transform="matrix(-1 0 0 1 80 0)"` : ""}>${both("b", branch(1))}</g>`,
                frame: s => lines(frameBox(), s.frame, .4) + lines(frameBox(.8), s.frame, .15)
            },
            origami: (() => {
                const facets = (x, y, w, h) => [area(poly([[x, y], [x + w, y], [x + w / 2, y + h / 2]]), "#fff6e4", ` opacity=".7"`), area(poly([[x, y], [x + w / 2, y + h / 2], [x, y + h]]), "#d3c09c", ` opacity=".34"`), area(poly([[x + w, y], [x + w / 2, y + h / 2], [x + w, y + h]]), "#c4ae88", ` opacity=".3"`)].join("");
                // A crane, one plane per fold
                const crane = (x, y, s) => { const put = d => place(d, { x, y, s }); return area(put("M-1,0L-5.4,-6.4L-3.4,.8Z"), "#a8323d") + area(put("M-1,0L4.6,-7.4L2.4,1.4Z"), "#c4525c") + area(put("M-3.4,.8L-1,0L2.4,1.4L-.6,3.2Z"), "#8a2630") + area(put("M2.4,1.4L5.4,-2.4L5.6,-1.2L6.6,-.8L4.8,-.8Z"), "#b8424c") + area(put("M-3.4,.8L-5.6,4.6L-1.6,2.4Z"), "#98323d"); };
                return {
                    // Turned-down corners where no index stands, and a string of cranes
                    ground: () => margin(area("M66,2.2L77.8,14V10C77.8,5.4 74.6,2.2 70,2.2Z", "#cbb68f") + area("M66,2.2L77.8,14H66Z", "#fffdf6") + lines("M66,2.2V14H77.8", "#cbb68f", .3) + lines(line([9.2, 40], [9.2, 104]), "#cbb68f", .24) + repeat("a", crane(9.2, 49, .86), down(3, 17))),
                    pips: () => facets(16.5, 6.5, 47, 107) + lines([...line([16.5, 6.5], [40, 60], [63.5, 6.5]), ...line([16.5, 113.5], [40, 60], [63.5, 113.5])], "#d6c5a4", .24),
                    court: () => facets(16.5, 6.5, 47, 107), frame: () => lines(frameBox(), "#fffdf6", .7) + lines(frameBox(.6), "#bda985", .24)
                };
            })(),
            gold: {
                ground: () => lines(roundBox(3.1, 3.1, 73.8, 113.8, 6.4), "#fff3c4", .3),
                court: () => lines(merge(30, i => line([18 + i * 1.517, i % 2 ? 113 : 7], [18 + i * 1.517, i % 2 ? 7 : 113])), "#e5bd5c", .16),
                pips: () => lines([...frameBox(0), ...frameBox(-.9)], "#b67c22", .22) + lines([...rosette(40, 60, 17, 28, .16, 24), ...rosette(40, 60, 17, 28, .16, 24, Math.PI)], "#c98f33", .16),
                frame: s => lines(frameBox(), s.frame, .7) + lines(frameBox(.95), s.frame, .22)
            },
            "solar-eclipse": {
                // The corona runs from the middle out under the frame to the edge of the card
                ground: () => lines(within(rays(40, 60, 27, i => i % 2 ? 34 : 43, 22, .5), 13), "#6e3a26", .3) +
                    margin(area(merge(5, i => moon(9.4, 47 + i * 13, 3.3, [1, .6, .18, .6, 1][i], i < 3 ? 1 : -1)), "#d0713a") + repeat("a", lines(oval(9.4, 47, 3.3), "#8a4a2e", .22), down(4, 13))),
                pips: () => area(flames(40, 60, 17, 29, 40, .42), "#3a1f17") + edged(oval(40, 60, 17.2), "#0c0a0c", "#7a4027", .5),
                court: () => `<g clip-path="url(#k)">${both("d", area(flames(40, 25, 14, 25, 16, .42), "#4b261a") + edged(oval(40, 25, 14.6), "#0c0a0c", "#c4683a", .5))}</g>`,
                frame: s => lines(frameBox(), s.frame, .6) + lines(frameBox(1), "#7a4430", .25)
            },
            "marble-noir": (() => {
                const vein = (points, w) => ribbon(points, [w * .3, w, w * .5, w * .2]).outline;
                return {
                    ground: () => margin(area([...vein("2.4,50 12,68 20,92 24,117", .6), ...vein("12,68 6,86 3,98", .32)], "#565c68") + area(vein("2.4,78 10,88 15,116", .24), "#7d8491")),
                    pips: () => area([...vein("16,24 30,40 36,64 54,78 64,104", .42), ...vein("36,64 28,84 34,98 26,113", .3), ...vein("30,40 44,34 50,20 62,12", .3)], "#363a43") + lines(frameBox(), "#4b505b", .3),
                    court: () => both("d", area([...vein("16.6,32 30,20 63.4,8", .5), ...vein("30,20 26,38 17,54", .32)], "#4a4f5a")),
                    // Two mouldings, lit from above
                    frame: s => lines(frameBox(.2), "#0d0f13", 1.2) + lines(frameBox(), s.frame, .45) + lines(frameBox(1.2), "#656c78", .3)
                };
            })(),
            "stained-glass": {
                // A dark wall with two lancets of jewel glass, and the index on tablets of clear glass
                tablet: "#eef0de",
                ground: () => margin(edged("M6.9,3.9H15.2V36H3.7V7.1C3.7,5.3 5.1,3.9 6.9,3.9Z", "#eef0de", "#0e0c10", .8) +
                    edged("M4.2,46C4.2,42 7,39.6 9.4,38C11.8,39.6 14.6,42 14.6,46V112.6H9.6C6.6,112.6 4.2,110.4 4.2,107.4Z", "#12315c", "#0e0c10", .65) +
                    ["#8d1530", "#a8791c", "#145c46"].map((glass, i) => edged([0, 3].flatMap(j => lozenge(9.4, 49 + (i + j) * 11, 3.6, 4.6)), glass, "#0e0c10", .45)).join("") + specks([0, 1, 2, 3, 4].map(i => [9.4, 54.5 + i * 11]), "#a8791c", 1.1)),
                court: () => lines(PATTERN.lattice(region(frameBox()), 7.4, 52.6)[0], "#8fa39c", .3),
                pips: s => area(frameBox(), s.panel) + lines(PATTERN.lattice(region(frameBox()), 7.4, 52.6)[0], "#a9b8a4", .32) + lines(frameBox(), s.frame, 1.3) + lines(frameBox(-1.3), "#c08a2a", .4),
                frame: s => lines(frameBox(), s.frame, 1.3)
            },
            crystal: {
                // The crown of a brilliant: table, stars and kites across the whole card
                ground: () => margin(area("M2.3,38L16.5,46L16.5,30ZM2.3,70L16.5,78V62ZM2.3,102L16.5,110V94Z", "#ffffff", ` opacity=".5"`) + area("M2.3,38L16.5,46V62L2.3,70ZM2.3,70L16.5,78V94L2.3,102Z", "#aac4ee", ` opacity=".38"`) + lines("M16.5,30L2.3,38L16.5,46M16.5,62L2.3,70L16.5,78M16.5,94L2.3,102L16.5,110M2.3,38V102", "#8eaad6", .24)),
                pips: () => area("M40,20L60,41L54,82L40,100L26,82L20,41Z", "#ffffff", ` opacity=".5"`) + area("M20,41L30,43L40,83L26,82ZM60,41L50,43L40,83L54,82Z", "#b4c9f2", ` opacity=".34"`) + lines("M40,20L60,41L54,82L40,100L26,82L20,41ZM40,20L30,43L40,83L50,43ZM20,41L30,43H50L60,41M26,82L40,83L54,82M40,83V100", "#a4bce4", .24),
                court: () => both("d", area("M16.5,6.5H40L28,22ZM63.5,40L52,22L63.5,6.5ZM16.5,40L28,22L30,50Z", "#d9ecfb") + lines("M16.5,6.5L28,22L40,6.5L52,22L63.5,6.5M28,22H52M16.5,40L28,22L40,50L52,22L63.5,40", "#a9c6ea", .24)),
                frame: s => lines("M20.5,6.5H59.5L63.5,10.5V109.5L59.5,113.5H20.5L16.5,109.5V10.5Z", s.frame, .55) + area(corners("M16.2,6.2H20.5L16.2,10.5Z"), "#ffffff") + lines([...corners("M16.5,10.5V6.5H20.5"), ...frameBox(.9)], "#8eaad6", .22)
            },
            silver: {
                ground: () => lines(roundBox(3, 3, 74, 114, 6.6), "#ffffff", .5) + lines(roundBox(3.5, 3.5, 73, 113, 6.2), "#8496aa", .2) +
                    margin(repeat("a", lines([...oval(9.4, 44.4, 3.5), ...oval(9.4, 44.4, 1.9)], "#8d9db0", .24), down(7, 9.4))),
                // Barleycorn: one wavy oval laid down again half a step further
                pips: () => lines([0, 1].flatMap(i => [...rosette(40, 60, 19, 34, .07, 28, i * Math.PI, 2), ...rosette(40, 60, 14, 26, .1, 22, i * Math.PI, 2)]), "#a9b6c5", .18) + lines(frameBox(), "#a9b6c5", .3),
                court: () => lines(merge(14, i => line(i % 2 ? [17, 9 + i * 7.85] : [63, 9 + i * 7.85], i % 2 ? [63, 9 + i * 7.85] : [17, 9 + i * 7.85])), "#c9d3de", .5),
                frame: s => lines(frameBox(.6), "#ffffff", 1.7) + lines([...frameBox(-.1), ...frameBox(1.4)], s.frame, .28) + both("d", specks([...make(12, i => [18.2 + i * 3.964, 5.9]), ...make(27, i => [15.9, 8 + i * 4])], s.frame, .8))
            },
            holo: (() => {
                const tint = ["#f3a9cf", "#a9bdf6", "#9fdccd"], wave = phase => smooth(make(4, i => [16.5 + i * 15.667, 8 + 1.9 * Math.sin(i * 2.4 + phase)]));
                return {
                    ground: () => margin(repeat("a", tint.map((c, i) => lines(rosette(9.4, 46, 4.6 - i * 1.3, 4.6 - i * 1.3, .16, 6, i * 2, 2), c, .34)).join(""), down(5, 12))),
                    pips: () => tint.map((c, i) => lines([0, 1].flatMap(j => rosette(40, 60, 19 - i * 3.4, 38 - i * 7, .13, 16, i * 2.1 + j * Math.PI, 2)), c, .24)).join("") + lines(frameBox(), "#c9c4f2", .3),
                    court: () => repeat("l", tint.map((c, i) => lines(wave(i * 2), c, .26)).join(""), down(14, 7.3)),
                    frame: s => lines(frameBox(-.1), s.frame, .4) + lines(frameBox(.8), "#e58bbd", .35)
                };
            })(),
            spellbook: (() => {
                const circle = (x, y, r, colour, w) => { const star = make(7, i => around(x, y, r * .8, i * 3 / 7 - .25)); return lines([...oval(x, y, r), ...oval(x, y, r * .8), ...poly(star), ...oval(x, y, r * .34), ...rays(x, y, r * .86, r * .94, 10)], colour, w); };
                // Signs in the manner of an alchemist's alphabet
                const letters = ["M0,-3V3M-2,-1H2M-2,1.4L0,3L2,1.4", "M-2,-2.6H2L-2,2.6H2M0,-1V1", "M0,3V0M0,0L-2.2,-2.8M0,0L2.2,-2.8M-1.4,1.6H1.4", "M-2,2.8L0,-2.8L2,2.8ZM-1.2,.8H1.2", "M-1.8,-2.8V2.8M-1.8,-2.8L1.8,0L-1.8,1.4", "M0,-2.8L2,0L0,2.8L-2,0ZM0,-2.8V2.8"];
                return {
                    ground: s => margin(lines(merge(6, i => place(letters[i], { x: 9.4, y: 52 + i * 9.6 })), "#8a72b4", .4, ` stroke-linecap="round"`) + lines([...line([9.4, 40.6], [9.4, 46]), ...oval(9.4, 43.3, 1.3)], "#8a72b4", .3) +
                        // The riveted corner of the binding, on the corners that carry no index
                        edged("M58,2.3C60,8 66,8.4 67,13C71.6,14 72,20 77.7,22V9.5C77.7,5.4 74.6,2.3 70.5,2.3Z", "#6d5a94", "#a78bcc", .3) + specks([[70.6, 9.4], [64.4, 5], [75, 15.6]], "#d9c8f2", 1.2)),
                    pips: () => circle(40, 60, 24, "#4c3d6e", .32), court: () => both("d", circle(40, 26, 18.4, "#57467f", .34)),
                    frame: s => lines(frameBox(), s.frame, .55) + lines(frameBox(1), "#6d5a94", .24) + edged(corners([...lozenge(16.5, 6.5, 1.6)]), "#c8a462", "#120d20", .24)
                };
            })(),
            cosmic: {
                ground: () => starry([[75, 47, .9], [70.6, 14, 1], [5, 73, .9], [9.4, 106, 1]], "#a98a4a") + specks([[21, 4], [59, 116], [58, 4], [73, 28], [68, 57], [22, 116], [7, 92], [12, 63]], "#a98a4a", .5),
                court: () => lines([17, 28].flatMap(r => oval(40, 60, r, r * 1.6)).concat(line([16.5, 6.5], [63.5, 113.5]), line([63.5, 6.5], [16.5, 113.5])), "#3a4a80", .2) + specks([[61, 40], [19, 80], [33, 9], [47, 111], [30, 20], [50, 100]], "#efe3bd", .5),
                pips: () => lines([12, 21, 30].flatMap(r => oval(40, 60, r, r * 1.62)).concat(line([40, 8], [40, 112]), line([14, 60], [66, 60]), oval(40, 60, 30, 17)), "#33437a", .24),
                // The graduated edge of an old star chart
                frame: s => {
                    const { x0, x1, y0 } = FRAME, mark = i => i % 4 ? .8 : 1.5;
                    return both("d", lines([...merge(21, i => line([x0 + i * 47 / 20, y0 - mark(i)], [x0 + i * 47 / 20, y0])), ...merge(49, i => line([x1 + mark(i), y0 + i * 107 / 48], [x1, y0 + i * 107 / 48]))], "#a98a4a", .18)) + lines(frameBox(), s.frame, .5);
                }
            },
            "space-explorer": (() => {
                const grid = colour => lines([...merge(5, i => line([16.5 + (i + .5) * 9.4, i % 2 ? 6.5 : 113.5], [16.5 + (i + .5) * 9.4, i % 2 ? 113.5 : 6.5])), ...merge(11, i => line([i % 2 ? 16.5 : 63.5, 13 + i * 9.4], [i % 2 ? 63.5 : 16.5, 13 + i * 9.4]))], colour, .18);
                return {
                    ground: () => margin(lines([...line([13.6, 41], [13.6, 112]), ...merge(10, i => line([13.6, 41 + i * 7.89], [i % 3 ? 12.4 : 11.2, 41 + i * 7.89]))], "#4a6696", .26) +
                        edged("M8,46C10,48.4 10.6,51.6 10.2,56L11.8,59.4H9.2L8,58.4L6.8,59.4H4.2L5.8,56C5.4,51.6 6,48.4 8,46Z", "#c0d2e6", "#0a1226", .3) + area([...oval(8, 52, 1.05), ...poly([[7, 60.4], [9, 60.4], [8, 65]])], "#ff8b85") + lines(line([8, 67], [8, 112]), "#4a6696", .3)),
                    pips: () => grid("#1d3054") + lines([...oval(40, 60, 9), ...place(oval(0, 0, 26, 11), { x: 40, y: 60, r: -34 }), ...smooth([[17, 108], [22, 74], [40, 44], [63, 34]])], "#33507e", .34) + area(oval(61.4, 45.6, 1.7), "#3f6096"),
                    court: (s, side) => { const x = side < 0 ? 56 : 24; return grid("#1c3761") + both("d", area(oval(x, 38, 4.4), "#2c5a92") + lines(place(oval(0, 0, 7.7, 2.2), { x, y: 38, r: -24 }), "#6d9ccc", .5)); },
                    // Registration crosses at the corners of the sheet
                    frame: s => lines([...frameBox(), ...corners("M13.8,6.5H16.5V3.8")], s.frame, .4) + lines(corners(oval(16.5, 6.5, 1.4)), s.frame, .24)
                };
            })(),
            "tarot-moon": {
                ground: () => margin(area(merge(5, i => moon(9.4, 46 + i * 14, 3.4, [.16, .5, 1, .5, .16][i], i < 3 ? 1 : -1)), "#a8905f") + repeat("a", lines(oval(9.4, 46, 3.4), "#6f6250", .22) + specks([[9.4, 53]], "#a8905f", .7), down(4, 14))),
                pips: () => area(moon(43, 60, 25, .22, -1), "#3f3856") + lines([...oval(40, 60, 28), ...within(rays(40, 60, 28.6, i => i % 2 ? 31 : 33.4, 32), 0)], "#473f60", .3) + starry([[50, 50, 2], [47, 72, 1.4], [54, 63, 1.1]], "#4c4467"),
                court: (s, side) => both("d", area(moon(40 + side * 3, 25, 16.4, .2, -side), "#8d7b58") + lines(within(rays(40, 25, 18, i => i % 2 ? 20.4 : 23.4, 24)), "#6f6358", .3)),
                // Double rules with a star point in every corner
                frame: s => lines(frameBox(), s.frame, .6) + lines(frameBox(1.1), s.frame, .26) + specks([[18.8, 8.8], [61.2, 8.8], [18.8, 111.2], [61.2, 111.2]], s.frame, 1.3)
            },
            gothic: {
                ground: () => margin(edged([...pointed(4.4, 14.4, 112, 47, 38.6), ["Z"]], "#1b131d", "#7d6a55", .4) + lines([...pointed(5.4, 9.4, 111, 58, 53), ...pointed(9.4, 13.4, 111, 58, 53), ...oval(9.4, 48, 2.6), ...oval(9.4, 48, 1.1)], "#7d6a55", .34) +
                    specks(merge(5, i => [[7.4, 66 + i * 9.4], [11.4, 66 + i * 9.4]]), "#8c2236", 1.2)),
                pips: () => lines([...pointed(16.5, 63.5, 113.5, 34, 6.5), ["Z"], ...pointed(16.5, 40, 113.5, 62, 44), ...pointed(40, 63.5, 113.5, 62, 44)], "#4c3a46", .6) + lines([...merge(6, i => oval(...around(40, 32, 6.2, i / 6), 4.6)), ...oval(40, 32, 12.4), ...oval(40, 32, 2.6)], "#4c3a46", .4),
                court: () => both("d", area("M16.5,6.5H40C28,9 17.5,19 16.5,38ZM63.5,6.5H40C52,9 62.5,19 63.5,38Z", "#2a1f2b") + lines([...pointed(16.5, 63.5, 40, 38, 6.5), ...pointed(18.5, 61.5, 40, 39, 9.6)], "#8a7660", .34)),
                // A quatrefoil on every corner
                frame: s => lines(frameBox(), s.frame, .7) + lines(frameBox(1.2), s.frame, .24) + specks(corners(make(4, i => ["M", ...around(16.5, 6.5, 1.1, i / 4 + .125)])).map(([, x, y]) => [x, y]), s.frame, 1.9)
            },
            parallax: (() => {
                // Openings that shrink and rise towards the back of the stage
                const layer = (i, foot) => { const x0 = 16.5 + i * 2.6, top = 6.5 + i * 2.4; return [...box(16.5, 6.5, 63.5, foot), ["M", x0, foot], ["L", x0, top + 12], ["C", x0, top + 4, x0 + 5, top, 40, top], ["C", 75 - i * 2.6, top, 80 - x0, top + 4, 80 - x0, top + 12], ["L", 80 - x0, foot], ["Z"]]; };
                const plane = (y, s) => poly([[9.4 - s, y], [9.4, y - s * .62], [9.4 + s, y], [9.4, y + s * .62]]);
                return {
                    ground: () => margin(make(6, i => edged(plane(106 - i * 11.4, 5 - i * .34), ["#8fa3e2", "#a2b3e9", "#b3c2ef", "#c3d0f4", "#d2dcf8", "#e2e9fb"][i], "#6f80c4", .26)).join("") + lines([4.6, 14.2].flatMap(x => line([x + (x < 9 ? .1 : -.1), 105], [x + (x < 9 ? 1.6 : -1.6), 50])), "#8fa0da", .18)),
                    pips: () => ["#d9e2fa", "#e4ebfd", "#eef3ff", "#f7faff"].map((c, i) => edged(box(16.5 + i * 3, 6.5 + i * 6.8, 63.5 - i * 3, 113.5 - i * 6.8), c, "#b4c2ec", .24)).join("") + lines(corners(line([16.5, 6.5], [25.5, 26.9])), "#b4c2ec", .24),
                    court: () => both("d", ["#e3eafc", "#d3ddf8", "#c1cef3"].map((c, i) => area(layer(3 - i, 60), c, ` fill-rule="evenodd"`)).join("")),
                    frame: s => lines(frameBox(), s.frame, .55) + lines("M65.1,8.1V115.1H18.1", "#a9b6e6", .9)
                };
            })(),
            "desert-caravan": (() => {
                const camel = (x, y, s, flip) => place("M-6,0L-5.7,-3.6C-6.2,-4.4 -6,-5.6 -5,-5.8C-4,-7.6 -2.8,-7.6 -2,-6C-1.2,-7.6 .2,-7.6 1,-5.6C2,-5.4 2.6,-6 3,-7.4L3.6,-9.4L5.8,-9L5.8,-8.2L4.6,-7.9C4.6,-6 3.8,-4.4 2.4,-3.8L2.4,0H1.7L1.4,-3.4H-3.8L-4.6,-2.6L-4.8,0H-5.4L-5.2,-2.4L-5.4,0Z", { x, y, s, flip });
                const dunes = (y, depth) => [["M", 16.5, y], ["C", 26, y - depth, 32, y - depth * .4, 40, y + 1], ["C", 48, y + 2.4, 54, y - depth * .9, 63.5, y - depth * .5], ["L", 63.5, 60], ["L", 16.5, 60], ["Z"]];
                return {
                    ground: () => margin(area(oval(9.4, 48, 4), "#de9f3c") + lines(rays(9.4, 48, 4.8, 6, 12), "#c98a35", .3) + repeat("a", area(camel(9.2, 72, .82), "#8a5630") + lines(smooth([[4.4, 72.6], [8, 71.8], [11, 72.8], [14.6, 72]]), "#b98650", .4), down(2, 16))),
                    pips: () => both("d", area(dunes(48, 5), "#f0d9ae") + area(dunes(55, 4), "#ecd2a3")) + lines(frameBox(), "#d3ab74", .4),
                    court: (s, side) => both("d", area(oval(side < 0 ? 51 : 29, 21, 9), "#f6d592") + area(dunes(42, 6), "#f2d9a9") + area(dunes(50, 5), "#e9c78d")),
                    // A scalloped horseshoe arch closes the top of the frame
                    frame: s => lines(frameBox(), s.frame, .6) + lines(frameBox(1.1), s.frame, .24) + area(corners(merge(3, i => [["M", 17 + i * 2.2, 6.5], ["C", 17 + i * 2.2, 8.4 - i * .12, 19.2 + i * 2.2, 8.4 - i * .12, 19.2 + i * 2.2, 6.5], ["Z"]])), s.frame)
                };
            })(),
            "butterfly-garden": (() => {
                const wide = ["#e6dcef", "#d8cde6", "#c4b5d6"], tendril = smooth([[9.4, 112.6], [6.6, 102], [11.6, 90], [7, 77], [11.4, 63], [8, 50], [10.4, 42]]);
                // A small butterfly in two colours, without the veins
                const small = (x, y, s, r, fore, hind) => { const pair = d => [...place(d, { x, y, s, r }), ...place(d, { x, y, s, r, flip: true })]; return edged(pair("M.6,.2C5,.4 9.4,2 8,6C6,8.6 2,5.6 .6,2Z"), hind, "#5a4a72", .1) + edged(pair("M.6,-1C2,-6.4 7,-9.6 10.4,-8.4C12,-6.4 9.6,-1 5.2,.2Z"), fore, "#5a4a72", .1) + lines(place("M0,-4V5M0,-3L-2.4,-7.4M0,-3L2.4,-7.4", { x, y, s, r }), "#5a4a72", .24); };
                return {
                    ground: () => margin(lines(tendril, "#9ab59f", .36) + area([[6.9, 101, 1]].flatMap(([x, y, f]) => leafOn(x, y, .8, 0, f > 0)), "#b3ccb2") + small(9.8, 95, .42, 18, "#d9a5c2", "#ecc8da") + small(8.8, 68, .46, -14, "#a9bbe2", "#cbd6ef")),
                    pips: () => butterfly(40, 60, 2.25, 0, wide) + lines(frameBox(), "#d3c6e0", .3),
                    court: (s, side) => both("d", side < 0 ? small(57.4, 38, .52, 14, "#d9a5c2", "#ecc8da") : small(22.6, 38, .52, -14, "#a9bbe2", "#cbd6ef")),
                    frame: s => lines(frameBox(), s.frame, .45) + lines(frameBox(.9), s.frame, .22)
                };
            })(),
            pixel: {
                ground: () => lines(box(4, 4, 76, 116), "#435c80", .8) + margin(area(merge(8, i => merge(3, j => box(5.6 + j * 2.4, 41 + i * 9 + (j === 1 ? 0 : 2.4), 8 + j * 2.4, 43.4 + i * 9 + (j === 1 ? 7.2 : 2.4)))), "#34496b")),
                pips: () => lines("M20.1,6.5H59.9V8.9H62.3V111.1H59.9V113.5H20.1V111.1H17.7V8.9H20.1Z", "#435c80", 1.2), court: () => area(merge(9, i => merge(5, j => box(18.2 + j * 9.4 + (i % 2) * 4.7, 9 + i * 11.6, 19.4 + j * 9.4 + (i % 2) * 4.7, 10.2 + i * 11.6))).filter((c, i, all) => all[i - i % 5][1] < 62), "#4a628c"),
                frame: s => lines(frameBox(.1), s.frame, 1.2) + area(corners(box(15.3, 5.3, 17.7, 7.7)), s.paper[1])
            },
            neon: {
                pips: s => lines(frameBox(), s.frame, .3, ` opacity=".6"`) + lines(frameBox(.9), s.frame, 1.2, ` opacity=".12"`),
                frame: s => lines(frameBox(), s.frame, 1.3, ` opacity=".25"`) + lines(frameBox(), s.frame, .4)
            },
            cyberpunk: (() => {
                const cut = g => poly([[21.5 - g, 6.5 - g], [63.5 + g, 6.5 - g], [63.5 + g, 108.5 + g], [58.5 + g, 113.5 + g], [16.5 - g, 113.5 + g], [16.5 - g, 11.5 - g]]);
                return {
                    ground: () => margin(lines([...line([5.4, 112], [5.4, 84], [9.4, 80], [9.4, 66]), ...line([8, 112], [8, 96], [13.4, 90.6], [13.4, 74]), ...line([5.4, 78], [5.4, 58], [9.4, 54], [9.4, 47]), ...line([13.4, 70], [13.4, 41])], "#a3ff45", .36, ` opacity=".6"`) + lines([...oval(9.4, 64.6, 1.3), ...oval(5.4, 79.4, 1.3), ...oval(9.4, 45.6, 1.3), ...oval(13.4, 72, 1.3)], "#a3ff45", .36, ` opacity=".6"`) +
                        area(merge(9, i => box(10.6 + [0, .9, 1.4, 2.6, 3.1, 0, 0, 0, 0][i], 100, 11 + [0, .9, 1.7, 2.6, 3.5, 0, 0, 0, 0][i], 112)).slice(0, 25), "#fff34d")),
                    pips: () => lines(cut(0), "#2c4a24", .4) + lines([...corners(line([25, 20], [25, 14], [31, 14])), ...line([40, 57], [40, 63]), ...line([37, 60], [43, 60]), ...merge(13, i => line([18, 30 + i * 5], [i % 3 ? 19 : 20.4, 30 + i * 5]))], "#33552a", .4),
                    court: () => lines(merge(26, i => line([16.5, 8.6 + i * 4.12], [63.5, 8.6 + i * 4.12])), "#17301f", .7),
                    frame: s => lines(cut(0), s.frame, .6) + lines([...line([15, 24], [15, 10.6], [20.6, 5], [34, 5]), ...line([65, 96], [65, 109.4], [59.4, 115], [46, 115])], "#fff34d", .7)
                };
            })(),
            glitched: {
                ground: () => margin(area(merge(6, i => box(4.4 + (i * 5 % 4), 42 + i * 11.6, 14.4 - (i * 7 % 5), 42.8 + i * 11.6 + (i % 3) * .5)), "#7cf4ed", ` opacity=".34"`) + area(merge(4, i => box(5 + (i * 3 % 6), 46 + i * 20, 9 + (i * 5 % 6), 47 + i * 20)), "#ff85ce", ` opacity=".4"`)),
                pips: () => lines([...line([16.5, 40], [16.5, 6.5], [63.5, 6.5], [63.5, 30]), ...line([63.5, 80], [63.5, 113.5], [16.5, 113.5], [16.5, 90]), ...line([18.4, 42], [18.4, 88]), ...line([61.6, 32], [61.6, 78])], "#4d4867", .4),
                court: () => lines(merge(6, i => line([i % 2 ? 16.5 : 63.5, 15 + i * 18], [i % 2 ? 63.5 : 16.5, 15 + i * 18])), "#28244a", 3),
                frame: s => lines(frameBox(), s.frame, .5)
            },
            "astronomy-atlas": (() => {
                const brass = "#d3ad5a", ink = "#14202c", ring = (x, y, rx, ry, r) => place(oval(0, 0, rx, ry), { x, y, r });
                return {
                    // The planets by distance, on a brass rule
                    ground: () => margin(lines(line([9.4, 40], [9.4, 112]), brass, .3) + specks([[9.4, 44], [9.4, 50], [9.4, 56.6], [9.4, 63]], "#7d6839", 2.6) + specks([[9.4, 97], [9.4, 106]], "#7d6839", 4.4) + edged([...oval(9.4, 73, 3.7), ...oval(9.4, 86, 3)], "#7d6839", ink, .4) + lines(ring(9.4, 86, 5.2, 1.4, -18), brass, .36)),
                    // An armillary sphere
                    pips: () => lines([...oval(40, 60, 21), ...ring(40, 60, 21, 7.2, -24), ...ring(40, 60, 21, 7.2, 24), ...ring(40, 60, 6.3, 21, 12)], "#33506a", .55) + area(oval(40, 60, 3.4), "#33506a") + lines([...oval(40, 60, 23), ...line([29.5, 36.5], [50.5, 83.5]), ...rays(40, 60, 23, i => i % 3 ? 24 : 25.2, 36)], "#2c465d", .28),
                    court: () => both("d", lines([...oval(40, 26, 17), ...oval(40, 26, 18.4), ...ring(40, 26, 17, 6, -28), ...ring(40, 26, 17, 6, 28)], "#5f6f64", .3)),
                    // A solid brass ruler around the picture, divided in degrees
                    frame: () => lines(frameBox(.8), ink, 2.2) + lines(frameBox(.8), brass, 1.6) + both("g", lines([...merge(4, i => line([25 + i * 10, 4.9], [25 + i * 10, 6])), ...merge(5, i => line([65.1, 20 + i * 20], [64, 20 + i * 20]))], ink, .28)) + specks([[15.7, 5.7], [64.3, 5.7], [15.7, 114.3], [64.3, 114.3]], brass, 2.8)
                };
            })()
        };
        // Ornaments repeat on every card of a style; the last few dozen are kept
        const adorned = new Map();
        const adorn = (style, part, side = 0) => {
            const draw = ORNAMENT[style.id][part], key = `${style.id} ${part} ${draw && draw.length > 1 ? side : 0}`;
            if (!draw) { return ""; }
            if (!adorned.has(key)) {
                if (adorned.size >= 48) { adorned.delete(adorned.keys().next().value); }
                adorned.set(key, draw(style, side));
            }
            return adorned.get(key);
        };

        // ---------------------------------------------------------------- figures: engraved once, coloured per style
        // Drawings that are the same in every style. The keys are a fixed set, so this cannot grow without end.
        const engraved = new Map();
        const once = (key, draw) => { if (!engraved.has(key)) { engraved.set(key, draw()); } return engraved.get(key); };

        const engraveCourt = (suit, rank) => once(`court ${suit}-${rank}`, () => {
            const c = COURTS[`${suit}-${rank}`], { x0, x1, y0 } = FRAME, edge = x => 60 + c.slope * (40 - x), half = 2;
            const window = [[x0, y0], [x1, y0], [x1, edge(x1)], [x0, edge(x0)]], figure = new Plate(window), band = new Plate();
            c.draw(figure);
            band.trim([[x0, edge(x0)], [28, edge(28)], [40, 60], [52, edge(52)], [x1, edge(x1)]], half, c.band[0], c.band[1], 3.1, poly([[x0, edge(x0) - half], [x1, edge(x1) - half], [x1, edge(x1) + half], [x0, edge(x0) + half]]));
            return { side: c.pip, clip: pack(poly(window)), figure: figure.marks, band: band.marks, motifs: [...figure.motifs].map(id => `<path id="${id}" d="${pack(MOTIF[id])}"/>`).join("") };
        });
        // Marks in the colours of a style; neighbours that come out alike share an element
        const colourIn = (marks, style, paints) => {
            const paint = name => paints[name] ||= paintOf(style, name).map(c => c === "$" ? paints.suit : c), out = []; let open = "", d = "";
            // The colour by which a paint is recognised: its fill, or its contour where a style draws with light
            const tone = name => { const p = paint(name); return style.lit ? p[2] || style.line : p[0]; };
            const width = (w, usual) => w === usual ? "" : ` stroke-width="${round(w * FINE, 1)}"`;
            const flush = () => { if (d) { out.push(`<path${open} d="${d}"/>`); } d = ""; };
            for (const m of marks) {
                if ((m.cloth && (style.bare || style.crease)) || (m.kind === "crease" && !style.crease) || (m.strand && style.lit)) { continue; }
                if (m.kind === "crease" && m.d === undefined) { m.d = pack(PATTERN.stripe(region(m.outline, m.window), 4.3, 63)[0]); }
                if (m.kind === "twin") { flush(); out.push(`<g id="${m.id}">${colourIn(m.marks, style, paints)}</g><use href="#${m.id}" transform="matrix(-1 0 0 1 ${80 * FINE} 0)"/>`); continue; }
                const p = paint(m.paint), ink = m.ink ? tone(m.ink) : p[1]; let attrs;
                if (m.kind === "strew") { flush(); out.push(`<g fill="${ink}" stroke="none">${m.d}</g>`); continue; }
                if (m.kind === "shape") { const edge = p[2] || style.line; attrs = ` fill="${p[0]}"${edge === style.line ? "" : ` stroke="${edge}"`}${width(m.width || style.weight, style.weight)}`; }
                else if (m.kind === "solid") { attrs = ` fill="${ink}" stroke="none"`; }
                else { attrs = `${ink === style.line ? "" : ` stroke="${ink}"`}${width(m.width || style.fine * (m.heavy || 1), style.weight)}`; }
                if (m.kind === "shape" || attrs !== open) { flush(); }
                open = attrs; d += m.d;
            }
            flush();
            return out.join("");
        };

        // ---------------------------------------------------------------- squares: figures and signs for the pixel style
        const CELL = .94, COLUMNS = 50, ROWS = 57;
        // Fills a grid of cells from the marks, top half of the card only; every cell holds "paint" or "paint ink"
        const rasterize = layers => {
            const grid = new Array(COLUMNS * ROWS).fill(""), { x0, y0 } = FRAME;
            const inside = new Uint16Array((COLUMNS + 1) * (ROWS + 1)); let stamp = 0;
            const fill = (loops, value, rim) => {
                const rows = []; let n = 0; stamp++;
                for (const l of loops) { for (let i = 0; i < l.length; i++) {
                    // Where each edge crosses the middle of a row, and in which direction
                    const [ax, ay] = l[i], [bx, by] = l[(i + 1) % l.length], down = ay < by, slope = (bx - ax) / (by - ay);
                    const last = Math.min(ROWS, Math.ceil(((down ? by : ay) - y0) / CELL - .5));
                    for (let row = Math.max(0, Math.ceil(((down ? ay : by) - y0) / CELL - .5)); row < last; row++) { (rows[row] ||= []).push([(ax + (y0 + (row + .5) * CELL - ay) * slope - x0) / CELL, down ? 1 : -1]); }
                } }
                rows.forEach((hits, row) => {
                    hits.sort((a, b) => a[0] - b[0]);
                    for (let i = 0, wind = 0; i < hits.length - 1; i++) {
                        wind += hits[i][1];
                        if (!wind) { continue; }
                        for (let col = Math.max(0, Math.ceil(hits[i][0] - .5)); col < COLUMNS && col + .5 < hits[i + 1][0]; col++) { inside[row * (COLUMNS + 1) + col] = stamp; n++; }
                    }
                });
                // The lower right rim of anything large is shaded, as in the old games
                rows.forEach((hits, row) => { for (let col = 0; col < COLUMNS; col++) {
                    const i = row * (COLUMNS + 1) + col;
                    if (inside[i] === stamp) { grid[row * COLUMNS + col] = rim && n > 14 && (inside[i + 1] !== stamp || (row < ROWS - 2 && inside[i + COLUMNS + 1] !== stamp)) ? "line" : value; }
                } });
            };
            const stroke = (loops, value) => { for (const l of loops) { for (let i = 1; i < l.length; i++) {
                const [ax, ay] = l[i - 1], [bx, by] = l[i], n = Math.ceil(Math.hypot(bx - ax, by - ay) / .4);
                for (let j = 0; j <= n; j++) { const col = Math.floor((lerp(ax, bx, j / n) - x0) / CELL), row = Math.floor((lerp(ay, by, j / n) - y0) / CELL); if (col >= 0 && col < COLUMNS && row >= 0 && row < ROWS) { grid[row * COLUMNS + col] = value; } }
            } } };
            let eyes = [];
            const draw = (marks, flip) => { for (const m of marks) {
                if (m.kind === "twin") { draw(m.marks, false); draw(m.marks, true); continue; }
                if (m.cloth || m.kind === "crease" || (m.kind === "line" && !(m.heavy || m.width >= .6))) { continue; }
                const loops = flatten(flip ? each(unpack(m.d), (x, y) => [80 - x, y]) : unpack(m.d), 4), value = m.ink || `${m.paint} ink`;
                if (m.kind === "shape") { fill(loops, m.paint, true); } else if (m.kind === "solid") { fill(loops, value); } else { stroke(loops, value); }
                // Eyes are too small for this grid: one dark square and a white one beside it, set over the brows
                if (m.ink === "hairline") { eyes = loops; }
                if (m.heavy) { for (const l of eyes) { const x = l.reduce((sum, p) => sum + p[0], 0) / l.length, y = l.reduce((sum, p) => sum + p[1], 0) / l.length; stroke([[[x + CELL, y], [x + CELL + .01, y]]], "eye"); stroke([[[x, y], [x + .01, y]]], value.replace("skin", "eye")); } }
            } };
            layers.forEach(marks => draw(marks, false));
            // Rows of equal cells become bars, one path per colour
            const bars = {};
            for (let row = 0; row < ROWS; row++) {
                for (let col = 0, end; col < COLUMNS; col = end) {
                    const value = grid[row * COLUMNS + col]; end = col + 1;
                    while (end < COLUMNS && grid[row * COLUMNS + end] === value) { end++; }
                    if (value) { (bars[value] ||= []).push(["M", col, row + .5], ["L", end, row + .5]); }
                }
            }
            return Object.entries(bars).map(([value, d]) => [value, d.map(([c, x, y]) => c === "M" ? `M${x} ${y}` : `H${x}`).join("")]);
        };
        const squareCourt = (suit, rank) => once(`court ${suit}-${rank} squares`, () => { const c = engraveCourt(suit, rank); return rasterize([c.figure, c.band]); });
        // Letters and signs as rows of squares, "#" is a square
        const SQUARES = {
            1: "..##...|..##...|.####..|.#.##..|.#.##..|#..###.|######.|#...##.|#...##.|##.####", 2: ".#####.|##...##|##...##|.....##|....##.|...##..|..##...|.##...#|#######|#######", 3: ".#####.|##...##|.....##|.....##|..####.|.....##|.....##|##...##|##...##|.#####.",
            4: "....##.|...###.|..####.|.##.##.|##..##.|##..##.|#######|....##.|....##.|...####", 5: "#######|##.....|##.....|######.|##...##|.....##|.....##|##...##|##...##|.#####.", 6: "..####.|.##..##|##.....|##.....|######.|##...##|##...##|##...##|##...##|.#####.",
            7: "#######|#######|#....##|....##.|....##.|...##..|...##..|..##...|..##...|..##...", 8: ".#####.|##...##|##...##|##...##|.#####.|##...##|##...##|##...##|##...##|.#####.", 9: ".#####.|##...##|##...##|##...##|##...##|.######|.....##|.....##|##..##.|.####..",
            10: ".#..###.|##.##.##|.#.##.##|.#.##.##|.#.##.##|.#.##.##|.#.##.##|.#.##.##|.#.##.##|###.###.", 11: "..#####|....##.|....##.|....##.|....##.|....##.|##..##.|##..##.|##..##.|.####..", 12: ".#####.|##...##|##...##|##...##|##...##|##...##|##.#.##|##..##.|.######|.....##",
            13: "###.###|##..##.|##.##..|####...|###....|####...|##.##..|##..##.|##..##.|###.###",
            suits: [, "....#....|...###...|..#####..|.#######.|#########|#########|###.#.###|...###...|..#####..", ".###.###.|####.####|#########|#########|#########|.#######.|..#####..|...###...|....#....", "...###...|..#####..|..#####..|.##.#.##.|#########|#########|.##.#.##.|...###...|..#####..", "....#....|...###...|..#####..|.#######.|#########|.#######.|..#####..|...###...|....#...."]
        };
        const squares = (text, x, y, size) => text.split("|").flatMap((row, j) => [...row.matchAll(/#+/g)].flatMap(m => box(x + m.index * size, y + j * size, x + (m.index + m[0].length) * size, y + (j + 1) * size)));

        // ---------------------------------------------------------------- putting cards together
        const sheet = (style, inner, defs = "") => {
            const { paper } = style, stops = Array.isArray(paper) && paper.map((c, i) => `<stop offset="${round(i / (paper.length - 1), 2)}" stop-color="${c}"/>`).join("");
            const all = defs + (stops ? `<linearGradient id="p" x1="0" y1="0" x2="1" y2="1">${stops}</linearGradient>` : "");
            return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 120">${all && `<defs>${all}</defs>`}` +
                `<rect x="1.5" y="1.5" width="77" height="117" rx="${style.pixels ? 0 : 8}" fill="${stops ? "url(#p)" : paper}" stroke="${style.rim}" stroke-width="1.5"/>${inner}</svg>`;
        };
        // Suit signs of one size: [[x, y, upside down]]. solid: filled even where the style draws them as outlines
        const signs = (list, size, style, colour, solid) => {
            const s = size / FINE, { sign, slip } = style, uses = (dx = 0) => list.map(([x, y, down]) => `<use href="#s" transform="translate(${round(x + dx, 2)} ${round(y, 2)})scale(${down ? "-" : ""}${round(s, 4)})"/>`).join("");
            if (slip) { return slip.map((c, i) => `<g fill="${c}" opacity=".55">${uses((i ? 1.3 : -1.3) * size)}</g>`).join("") + `<g fill="${colour}">${uses()}</g>`; }
            if (!sign) { return `<g fill="${colour}">${uses()}</g>`; }
            const g = (width, more) => `<g ${more} stroke="${colour}" stroke-width="${round(width / s, 1)}" stroke-linejoin="round">${uses()}</g>`, w = sign.width * Math.min(1, size);
            return g(w * sign.halo, `fill="none" opacity=".25"`) + g(w, `fill="${solid ? colour : sign.fill}"`);
        };
        const index = (rank, style, colour) => {
            const glyph = once(`index ${rank} ${!!style.pixels}`, () => {
                if (style.pixels) { return pack(squares(SQUARES[rank], rank === 10 ? 4.8 : 5.2, 6.6, rank === 10 ? 1.15 : 1.25)); }
                const [d, width] = GLYPH[rank], sx = Math.min(.1, 10.6 / width);
                return pack(each(d, (x, y) => [9.4 + (x - width / 2) * sx, 6 + y * .1]));
            });
            const letter = (more, dx) => `<path ${dx ? `transform="translate(${dx})scale(${1 / FINE})"` : FINELY}${more} d="${glyph}"/>`;
            const under = style.sign ? letter(` fill="none" stroke="${colour}" stroke-width="${1.6 * FINE}" stroke-linejoin="round" opacity=".18"`) : style.slip ? letter(` fill="${style.slip[0]}" opacity=".55"`, -.7) + letter(` fill="${style.slip[1]}" opacity=".55"`, .7) : "";
            return both("i", `${under}${letter(` fill="${colour}" fill-rule="evenodd"`)}${signs([[9.4, 29.6]], .5, style, colour, true)}`);
        };

        const court = (suit, rank, style, colour) => {
            const c = engraveCourt(suit, rank), { x0, x1, y0 } = FRAME, paints = { suit: colour };
            const panel = area(frameBox(), style.panel) + adorn(style, "court", c.side), sign = signs([[c.side < 0 ? x0 + 6.4 : x1 - 6.4, y0 + 7.2]], .52, style, colour);
            if (style.pixels) {
                const tone = value => { const [name, ink] = value.split(" "); return name === "line" ? style.line : paintOf(style, name)[ink ? 1 : 0]; };
                return [`${panel}<g id="h">${sign}<g transform="translate(${x0} ${y0})scale(${CELL})" stroke-width="1.04">${squareCourt(suit, rank).map(([value, d]) => `<path stroke="${tone(value)}" d="${d}"/>`).join("")}</g></g><use href="#h" ${HALF}/>${adorn(style, "frame")}`, ""];
            }
            const pen = `fill="none" stroke="${style.line}" stroke-width="${round(style.weight * FINE, 1)}" stroke-linejoin="round" stroke-linecap="round"`;
            const figure = `<g id="h" clip-path="url(#c)">${sign}<g ${FINELY} ${pen}>${colourIn(c.figure, style, paints)}</g></g><use href="#h" ${HALF}/><g ${FINELY} ${pen}>${colourIn(c.band, style, paints)}</g>`;
            const defs = `<clipPath id="c"><path ${FINELY} d="${c.clip}"/></clipPath>` + (style.clipped ? `<clipPath id="k"><path ${FINELY} d="${pack(frameBox())}"/></clipPath>` : "") + (style.bare || style.crease ? "" : c.motifs) + (style.slip ? slipWindows() : "");
            return [style.slip ? `<g id="z">${panel}${figure}</g>${slipped(style)}${adorn(style, "frame")}` : panel + figure + adorn(style, "frame"), defs];
        };
        // Bands of the print that have moved sideways, each given as [height of its top, height, distance]
        const SLIPS = [[42, 4.4, 1.7], [73.6, 4.4, -1.7]];
        const slipped = style => SLIPS.map(([, , dx], i) => `<g clip-path="url(#n${i})"><use href="#z" x="${dx}"/></g>`).join("") + style.slip.map((c, i) => area(SLIPS.flatMap(([y, h], j) => j % 2 === i ? box(FRAME.x0, y, FRAME.x1, y + h) : []), c, ` opacity=".16"`)).join("");
        const slipWindows = () => SLIPS.map(([y, h, dx], i) => `<clipPath id="n${i}"><path ${FINELY} d="${pack(box(FRAME.x0 + dx, y, FRAME.x1 + dx, y + h))}"/></clipPath>`).join("");

        // Traditional layouts: columns -1, 0, 1 and the height of each pip above or below the middle
        const PIPS = (() => {
            const L = 13.4, T = 40.6, mid = ys => ys.map(y => [0, y]), side = ys => ys.flatMap(y => [[-L, y], [L, y]]), three = [-T, 0, T], four = [-T, -T / 3, T / 3, T];
            return { 2: mid([-T, T]), 3: mid(three), 4: side([-T, T]), 5: [...side([-T, T]), [0, 0]], 6: side(three), 7: [...side(three), [0, -T / 2]], 8: [...side(three), ...mid([-T / 2, T / 2])], 9: [...side(four), [0, 0]], 10: [...side(four), ...mid([-T * 2 / 3, T * 2 / 3])] };
        })();
        const pips = (rank, style, colour) => adorn(style, "pips") + signs(PIPS[rank].map(([x, y]) => [40 + x, 60 + y, y > 0]), style.pip || .75, style, colour);

        // Aces: [strokes and fills with "light" and "dark" for the two colours], one drawing for all styles
        const engraveAce = suit => once(`ace ${suit}`, () => {
            const spade = suit === 1, big = [, 2.7, 1.95, 1.95, 2.1][suit], y = spade ? 59 : 60, L = "light", D = "dark";
            const form = (s, dy = 0) => place(SUIT[suit], { x: 40, y: y + dy, s: big * s }), contour = (s, w, dy) => lines(form(s, dy), L, w);
            const wheel = (x, y_, r, n, swing = .16) => lines([...rosette(x, y_, r, r, swing, n, 0, 2), ...rosette(x, y_, r, r, swing, n, Math.PI, 2)], L, .22);
            const quiet = contour(.91, .3, 0);
            if (spade) {
                // The maker's showpiece: a hatched border, a medallion and scrollwork cut out of the black
                const rim = [...form(.9, -.3), ...form(.7, -.6)];
                return { big, y, quiet, rich: contour(.945, .4, -.15) + lines(PATTERN.stripe(region(rim), .85, 0)[0], L, .2) + lines(rim, L, .24) +
                    flourishes([{ x: 40, y: 67.6, s: .69 }, { x: 40, y: 48.8, s: .4, up: true }], L) +
                    wheel(40, 59, 5.2, 16) + wheel(40, 59, 3.5, 12) + area([...place(FLEUR, { x: 40, y: 59.9, s: .52 }), ...place(FLEUR, { x: 40, y: 44.4, s: .62 }), ...lozenge(40, 71.4, .8, 1.5)], L) +
                    flourishes([{ x: 40, y: 24, s: 1 }, { x: 40, y: 96, s: 1, up: true }], D) + area([...place(FLEUR, { x: 40, y: 22.4, s: 1.05 }), ...lozenge(40, 27.4, .8, 1.3), ...place(FLEUR, { x: 40, y: 97.6, s: -1.05, sy: -1.05 }), ...lozenge(40, 92.6, .8, 1.3)], D) };
            }
            let rich = contour(.91, .42, suit === 3 ? -.2 : 0);
            if (suit === 3) { rich += `<g id="o">${wheel(40, y - 5.3 * big, 4.9, 16)}${wheel(40, y - 5.3 * big, 2.9, 10)}</g>` + BOTH.map(side => `<use href="#o" transform="translate(${short(side * 4.9 * big)} ${short(7.9 * big)})"/>`).join("") + area(place(TREFOIL, { x: 40, y: y + 1.6, s: .8 }), L); }
            else {
                const field = form(.78), motif = suit === 2 ? FLEUR : LEAF;
                rich += lines(field, L, .22) + lines((suit === 2 ? PATTERN.scale(region(field), 3.4) : PATTERN.lattice(region(field), 2.5, 53))[0], L, .2) +
                    area(oval(40, y, 4), "field", ` stroke="${L}" stroke-width="${.25 * FINE}"`) + area(place(motif, { x: 40, y: y + 1.2, s: .72 }), L);
            }
            rich += both("f", flourishes([{ x: 40, y: 30, s: .82 }], D) + area([...place(FLEUR, { x: 40, y: 28.8, s: .85 }), ...lozenge(40, 32.8, .65, 1.05)], D));
            return { big, y, quiet, rich };
        });
        // An ace set in small squares, with an inlaid border and a small sign in the middle
        const squareAce = suit => once(`ace ${suit} squares`, () => {
            const { big, y } = engraveAce(suit), size = 1.6, layer = (...shapes) => {
                const [out, hole] = shapes.map(s => s && region(place(SUIT[suit], { x: 40, y: y + (s < 1 && suit === 1 ? -.6 : 0), s: big * s }))), cells = [];
                for (let row = -17; row < 17; row++) {
                    const v = 60 + (row + .5) * size, spans = r => r ? r.cut([0, v], [80, v], 0).map(([a, b]) => [Math.ceil((a[0] - 40) / size - .5), Math.ceil((b[0] - 40) / size - .5)]) : [], holes = spans(hole);
                    for (const [from, to] of spans(out)) {
                        let at = from;
                        for (const [a, b] of holes) { if (a >= from && b <= to) { cells.push([at, row, a]); at = b; } }
                        cells.push([at, row, to]);
                    }
                }
                return pack(cells.filter(([col, , end]) => end > col).flatMap(([col, row, end]) => box(40 + col * size, 60 + row * size, 40 + end * size, 60 + (row + 1) * size)));
            };
            return [layer(1), layer(.8, .62), pack(squares(SQUARES.suits[suit], 40 - 4.5 * .9, y - 4.5 * .9, .9))];
        });
        const ace = (suit, style, colour) => {
            if (style.pixels) { return adorn(style, "pips") + squareAce(suit).map((d, i) => `<path ${FINELY} fill="${i ? style.panel : colour}" d="${d}"/>`).join(""); }
            const a = engraveAce(suit), light = style.sign ? colour : style.id === "stained-glass" ? "#f2ac1e" : style.panel;
            const drawing = style.bare && !style.lit ? a.quiet : a.rich;
            return adorn(style, "pips") + signs([[40, a.y]], a.big, style, colour) + drawing.replace(/"(light|dark|field)"/g, (_, name) => `"${name === "light" ? light : name === "field" && style.sign ? style.sign.fill : colour}"`);
        };

        const face = (suit, rank, name) => {
            const style = Object.prototype.hasOwnProperty.call(STYLES, name) ? STYLES[name] : STYLES.normal, colour = style.suits[suit % 2 ? 0 : 1];
            const [inner, defs] = rank > 10 ? court(suit, rank, style, colour) : [rank > 1 ? pips(rank, style, colour) : ace(suit, style, colour), rank > 1 || style.pixels ? "" : once("flourish", flourish)];
            const sign = once(`suit ${suit} ${!!style.pixels}`, () => `<path id="s" d="${pack(style.pixels ? squares(SQUARES.suits[suit], -9.9, -9.9, 2.2) : SUIT[suit])}"/>`);
            return sheet(style, adorn(style, "ground") + inner + index(rank, style, colour), sign + defs);
        };
        for (const id of Object.keys(STYLES)) { STYLES[id].id = id; }

        // ---------------------------------------------------------------- backs
        const BACKS = [{ paper: "#fdf9ec", rim: "#cdbd96", ground: "#8e1622", line: "#fbe9cf" }, { paper: "#fdf9ec", rim: "#cdbd96", ground: "#16305f", line: "#f3e6c4" }];
        const back = variant => {
            const b = BACKS[variant % 2] || BACKS[0], border = (g, r) => roundBox(5 + g, 5 + g, 70 - 2 * g, 110 - 2 * g, r), wave = (fn, from, to, n) => smooth(make(n + 1, i => fn(lerp(from, to, i / n))));
            const many = (id, d, width, places) => `<g fill="none" stroke="${b.line}" stroke-width="${round(width * FINE, 1)}"><path id="${id}" ${FINELY} d="${pack(d)}"/>${places.map(t => `<use href="#${id}" transform="${t}"/>`).join("")}</g>`;
            let out = lines([...border(1, 4.2), ...border(7, 1)], b.line, .45) + lines(border(1.7, 3.7), b.line, .2);
            // Border: three interlaced waves along each side, a small rosette in each corner
            const third = 86 / 27;
            const rope = (id, d, shift) => many(id, d, .26, [1, 2].map(i => `translate(${shift(round(i * third, 2))})`));
            out += both("e", rope("j", wave(x => [x, 9.2 + 1.55 * Math.sin((x - 40) / third / 3 * TAU)], 10, 63.2, 22), v => v) + rope("k", wave(y => [9.2 + 1.55 * Math.sin((y - 60) / third / 3 * TAU), y], 10, 103.2, 39), v => `0 ${v}`));
            out += [[12, 12], [68, 12], [12, 108], [68, 108]].map(([x, y]) => edged(oval(x, y, 5.2), b.ground, b.line, .35)).join("") +
                many("r", [...rosette(12, 12, 3.6, 3.6, .2, 10, 0, 2), ...rosette(12, 12, 3.6, 3.6, .2, 10, Math.PI, 2), ...oval(12, 12, 1.2)], .28, ["translate(56)", "translate(0 96)", "translate(56 96)"]);
            // Medallion of turned rings around (x, y); each ring is one curve laid down several times, a step further round
            let count = 0;
            const medal = (x, y, r, stretch, rings) => edged(oval(x, y, r, r * stretch), b.ground, b.line, .5) + lines(oval(x, y, r - .9, (r - .9) * stretch), b.line, .2) +
                rings.map(([radius, swing, n, turns]) => { const id = `m${++count}`; return `<g transform="translate(${x} ${y})scale(1 ${stretch})" fill="none" stroke="${b.line}" stroke-width="${round(.2 * FINE, 1)}"><path id="${id}" ${FINELY} d="${pack(rosette(0, 0, radius, radius, swing, n, 0, 2))}"/>` +
                    make(turns - 1, i => `<use href="#${id}" transform="rotate(${round((i + 1) * 360 / n / turns, 3)})"/>`).join("") + `</g>`; }).join("");
            // The field is clipped to the panel inside the border and stays under the corner rosettes
            const [field, centre] = (variant % 2 ? tiled : woven)(b, medal);
            return sheet(b, area(border(0, 5), b.ground) + `<g clip-path="url(#c)">${field}</g>` + out + centre, `<clipPath id="c"><path ${FINELY} d="${pack(border(7, 1))}"/></clipPath>`);
        };
        const ends = (b, y, s) => area([...place(FLEUR, { x: 40, y: 60 - y, s }), ...place(FLEUR, { x: 40, y: 60 + y, s: -s, sy: -s })], b.line);
        // Red: crossing waves around one tall oval medallion
        const woven = (b, medal) => {
            const w = smooth(make(29, i => { const y = 12 + i * 96 / 28; return [40 + 2 * Math.sin((y - 60) / 96 * TAU * 7), y]; })), pair = [...w, ...each(w, (x, y) => [80 - x, y])];
            return [`<g ${FINELY} fill="none" stroke="${b.line}" stroke-width="${round(.2 * FINE, 1)}"><path id="w" d="${pack(pair)}"/>${make(29, i => (i - 14) * 2).filter(x => x).map(x => `<use href="#w" x="${x * FINE}"/>`).join("")}</g>`,
                medal(40, 60, 20, 1.45, [[16.3, .1, 32, 4], [11.4, .14, 24, 4], [7, .2, 16, 3]]) + ends(b, 3.6, .62) + area(lozenge(40, 60, 1.6, 2.6), b.line)];
        };
        // Blue: interlocking circles, a round medallion and two smaller ones
        const tiled = (b, medal) => {
            const ring = `<g id="u" ${FINELY}><path d="${pack([...oval(12, 12, 5.657), ...oval(12, 12, 4.7), ...lozenge(12, 12, 1, 1.5)])}"/></g>`, times = (n, tile) => make(n, i => tile((i + 1) * 8)).join("");
            return [`<g fill="none" stroke="${b.line}" stroke-width="${round(.2 * FINE, 1)}"><g id="w">${ring}${times(12, v => `<use href="#u" y="${v}"/>`)}</g>${times(7, v => `<use href="#w" x="${v}"/>`)}</g>`,
                both("g", medal(40, 27, 9.6, 1, [[7, .18, 12, 3], [3.6, .24, 8, 2]])) + medal(40, 60, 20.4, 1, [[16.6, .1, 28, 4], [12, .14, 20, 4], [7.6, .2, 14, 3], [3.6, .24, 8, 2]])];
        };

        return { face, back: variant => once(`back ${variant % 2}`, () => back(variant)), styles: Object.keys(STYLES) };
    })();
}
