-- Our own replacement for the engine's C++ map generator ("WorldSim").
-- The game's Lua describes a graph of rooms; this lays it out, carves land and hands out tiles.
local floor, sqrt, random, max, min, cos, sin, pi = math.floor, math.sqrt, math.random, math.max, math.min, math.cos, math.sin, math.pi

local W = {}
local S
local ROOM_R, CHILD_R, CHILD_D = 12, 10, 14
-- what each noise placeholder breaks up into (ground ids from constants.lua)
local NOISE = { [119] = { 41, 41, 40, 40 }, [120] = { 33, 33, 40, 40 }, [121] = { 46, 46, 46, 6 }, [122] = { 43, 51, 53 }, [123] = { 4, 31, 31 }, [124] = { 16, 13 }, [125] = { 8, 3, 4, 5, 6, 7 }, [126] = { 16, 17, 13 }, [127] = { 16, 14 } }

function W:ResetAll()
  S = { nodes = {}, order = {}, links = {}, w = 350, h = 350, tiles = {}, owner = {}, reserved = {},
        ca = {}, roads = {}, impass = 1, regions = nil }
end
W:ResetAll()

local function add(parent, id, value, kind)
  local n = { id = id, parent = parent, value = value, kind = kind, children = {}, bg = {}, flags = 0, x = 0, y = 0 }
  S.nodes[id] = n
  S.order[#S.order + 1] = id
  local p = S.nodes[parent]
  if p then p.children[#p.children + 1] = id end
  return n
end

function W:AddChild(parent, id, value, r, g, b, a, kind, internal) add(parent, id, value, kind) end
function W:AddLink(a, b) S.links[#S.links + 1] = { a, b } end
function W:AddExternalLink(a, b) S.links[#S.links + 1] = { a, b, external = true } end
function W:ClearNodeLinks(id)
  for i = #S.links, 1, -1 do
    local l = S.links[i]
    if l[1] == id or l[2] == id then table.remove(S.links, i) end
  end
end
function W:SetNodeType(id, t) local n = S.nodes[id]; if n then n.ntype = t end end
function W:SetSiteFlags(id, f) local n = S.nodes[id]; if n then n.flags = f end end
function W:SetImpassibleTileType(t) S.impass = t end
function W:SetWorldSize(w, h) S.w, S.h = w, h end
function W:GetWorldSize() return S.w, S.h end
function W:LuaPrint(...) if os.getenv("WSLOG") then local t={...}; for i=1,select("#",...) do t[i]=tostring(t[i]) end; io.stderr:write(table.concat(t," "),"\n") end end
function W:ShowDebugItems() end
function W:SeparateIslands() end

local function leaves()
  local out = {}
  for _, id in ipairs(S.order) do
    local n = S.nodes[id]
    if #n.children == 0 and not n.isbg then out[#out + 1] = n end
  end
  return out
end

-- force-directed layout of the room graph, around (0, 0)
local function arrange(rooms)
  local N = #rooms
  local index = {}
  for i, n in ipairs(rooms) do index[n.id] = i end
  local adj = {}
  for i = 1, N do adj[i] = {} end
  local edges = {}
  for _, l in ipairs(S.links) do
    local a, b = index[l[1]], index[l[2]]
    if a and b then
      edges[#edges + 1] = { a, b }
      table.insert(adj[a], b); table.insert(adj[b], a)
    end
  end
  -- radial start from a breadth-first tree keeps branches from tangling
  local seen, depth, angle = {}, {}, {}
  local function place(i, d, a0, a1)
    seen[i] = true; depth[i] = d; angle[i] = (a0 + a1) / 2
    local kids = {}
    for _, j in ipairs(adj[i]) do if not seen[j] then seen[j] = true; kids[#kids + 1] = j end end
    for k, j in ipairs(kids) do
      local s = (a1 - a0) / #kids
      place(j, d + 1, a0 + s * (k - 1), a0 + s * k)
    end
  end
  place(1, 0, 0, 2 * pi)
  for i = 1, N do
    local d, a = depth[i] or random(2, 8), angle[i] or random() * 2 * pi
    rooms[i].x = cos(a) * d * 30 + random() * 4
    rooms[i].y = sin(a) * d * 30 + random() * 4
  end
  local k, temp = 32, 40
  for it = 1, 400 do
    local dx, dy = {}, {}
    for i = 1, N do dx[i], dy[i] = -rooms[i].x * 0.012, -rooms[i].y * 0.012 end
    for i = 1, N do
      local a = rooms[i]
      for j = i + 1, N do
        local b = rooms[j]
        local x, y = a.x - b.x, a.y - b.y
        local d2 = x * x + y * y + 0.01
        if d2 < 14400 then
          local f = k * k / d2
          dx[i], dy[i] = dx[i] + x * f, dy[i] + y * f
          dx[j], dy[j] = dx[j] - x * f, dy[j] - y * f
        end
      end
    end
    for _, e in ipairs(edges) do
      local a, b = rooms[e[1]], rooms[e[2]]
      local x, y = a.x - b.x, a.y - b.y
      local d = sqrt(x * x + y * y)
      local f = d / k * 0.5
      dx[e[1]], dy[e[1]] = dx[e[1]] - x * f, dy[e[1]] - y * f
      dx[e[2]], dy[e[2]] = dx[e[2]] + x * f, dy[e[2]] + y * f
    end
    for i = 1, N do
      local d = sqrt(dx[i] * dx[i] + dy[i] * dy[i]) + 0.001
      local m = min(d, temp)
      rooms[i].x = rooms[i].x + dx[i] / d * m
      rooms[i].y = rooms[i].y + dy[i] / d * m
    end
    temp = max(1.5, temp * 0.99)
  end
end

local function layout(rooms)
  local N = #rooms
  arrange(rooms)
  -- fit into the world
  local x0, x1, y0, y1 = 1e9, -1e9, 1e9, -1e9
  for _, n in ipairs(rooms) do
    x0, x1, y0, y1 = min(x0, n.x), max(x1, n.x), min(y0, n.y), max(y1, n.y)
  end
  -- small worlds (caves) hold many rooms: tighten the spacing to what fits
  local sp = min(22, (S.w - 24) / sqrt(N))
  S.tight = sp / 22
  local margin = S.tight < 1 and 12 or 36
  local sx, sy = (S.w - 2 * margin) / max(1, x1 - x0), (S.h - 2 * margin) / max(1, y1 - y0)
  sx, sy = min(sx, 1.4), min(sy, 1.4)
  for _, n in ipairs(rooms) do
    n.x = (n.x - (x0 + x1) / 2) * sx + S.w / 2
    n.y = (n.y - (y0 + y1) / 2) * sy + S.h / 2
  end
  -- push apart rooms that ended up on top of each other
  for it = 1, S.tight < 1 and 250 or 60 do
    for i = 1, N do
      for j = i + 1, N do
        local a, b = rooms[i], rooms[j]
        local x, y = a.x - b.x, a.y - b.y
        local d = sqrt(x * x + y * y) + 0.001
        if d < sp then
          local p = (sp - d) / d * 0.5
          a.x, a.y, b.x, b.y = a.x + x * p, a.y + y * p, b.x - x * p, b.y - y * p
        end
      end
    end
    for _, n in ipairs(rooms) do
      local e = S.tight < 1 and 7 or 16
      n.x, n.y = max(e, min(S.w - e, n.x)), max(e, min(S.h - e, n.y))
    end
  end
end

-- Shipwrecked: every task is an island. Lay each one out on its own, then scatter the
-- islands over the sea with water between them, enlarging the map if they do not fit.
local function islands(rooms)
  local groups, order = {}, {}
  for _, n in ipairs(rooms) do
    if n.value ~= S.impass and n.kind ~= "blank" then
      local g = groups[n.parent]
      if not g then g = { rooms = {} }; groups[n.parent] = g; order[#order + 1] = g end
      g.rooms[#g.rooms + 1] = n
    else
      n.x, n.y = 2, 2
    end
  end
  for _, g in ipairs(order) do   -- rooms spiral out from the island's centre
    for i, n in ipairs(g.rooms) do
      local r, a = 13 * sqrt(i - 1), i * 2.39996 + random() * 0.4
      n.x, n.y = cos(a) * r, sin(a) * r
    end
    g.r = 13 * sqrt(#g.rooms - 1) + ROOM_R + 4
  end
  table.sort(order, function(a, b) return a.r > b.r end)
  local edge, gap = 44, 14
  while true do
    local placed, ok = {}, true
    for _, g in ipairs(order) do
      local found = false
      for try = 1, 300 do
        local x = edge + g.r + random() * max(0, S.w - 2 * (edge + g.r))
        local y = edge + g.r + random() * max(0, S.h - 2 * (edge + g.r))
        found = x + g.r <= S.w - edge and y + g.r <= S.h - edge
        for _, o in ipairs(placed) do
          if (o.x - x) ^ 2 + (o.y - y) ^ 2 < (o.r + g.r + gap) ^ 2 then found = false; break end
        end
        if found then g.x, g.y = x, y; break end
      end
      if not found then ok = false; break end
      placed[#placed + 1] = g
    end
    if ok then break end
    S.w, S.h = S.w + 25, S.h + 25
    if S.w > 600 then gap = max(4, gap - 4) end
  end
  for _, g in ipairs(order) do
    for _, n in ipairs(g.rooms) do n.x, n.y = n.x + g.x, n.y + g.y end
  end
  S.tight = 1
end

-- Hamlet: the game names the region ("A", "B", ...) each task belongs to. Every region is
-- one connected island floating in the clouds; the rooms between regions stay empty.
local function region(n)
  local p = n
  while p do
    if S.regions[p.id] then return S.regions[p.id] end
    p = S.nodes[p.parent]
  end
end
local function regions(rooms)
  local groups, order = {}, {}
  for _, n in ipairs(rooms) do
    local k = n.value ~= S.impass and n.kind ~= "blank" and (region(n) or n.id == "START" and "A")
    n.region = k or nil
    if k then
      if not groups[k] then groups[k] = { name = k, rooms = {} }; order[#order + 1] = groups[k] end
      table.insert(groups[k].rooms, n)
    else n.x, n.y = 2, 2 end
  end
  for _, g in ipairs(order) do
    -- the parts of a region that hang together only by way of another region
    local tag, first = {}, {}
    local function top(n) while tag[n] ~= n do n = tag[n] end return n end
    for _, n in ipairs(g.rooms) do tag[n] = n end
    for _, l in ipairs(S.links) do
      local a, b = S.nodes[l[1]], S.nodes[l[2]]
      if a and b and tag[a] and tag[b] then tag[top(a)] = top(b) end
    end
    for _, n in ipairs(g.rooms) do
      local t = top(n)
      if not first[1] then first[1] = n
      elseif t ~= top(first[1]) then S.links[#S.links + 1] = { g.rooms[random(#g.rooms)].id, n.id }; 
        local l = S.links[#S.links]
        local a = S.nodes[l[1]]
        if top(a) == t then l[1] = first[1].id end
        tag[t] = top(first[1])
      end
    end
    arrange(g.rooms)
    -- even out the spacing
    local sp = 23
    for it = 1, 400 do
      for i = 1, #g.rooms do
        local a = g.rooms[i]
        a.x, a.y = a.x * 0.994, a.y * 0.994
        for j = i + 1, #g.rooms do
          local b = g.rooms[j]
          local x, y = a.x - b.x, a.y - b.y
          local d = sqrt(x * x + y * y) + 0.001
          if d < sp then
            local p = (sp - d) / d * 0.5
            a.x, a.y, b.x, b.y = a.x + x * p, a.y + y * p, b.x - x * p, b.y - y * p
          end
        end
      end
    end
    g.r = 0
    for _, n in ipairs(g.rooms) do g.r = max(g.r, sqrt(n.x * n.x + n.y * n.y) + ROOM_R + 6) end
  end
  table.sort(order, function(a, b) return a.r > b.r end)
  local edge, gap = 24, 2 * CHILD_D + 2 * CHILD_R + 16   -- between room centres of two regions
  while true do
    local placed, ok = {}, true
    for _, g in ipairs(order) do
      local found = false
      for try = 1, 200 do
        local x, y = edge + random() * (S.w - 2 * edge), edge + random() * (S.h - 2 * edge)
        found = true
        for _, n in ipairs(g.rooms) do
          local nx, ny = n.x + x, n.y + y
          if nx < edge or ny < edge or nx > S.w - edge or ny > S.h - edge then found = false; break end
          for _, o in ipairs(placed) do
            if (o.x - nx) ^ 2 + (o.y - ny) ^ 2 < gap * gap then found = false; break end
          end
          if not found then break end
        end
        if found then
          for _, n in ipairs(g.rooms) do n.x, n.y = n.x + x, n.y + y end
          for _, n in ipairs(g.rooms) do placed[#placed + 1] = n end
          break
        end
      end
      if not found then ok = false; break end
    end
    if ok then break end
    -- start over on a slightly larger map
    for _, g in ipairs(order) do
      local mx, my = 0, 0
      for _, n in ipairs(g.rooms) do mx, my = mx + n.x / #g.rooms, my + n.y / #g.rooms end
      for _, n in ipairs(g.rooms) do n.x, n.y = n.x - mx, n.y - my end
    end
    S.w, S.h = S.w + 25, S.h + 25
  end
  S.tight = 1
end

function W:GenerateVoronoiMap(seed)
  local rooms = leaves()
  if #rooms == 0 then return false end
  if S.regions then regions(rooms) elseif W.islands then islands(rooms) else layout(rooms) end
  for _, n in ipairs(rooms) do
    n.bg = {}
    if n.value ~= S.impass and n.kind ~= "blank" and S.tight >= 1 then
      local a0 = random() * 2 * pi
      for c = 1, 6 do
        local a = a0 + c * pi / 3 + random() * 0.5
        local x, y = n.x + cos(a) * CHILD_D, n.y + sin(a) * CHILD_D
        local free = x > 8 and y > 8 and x < S.w - 8 and y < S.h - 8
        for _, o in ipairs(rooms) do
          if o ~= n and (o.x - x) ^ 2 + (o.y - y) ^ 2 < 144 then free = false; break end
        end
        if free then
          local id = n.id .. ":bg" .. c
          local p = S.nodes[n.parent]
          local child = { id = id, value = (p and p.value) or n.value, children = {}, bg = {}, x = x, y = y, isbg = true, room = n.id, flags = 0 }
          S.nodes[id] = child
          n.bg[#n.bg + 1] = id
        end
      end
    end
  end
  return true
end

local function idx(x, y) return y * S.w + x + 1 end
local function inside(x, y) return x >= 0 and y >= 0 and x < S.w and y < S.h end
local function passable(t) return t and t > 1 and t < 128 and t ~= S.impass end

-- smooth value noise, for ragged coastlines
local function makeNoise()
  local G, g = 9, {}
  local function v(i, j)
    local k = i * 1009 + j
    if not g[k] then g[k] = random() * 2 - 1 end
    return g[k]
  end
  return function(x, y)
    local i, j = floor(x / G), floor(y / G)
    local fx, fy = x / G - i, y / G - j
    fx, fy = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)
    local a = v(i, j) + (v(i + 1, j) - v(i, j)) * fx
    local b = v(i, j + 1) + (v(i + 1, j + 1) - v(i, j + 1)) * fx
    return a + (b - a) * fy
  end
end

local function corridor(a, b, width, noise)
  local x, y = b.x - a.x, b.y - a.y
  local len = sqrt(x * x + y * y)
  for s = 0, floor(len) do
    local t = s / max(1, len)
    local bend = noise and noise(a.x + x * t, a.y + y * t) * 4 or 0
    local cx, cy = a.x + x * t - y / max(1, len) * bend, a.y + y * t + x / max(1, len) * bend
    local own = t < 0.5 and a or b
    for ox = -width, width do
      for oy = -width, width do
        if ox * ox + oy * oy <= width * width + 1 then
          local px, py = floor(cx + ox + 0.5), floor(cy + oy + 0.5)
          if inside(px, py) and not passable(S.tiles[idx(px, py)]) then
            S.tiles[idx(px, py)] = own.value
            S.owner[idx(px, py)] = own.id
          end
        end
      end
    end
  end
end

local function invalidate() S.points, S.area = nil, nil end

function W:ConvertToTileMap()
  local sites = {}
  for _, n in ipairs(leaves()) do
    sites[#sites + 1] = { n = n, r = max(6, ROOM_R * S.tight) }
    for _, c in ipairs(n.bg) do sites[#sites + 1] = { n = S.nodes[c], r = CHILD_R } end
  end
  local nx, ny = makeNoise(), makeNoise()
  for i = 1, S.w * S.h do S.tiles[i] = S.impass; S.owner[i] = false end
  local best = {}
  for _, s in ipairs(sites) do
    local n, reach = s.n, s.r + 7
    for y = max(1, floor(n.y - reach)), min(S.h - 2, floor(n.y + reach)) do
      for x = max(1, floor(n.x - reach)), min(S.w - 2, floor(n.x + reach)) do
        local rough = S.tight < 1 and 2 or 5
        local wx, wy = x + nx(x, y) * rough, y + ny(x, y) * rough
        local d = sqrt((wx - n.x) ^ 2 + (wy - n.y) ^ 2)
        local i = idx(x, y)
        if d <= s.r and (not best[i] or d < best[i]) then
          best[i] = d
          S.tiles[i] = n.value
          S.owner[i] = n.id
        end
      end
    end
  end
  for _, l in ipairs(S.links) do
    local a, b = S.nodes[l[1]], S.nodes[l[2]]
    if a and b and a.value ~= S.impass and b.value ~= S.impass and not (W.islands and a.parent ~= b.parent) and a.region == b.region then
      corridor(a, b, S.tight < 1 and 1 or 3, nx)
    end
  end
  -- "noise" tiles are placeholders the engine turns into a patchwork of real ground
  local patch, detail = makeNoise(), makeNoise()
  for y = 0, S.h - 1 do
    for x = 0, S.w - 1 do
      local i = idx(x, y)
      local t = S.tiles[i]
      if t >= 119 and t < 128 then
        local v = patch(x * 1.3, y * 1.3) + detail(x * 3, y * 3) * 0.35
        local set = NOISE[t]
        local k = floor((v + 0.75) / 1.5 * #set) + 1
        S.tiles[i] = set[max(1, min(#set, k))]
      end
    end
  end
  invalidate()
end

-- join separate land masses to the biggest one
function W:ForceConnectivity()
  for pass = 1, (W.islands or S.regions) and 0 or 40 do
    local comp, comps = {}, {}
    for i = 1, S.w * S.h do
      if not comp[i] and passable(S.tiles[i]) then
        local c, stack = { cells = { i } }, { i }
        comp[i] = c
        while #stack > 0 do
          local p = table.remove(stack)
          local x, y = (p - 1) % S.w, floor((p - 1) / S.w)
          for d = 1, 4 do
            local qx = x + (d == 1 and 1 or d == 2 and -1 or 0)
            local qy = y + (d == 3 and 1 or d == 4 and -1 or 0)
            if inside(qx, qy) then
              local q = idx(qx, qy)
              if not comp[q] and passable(S.tiles[q]) then
                comp[q] = c; stack[#stack + 1] = q; c.cells[#c.cells + 1] = q
              end
            end
          end
        end
        comps[#comps + 1] = c
      end
    end
    table.sort(comps, function(a, b) return #a.cells > #b.cells end)
    if #comps <= 1 then break end
    local main, other = comps[1], comps[2]
    local bd, ba, bb = 1e18
    for i = 1, #other.cells, max(1, floor(#other.cells / 80)) do
      local p = other.cells[i]
      local x, y = (p - 1) % S.w, floor((p - 1) / S.w)
      for j = 1, #main.cells, max(1, floor(#main.cells / 800)) do
        local q = main.cells[j]
        local u, v = (q - 1) % S.w, floor((q - 1) / S.w)
        local d = (x - u) ^ 2 + (y - v) ^ 2
        if d < bd then bd, ba, bb = d, { x = x, y = y, id = S.owner[p], value = S.tiles[p] }, { x = u, y = v, id = S.owner[q], value = S.tiles[q] } end
      end
    end
    corridor(ba, bb, 2)
  end
  invalidate()
end

local function buildPoints()
  if S.points then return end
  S.points = {}
  for i = 1, S.w * S.h do
    local o = S.owner[i]
    if o then
      local t = S.points[o]
      if not t then t = {}; S.points[o] = t end
      t[#t + 1] = i
    end
  end
end

local function cellsOf(id, out)
  buildPoints()
  out = out or {}
  local n = S.nodes[id]
  if n and #n.children > 0 then
    for _, c in ipairs(n.children) do
      cellsOf(c, out)
      for _, b in ipairs(S.nodes[c].bg) do cellsOf(b, out) end
    end
  else
    for _, i in ipairs(S.points[id] or {}) do out[#out + 1] = i end
  end
  return out
end

function W:GetPointsForSite(id)
  local cells = {}
  -- a land room does not scatter its scenery over tiles the sea has since taken
  local node = S.nodes[id]
  local dry = W.islands and node and W:IsLand(node.value)
  for _, i in ipairs(cellsOf(id)) do
    if not S.reserved[i] and passable(S.tiles[i]) and not (dry and not W:IsLand(S.tiles[i])) then cells[#cells + 1] = i end
  end
  for i = #cells, 2, -1 do
    local j = random(i)
    cells[i], cells[j] = cells[j], cells[i]
  end
  local xs, ys, ts = {}, {}, {}
  for k, i in ipairs(cells) do
    xs[k], ys[k], ts[k] = (i - 1) % S.w, floor((i - 1) / S.w), S.ca[i] or S.tiles[i]
  end
  return xs, ys, ts
end

function W:GetChildrenForSite(id) return S.nodes[id] and S.nodes[id].bg or nil end
function W:GetSiteArea(id)
  local n = S.nodes[id]
  if S.regions and n and not n.region and #n.children == 0 then return 100 end   -- empty space has room enough
  return #cellsOf(id)
end
function W:GetSite(id) local n = S.nodes[id]; return n and n.x or 0, n and n.y or 0 end
function W:GetSiteCentroid(id)
  local n = S.nodes[id]
  return floor((n and n.x or 0) + 0.5), floor((n and n.y or 0) + 0.5)
end
function W:GetSitePolygon(id)
  local n = S.nodes[id]
  local xs, ys = {}, {}
  for k = 1, 8 do
    xs[k], ys[k] = n.x + cos(k * pi / 4) * ROOM_R, n.y + sin(k * pi / 4) * ROOM_R
  end
  return xs, ys
end
function W:PointInSite(id, x, y) local n = S.nodes[id]; return n ~= nil and (n.x - x) ^ 2 + (n.y - y) ^ 2 < ROOM_R * ROOM_R end

function W:SetTile(x, y, t)
  x, y = floor(x + 0.5), floor(y + 0.5)
  if inside(x, y) and t then S.tiles[idx(x, y)] = t end
end
function W:GetVisualTileAtPosition(x, y)
  x, y = floor(x + 0.5), floor(y + 0.5)
  if not inside(x, y) then return S.impass end
  return S.tiles[idx(x, y)]
end
function W:ReserveTile(x, y)
  x, y = floor(x + 0.5), floor(y + 0.5)
  if inside(x, y) then S.reserved[idx(x, y)] = true end
end

-- find a free square for a set piece; returns its bottom-left tile
function W:ReserveSpace(id, half, start_mask, fill_mask, position, tiles, extra)
  if type(tiles) == "number" then tiles = extra end   -- Shipwrecked adds a border argument
  local side = floor(half * 2 + 0.5)
  if side < 1 then side = 1 end
  local n = S.nodes[id]
  if not n then return nil end
  local own = {}
  for _, i in ipairs(cellsOf(id)) do own[i] = true end
  local overwrite = tiles ~= nil
  local function fits(x0, y0, strict)
    for u = 0, side - 1 do
      for v = 0, side - 1 do
        local x, y = x0 + u, y0 + v
        if x < 1 or y < 1 or x >= S.w - 1 or y >= S.h - 1 then return false end
        local i = idx(x, y)
        if S.reserved[i] then return false end
        if strict >= 1 and not passable(S.tiles[i]) then return false end
        if strict >= 2 and not own[i] then return false end
      end
    end
    return true
  end
  local bx, by
  for _, strict in ipairs(overwrite and { 2, 1, 0 } or { 2, 1 }) do
    local bestd = 1e18
    for r = 0, 40, 2 do
      for x = floor(n.x) - r, floor(n.x) + r, 2 do
        for y = floor(n.y) - r, floor(n.y) + r, 2 do
          if max(math.abs(x - floor(n.x)), math.abs(y - floor(n.y))) >= r - 1 then
            local x0, y0 = x - floor(side / 2), y - floor(side / 2)
            if fits(x0, y0, strict) then
              local d = (x - n.x) ^ 2 + (y - n.y) ^ 2 + (position == 1 and 0 or random() * 40)
              if d < bestd then bestd, bx, by = d, x0, y0 end
            end
          end
        end
      end
      if bx then break end
    end
    if bx then break end
  end
  if not bx then return nil end
  for row = 0, side - 1 do
    for col = 0, side - 1 do
      -- tile list runs x first, then y, both increasing (matches how object_layout.lua places the objects)
      local x, y = bx + row, by + col
      local i = idx(x, y)
      S.reserved[i] = true
      local t = tiles and tiles[row * side + col + 1]
      if t and t ~= 0 then S.tiles[i] = t end
    end
  end
  return bx, by
end

function W:DrawCellLine(a, b, kind, tile)
  a, b = S.nodes[a], S.nodes[b]
  if not a or not b then return end
  local x, y = b.x - a.x, b.y - a.y
  local len = sqrt(x * x + y * y)
  for s = 0, floor(len) do
    W:SetTile(a.x + x * s / max(1, len), a.y + y * s / max(1, len), tile)
  end
end

-- Cavern floors: regions grow outward from seed tiles. A tile's type is the growth
-- step that reached it plus 2; the room's table of layers is indexed by type - 1.
function W:RunCA(id, iterations, seed_mode, points)
  local cells = cellsOf(id)
  local mine = {}
  for _, i in ipairs(cells) do mine[i] = true; S.ca[i] = 100 end
  if #cells == 0 then return end
  local function around(i)
    local x, y = (i - 1) % S.w, floor((i - 1) / S.w)
    return { x > 0 and i - 1 or 0, x < S.w - 1 and i + 1 or 0, y > 0 and i - S.w or 0, y < S.h - 1 and i + S.w or 0 }
  end
  local front = {}
  if seed_mode == CA_SEED_MODE.SEED_WALLS then
    for _, i in ipairs(cells) do
      for _, j in ipairs(around(i)) do if not mine[j] then front[#front + 1] = i; break end end
    end
  elseif seed_mode == CA_SEED_MODE.SEED_RANDOM then
    for k = 1, max(1, points or 1) do front[k] = cells[random(#cells)] end
  else
    local cx, cy = self:GetSiteCentroid(id)
    local best, bd
    for _, i in ipairs(cells) do
      local d = ((i - 1) % S.w - cx) ^ 2 + (floor((i - 1) / S.w) - cy) ^ 2
      if not bd or d < bd then best, bd = i, d end
    end
    front[1] = best
  end
  for _, i in ipairs(front) do S.ca[i] = 2 end
  for step = 1, iterations or 4 do
    local grown = {}
    for _, i in ipairs(front) do
      for _, j in ipairs(around(i)) do
        if mine[j] and S.ca[j] == 100 then
          if random() < 0.7 then S.ca[j] = step + 2; grown[#grown + 1] = j else grown[#grown + 1] = i end
        end
      end
    end
    front = grown
  end
end

local STEPS = { { 0, 1, 1, 4 }, { 1, 0, 2, 8 }, { 0, -1, 4, 1 }, { -1, 0, 8, 2 } }   -- dx, dy, exit, exit seen from there
-- random spanning tree over the cells of a grid for which open(x, y) holds
local function carve(open, sx, sy)
  local exits, stack = { [sx * 4096 + sy] = 0 }, { { sx, sy } }
  while #stack > 0 do
    local c = stack[#stack]
    local choices = {}
    for _, d in ipairs(STEPS) do
      local x, y = c[1] + d[1], c[2] + d[2]
      if not exits[x * 4096 + y] and open(x, y) then choices[#choices + 1] = { x, y, d } end
    end
    if #choices == 0 then
      stack[#stack] = nil
    else
      local n = choices[random(#choices)]
      local from, to = c[1] * 4096 + c[2], n[1] * 4096 + n[2]
      exits[from] = exits[from] + n[3][3]
      exits[to] = n[3][4]
      stack[#stack + 1] = { n[1], n[2] }
    end
  end
  return exits
end
-- the biggest connected group of grid cells that lie mostly inside the given rooms
local function gridOver(nodes, size)
  local mine = {}
  local x0, y0, x1, y1 = S.w, S.h, 0, 0
  for _, id in ipairs(nodes) do
    for _, i in ipairs(cellsOf(id)) do
      mine[i] = true
      local x, y = (i - 1) % S.w, floor((i - 1) / S.w)
      x0, y0, x1, y1 = min(x0, x), min(y0, y), max(x1, x), max(y1, y)
    end
  end
  local cells = {}
  for gx = 0, floor((x1 - x0) / size) do
    for gy = 0, floor((y1 - y0) / size) do
      local n = 0
      for x = x0 + gx * size, x0 + gx * size + size - 1 do
        for y = y0 + gy * size, y0 + gy * size + size - 1 do
          if inside(x, y) and mine[idx(x, y)] then n = n + 1 end
        end
      end
      if n >= size * size * 0.4 then cells[gx * 4096 + gy] = { gx, gy } end
    end
  end
  local seen, biggest = {}, {}
  for k, c in pairs(cells) do
    if not seen[k] then
      local group, q = {}, { c }
      seen[k] = true
      while #q > 0 do
        local v = table.remove(q)
        group[#group + 1] = v
        for _, d in ipairs(STEPS) do
          local k2 = (v[1] + d[1]) * 4096 + v[2] + d[2]
          if cells[k2] and not seen[k2] then seen[k2] = true; q[#q + 1] = cells[k2] end
        end
      end
      if #group > #biggest then biggest = group end
    end
  end
  table.sort(biggest, function(a, b) return a[1] * 4096 + a[2] < b[1] * 4096 + b[2] end)
  return biggest, x0, y0
end

-- ruins: a maze of 8x8 rooms. Returns each room's corner and its exits (negative: a boss room)
function W:GetPointsForMetaMaze(nodes)
  local group, x0, y0 = gridOver(nodes, 8)
  if #group == 0 then return {}, {}, {} end
  local open = {}
  for _, c in ipairs(group) do open[c[1] * 4096 + c[2]] = true end
  local exits = carve(function(x, y) return open[x * 4096 + y] end, group[1][1], group[1][2])
  local xs, ys, ts, ends = {}, {}, {}, {}
  for _, c in ipairs(group) do
    local e = exits[c[1] * 4096 + c[2]]
    if e and e > 0 then
      local n = #xs + 1
      -- object_layout places tiles at corner + 1, so back up by one
      xs[n], ys[n], ts[n] = x0 + c[1] * 8 - 1, y0 + c[2] * 8, e
      if e == 1 or e == 2 or e == 4 or e == 8 then ends[#ends + 1] = n end
    end
  end
  for _ = 1, min(2, #ends) do
    local k = table.remove(ends, random(#ends))
    ts[k] = -ts[k]
  end
  return xs, ys, ts
end

-- the labyrinth: corridors three tiles wide between one-tile walls of void.
-- Dead ends are returned with type 0, where the game puts its chests.
function W:RunMaze(_, _, nodes)
  local group, x0, y0 = gridOver(nodes, 4)
  if #group == 0 then return {}, {}, {} end
  local open = {}
  for _, c in ipairs(group) do open[c[1] * 4096 + c[2]] = true end
  local exits = carve(function(x, y) return open[x * 4096 + y] end, group[1][1], group[1][2])
  local xs, ys, ts, ends = {}, {}, {}, {}
  local function wall(x, y) if inside(x, y) and not S.reserved[idx(x, y)] then S.tiles[idx(x, y)] = S.impass end end
  for _, c in ipairs(group) do
    local e = exits[c[1] * 4096 + c[2]]
    if e then
      local bx, by = x0 + c[1] * 4, y0 + c[2] * 4
      local north, east = e % 2 == 1, floor(e / 2) % 2 == 1
      wall(bx + 3, by + 3)
      for k = 0, 2 do
        if not north and open[c[1] * 4096 + c[2] + 1] then wall(bx + k, by + 3) end
        if not east and open[(c[1] + 1) * 4096 + c[2]] then wall(bx + 3, by + k) end
      end
      if e == 1 or e == 2 or e == 4 or e == 8 then ends[#ends + 1] = { bx + 1, by + 1 } end
    end
  end
  for k = 1, min(3, #ends) do
    local c = table.remove(ends, random(#ends))
    xs[k], ys[k], ts[k] = c[1], c[2], 0
  end
  invalidate()
  return xs, ys, ts
end

function W:DetectDisconnect() return 0 end
function W:GetWormholes() return nil end
function W:GetWormholesExtra() return {}, {}, {}, {} end
function W:SetRoadParameters() end

-- roads: walk the room graph from the start to a few far-away rooms
function W:DrawRoads()
  S.roads = {}
  local adj, start = {}, nil
  local function ok(n) return n and n.value ~= S.impass and math.floor(n.flags / 4) % 2 == 0 end
  for _, l in ipairs(S.links) do
    local a, b = S.nodes[l[1]], S.nodes[l[2]]
    if ok(a) and ok(b) then
      adj[a] = adj[a] or {}; adj[b] = adj[b] or {}
      table.insert(adj[a], b); table.insert(adj[b], a)
    end
  end
  for _, id in ipairs(S.order) do
    local n = S.nodes[id]
    if adj[n] and (id == "START" or not start) then start = n end
  end
  if not start then return end
  local prev, q, depth = { [start] = false }, { start }, { [start] = 0 }
  local h = 1
  while q[h] do
    local n = q[h]; h = h + 1
    for _, m in ipairs(adj[n]) do
      if prev[m] == nil then prev[m] = n; depth[m] = depth[n] + 1; q[#q + 1] = m end
    end
  end
  local used = {}
  for k = #q, 1, -1 do
    if #S.roads >= 4 then break end
    local path, n, fresh = {}, q[k], 0
    while n do
      table.insert(path, 1, n)
      if used[n] then break end
      fresh = fresh + 1
      n = prev[n] or nil
    end
    if fresh >= 4 then
      for _, p in ipairs(path) do used[p] = true end
      local xs, ys = {}, {}
      for i = 1, #path - 1 do
        local p0, p1, p2, p3 = path[max(1, i - 1)], path[i], path[i + 1], path[min(#path, i + 2)]
        for s = 0, 7 do
          local t = s / 8
          local t2, t3 = t * t, t * t * t
          local function cr(a, b, c, d) return 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3) end
          xs[#xs + 1] = cr(p0.x, p1.x, p2.x, p3.x)
          ys[#ys + 1] = cr(p0.y, p1.y, p2.y, p3.y)
        end
      end
      xs[#xs + 1], ys[#ys + 1] = path[#path].x, path[#path].y
      S.roads[#S.roads + 1] = { xs, ys, #S.roads == 0 and 3 or 1 }
    end
  end
end

function W:GetRoad(i)
  local r = S.roads[i + 1]
  if not r then return #S.roads, 1, {}, {} end
  return #S.roads, r[3], r[1], r[2]
end

-- one byte per tile; our engine reads the same format back
function W:GetEncodedMap()
  local out, chunk = {}, {}
  for i = 1, S.w * S.h do
    chunk[#chunk + 1] = string.char(S.tiles[i] % 256)
    if #chunk == 4096 then out[#out + 1] = table.concat(chunk); chunk = {} end
  end
  out[#out + 1] = table.concat(chunk)
  return table.concat(out), "", ""
end

-- ---- the sea
local function iswater(t) return t == 52 or t == 48 or (t ~= nil and t >= 55 and t <= 64) end
function W:IsWater(t) return iswater(t) end
function W:IsLand(t) return t ~= nil and t > 1 and t < 119 and t ~= 50 and not iswater(t) end
function W:IsShore(t) return t == 58 or t == 60 or t == 61 or t == 63 end
function W:GetTile(x, y)
  x, y = floor(x + 0.5), floor(y + 0.5)
  if not inside(x, y) then return 1 end
  return S.tiles[idx(x, y)]
end
function W:IsTileReserved(x, y)
  x, y = floor(x + 0.5), floor(y + 0.5)
  return inside(x, y) and S.reserved[idx(x, y)] or false
end
function W:AddIslandRegionMapping(task, letter) S.regions = S.regions or {}; S.regions[task] = letter end
function W:DeleteSpecifiedTiles() end   -- regions are laid out apart, so nothing touches

-- Perlin noise, 0..1
local perm = {}
local function hash(i, j, k)
  local n = (i * 374761393 + j * 668265263 + k * 1274126177) % 2147483647
  local h = perm[n]
  if not h then h = random(0, 15); perm[n] = h end
  return h
end
function W.perlin(x, y, z)
  z = z or 0
  local i, j, k = floor(x), floor(y), floor(z)
  local fx, fy, fz = x - i, y - j, z - k
  local function grad(a, b, c)
    local h, u, v, w = hash(i + a, j + b, k + c), fx - a, fy - b, fz - c
    local p = h < 8 and u or v
    local q = h < 4 and v or ((h == 12 or h == 14) and u or w)
    return (h % 2 == 0 and p or -p) + (floor(h / 2) % 2 == 0 and q or -q)
  end
  local function fade(t) return t * t * t * (t * (t * 6 - 15) + 10) end
  local function mix(a, b, t) return a + (b - a) * t end
  local u, v, w = fade(fx), fade(fy), fade(fz)
  local r = mix(mix(mix(grad(0, 0, 0), grad(1, 0, 0), u), mix(grad(0, 1, 0), grad(1, 1, 0), u), v),
    mix(mix(grad(0, 0, 1), grad(1, 0, 1), u), mix(grad(0, 1, 1), grad(1, 1, 1), u), v), w)
  return max(0, min(1, r * 0.5 + 0.5))
end

-- a grey map (each tile's level by its ground type) blurred with a Gaussian
function W:GenerateBlendedMap(size, sigma, levels, default)
  local value = {}
  for _, l in ipairs(levels) do value[l[1]] = l[2] end
  local half, kernel, total = floor(size / 2), {}, 0
  for i = -half, half do
    kernel[i] = math.exp(-i * i / (2 * sigma * sigma))
    total = total + kernel[i]
  end
  local w, h = S.w, S.h
  local a, b, out = {}, {}, {}
  for i = 1, w * h do a[i] = value[S.tiles[i]] or default or 0 end
  for y = 0, h - 1 do
    for x = 0, w - 1 do
      local s = 0
      for o = -half, half do s = s + kernel[o] * a[y * w + min(w - 1, max(0, x + o)) + 1] end
      b[y * w + x + 1] = s / total
    end
  end
  for y = 0, h - 1 do
    for x = 0, w - 1 do
      local s = 0
      for o = -half, half do s = s + kernel[o] * b[min(h - 1, max(0, y + o)) * w + x + 1] end
      out[y * w + x] = s / total
    end
  end
  return out, w, h
end

W._state = function() return S end
return W
