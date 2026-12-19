(() => {
  const FAMILY = "PVFTune";
  const BASE = 40;
  let data = null, font = null;
  const images = {};
  const probe = document.createElement("canvas").getContext("2d");

  function image(src) {
    if (!images[src]) images[src] = new Promise(ok => { const img = new Image(); img.onload = () => ok(img); img.onerror = () => ok(null); img.src = src; });
    return images[src];
  }

  let loading = null, root = "";
  function load(base) {
    root = base;
    return loading ||= (async () => {
      const bytes = Uint8Array.from(atob(window.PVFTuneFont), c => c.charCodeAt(0));
      font = await new FontFace(FAMILY, bytes.buffer).load();
      document.fonts.add(font);
      const d = window.PVFTuneData;
      for (const key in d) fit(d[key]);
      data = d;
      return d;
    })();
  }

  function text(seg) { return seg.runs.map(r => r[0]).join(""); }

  function ink(str, size) {
    probe.font = `${size}px ${FAMILY}`;
    const m = probe.measureText(str);
    return { w: m.actualBoundingBoxLeft + m.actualBoundingBoxRight, h: m.actualBoundingBoxAscent + m.actualBoundingBoxDescent, left: m.actualBoundingBoxLeft, asc: m.actualBoundingBoxAscent, desc: m.actualBoundingBoxDescent, adv: m.width };
  }

  function fit(region) {
    for (const seg of region.segs) {
      const [, , w, h] = seg.lines[0];
      const str = text(seg);
      const m = ink(str, BASE);
      const total = seg.lines.reduce((a, l) => a + l[2], 0);
      seg.size = seg.para ? BASE * total / m.w : (str.length <= 3 && !/[\u4e00-\u9fff]/.test(str)) ? BASE * h / m.h : BASE * w / m.w;
    }
    const groups = {};
    for (const seg of region.segs) (groups[seg.role + (seg.head ? "h" : "")] ||= []).push(seg.size);
    for (const seg of region.segs) {
      const list = groups[seg.role + (seg.head ? "h" : "")].slice().sort((a, b) => a - b);
      const median = list[list.length >> 1];
      if (seg.head) seg.size = list[0];
      else if (Math.abs(seg.size / median - 1) < 0.08) seg.size = median;
    }
  }

  function wrap(seg, size, width) {
    const chars = [];
    seg.runs.forEach(([t, color, ul]) => { for (const ch of t) chars.push({ ch, color, ul }); });
    probe.font = `${size}px ${FAMILY}`;
    const lines = [[]]; let used = 0;
    for (const c of chars) {
      const w = probe.measureText(c.ch).width;
      if (used + w > width && lines.at(-1).length) {
        const line = lines.at(-1);
        const next = [];
        if ("，。、：；！？）」".includes(c.ch) && line.length > 1) next.push(line.pop());
        lines.push(next); used = next.reduce((a, n) => a + probe.measureText(n.ch).width, 0);
      }
      lines.at(-1).push(c); used += w;
    }
    return lines.map(line => {
      const runs = [];
      for (const c of line) {
        const last = runs.at(-1);
        if (last && last[1] === c.color && last[2] === c.ul) last[0] += c.ch; else runs.push([c.ch, c.color, c.ul]);
      }
      return runs;
    });
  }

  function layout(region, roles) {
    const items = [];
    const role = seg => roles[seg.role] || { f: 1, v: 1 };
    for (const seg of region.segs) {
      const { f, v } = role(seg);
      const size = seg.size * f;
      const [x, y, w, h] = seg.lines[0];
      if (seg.para) {
        const cx = seg.lines.reduce((a, l) => a + l[0] + l[2] / 2, 0) / seg.lines.length;
        const pitch = seg.lines.length > 1 ? seg.lines[1][4] - seg.lines[0][4] : h * 1.6;
        const width = Math.max(region.wrap || 0, ...seg.lines.map(l => l[2]));
        const lines = wrap(seg, size, width);
        lines.forEach((runs, i) => items.push({ seg, runs, size, f, v, srcCy: seg.lines[0][4] + Math.min(i, seg.lines.length - 1) * pitch, cx, x, para: i }));
      } else {
        items.push({ seg, runs: seg.runs, size, f, v, srcCy: seg.lines[0][4], cx: x + w / 2, x, right: x + w });
      }
    }
    for (const it of items) {
      const m = ink(it.runs.map(r => r[0]).join(""), it.size);
      it.m = m; it.w = m.w; it.h = m.h;
    }
    if (region.mode === "flow") {
      const units = [];
      for (const it of items) {
        if (it.seg.para) { const u = units.find(u => u.para && u.seg === it.seg); if (u) u.items.push(it); else units.push({ para: true, seg: it.seg, items: [it], srcC: it.seg.lines[0][4] }); continue; }
        const u = units.find(u => !u.para && Math.abs(u.srcC - it.srcCy) < 7);
        if (u) u.items.push(it); else units.push({ para: false, items: [it], srcC: it.srcCy });
      }
      units.sort((a, b) => a.srcC - b.srcC);
      const grow = (h, v) => 0.85 * h * (v - 1);
      let prevSrc = null, prevNew = null, prevGrow = 0;
      for (const u of units) {
        const v = Math.max(...u.items.map(o => o.v));
        const h = Math.max(...u.items.map(o => o.h / o.f));
        const g = grow(h, v);
        const first = prevSrc === null ? u.srcC : prevNew + (u.srcC - prevSrc) + prevGrow + g;
        if (u.para) {
          const L = u.seg.lines, p = L.length > 1 ? L[1][4] - L[0][4] : h * 1.6;
          u.items.forEach((o, i) => o.ny = first + i * (p + 2 * g));
          prevNew = u.items.at(-1).ny; prevSrc = L.at(-1)[4];
        } else {
          for (const o of u.items) o.ny = first + (o.srcCy - u.srcC);
          prevNew = first; prevSrc = u.srcC;
        }
        prevGrow = g;
      }
      const nat = items.map(o => ({ top: o.srcCy - o.h / o.f / 2, bottom: o.srcCy - o.h / o.f / 2 + o.h / o.f }));
      const srcTop = Math.min(...nat.map(n => n.top)), srcBottom = Math.max(...nat.map(n => n.bottom));
      const newTop = Math.min(...items.map(o => o.ny - o.h / 2)), newBottom = Math.max(...items.map(o => o.ny + o.h / 2));
      const shift = region.anchor === "center" ? (srcTop + srcBottom) / 2 - (newTop + newBottom) / 2 : region.anchor === "bottom" ? srcBottom - newBottom : srcTop - newTop;
      for (const o of items) o.ny += shift;
      const knots = [];
      for (const u of units) {
        if (u.para) {
          const L = u.seg.lines, n = Math.min(L.length, u.items.length);
          for (let i = 0; i < n - 1; i++) knots.push([L[i][4], u.items[i].ny]);
          knots.push([L.at(-1)[4], u.items.at(-1).ny]);
        } else knots.push([u.srcC, u.items[0].ny - (u.items[0].srcCy - u.srcC)]);
      }
      knots.sort((a, b) => a[0] - b[0]);
      region.knots = knots;
      region.extra = region.stretch ? Math.max(0, Math.ceil(knots.at(-1)[1] - knots.at(-1)[0])) : 0;
    } else {
      for (const o of items) o.ny = region.valign === "bottom" ? o.srcCy + (o.h / o.f - o.h) / 2 : o.srcCy;
      region.extra = 0; region.knots = null;
    }
    for (const o of items) {
      const a = o.seg.align;
      o.nx = a === "left" ? o.x : a === "right" ? o.right - o.w : o.cx - o.w / 2;
    }
    const sorted = region.push ? items.slice().sort((a, b) => a.nx - b.nx) : [];
    for (const o of sorted) {
      const before = sorted.filter(p => p !== o && p.nx < o.nx && Math.abs(p.ny - o.ny) < Math.max(p.h, o.h) * 0.6).pop();
      if (before && o.seg.align !== "right") {
        const gap = Math.min(10, Math.max(4, o.seg.lines[0][0] - (before.seg.lines[0][0] + before.seg.lines[0][2]))) * o.f;
        o.nx = Math.max(o.nx, before.nx + before.w + gap);
      }
    }
    return items;
  }

  async function draw(canvas, key, roles, scale = 1, css = 1) {
    const d = await load(window.PVFTuneRoot || "media/tune/");
    const region = d[key];
    const bg = await image(root + `tune-${key}.jpg`);
    const icons = region.icons ? await image(root + `tune-${key}-icons.png`) : null;
    if (!bg) return;
    const items = layout(region, roles);
    const extra = region.extra;
    canvas.width = Math.round(region.w * scale); canvas.height = Math.round((region.h + extra) * scale);
    canvas.style.width = canvas.width * css + "px"; canvas.style.height = canvas.height * css + "px";
    const ctx = canvas.getContext("2d");
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.imageSmoothingQuality = "high";
    const k = region.knots;
    if (k && k.length) {
      const W = region.w, H = region.h;
      const band = (s0, s1, n0, n1) => { if (s1 > s0 && n1 > n0) ctx.drawImage(bg, 0, s0, W, s1 - s0, 0, n0, W, n1 - n0); };
      band(0, k[0][0], k[0][1] - k[0][0], k[0][1]);
      for (let i = 0; i < k.length - 1; i++) band(k[i][0], k[i + 1][0], k[i][1], k[i + 1][1]);
      band(k.at(-1)[0], H, k.at(-1)[1], Math.max(k.at(-1)[1] + H - k.at(-1)[0], H + extra));
    } else ctx.drawImage(bg, 0, 0);
    ctx.textBaseline = "alphabetic";
    if (icons) for (const o of items) {
      const ic = o.seg.icon;
      if (!ic || o.para > 0) continue;
      const ix = o.nx - o.seg.igap * o.f - ic[2], iy = o.ny + (ic[1] + ic[3] / 2 - o.srcCy) - ic[3] / 2;
      ctx.drawImage(icons, o.seg.isrc, 0, ic[2], ic[3], Math.round(ix), Math.round(iy), ic[2], ic[3]);
    }
    for (const o of items) {
      ctx.font = `${region.italic || (o.seg.role === "AP" && o.seg.para) ? "italic " : ""}${o.size}px ${FAMILY}`;
      const base = o.ny + (o.m.asc - o.m.desc) / 2;
      let x = o.nx + o.m.left;
      if (!region.dark) { ctx.shadowColor = "rgba(0,0,0,0.85)"; ctx.shadowBlur = Math.max(1, o.size / 14); ctx.shadowOffsetX = 1; ctx.shadowOffsetY = 1; }
      for (const [t, color, ul] of o.runs) {
        if (region.outline) {
          ctx.shadowColor = "transparent"; ctx.lineJoin = "round";
          ctx.strokeStyle = "#000"; ctx.lineWidth = Math.max(2, o.size / 5); ctx.strokeText(t, x, base);
          ctx.strokeStyle = color; ctx.lineWidth = Math.max(0.6, o.size / 22); ctx.strokeText(t, x, base);
        }
        ctx.fillStyle = color;
        ctx.fillText(t, x, base);
        const adv = ctx.measureText(t).width;
        if (ul) ctx.fillRect(x, base + Math.max(1.5, o.size * 0.12), adv, Math.max(1, o.size / 16));
        x += adv;
      }
      ctx.shadowColor = "transparent";
    }
  }

  window.PVFTune = { load, draw, layout };
})();
