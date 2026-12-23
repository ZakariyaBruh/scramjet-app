-- Turns the current game state into a flat draw list for the browser to paint.
local E, host = ...
local floor, abs, pi, atan2, cos, sin = math.floor, math.abs, math.pi, math.atan2, math.cos, math.sin
local push = host.push

local ids, nextid = {}, 0
local function id(s)
  local i = ids[s]
  if not i then
    nextid = nextid + 1
    i = nextid
    ids[s] = i
    host.str(i, s)
  end
  return i
end

local function specOf(a)
  local s = a.spec
  if s then return s end
  local hidden, over = {}, {}
  for k in pairs(a.hidden) do hidden[#hidden + 1] = tostring(k) end
  for k, v in pairs(a.override) do over[#over + 1] = tostring(k) .. "=" .. tostring(v[1]) .. ":" .. tostring(v[2]) end
  table.sort(hidden)
  table.sort(over)
  local extra = a.extra and table.concat(a.extra, ",") or ""
  s = id(table.concat({ tostring(a.build), table.concat(hidden, ","), table.concat(over, ","), extra }, "|"))
  a.spec = s
  return s
end

local white = { 1, 1, 1, 1 }
local black = { 0, 0, 0, 0 }

local function anim(e, a, ui, sx, sy, k, depth, wx, wy, wz, rel, scalex, scaley, rot)
  if not (a.bank and a.anim and a.build) then return end
  local t
  if a.loop and not a.paused then t = (E.time - (a.t0 or 0)) * a.speed else t = a.t end
  local m, ad = a.mult or white, a.add or black
  local f = e.follow and e.follow.sym
  local sh = a.shade
  if sh and sh < 1 then m = { (m[1] or 1) * sh, (m[2] or 1) * sh, (m[3] or 1) * sh, m[4] } end
  push(1, ui, sx, sy, k, depth, id(a.bank), id(a.anim), t, a.loop and 1 or 0, specOf(a),
    scalex * (a.sx or 1), scaley * (a.sy or 1), rel, e.tr and e.tr.faces or 1, a.orient or 0,
    a.layer, a.sort, a.final, m[1] or 1, m[2] or 1, m[3] or 1, m[4] or 1, ad[1] or 0, ad[2] or 0, ad[3] or 0, a.bloom and 1 or a.glow or 0,
    wx, wy, wz, rot, e.guid, f and f[1] or 0, f and id(tostring(f[2]):lower()) or 0, f and f[3] or 0, f and f[4] or 0)
end

-- particle emitters: what they look like, and the particles born since the last frame
local function envelope(name)
  local out = {}
  for _, key in ipairs(E.envelopes[name] or {}) do out[#out + 1] = key[1] .. " " .. table.concat(key[2], " ") end
  return table.concat(out, ",")
end
local function particles()
  for _, p in ipairs(E.takeParticles()) do
    local q, e = p.q, p.e
    p.q = nil
    if not e.gone and e.tr and p.tex then
      p.def = p.def or id(table.concat({ "fx", p.tex, p.blend or 1, p.uw or 1, p.uh or 1, p.drag or 0, p.ax or 0, p.ay or 0, p.az or 0,
        p.depth and 1 or 0, p.bloom and 1 or 0, p.max or 100, p.rotates and 1 or 0, envelope(p.colour), envelope(p.scale) }, "|"))
      local x, y, z = e.tr:world()
      local f = e.follow and e.follow.sym
      push(7, p.def, x, y, z, e.guid, f and f[1] or 0, f and id(tostring(f[2]):lower()) or 0, f and f[3] or 0, f and f[4] or 0)
      for _, n in ipairs(q) do push(8, n[1], n[2], n[3], n[4], n[5], n[6], n[7], n[8], n[9], n[10], n[11]) end
    end
  end
end

local function world()
  local cam = E.cam
  local fx, fy, fz, rx, ry, rz = E.basis()
  local t = TheCamera and TheCamera.currentpos
  local cx, cz = E.center[1], E.center[3]
  if t then cx, cz = t.x, t.z end
  local W, H = E.screen.w, E.screen.h
  -- ground forward direction, for choosing which way a sprite faces
  local gl = math.sqrt(fx * fx + fz * fz)
  local gfx, gfz = fx / gl, fz / gl
  local list = E.near(cx, cz, 52, {})
  table.sort(list, function(a, b) return a.guid < b.guid end)
  for _, e in ipairs(list) do
    if not e.gone and e.tr and e:IsVisible() then
      local x, y, z = e.tr:world()
      local sx, sy, d, k = E.project(x, y, z)
      if d > 1 and sx > -500 and sx < W + 500 and sy > -700 and sy < H + 400 then
        local sh = e.shadow
        if sh and not sh.off and sh.w then push(2, x, z, sh.w, sh.h) end
        local a = e.anim
        if a then
          local r = e.tr.rot * pi / 180
          local dx, dz = cos(r), -sin(r)
          local rel = atan2(dx * gfx + dz * gfz, dx * rx + dz * rz) * 180 / pi
          anim(e, a, 0, sx, sy, k, d, x, y, z, rel, e.tr.sx, e.tr.sy, e.tr.rot)
        end
        local l = e.label
        if l and l.on and l.text ~= "" then
          local lx, ly = E.project(x + l.pos[1], y + l.pos[2], z + l.pos[3])
          push(4, host.text(tostring(l.text)), id("font:" .. E.fontFile(l.font)), lx, ly, l.size * H / 720, 1, l.col[1], l.col[2], l.col[3], 1)
        end
      end
    end
  end
end

-- the map screen: explored tiles and icons, resent only when something changed
local sentrev, lasticons, sentplan, sentlayers = -1, -10, nil, nil
local function minimap(mm)
  local m = E.map
  if host.mapplan then
    local plan = mm.plan
    if (plan and plan.rev) ~= (sentplan and sentplan.rev) then sentplan = plan; host.mapplan(plan and mm:PlanText() or "") end
  end
  if host.maplayers and mm.layers and sentlayers ~= mm.layers then
    sentlayers, sentrev = mm.layers, -1
    local out = {}
    for _, l in ipairs(mm.layers) do out[#out + 1] = l.tile .. "," .. l.noise end
    host.maplayers(table.concat(out, ";"))
  end
  if m.seenrev ~= sentrev then
    sentrev = m.seenrev
    local out, chunk = {}, {}
    for k = 1, m.w * m.h do
      chunk[#chunk + 1] = string.char(m.seen[k] and (m.t[k] or 0) or 0)
      if #chunk == 4096 then out[#out + 1] = table.concat(chunk); chunk = {} end
    end
    out[#out + 1] = table.concat(chunk)
    host.mapfog(m.w, m.h, table.concat(out))
  end
  if E.time - lasticons > 0.5 or E.time < lasticons then
    lasticons = E.time
    local icons = {}
    for _, e in pairs(E.ents) do
      local me = e.mini
      if me and me.icon and not me.off and e.tr and not e.gone then
        local x, _, z = e.tr:world()
        local tx, ty = m:GetTileCoordsAtPoint(x, 0, z)
        if m.seen[ty * m.w + tx + 1] then icons[#icons + 1] = string.format("%.1f,%.1f,%s,%d", x, z, me.icon, me.pri or 0) end
      end
    end
    host.mapicons(table.concat(icons, ";"))
  end
  local p = E.center
  if m.room and mm.outside and mm.outside[1] then p = { mm.outside[1], 0, mm.outside[2] } end   -- indoors: where we came in
  host.mapview(string.format("%f %f %f %f %f %f", p[1], p[3], TheCamera.heading, mm.zoom or 1, mm.ox or 0, mm.oy or 0))
end

local function ui(e, px, py, psx, psy, prot)
  if e.hidden or e.gone then return end
  local u = e.ui
  local x, y, sx, sy, rot = px, py, psx, psy, prot
  local nested = false
  if u then
    local W, H = E.screen.w, E.screen.h
    local ox, oy = u.x * psx, u.y * psy
    if prot ~= 0 then
      local c, s = cos(-prot * pi / 180), sin(-prot * pi / 180)
      ox, oy = ox * c - oy * s, ox * s + oy * c
    end
    x, y = px + ox, py + oy
    if u.ha == 0 then x = W / 2 + ox elseif u.ha == 2 then x = W + ox elseif u.ha == 1 then x = ox end
    if u.va == 0 then y = H / 2 + oy elseif u.va == 1 then y = H + oy elseif u.va == 2 then y = oy end
    sx, sy = psx * u.sx, psy * u.sy
    if u.mode == 2 or u.mode == 3 then
      local s = math.min(W / 1280, H / 720)
      if u.maxup then s = math.min(s, u.maxup) end
      sx, sy = sx * s, sy * s
    elseif u.mode == 4 then   -- stretched over the screen (the dark vignette)
      sx, sy = sx * W / 1280, sy * H / 720
    end
    rot = prot + u.rot
    local img = e.image
    if img then
      if img.handle then
        local m = E.minimap or {}
        push(5, x, y, W, H)
        minimap(m)
      elseif img.atlas and img.tex then
        local w, h = img:GetSize()
        local fill = u.mode == 1
        if fill then w, h, sx, sy = W, H, 1, 1; x, y = W / 2, H / 2 end
        local c = img.tint or white
        if (c[4] or 1) > 0.004 and w > 0 then
          push(3, id("img:" .. img.atlas .. "|" .. img.tex), x, y, w * sx, h * sy, rot,
            c[1], c[2], c[3], c[4] or 1, img.ha, img.va, img.blend or 1)
        end
      end
    end
    local a = e.anim
    if a then anim(e, a, 1, x, y, 150 * sy, 0, 0, 0, 0, 0, sx / (sy ~= 0 and sy or 1), 1, rot) end
    local t = e.text
    if t and t.str ~= "" then
      local lines = t:lines()
      local c = t.col
      local size = t.size * sy
      local rw = t.rw and t.rw * sx or 0
      local rh = t.rh and t.rh * sy or 0
      local total = #lines * size
      local top
      if t.va == 1 then top = y + rh / 2 elseif t.va == 2 then top = y - rh / 2 + total else top = y + total / 2 end
      local f = id("font:" .. E.fontFile(t.font))
      for i, ln in ipairs(lines) do
        local lw = ln[2] * t.squeeze * sx
        local mx = x
        if t.ha == 1 then mx = x - rw / 2 + lw / 2 elseif t.ha == 2 then mx = x + rw / 2 - lw / 2 end
        if ln[1] ~= "" then push(4, host.text(ln[1]), f, mx, top - (i - 0.5) * size, size, t.squeeze * sx / sy, c[1], c[2], c[3], c[4]) end
      end
    end
  end
  local ch = e.children
  if ch then for i = 1, #ch do ui(ch[i], x, y, sx, sy, rot) end end
end

local maprev, maplayers = -1, -1
local function ground()
  local m = E.map
  local n = m.layers and #m.layers or 0
  if m.w > 0 and (m.rev ~= maprev or n ~= maplayers) then
    maprev, maplayers = m.rev, n
    local layers = {}
    for i, l in ipairs(m.layers or {}) do layers[#layers + 1] = l.tile .. "," .. l.atlas .. "," .. l.noise end
    local roads = {}
    for _, r in ipairs(E.roads.list) do
      local pts = {}
      for _, p in ipairs(r) do pts[#pts + 1] = string.format("%.1f %.1f", p[1], p[2]) end
      roads[#roads + 1] = (r.noise or "roadnoise") .. ":" .. table.concat(pts, ",")
    end
    host.map(m.w, m.h, m:GetStringEncode(), table.concat(layers, ";"), table.concat(roads, ";"))
  end
end

-- standing water (Shipwrecked), resent when it changes or the view moves on
local floodrev, floodx, floodz, floodat = -1, 0, 0, 0
local function flood()
  local f = E.flooding
  if not (f and f.layer and host.flood) or f.e.gone then return end
  local x, z = E.center[1], E.center[3]
  if f.rev == floodrev and abs(x - floodx) < 16 and abs(z - floodz) < 16 or abs(E.time - floodat) < 0.1 then return end
  floodrev, floodx, floodz, floodat = f.rev, x, z, E.time
  local x0, y0, n, cells = f:Window(x, z, 48)
  host.flood(string.format("%d %d %d\n%s\n%s", x0, y0, n, f.layer.atlas, f.layer.noise), cells)
end

-- what lies round the ground: a room's shell, or the waves, clouds and leaf shade outside
local function scene(cx, cz)
  local I = E.interior
  local room, rx, rz = I.room()
  if room then
    push(11, id(room.walls), id(room.floor), rx, rz, room.width, room.height, room.depth)
    return
  end
  local b = I.band
  if b and b.tex and b.e and not b.e.gone then push(9, id(b.tex), b.u or 13.5, b.step or 2.5, b.w or 80, b.h or 3.5) end
  local c = I.canopy
  if c.on and c.tex then
    push(12, id(c.tex))
    I.leaves(function(...) push(10, ...) end, cx, cz)
  end
end

return function()
  host.begin()
  local cam = E.cam
  local fx, fy, fz, rx, ry, rz, ux, uy, uz = E.basis()
  -- tints of the three overlay layers; plain snow colours unless the game sets its own
  local oc = E.map.overlayColor or {}
  local c1, c2, c3 = oc[1] or { 0.82, 0.85, 0.90, 1 }, oc[2] or { 0.90, 0.92, 0.96, 1 }, oc[3] or { 0.97, 0.98, 1.0, 1 }
  local a = E.ambient
  local cube = E.cube
  local ingame = inGamePlay and E.map.w > 0
  push(0, ingame and 1 or 0, cam.px, cam.py, cam.pz, fx, fy, fz, rx, ry, rz, ux, uy, uz, cam.fov, a[1], a[2], a[3],
    cube.src and id(cube.src) or 0, cube.dst and id(cube.dst) or 0, cube.lerp or 0, E.time, E.map.overlay or 0, E.map.overlayTex and id(E.map.overlayTex) or 0,
    c1[1], c1[2], c1[3], c1[4], c2[1], c2[2], c2[3], c2[4], c3[1], c3[2], c3[3], c3[4])
  if ingame then
    ground()
    flood()
    local cx, cz = E.center[1], E.center[3]
    for e, l in pairs(E.lights) do
      if e.tr and not e.gone then
        local x, _, z = e.tr:world()
        if not e.asleep and abs(x - cx) < 48 and abs(z - cz) < 48 then local i, k, reach = l:Shape()
          push(6, x, z, l.r, i, l.col[1], l.col[2], l.col[3], k, reach) end
      end
    end
    scene(cx, cz)
    world()
    particles()
  end
  for i = 1, #E.roots do ui(E.roots[i], 0, 0, 1, 1, 0) end
end
