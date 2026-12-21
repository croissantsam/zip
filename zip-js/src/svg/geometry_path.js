// Path data geometry: fill boxes, segments, marker positions and command lists.
// The helpers are installed on globalThis for the SVG geometry modules.
(function () {
    'use strict';
    var NUMBER = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?/;
    function boxOf(x, y, width, height) {
        return { x: x, y: y, width: width, height: height };
    }
    function pathGeometry(data) {
        if (data === null || data === undefined)
            return null;
        var text = String(data);
        var index = 0;
        var length = text.length;
        var minX = 0, minY = 0, maxX = 0, maxY = 0, has = false;
        var subpaths = [];
        var commands = [];
        var pending = null;
        var current = null;
        var firstPoint = null;
        function include(x, y) {
            if (!Number.isFinite(x) || !Number.isFinite(y))
                return;
            if (!has) {
                minX = maxX = x;
                minY = maxY = y;
                has = true;
                return;
            }
            if (x < minX)
                minX = x;
            if (x > maxX)
                maxX = x;
            if (y < minY)
                minY = y;
            if (y > maxY)
                maxY = y;
        }
        function skip() {
            while (index < length && /[\t\n\f\r ,]/.test(text[index]))
                index++;
        }
        function number() {
            skip();
            var match = NUMBER.exec(text.slice(index));
            if (match === null)
                throw null;
            var value = Number(match[0]);
            if (!Number.isFinite(value))
                throw null;
            index += match[0].length;
            return value;
        }
        function flag() {
            skip();
            if (index < length && (text[index] === '0' || text[index] === '1')) {
                var value = text[index] === '1';
                index++;
                return value;
            }
            throw null;
        }
        function cubicValue(p0, p1, p2, p3, t) {
            var u = 1 - t;
            return u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3;
        }
        function cubicRoots(p0, p1, p2, p3) {
            var a = -p0 + 3 * p1 - 3 * p2 + p3;
            var b = 2 * (p0 - 2 * p1 + p2);
            var c = p1 - p0;
            if (Math.abs(a) < 1e-12) {
                if (Math.abs(b) < 1e-12)
                    return [];
                var single = -c / b;
                return single > 0 && single < 1 ? [single] : [];
            }
            var disc = b * b - 4 * a * c;
            if (disc < 0)
                return [];
            var root = Math.sqrt(disc);
            var result = [];
            var t1 = (-b + root) / (2 * a);
            var t2 = (-b - root) / (2 * a);
            if (t1 > 0 && t1 < 1)
                result.push(t1);
            if (t2 > 0 && t2 < 1)
                result.push(t2);
            return result;
        }
        function curveBox(x0, y0, x1, y1, x2, y2, x3, y3) {
            include(x0, y0);
            include(x3, y3);
            var rx = cubicRoots(x0, x1, x2, x3);
            var ry = cubicRoots(y0, y1, y2, y3);
            for (var i = 0; i < rx.length; i++) {
                include(cubicValue(x0, x1, x2, x3, rx[i]), cubicValue(y0, y1, y2, y3, rx[i]));
            }
            for (i = 0; i < ry.length; i++) {
                include(cubicValue(x0, x1, x2, x3, ry[i]), cubicValue(y0, y1, y2, y3, ry[i]));
            }
        }
        function quadBox(x0, y0, x1, y1, x2, y2) {
            include(x0, y0);
            include(x2, y2);
            function extreme(a, b, c) {
                var denominator = a - 2 * b + c;
                if (Math.abs(denominator) <= 1e-12)
                    return null;
                var t = (a - b) / denominator;
                return t > 0 && t < 1 ? t : null;
            }
            var tx = extreme(x0, x1, x2);
            if (tx !== null) {
                var ux = 1 - tx;
                include(ux * ux * x0 + 2 * ux * tx * x1 + tx * tx * x2, ux * ux * y0 + 2 * ux * tx * y1 + tx * tx * y2);
            }
            var ty = extreme(y0, y1, y2);
            if (ty !== null) {
                var uy = 1 - ty;
                include(uy * uy * x0 + 2 * uy * ty * x1 + ty * ty * x2, uy * uy * y0 + 2 * uy * ty * y1 + ty * ty * y2);
            }
        }
        function vectorAngle(ux, uy, vx, vy) {
            var dot = ux * vx + uy * vy;
            var len = Math.sqrt((ux * ux + uy * uy) * (vx * vx + vy * vy));
            if (len === 0)
                return 0;
            var ratio = dot / len;
            if (ratio < -1)
                ratio = -1;
            if (ratio > 1)
                ratio = 1;
            var angle = Math.acos(ratio);
            if (ux * vy - uy * vx < 0)
                angle = -angle;
            return angle;
        }
        function includeArc(segment) {
            include(segment.x0, segment.y0);
            include(segment.x1, segment.y1);
            var twoPi = 2 * Math.PI;
            function onArc(angle) {
                var diff = ((angle - segment.theta1) % twoPi + twoPi) % twoPi;
                return segment.delta >= 0 ? diff <= segment.delta + 1e-12 :
                    (twoPi - diff) <= -segment.delta + 1e-12;
            }
            function pointAt(angle) {
                var cosA = Math.cos(angle), sinA = Math.sin(angle);
                include(segment.cx + segment.rx * cosA * segment.cosPhi -
                    segment.ry * sinA * segment.sinPhi, segment.cy + segment.rx * cosA * segment.sinPhi +
                    segment.ry * sinA * segment.cosPhi);
            }
            function extrema(a, b) {
                var base = Math.atan2(-a, b);
                for (var k = 0; k < 2; k++) {
                    var angle = base + k * Math.PI;
                    if (onArc(angle))
                        pointAt(angle);
                }
            }
            extrema(-(segment.ry * segment.sinPhi), -(segment.rx * segment.cosPhi));
            extrema(segment.ry * segment.cosPhi, -(segment.rx * segment.sinPhi));
        }
        function arcSegment(x1, y1, rawRx, rawRy, rotation, large, sweep, x2, y2) {
            if (x1 === x2 && y1 === y2)
                return null;
            var rx = Math.abs(rawRx), ry = Math.abs(rawRy);
            if (rx === 0 || ry === 0) {
                return { type: 'line', x0: x1, y0: y1, x1: x2, y1: y2 };
            }
            var phi = rotation * Math.PI / 180;
            var cosPhi = Math.cos(phi), sinPhi = Math.sin(phi);
            var dx = (x1 - x2) / 2, dy = (y1 - y2) / 2;
            var x1p = cosPhi * dx + sinPhi * dy;
            var y1p = -sinPhi * dx + cosPhi * dy;
            var lambda = (x1p / rx) * (x1p / rx) + (y1p / ry) * (y1p / ry);
            if (!Number.isFinite(lambda)) {
                return { type: 'line', x0: x1, y0: y1, x1: x2, y1: y2 };
            }
            if (lambda > 1) {
                var scale = Math.sqrt(lambda);
                rx *= scale;
                ry *= scale;
            }
            if (!Number.isFinite(rx) || !Number.isFinite(ry) || rx === 0 || ry === 0) {
                return { type: 'line', x0: x1, y0: y1, x1: x2, y1: y2 };
            }
            var ux = x1p / rx, uy = y1p / ry;
            var sum = ux * ux + uy * uy;
            var coefficient = sum === 0 ? 0 :
                Math.sqrt(Math.max(0, (1 - sum) / sum));
            if (large === sweep)
                coefficient = -coefficient;
            var cxp = coefficient * rx * uy;
            var cyp = coefficient * -ry * ux;
            var cx = cosPhi * cxp - sinPhi * cyp + (x1 + x2) / 2;
            var cy = sinPhi * cxp + cosPhi * cyp + (y1 + y2) / 2;
            var vx = (x1p - cxp) / rx, vy = (y1p - cyp) / ry;
            var wx = (-x1p - cxp) / rx, wy = (-y1p - cyp) / ry;
            var theta1 = vectorAngle(1, 0, vx, vy);
            var delta = vectorAngle(vx, vy, wx, wy);
            if (!sweep && delta > 0)
                delta -= 2 * Math.PI;
            if (sweep && delta < 0)
                delta += 2 * Math.PI;
            if (!Number.isFinite(cx) || !Number.isFinite(cy) ||
                !Number.isFinite(rx) || !Number.isFinite(ry) ||
                !Number.isFinite(theta1) || !Number.isFinite(delta)) {
                return { type: 'line', x0: x1, y0: y1, x1: x2, y1: y2 };
            }
            return {
                type: 'arc', cx: cx, cy: cy, rx: rx, ry: ry, phi: phi,
                cosPhi: cosPhi, sinPhi: sinPhi, theta1: theta1, delta: delta,
                x0: x1, y0: y1, x1: x2, y1: y2
            };
        }
        var cx = 0, cy = 0, startX = 0, startY = 0;
        var lastCommand = '';
        var lastCubicX = 0, lastCubicY = 0;
        var lastQuadX = 0, lastQuadY = 0;
        var seenMove = false;
        function record(type, values) {
            commands.push({ type: type, values: values.slice() });
        }
        function ensureSubpath() {
            if (pending !== null) {
                current = { points: [{ x: pending.x, y: pending.y }], segments: [], closed: false };
                subpaths.push(current);
                pending = null;
            }
            if (current === null) {
                current = { points: [{ x: cx, y: cy }], segments: [], closed: false };
                subpaths.push(current);
            }
        }
        function addSegment(segment) {
            ensureSubpath();
            current.segments.push(segment);
            current.points.push({ x: segment.x1, y: segment.y1 });
        }
        function lineTo(x, y) {
            ensureSubpath();
            include(cx, cy);
            include(x, y);
            current.segments.push({ type: 'line', x0: cx, y0: cy, x1: x, y1: y });
            current.points.push({ x: x, y: y });
        }
        function closePath() {
            if (pending !== null) {
                include(pending.x, pending.y);
                pending = null;
            }
            include(startX, startY);
            if (current !== null && current.segments.length > 0) {
                var last = current.points[current.points.length - 1];
                if (last.x !== startX || last.y !== startY) {
                    current.segments.push({ type: 'line', x0: last.x, y0: last.y,
                        x1: startX, y1: startY });
                    current.points.push({ x: startX, y: startY });
                }
                current.closed = true;
            }
            current = null;
            cx = startX;
            cy = startY;
        }
        function finish() {
            if (pending !== null)
                include(pending.x, pending.y);
            if (!has)
                return null;
            return {
                box: boxOf(minX, minY, maxX - minX, maxY - minY),
                subpaths: subpaths,
                commands: commands,
                point: pending !== null ? { x: pending.x, y: pending.y } : firstPoint
            };
        }
        try {
            while (true) {
                skip();
                if (index >= length)
                    break;
                var letter = text[index];
                var command;
                if (/^[MmLlHhVvCcSsQqTtAaZz]$/.test(letter)) {
                    command = letter;
                    index++;
                }
                else if (lastCommand !== '') {
                    command = lastCommand === 'M' ? 'L' : lastCommand === 'm' ? 'l' : lastCommand;
                }
                else {
                    return finish();
                }
                var relative = command === command.toLowerCase();
                var upper = command.toUpperCase();
                if (!seenMove && upper !== 'M')
                    return finish();
                if (upper === 'M') {
                    var mxRaw = number(), myRaw = number();
                    var mx = mxRaw, my = myRaw;
                    if (relative) {
                        mx += cx;
                        my += cy;
                    }
                    record(command, [mxRaw, myRaw]);
                    if (firstPoint === null)
                        firstPoint = { x: mx, y: my };
                    pending = { x: mx, y: my };
                    current = null;
                    cx = startX = mx;
                    cy = startY = my;
                    seenMove = true;
                    lastCommand = relative ? 'l' : 'L';
                }
                else if (upper === 'L') {
                    var lxRaw = number(), lyRaw = number();
                    var lx = lxRaw, ly = lyRaw;
                    if (relative) {
                        lx += cx;
                        ly += cy;
                    }
                    record(command, [lxRaw, lyRaw]);
                    lineTo(lx, ly);
                    cx = lx;
                    cy = ly;
                    lastCommand = command;
                }
                else if (upper === 'H') {
                    var hxRaw = number();
                    var hx = hxRaw;
                    if (relative)
                        hx += cx;
                    record(command, [hxRaw]);
                    lineTo(hx, cy);
                    cx = hx;
                    lastCommand = command;
                }
                else if (upper === 'V') {
                    var vyRaw = number();
                    var vy = vyRaw;
                    if (relative)
                        vy += cy;
                    record(command, [vyRaw]);
                    lineTo(cx, vy);
                    cy = vy;
                    lastCommand = command;
                }
                else if (upper === 'C') {
                    var c1xRaw = number(), c1yRaw = number();
                    var c2xRaw = number(), c2yRaw = number();
                    var exRaw = number(), eyRaw = number();
                    var c1x = c1xRaw, c1y = c1yRaw, c2x = c2xRaw, c2y = c2yRaw;
                    var ex = exRaw, ey = eyRaw;
                    if (relative) {
                        c1x += cx;
                        c1y += cy;
                        c2x += cx;
                        c2y += cy;
                        ex += cx;
                        ey += cy;
                    }
                    record(command, [c1xRaw, c1yRaw, c2xRaw, c2yRaw, exRaw, eyRaw]);
                    curveBox(cx, cy, c1x, c1y, c2x, c2y, ex, ey);
                    addSegment({ type: 'cubic', x0: cx, y0: cy, c1x: c1x, c1y: c1y,
                        c2x: c2x, c2y: c2y, x1: ex, y1: ey });
                    lastCubicX = c2x;
                    lastCubicY = c2y;
                    cx = ex;
                    cy = ey;
                    lastCommand = command;
                }
                else if (upper === 'S') {
                    var s2xRaw = number(), s2yRaw = number();
                    var sexRaw = number(), seyRaw = number();
                    var s2x = s2xRaw, s2y = s2yRaw, sex = sexRaw, sey = seyRaw;
                    if (relative) {
                        s2x += cx;
                        s2y += cy;
                        sex += cx;
                        sey += cy;
                    }
                    record(command, [s2xRaw, s2yRaw, sexRaw, seyRaw]);
                    var prevCubic = lastCommand === 'C' || lastCommand === 'c' ||
                        lastCommand === 'S' || lastCommand === 's';
                    var s1x = prevCubic ? 2 * cx - lastCubicX : cx;
                    var s1y = prevCubic ? 2 * cy - lastCubicY : cy;
                    curveBox(cx, cy, s1x, s1y, s2x, s2y, sex, sey);
                    addSegment({ type: 'cubic', x0: cx, y0: cy, c1x: s1x, c1y: s1y,
                        c2x: s2x, c2y: s2y, x1: sex, y1: sey });
                    lastCubicX = s2x;
                    lastCubicY = s2y;
                    cx = sex;
                    cy = sey;
                    lastCommand = command;
                }
                else if (upper === 'Q') {
                    var q1xRaw = number(), q1yRaw = number();
                    var qexRaw = number(), qeyRaw = number();
                    var q1x = q1xRaw, q1y = q1yRaw, qex = qexRaw, qey = qeyRaw;
                    if (relative) {
                        q1x += cx;
                        q1y += cy;
                        qex += cx;
                        qey += cy;
                    }
                    record(command, [q1xRaw, q1yRaw, qexRaw, qeyRaw]);
                    quadBox(cx, cy, q1x, q1y, qex, qey);
                    addSegment({ type: 'quad', x0: cx, y0: cy, cx: q1x, cy: q1y,
                        x1: qex, y1: qey });
                    lastQuadX = q1x;
                    lastQuadY = q1y;
                    cx = qex;
                    cy = qey;
                    lastCommand = command;
                }
                else if (upper === 'T') {
                    var texRaw = number(), teyRaw = number();
                    var tex = texRaw, tey = teyRaw;
                    if (relative) {
                        tex += cx;
                        tey += cy;
                    }
                    record(command, [texRaw, teyRaw]);
                    var prevQuad = lastCommand === 'Q' || lastCommand === 'q' ||
                        lastCommand === 'T' || lastCommand === 't';
                    var t1x = prevQuad ? 2 * cx - lastQuadX : cx;
                    var t1y = prevQuad ? 2 * cy - lastQuadY : cy;
                    quadBox(cx, cy, t1x, t1y, tex, tey);
                    addSegment({ type: 'quad', x0: cx, y0: cy, cx: t1x, cy: t1y,
                        x1: tex, y1: tey });
                    lastQuadX = t1x;
                    lastQuadY = t1y;
                    cx = tex;
                    cy = tey;
                    lastCommand = command;
                }
                else if (upper === 'A') {
                    var rxRaw = number(), ryRaw = number(), rotRaw = number();
                    var large = flag(), sweep = flag();
                    var axRaw = number(), ayRaw = number();
                    var ax = axRaw, ay = ayRaw;
                    if (relative) {
                        ax += cx;
                        ay += cy;
                    }
                    record(command, [rxRaw, ryRaw, rotRaw, large ? 1 : 0,
                        sweep ? 1 : 0, axRaw, ayRaw]);
                    var arc = arcSegment(cx, cy, rxRaw, ryRaw, rotRaw, large, sweep, ax, ay);
                    if (arc !== null) {
                        if (arc.type === 'arc')
                            includeArc(arc);
                        else {
                            include(cx, cy);
                            include(ax, ay);
                        }
                        addSegment(arc);
                    }
                    cx = ax;
                    cy = ay;
                    lastCommand = command;
                }
                else if (upper === 'Z') {
                    record('Z', []);
                    closePath();
                    lastCommand = '';
                }
            }
        }
        catch (error) {
            if (error !== null)
                throw error;
        }
        return finish();
    }
    function lineGeometry(x1, y1, x2, y2) {
        return {
            box: boxOf(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1)),
            point: { x: x1, y: y1 },
            subpaths: [{
                    points: [{ x: x1, y: y1 }, { x: x2, y: y2 }],
                    segments: [{ type: 'line', x0: x1, y0: y1, x1: x2, y1: y2 }],
                    closed: false
                }]
        };
    }
    function polyGeometry(points, closed) {
        if (points === null || points === undefined || points.length === 0)
            return null;
        var minX = points[0].x, maxX = minX, minY = points[0].y, maxY = minY;
        var i;
        for (i = 1; i < points.length; i++) {
            if (points[i].x < minX)
                minX = points[i].x;
            if (points[i].x > maxX)
                maxX = points[i].x;
            if (points[i].y < minY)
                minY = points[i].y;
            if (points[i].y > maxY)
                maxY = points[i].y;
        }
        var box = boxOf(minX, minY, maxX - minX, maxY - minY);
        var copy = [];
        for (i = 0; i < points.length; i++)
            copy.push({ x: points[i].x, y: points[i].y });
        var segments = [];
        for (i = 1; i < copy.length; i++) {
            segments.push({ type: 'line', x0: copy[i - 1].x, y0: copy[i - 1].y,
                x1: copy[i].x, y1: copy[i].y });
        }
        if (closed && copy.length > 2) {
            var first = copy[0];
            var last = copy[copy.length - 1];
            if (first.x !== last.x || first.y !== last.y) {
                segments.push({ type: 'line', x0: last.x, y0: last.y, x1: first.x, y1: first.y });
                copy.push({ x: first.x, y: first.y });
            }
        }
        return {
            box: box,
            point: { x: points[0].x, y: points[0].y },
            subpaths: [{ points: copy, segments: segments, closed: closed === true }]
        };
    }
    function formatPathNumber(value) {
        if (!Number.isFinite(value))
            return '0';
        var rounded = Math.round(value * 1000000000) / 1000000000;
        if (Object.is(rounded, -0))
            rounded = 0;
        return String(rounded);
    }
    function absolutePathString(data) {
        var geometry = pathGeometry(data);
        if (geometry === null)
            return null;
        var commands = geometry.commands || [];
        var out = [];
        var cx = 0, cy = 0, sx = 0, sy = 0;
        for (var index = 0; index < commands.length; index++) {
            var letter = commands[index].type;
            var upper = letter.toUpperCase();
            var relative = letter !== upper;
            var v = commands[index].values || [];
            var parts = [];
            if (upper === 'Z') {
                out.push('Z');
                cx = sx;
                cy = sy;
                continue;
            }
            if (upper === 'H') {
                var hx = relative ? cx + v[0] : v[0];
                parts = [hx];
                cx = hx;
            }
            else if (upper === 'V') {
                var vy = relative ? cy + v[0] : v[0];
                parts = [vy];
                cy = vy;
            }
            else if (upper === 'M' || upper === 'L' || upper === 'T') {
                var px = relative ? cx + v[0] : v[0];
                var py = relative ? cy + v[1] : v[1];
                parts = [px, py];
                cx = px;
                cy = py;
                if (upper === 'M') {
                    sx = px;
                    sy = py;
                }
            }
            else if (upper === 'C') {
                var c1x = relative ? cx + v[0] : v[0], c1y = relative ? cy + v[1] : v[1];
                var c2x = relative ? cx + v[2] : v[2], c2y = relative ? cy + v[3] : v[3];
                var ex = relative ? cx + v[4] : v[4], ey = relative ? cy + v[5] : v[5];
                parts = [c1x, c1y, c2x, c2y, ex, ey];
                cx = ex;
                cy = ey;
            }
            else if (upper === 'S' || upper === 'Q') {
                var p2x = relative ? cx + v[0] : v[0], p2y = relative ? cy + v[1] : v[1];
                var x2 = relative ? cx + v[2] : v[2], y2 = relative ? cy + v[3] : v[3];
                parts = [p2x, p2y, x2, y2];
                cx = x2;
                cy = y2;
            }
            else if (upper === 'A') {
                var ax = relative ? cx + v[5] : v[5], ay = relative ? cy + v[6] : v[6];
                parts = [v[0], v[1], v[2], v[3] ? 1 : 0, v[4] ? 1 : 0, ax, ay];
                cx = ax;
                cy = ay;
            }
            else {
                return null;
            }
            out.push(upper + ' ' + parts.map(formatPathNumber).join(' '));
        }
        return out.join(' ');
    }
    function vectorAngleTop(ux, uy, vx, vy) {
        var dot = ux * vx + uy * vy;
        var len = Math.sqrt((ux * ux + uy * uy) * (vx * vx + vy * vy));
        if (len === 0)
            return 0;
        var ratio = dot / len;
        if (ratio < -1)
            ratio = -1;
        if (ratio > 1)
            ratio = 1;
        var angle = Math.acos(ratio);
        if (ux * vy - uy * vx < 0)
            angle = -angle;
        return angle;
    }
    function arcSegmentTop(x1, y1, rawRx, rawRy, rotation, large, sweep, x2, y2) {
        if (x1 === x2 && y1 === y2)
            return null;
        var rx = Math.abs(rawRx), ry = Math.abs(rawRy);
        if (rx === 0 || ry === 0) {
            return { type: 'line', x0: x1, y0: y1, x1: x2, y1: y2 };
        }
        var phi = rotation * Math.PI / 180;
        var cosPhi = Math.cos(phi), sinPhi = Math.sin(phi);
        var dx = (x1 - x2) / 2, dy = (y1 - y2) / 2;
        var x1p = cosPhi * dx + sinPhi * dy;
        var y1p = -sinPhi * dx + cosPhi * dy;
        var lambda = (x1p / rx) * (x1p / rx) + (y1p / ry) * (y1p / ry);
        if (!Number.isFinite(lambda)) {
            return { type: 'line', x0: x1, y0: y1, x1: x2, y1: y2 };
        }
        if (lambda > 1) {
            var scale = Math.sqrt(lambda);
            rx *= scale;
            ry *= scale;
        }
        if (!Number.isFinite(rx) || !Number.isFinite(ry) || rx === 0 || ry === 0) {
            return { type: 'line', x0: x1, y0: y1, x1: x2, y1: y2 };
        }
        var ux = x1p / rx, uy = y1p / ry;
        var sum = ux * ux + uy * uy;
        var coefficient = sum === 0 ? 0 :
            Math.sqrt(Math.max(0, (1 - sum) / sum));
        if (large === sweep)
            coefficient = -coefficient;
        var cxp = coefficient * rx * uy;
        var cyp = coefficient * -ry * ux;
        var cx = cosPhi * cxp - sinPhi * cyp + (x1 + x2) / 2;
        var cy = sinPhi * cxp + cosPhi * cyp + (y1 + y2) / 2;
        var vx = (x1p - cxp) / rx, vy = (y1p - cyp) / ry;
        var wx = (-x1p - cxp) / rx, wy = (-y1p - cyp) / ry;
        var theta1 = vectorAngleTop(1, 0, vx, vy);
        var delta = vectorAngleTop(vx, vy, wx, wy);
        if (!sweep && delta > 0)
            delta -= 2 * Math.PI;
        if (sweep && delta < 0)
            delta += 2 * Math.PI;
        if (!Number.isFinite(cx) || !Number.isFinite(cy) ||
            !Number.isFinite(rx) || !Number.isFinite(ry) ||
            !Number.isFinite(theta1) || !Number.isFinite(delta)) {
            return { type: 'line', x0: x1, y0: y1, x1: x2, y1: y2 };
        }
        return {
            type: 'arc', cx: cx, cy: cy, rx: rx, ry: ry, phi: phi,
            cosPhi: cosPhi, sinPhi: sinPhi, theta1: theta1, delta: delta,
            x0: x1, y0: y1, x1: x2, y1: y2
        };
    }
    function specifiedPathString(data) {
        var geometry = pathGeometry(data);
        if (geometry === null)
            return null;
        var commands = geometry.commands || [];
        var out = [];
        for (var index = 0; index < commands.length; index++) {
            var letter = commands[index].type;
            var upper = letter.toUpperCase();
            if (upper === 'Z') {
                out.push('Z');
                continue;
            }
            var values = commands[index].values || [];
            out.push(letter + ' ' + values.map(formatPathNumber).join(' '));
        }
        return out.join(' ');
    }
    globalThis.__zipSvgPathSpecifiedString = specifiedPathString;
    globalThis.__zipSvgArcCubics = (function (x1, y1, rawRx, rawRy, rotation, large, sweep, x2, y2) {
        var arc = arcSegmentTop(x1, y1, rawRx, rawRy, rotation, large, sweep, x2, y2);
        if (arc === null)
            return [];
        if (arc.type !== 'arc')
            return [{ type: 'line', x1: x2, y1: y2 }];
        var count = Math.max(1, Math.ceil(Math.abs(arc.delta) / (Math.PI / 2)));
        var step = arc.delta / count;
        var result = [];
        function point(angle) {
            var cosA = Math.cos(angle), sinA = Math.sin(angle);
            return {
                x: arc.cx + arc.rx * cosA * arc.cosPhi - arc.ry * sinA * arc.sinPhi,
                y: arc.cy + arc.rx * cosA * arc.sinPhi + arc.ry * sinA * arc.cosPhi
            };
        }
        function derivative(angle) {
            var cosA = Math.cos(angle), sinA = Math.sin(angle);
            return {
                x: -arc.rx * sinA * arc.cosPhi - arc.ry * cosA * arc.sinPhi,
                y: -arc.rx * sinA * arc.sinPhi + arc.ry * cosA * arc.cosPhi
            };
        }
        for (var index = 0; index < count; index++) {
            var a0 = arc.theta1 + step * index;
            var a1 = a0 + step;
            var p0 = point(a0), p1 = point(a1);
            var d0 = derivative(a0), d1 = derivative(a1);
            var k = 4 / 3 * Math.tan(step / 4);
            result.push({
                type: 'cubic',
                c1x: p0.x + k * d0.x, c1y: p0.y + k * d0.y,
                c2x: p1.x - k * d1.x, c2y: p1.y - k * d1.y,
                x1: p1.x, y1: p1.y
            });
        }
        return result;
    });
    function pathVertices(data) {
        var geometry = pathGeometry(data);
        if (geometry === null)
            return [];
        var commands = geometry.commands || [];
        var points = [];
        var cx = 0, cy = 0, sx = 0, sy = 0;
        for (var index = 0; index < commands.length; index++) {
            var letter = commands[index].type;
            var upper = letter.toUpperCase();
            var relative = letter !== upper;
            var v = commands[index].values || [];
            if (upper === 'Z') {
                cx = sx;
                cy = sy;
                points.push({ x: cx, y: cy });
                continue;
            }
            if (upper === 'H') {
                cx = relative ? cx + v[0] : v[0];
            }
            else if (upper === 'V') {
                cy = relative ? cy + v[0] : v[0];
            }
            else if (upper === 'M' || upper === 'L' || upper === 'T') {
                cx = relative ? cx + v[0] : v[0];
                cy = relative ? cy + v[1] : v[1];
                if (upper === 'M') {
                    sx = cx;
                    sy = cy;
                }
            }
            else if (upper === 'C') {
                cx = relative ? cx + v[4] : v[4];
                cy = relative ? cy + v[5] : v[5];
            }
            else if (upper === 'S' || upper === 'Q') {
                cx = relative ? cx + v[2] : v[2];
                cy = relative ? cy + v[3] : v[3];
            }
            else if (upper === 'A') {
                cx = relative ? cx + v[5] : v[5];
                cy = relative ? cy + v[6] : v[6];
            }
            else
                continue;
            points.push({ x: cx, y: cy });
        }
        return points;
    }
    globalThis.__zipSvgPathVertices = pathVertices;
    globalThis.__zipSvgPathAbsoluteString = absolutePathString;
    globalThis.__zipSvgPathGeometry = pathGeometry;
    globalThis.__zipSvgLineGeometry = lineGeometry;
    globalThis.__zipSvgPolyGeometry = polyGeometry;
})();
