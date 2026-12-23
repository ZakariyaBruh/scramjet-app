-- Our own implementation of the Don't Starve engine layer (the parts the game's Lua calls).
-- Original code: it contains nothing from the game. "host" supplies storage, sound, input and worldgen.
local host, INDEX, ROOT = ...
local floor, sqrt, min, max, abs, cos, sin, atan2, pi, tan = math.floor, math.sqrt, math.min, math.max, math.abs, math.cos, math.sin, math.atan2, math.pi, math.tan
local unpack = unpack

local E = { tick = 0, dt = 1 / 30, time = 0, missing = {}, screen = { w = 1280, h = 720 } }
local ents = {}            -- guid -> engine entity
local nextguid = 100000
E.ents = ents

-- anything we have not written yet becomes a logged no-op instead of a crash
local function class(name)
  local c = {}
  c.__index = c
  setmetatable(c, { __index = function(_, k)
    if type(k) ~= "string" or not k:match("^%u") then return nil end   -- fields stay nil; only methods get stubbed
    local key = name .. ":" .. k
    local f = function() E.missing[key] = (E.missing[key] or 0) + 1 end
    rawset(c, k, f)
    return f
  end })
  return c
end
local function noop() end
local function quiet(c, names) for n in names:gmatch("%S+") do c[n] = noop end end

------------------------------------------------------------------ spatial hash
local CELL = 16
local grid = {}
local function cellkey(x, z) return floor(x / CELL) * 65536 + floor(z / CELL) end
local function ungrid(e)
  if e.cell then
    local c = grid[e.cell]
    if c then c[e] = nil; if not next(c) then grid[e.cell] = nil end end
    e.cell = nil
  end
end
local function regrid(e)
  local x, _, z = e.tr:world()
  if x ~= x or z ~= z or abs(x) > 1e6 or abs(z) > 1e6 then return end
  local k = cellkey(x, z)
  if k ~= e.cell then
    ungrid(e)
    local c = grid[k]
    if not c then c = {}; grid[k] = c end
    c[e] = true
    e.cell = k
  end
  if e.children then for _, ch in ipairs(e.children) do if ch.tr then regrid(ch) end end end
end
local function near(x, z, r, out)
  local n = #out
  for i = floor((x - r) / CELL), floor((x + r) / CELL) do
    for j = floor((z - r) / CELL), floor((z + r) / CELL) do
      local c = grid[i * 65536 + j]
      if c then for e in pairs(c) do n = n + 1; out[n] = e end end
    end
  end
  return out
end

------------------------------------------------------------------ Transform
local Transform = class("Transform")
-- A world holds tens of thousands of these, so usual values live in the class and an
-- object only stores what differs; NONE stands in for lists nobody has filled yet.
local NONE = {}
local function defaults(c, t) for k, v in pairs(t) do rawset(c, k, v) end end
defaults(Transform, { x = 0, y = 0, z = 0, rot = 0, sx = 1, sy = 1, sz = 1, faces = 1 })
local function newTransform(e) return setmetatable({ e = e }, Transform) end
function Transform:world()
  local p = self.e.parent
  if p and p.tr then
    local x, y, z = p.tr:world()
    return x + self.x, y + self.y, z + self.z
  end
  return self.x, self.y, self.z
end
function Transform:SetPosition(x, y, z)
  if type(x) == "table" then x, y, z = x.x, x.y, x.z end
  self.x, self.y, self.z = x or 0, y or 0, z or 0
  regrid(self.e)
end
function Transform:GetWorldPosition() return self:world() end
function Transform:GetLocalPosition() return self.x, self.y, self.z end
Transform.GetPosition = Transform.GetLocalPosition
function Transform:SetRotation(r) self.rot = r or 0 end
function Transform:GetRotation() return self.rot end
function Transform:SetScale(x, y, z) self.sx, self.sy, self.sz = x or 1, y or x or 1, z or x or 1 end
function Transform:GetScale() return self.sx, self.sy, self.sz end
function Transform:SetNoFaced() self.faces = 1 end
function Transform:SetTwoFaced() self.faces = 2 end
function Transform:SetFourFaced() self.faces = 4 end
function Transform:SetSixFaced() self.faces = 6 end
function Transform:SetEightFaced() self.faces = 8 end
function Transform:UpdateTransform() end
quiet(Transform, "SetVAnchor SetHAnchor SetScaleMode SetMaxPropUpscale")

------------------------------------------------------------------ AnimState
local animating = {}       -- entities whose one-shot animation has not finished yet
local AnimState = class("AnimState")
defaults(AnimState, { t = 0, speed = 1, loop = false, paused = false, queue = NONE, hidden = NONE, override = NONE, sort = 0, layer = 3, final = 0 })
local function newAnimState(e) return setmetatable({ e = e }, AnimState) end
local function own(self, list) if self[list] == NONE then self[list] = {} end return self[list] end
local banks = {}
local function bankData(name)
  if not name then return nil end
  local b = banks[name]
  if b == nil then
    local f = INDEX.anims[name:lower()]
    b = f and f() or false
    banks[name] = b
  end
  return b
end
local function hsh(s) return type(s) == "string" and s:lower() or s end
function AnimState:info()
  local b = bankData(self.bank)
  return b and self.anim and b[self.anim:lower()]
end
function AnimState:length()
  local i = self:info()
  if i and i[2] > 0 then return i[1] / i[2] end
  return 0.001
end
local function watch(a)
  if not a.loop and not a.paused and a.anim then animating[a.e] = true; a.done = false end
end
function AnimState:SetBank(b) self.bank = b end
function AnimState:SetBuild(b) self.build, self.spec = b, nil end
function AnimState:GetBuild() return self.build end
function AnimState:PlayAnimation(name, loop)
  if type(name) == "number" then name = tostring(name) end   -- Lua's C side takes either
  self.anim, self.loop, self.t, self.queue, self.paused = name, loop and true or false, 0, NONE, false
  self.done = false
  self.t0 = E.time
  if self.loop then animating[self.e] = nil else watch(self) end
end
function AnimState:PushAnimation(name, loop)
  if type(name) == "number" then name = tostring(name) end
  if loop == nil then loop = true end
  if not self.anim then return self:PlayAnimation(name, loop) end
  local q = own(self, "queue")
  q[#q + 1] = { name, loop }
  if self.loop then
    -- a queued clip takes over when the current loop comes round
    self.loop = false
    local len = self:length()
    self.t = self.t % len
    watch(self)
  elseif self.done then
    animating[self.e] = true
    self.done = false
  end
end
function AnimState:IsCurrentAnimation(n) return self.anim == n end
function AnimState:AnimDone() return not self.loop and self.t >= self:length() end
-- length of any clip of this bank, playing or not
function AnimState:GetTotalTime(name)
  local b = bankData(self.bank)
  local i = b and name and b[name:lower()] or not name and self:info()
  return i and i[2] > 0 and i[1] / i[2] or 0
end
function AnimState:GetPercent()
  if self.loop and not self.paused then return self:GetCurrentAnimationTime() % self:length() / self:length() end
  return min(self.t / self:length(), 1)
end
function AnimState:GetCurrentAnimationLength() return self:length() end
function AnimState:GetCurrentAnimationTime() if self.loop and not self.paused then return (E.time - (self.t0 or 0)) * self.speed end return self.t end
function AnimState:SetTime(t) self.t = t; self.t0 = E.time - t; if not self.loop and t < self:length() then watch(self) end end
function AnimState:SetPercent(name, p)
  self.anim, self.loop, self.queue, self.paused = name, false, NONE, true
  self.t = self:length() * (p or 0)
  animating[self.e] = nil
end
function AnimState:Pause() self.paused = true end
function AnimState:Resume() self.paused = false; watch(self) end
function AnimState:SetDeltaTimeMultiplier(m) self.speed = m end
function AnimState:Show(s) if self.hidden ~= NONE then self.hidden[hsh(s)] = nil end self.spec = nil end
function AnimState:Hide(s) own(self, "hidden")[hsh(s)] = true; self.spec = nil end
function AnimState:OverrideSymbol(sym, build, src)
  -- a picture sheet instead of a build: the picture itself goes where the symbol was
  if type(build) == "string" and build:find("%.xml$") then src = tostring(src) else src = hsh(src) end
  own(self, "override")[hsh(sym)] = { build, src }
  self.spec = nil
end
function AnimState:ClearOverrideSymbol(sym) if self.override ~= NONE then self.override[hsh(sym)] = nil end self.spec = nil end
function AnimState:ClearAllOverrideSymbols() self.override = NONE; self.spec = nil end
function AnimState:AddOverrideBuild(b) self.spec = nil; self.extra = self.extra or {}; self.extra[#self.extra + 1] = b end
function AnimState:ClearOverrideBuild(b)
  self.spec = nil
  if not self.extra then return end
  for i = #self.extra, 1, -1 do if self.extra[i] == b then table.remove(self.extra, i) end end
end
function AnimState:SetMultColour(r, g, b, a) self.mult = { r, g, b, a } end
function AnimState:GetMultColour() local m = self.mult; if m then return m[1], m[2], m[3], m[4] end return 1, 1, 1, 1 end
AnimState.GetMultColourRaw = AnimState.GetMultColour
function AnimState:OverrideMultColour(r, g, b, a) self.mult = r and { r, g, b, a } or nil end
function AnimState:OverrideShade(s) self.shade = s end   -- under a tree or an umbrella
function AnimState:SetHighlightColour(r, g, b, a) self.add = r and { r, g, b, a } or nil end
function AnimState:SetAddColour(r, g, b, a) self.add = { r, g, b, a } end
function AnimState:GetAddColour() local m = self.add; if m then return m[1], m[2], m[3], m[4] end return 0, 0, 0, 0 end
function AnimState:SetSortOrder(n) self.sort = n end
function AnimState:SetLayer(n) self.layer = n end
function AnimState:SetFinalOffset(n) self.final = n end
function AnimState:SetOrientation(n) self.orient = n end
function AnimState:SetScale(x, y) self.sx, self.sy = x, y end
-- offsets are in art pixels, y pointing down
function AnimState:GetSymbolPosition(sym, ox, oy)
  local tr = self.e.tr
  if not tr then return 0, 0, 0 end
  local x, y, z = tr:world()
  local r = TheCamera and TheCamera:GetRightVec()
  local side = (ox or 0) / 150
  return x + (r and r.x * side or 0), y - (oy or 0) / 150, z + (r and r.z * side or 0)
end
-- 0 right, 1 up, 2 left, 3 down, as seen on the screen (matches how the page picks a side to draw)
function AnimState:GetCurrentFacing()
  local tr = self.e.tr
  if not tr then return 0 end
  local fx, _, fz, rx, _, rz = E.basis()
  local r, l = tr.rot * pi / 180, sqrt(fx * fx + fz * fz)
  local dx, dz = cos(r), -sin(r)
  return floor(atan2((dx * fx + dz * fz) / l, dx * rx + dz * rz) / pi * 2 + 0.5) % 4
end
function AnimState:GetHasBloom() return false end
function AnimState:GetDesaturation() return 0 end
-- flames and other glowing art are not darkened by the night
function AnimState:SetBloomEffectHandle() self.bloom = true end
function AnimState:ClearBloomEffectHandle() self.bloom = nil end
function AnimState:SetLightOverride(v) self.glow = v end
quiet(AnimState, "SetRayTestOnBB SetErosionParams SetDesaturation SetSepia SetFilmGrainStrength SetFilmGrainScale SetErosionTexture SetClickable Shake SetVAnchor SetHAnchor SetScaleMode MoveToBack MoveTo ScaleTo ForceStopWallUpdating ForceStartWallUpdating")

local function updateAnims(dt)
  local fired = {}
  for e in pairs(animating) do
    local a = e.anim
    if not a or e.gone then animating[e] = nil
    elseif not a.paused then
      a.t = a.t + dt * a.speed
      if a.t >= a:length() then
        local q = table.remove(a.queue, 1)
        if q then
          a.anim, a.loop, a.t, a.t0 = q[1], q[2], 0, E.time
          if a.loop then animating[e] = nil end
          fired[#fired + 1] = { e, false }
        else
          animating[e] = nil
          a.done = true
          fired[#fired + 1] = { e, true }
        end
      end
    end
  end
  -- events run after the sweep because handlers start new animations
  for _, f in ipairs(fired) do
    local inst = Ents[f[1].guid]
    if inst and not f[1].asleep then
      inst:PushEvent("animover")
      if f[2] then inst:PushEvent("animqueueover") end
    end
  end
end
-- looping clips advance lazily, so idle scenery costs nothing


------------------------------------------------------------------ Physics
local moving = {}
local wide = {}       -- things too big for the neighbour search below
local Physics = class("Physics")
defaults(Physics, { mass = 0, r = 0.5, h = 1, group = 0, mask = 0, vx = 0, vy = 0, vz = 0, active = true, collides = true, damping = 0, friction = 0.5, rest = 0 })
local function newPhysics(e) return setmetatable({ e = e }, Physics) end
local function stir(p) if p.active then moving[p.e] = true end end
function Physics:SetMass(m) self.mass = m end
function Physics:GetMass() return self.mass end
function Physics:SetRadius(r) self.r = r end
function Physics:SetCylinder(r, h) self.r, self.h = r, h end
function Physics:SetCapsule(r, h) self.r, self.h = r, h end
function Physics:SetSphere(r) self.r = r end
-- half sizes along x and z (the middle number is the height)
function Physics:SetRectangle(a, h, c)
  self.box = { a, c or 1 }
  self.r = sqrt(a * a + (c or 1) ^ 2)
  if self.r > 2.5 then wide[self.e] = true end
end
function Physics:GetRadius() return self.r end
function Physics:SetCollisionGroup(g) self.group = g end
function Physics:GetCollisionGroup() return self.group end
function Physics:CollidesWith(g) if floor(self.mask / g) % 2 == 0 then self.mask = self.mask + g end end
function Physics:ClearCollisionMask() self.mask = 0 end
function Physics:ClearCollidesWith(g) if floor(self.mask / g) % 2 == 1 then self.mask = self.mask - g end end
function Physics:SetCollides(c) self.collides = c end
function Physics:SetMotorVel(x, y, z) self.motor = { x or 0, y or 0, z or 0 }; stir(self) end
function Physics:SetMotorVelOverride(x, y, z) self.over = { x or 0, y or 0, z or 0 }; stir(self) end
function Physics:ClearMotorVelOverride() self.over = nil end
function Physics:GetMotorVel() local m = self.over or self.motor; if m then return m[1], m[2], m[3] end return 0, 0, 0 end
function Physics:GetMotorSpeed() local m = self.over or self.motor; return m and m[1] or 0 end
function Physics:SetVel(x, y, z) self.vx, self.vy, self.vz = x or 0, y or 0, z or 0; stir(self) end
function Physics:GetVelocity() return self.vx, self.vy, self.vz end
function Physics:Stop() self.motor, self.over = nil, nil; self.vx, self.vy, self.vz = 0, 0, 0 end
function Physics:SetActive(a) self.active = a; if not a then moving[self.e] = nil end end
function Physics:IsActive() return self.active end
function Physics:SetDamping(d) self.damping = d end
function Physics:SetFriction(f) self.friction = f end
function Physics:SetRestitution(r) self.rest = r end
function Physics:Teleport(x, y, z) if self.e.tr then self.e.tr:SetPosition(x, y, z) end end
function Physics:SetCollisionCallback(fn) PhysicsCollisionCallbacks[self.e.guid] = fn end
function Physics:CheckGridOffset() return false end
quiet(Physics, "SetDontRemoveOnSleep")

------------------------------------------------------------------ Map and pathfinding
local Map = class("Map")
local map = setmetatable({ w = 0, h = 0, t = {}, walls = {}, rev = 0, seen = {}, seenrev = 0 }, Map)
E.map = map
function Map:SetSize(w, h) self.w, self.h = w, h end
function Map:GetSize() return self.w, self.h end
Map.GetWorldSize = Map.GetSize
function Map:SetFromString(s)
  local t = self.t
  for i = 1, #s do t[i] = s:byte(i) end
  self.encoded = s
  if E.explored then self:UnpackSeen(E.explored); E.explored = nil end
  self.rev = self.rev + 1
end
function Map:GetStringEncode()
  local out, c = {}, {}
  for i = 1, self.w * self.h do
    c[#c + 1] = string.char(self.t[i] or 1)
    if #c == 4096 then out[#out + 1] = table.concat(c); c = {} end
  end
  out[#out + 1] = table.concat(c)
  return table.concat(out)
end
function Map:GetNavStringEncode() return "" end
function Map:GetTile(x, y)
  if x < 0 or y < 0 or x >= self.w or y >= self.h then return 255 end
  return self.t[y * self.w + x + 1] or 1
end
function Map:SetTile(x, y, v)
  if x >= 0 and y >= 0 and x < self.w and y < self.h then self.t[y * self.w + x + 1] = v; self.rev = self.rev + 1 end
end
function Map:GetTileCoordsAtPoint(x, y, z) return floor(x / 4 + self.w / 2 + 0.5), floor(z / 4 + self.h / 2 + 0.5) end
function Map:GetTileAtPoint(x, y, z) return self:GetTile(self:GetTileCoordsAtPoint(x, y, z)) end
function Map:GetTileCenterPoint(x, y, z)
  local tx, ty = x, y
  if z then tx, ty = self:GetTileCoordsAtPoint(x, y, z) end
  return (tx - self.w / 2) * 4, 0, (ty - self.h / 2) * 4
end
local function iswater(t) return t == 48 or t == 52 or (t >= 55 and t <= 64) end
-- wet: nil for anywhere with ground or sea; true or false to stay on that side of the shore
local function walkable(tx, ty, wet)
  local t = map:GetTile(tx, ty)
  if t <= 1 or t >= 128 or (t == 50 and map.ctype == 3) then return false end   -- 50 is lava
  return wet == nil or iswater(t) == wet
end
-- Shipwrecked walls off the shore in both directions for whatever collides with the ground
local function side(x, z)
  if map.ctype ~= 1 then return nil end
  return iswater(map:GetTile(map:GetTileCoordsAtPoint(x, 0, z)))
end
function Map:IsWater(t) return iswater(t or 1) end
function Map:IsLand(t) return t ~= nil and t > 1 and t < 128 and t ~= 50 and not iswater(t) end
function Map:IsShore(t) return t == 58 or t == 60 or t == 61 or t == 63 end
function Map:IsBuildableWater(t) return t ~= nil and iswater(t) and t ~= 58 and t ~= 60 and t ~= 61 and t ~= 63 and t ~= 52 end
function Map:Finalize(mode, ctype) self.ctype = ctype end
function Map:GetTileXYAtPoint(x, y, z) return self:GetTileCoordsAtPoint(x, y, z) end
-- distance in tiles to the nearest tile of a kind, looking at most `range` tiles away
function Map:GetClosestTileDist(tx, ty, kind, range)
  local best = range * range + 1
  for dy = -range, range do
    for dx = -range, range do
      local d = dx * dx + dy * dy
      if d < best and self:GetTile(tx + dx, ty + dy) == kind then best = d end
    end
  end
  return math.min(math.sqrt(best), range)
end
function Map:SetFlooringType(t) self.flooring = self.flooring or {}; self.flooring[t] = true end
function Map:AddRenderLayer(h) self.layers = self.layers or {}; self.layers[#self.layers + 1] = h end
function Map:GetNumVisitedTiles() return self.nvisited or 0 end
-- explored area for the map screen
function Map:Reveal(x, z, r)
  local tx, ty = self:GetTileCoordsAtPoint(x, 0, z)
  local seen = self.seen
  for dy = -r, r do
    for dx = -r, r do
      local ax, ay = tx + dx, ty + dy
      if dx * dx + dy * dy <= r * r and ax >= 0 and ay >= 0 and ax < self.w and ay < self.h then
        local k = ay * self.w + ax + 1
        if not seen[k] then seen[k] = true; self.seenrev = self.seenrev + 1 end
      end
    end
  end
end
-- run-length form: "first+count," for each explored stretch
function Map:PackSeen()
  local out, run = {}, nil
  for k = 1, self.w * self.h + 1 do
    if self.seen[k] then run = run or k
    elseif run then out[#out + 1] = run .. "+" .. (k - run); run = nil end
  end
  return table.concat(out, ",")
end
function Map:UnpackSeen(s)
  for first, n in (s or ""):gmatch("(%d+)%+(%d+)") do
    for k = first, first + n - 1 do self.seen[k] = true end
  end
  self.seenrev = self.seenrev + 1
end
function Map:Visit(x, z)
  local tx, ty = self:GetTileCoordsAtPoint(x, 0, z)
  local k = ty * self.w + tx
  self.visited = self.visited or {}
  if not self.visited[k] then self.visited[k] = true; self.nvisited = (self.nvisited or 0) + 1 end
end
function Map:IsVisible() return true end
function Map:GetIslandAtPoint() return 1 end
function Map:ToggleVisibility() end
quiet(Map, "RebuildLayer SetPhysicsWallDistance SetNavSize SetNavFromString EnableFogOfWar ClearRevealedAreas ShowArea SetAddColour SetMultColour SetUndergroundFadeHeight SetTransitionSkirt")
function Map:SetOverlayTexture(path) self.overlayTex = path end
function Map:SetOverlayLerp(v) self.overlay = v end   -- snow (or spring mud) on the ground
-- Reign of Giants tints each of the overlay's three layers
function Map:SetOverlayColor0(r, g, b, a) self.overlayColor = self.overlayColor or {}; self.overlayColor[1] = { r, g, b, a } end
function Map:SetOverlayColor1(r, g, b, a) self.overlayColor = self.overlayColor or {}; self.overlayColor[2] = { r, g, b, a } end
function Map:SetOverlayColor2(r, g, b, a) self.overlayColor = self.overlayColor or {}; self.overlayColor[3] = { r, g, b, a } end

local Pathfinder = class("Pathfinder")
local pathfinder = setmetatable({ next = 0, res = {} }, Pathfinder)
local function wallkey(x, z) local tx, ty = map:GetTileCoordsAtPoint(x, 0, z); return floor(x) * 65536 + floor(z), tx, ty end
function Pathfinder:AddWall(x, y, z) map.walls[wallkey(x, z)] = true end
function Pathfinder:RemoveWall(x, y, z) map.walls[wallkey(x, z)] = nil end
function Pathfinder:IsClear(x1, y1, z1, x2, y2, z2)
  local dx, dz = x2 - x1, z2 - z1
  local n = max(1, floor(sqrt(dx * dx + dz * dz)))
  local wet = side(x1, z1)
  for i = 0, n do
    local x, z = x1 + dx * i / n, z1 + dz * i / n
    local tx, ty = map:GetTileCoordsAtPoint(x, 0, z)
    if not walkable(tx, ty, wet) or map.walls[floor(x) * 65536 + floor(z)] then return false end
  end
  return true
end
function Pathfinder:GetPathTileIndexFromPoint(x, y, z) return map:GetTileCoordsAtPoint(x, y, z) end
-- A* over tiles with a binary heap, bounded so one search cannot stall a frame
local function astar(sx, sy, gx, gy)
  local wet = nil
  if map.ctype == 1 then wet = iswater(map:GetTile(sx, sy)) end
  local W = map.w
  local open, came, cost = {}, {}, {}
  local n = 0
  local function push(f, k)
    n = n + 1
    local i = n
    while i > 1 do
      local p = floor(i / 2)
      if open[p][1] <= f then break end
      open[i] = open[p]; i = p
    end
    open[i] = { f, k }
  end
  local function pop()
    local top, last = open[1], open[n]
    open[n] = nil; n = n - 1
    if n > 0 then
      local i = 1
      while true do
        local c = i * 2
        if c > n then break end
        if c < n and open[c + 1][1] < open[c][1] then c = c + 1 end
        if open[c][1] >= last[1] then break end
        open[i] = open[c]; i = c
      end
      open[i] = last
    end
    return top[2]
  end
  local start, goal = sy * W + sx, gy * W + gx
  cost[start] = 0
  push(0, start)
  local steps = 0
  while n > 0 and steps < 4000 do
    steps = steps + 1
    local cur = pop()
    if cur == goal then
      local path = {}
      while cur do table.insert(path, 1, { cur % W, floor(cur / W) }); cur = came[cur] end
      return path
    end
    local x, y = cur % W, floor(cur / W)
    for dx = -1, 1 do
      for dy = -1, 1 do
        if (dx ~= 0 or dy ~= 0) and walkable(x + dx, y + dy, wet) and (dx == 0 or dy == 0 or (walkable(x + dx, y, wet) and walkable(x, y + dy, wet))) then
          local k = (y + dy) * W + x + dx
          local c = cost[cur] + ((dx ~= 0 and dy ~= 0) and 1.414 or 1)
          if not cost[k] or c < cost[k] then
            cost[k], came[k] = c, cur
            local hx, hy = abs(x + dx - gx), abs(y + dy - gy)
            push(c + max(hx, hy) + 0.414 * min(hx, hy), k)
          end
        end
      end
    end
  end
end
function Pathfinder:SubmitSearch(x1, y1, z1, x2, y2, z2)
  self.next = self.next + 1
  local sx, sy = map:GetTileCoordsAtPoint(x1, 0, z1)
  local gx, gy = map:GetTileCoordsAtPoint(x2, 0, z2)
  local p = walkable(gx, gy) and astar(sx, sy, gx, gy)
  local r = false
  if p then
    local steps = { { x = x1, y = 0, z = z1 } }
    for i = 2, #p - 1 do
      local a, b, c = p[i - 1], p[i], p[i + 1]
      if c[1] - b[1] ~= b[1] - a[1] or c[2] - b[2] ~= b[2] - a[2] then
        steps[#steps + 1] = { x = (b[1] - map.w / 2) * 4, y = 0, z = (b[2] - map.h / 2) * 4 }
      end
    end
    steps[#steps + 1] = { x = x2, y = 0, z = z2 }
    r = { steps = steps }
  end
  self.res[self.next] = r
  return self.next
end
function Pathfinder:GetSearchStatus(id) return self.res[id] == false and 2 or 1 end
function Pathfinder:GetSearchResult(id) return self.res[id] or nil end
function Pathfinder:KillSearch(id) self.res[id] = nil end

------------------------------------------------------------------ small components
local Light = class("Light")
local lights = {}
local function newLight(e)   -- a new light starts switched on, as in the real engine
  local l = setmetatable({ e = e, on = true, r = 1, i = 0.5, f = 0.5, col = { 1, 1, 1 } }, Light)
  lights[e] = l
  return l
end
function Light:Enable(v) self.on = v and true or false; lights[self.e] = self.on and self or nil; if E.lightsChanged then E.lightsChanged() end end
function Light:IsEnabled() return self.on end
function Light:SetRadius(r) self.r = r; self.si = nil end
function Light:GetRadius() return self.r end
-- Brightness at distance d is intensity^((d/radius)^(1/falloff)), the shape of the
-- game's lighting shader; the light is dropped once that falls below CUT.
local CUT = 0.05
function Light:Shape()   -- kept until a setting changes: this is asked for constantly
  local i = self.si
  if not i then
    local f = max(0.1, self.f)
    i = max(0.01, min(0.97, self.i))
    self.si, self.sk, self.reach = i, 1 / f, self.r * (math.log(CUT) / math.log(i)) ^ f
  end
  return i, self.sk, self.reach
end
function Light:GetCalculatedRadius() local _, _, reach = self:Shape(); return reach end
function Light:SetIntensity(i) self.i = i; self.si = nil end
function Light:GetIntensity() return self.i end
function Light:SetFalloff(f) self.f = f; self.si = nil end
function Light:GetFalloff() return self.f end
function Light:SetColour(r, g, b) self.col = { r, g, b } end
function Light:GetColour() return self.col[1], self.col[2], self.col[3] end
function Light:SetDisableOnSceneRemoval(v) self.dis = v end
function Light:GetDisableOnSceneRemoval() return self.dis ~= false end

local ambient = { 1, 1, 1 }
E.ambient = ambient
-- Thousands of lights can be on at once (the Darkness chapter fills the map with
-- fireflies), so each frame the awake ones are gathered once, with their reach.
local near_lights, near_n, near_time = {}, 0, -1
local function gather()
  near_time, near_n = E.time, 0
  for e, l in pairs(lights) do
    if e.tr and not e.asleep and not e.gone then
      local i, k, reach = l:Shape()
      local lx, _, lz = e.tr:world()
      local n = near_n
      near_lights[n + 1], near_lights[n + 2], near_lights[n + 3] = lx, lz, reach * reach
      near_lights[n + 4], near_lights[n + 5], near_lights[n + 6] = i, k, l.r
      near_n = n + 6
    end
  end
end
function E.lightsChanged() near_time = -1 end
local function lightAt(x, z)
  local v = 0.299 * ambient[1] + 0.587 * ambient[2] + 0.114 * ambient[3]
  if near_time ~= E.time then gather() end
  local t = near_lights
  for n = 1, near_n, 6 do
    local dx, dz = x - t[n], z - t[n + 1]
    local d2 = dx * dx + dz * dz
    if d2 < t[n + 2] then
      v = v + (t[n + 3] ^ ((sqrt(d2) / t[n + 5]) ^ t[n + 4]) - CUT) / (1 - CUT)
      if v >= 1 then break end   -- already as bright as it gets
    end
  end
  return v
end
local LightWatcher = class("LightWatcher")
local watchers = {}
local function newWatcher(e)
  local w = setmetatable({ e = e, light = 0.05, dark = 0.05, inlight = true, since = 0 }, LightWatcher)
  watchers[e] = w
  return w
end
function LightWatcher:SetLightThresh(v) self.light = v end
function LightWatcher:SetDarkThresh(v) self.dark = v end
function LightWatcher:GetLightValue() local x, _, z = self.e.tr:world(); return lightAt(x, z) end
function LightWatcher:IsInLight() return self.inlight end
function LightWatcher:GetTimeInLight() return self.inlight and (E.time - self.since) or 0 end
function LightWatcher:GetTimeInDark() return (not self.inlight) and (E.time - self.since) or 0 end
function LightWatcher:GetLightAngle() return 0 end

-- sounds are queued for the page: kind, event, entity, handle, value, distance
local sounds = {}
E.sounds = sounds
local loopers = setmetatable({}, { __mode = "k" })
local SoundEmitter = class("SoundEmitter")
defaults(SoundEmitter, { loops = NONE })
local function newSound(e) return setmetatable({ e = e }, SoundEmitter) end
local function hearing(self)
  local tr = self.e.tr
  if not tr then return 0 end
  local x, _, z = tr:world()
  local dx, dz = x - E.center[1], z - E.center[3]
  return math.floor(math.sqrt(dx * dx + dz * dz))
end
local function emit(self, kind, path, name, value)
  if #sounds < 96 or kind == "stop" then sounds[#sounds + 1] = { kind, path, self.e.guid, name, value, hearing(self) } end
end
function SoundEmitter:PlaySound(path, name, vol)
  if type(path) ~= "string" then return end
  if name then own(self, "loops")[name] = path; loopers[self] = true end
  -- far-off one-shots are not worth sending
  if name or hearing(self) < 45 then emit(self, "play", path, name or "", vol or 1) end
end
function SoundEmitter:PlaySoundWithParams(path, params)
  self:PlaySound(path)
end
function SoundEmitter:KillSound(name)
  if self.loops[name] then self.loops[name] = nil; emit(self, "stop", "", name, 0) end
end
function SoundEmitter:KillAllSounds() for n in pairs(self.loops) do self:KillSound(n) end end
function SoundEmitter:PlayingSound(name) return self.loops[name] ~= nil end
function SoundEmitter:SetParameter(name, param, value)
  if self.loops[name] then emit(self, "param", param, name, value or 0) end
end
function SoundEmitter:SetVolume(name, vol)
  if self.loops[name] then emit(self, "volume", "", name, vol or 1) end
end
-- looping sounds get quieter as the player walks away from them
function E.soundDistances()
  for self in pairs(loopers) do
    if self.e.gone then
      self:KillAllSounds()
      loopers[self] = nil
    else
      local d = hearing(self)
      if d ~= self.heard then
        self.heard = d
        for name in pairs(self.loops) do sounds[#sounds + 1] = { "distance", "", self.e.guid, name, 0 , d } end
      end
    end
  end
end
quiet(SoundEmitter, "OverrideVolumeMultiplier SetMute")

local Label = class("Label")
local function newLabel(e) return setmetatable({ e = e, text = "", on = false, pos = { 0, 0, 0 }, col = { 1, 1, 1 }, size = 20, font = "talkingfont" }, Label) end
function Label:SetText(t) self.text = t end
function Label:Enable(v) self.on = v end
function Label:SetPos(x, y, z) if type(x) == "table" then x, y, z = x.x, x.y, x.z end self.pos = { x, y, z } end
function Label:SetColour(r, g, b) if type(r) == "table" then r, g, b = r.x or r[1], r.y or r[2], r.z or r[3] end self.col = { r, g, b } end
function Label:SetFontSize(s) self.size = s end
function Label:SetFont(f) self.font = f end

local MiniMapEntity = class("MiniMapEntity")
function MiniMapEntity:SetIcon(i) self.icon = i end
function MiniMapEntity:SetEnabled(v) self.off = not v end
function MiniMapEntity:SetPriority(p) self.pri = p end
quiet(MiniMapEntity, "SetRenderOnTopOfMask SetCanUseCache SetDrawOverFogOfWar")
local DynamicShadow = class("DynamicShadow")
function DynamicShadow:SetSize(w, h) self.w, self.h = w, h end
function DynamicShadow:Enable(v) self.off = not v end
local Follower = class("Follower")
function Follower:FollowSymbol(guid, symbol, x, y, z)
  local p = ents[guid]
  if not p then return end
  self.sym = { guid, symbol, x or 0, y or 0, z or 0 }
  local e = self.e
  if e.parent ~= p then e:SetParent(p) end
  -- approximate the symbol's height in world units
  if e.tr then e.tr:SetPosition(0, max(0, -(y or 0) / 75), 0) end
end

local MiniMap = class("MiniMap")
function MiniMap:AddRenderLayer(h) self.layers = self.layers or {}; self.layers[#self.layers + 1] = h end
function MiniMap:IsVisible() return self.vis == true end
function MiniMap:ToggleVisibility() self.vis = not self.vis end
function MiniMap:GetTextureHandle() return "minimap" end
function MiniMap:GetStringEncode() return "" end
function MiniMap:Zoom(n) self.zoom = max(0.25, min(8, (self.zoom or 1) * (n > 0 and 1.25 or 0.8))) end
function MiniMap:GetZoom() return self.zoom or 1 end
function MiniMap:Offset(x, y) self.ox, self.oy = (self.ox or 0) + x, (self.oy or 0) + y end
function MiniMap:ResetOffset() self.ox, self.oy = 0, 0 end
function MiniMap:WorldPosToMapPos(x, y) return 0, 0, 0 end
function MiniMap:MapPosToWorldPos(x, y) return 0, 0, 0 end

local ParticleEmitter = class("ParticleEmitter")
-- settings are sent to the renderer as one definition; new particles are queued per frame
local emitting = {}
for name, field in pairs({ SetMaxNumParticles = "max", SetColourEnvelope = "colour", SetScaleEnvelope = "scale", SetBlendMode = "blend",
  SetDragCoefficient = "drag", EnableDepthTest = "depth", EnableBloomPass = "bloom", SetRotationStatus = "rotates", SetSortOrder = "sort" }) do
  ParticleEmitter[name] = function(self, v) if self[field] ~= v then self[field] = v; self.def = nil end end
end
function ParticleEmitter:SetRenderResources(tex) self.tex = tex; self.def = nil end
function ParticleEmitter:SetUVFrameSize(w, h) self.uw, self.uh = w, h; self.def = nil end
function ParticleEmitter:SetAcceleration(x, y, z) self.ax, self.ay, self.az = x, y, z; self.def = nil end
local function particle(self, life, px, py, pz, vx, vy, vz, angle, spin, u, v)
  local q = self.q
  if not q then q = {}; self.q = q; emitting[#emitting + 1] = self end
  if #q < 600 then q[#q + 1] = { life, px, py, pz, vx, vy, vz, angle, spin, u, v } end
end
function ParticleEmitter:AddParticle(life, px, py, pz, vx, vy, vz) particle(self, life, px, py, pz, vx, vy, vz, 0, 0, 0, 0) end
function ParticleEmitter:AddParticleUV(life, px, py, pz, vx, vy, vz, u, v) particle(self, life, px, py, pz, vx, vy, vz, 0, 0, u, v) end
function ParticleEmitter:AddRotatingParticle(life, px, py, pz, vx, vy, vz, angle, spin) particle(self, life, px, py, pz, vx, vy, vz, angle, spin, 0, 0) end
function ParticleEmitter:AddRotatingParticleUV(life, px, py, pz, vx, vy, vz, angle, spin, u, v) particle(self, life, px, py, pz, vx, vy, vz, angle, spin, u, v) end
local GroundCreep = class("GroundCreep")
function GroundCreep:OnCreep() return false end
function GroundCreep:GetTriggeredCreepSpawners() return {} end
function GroundCreep:GetAsString() return "" end
local GroundCreepEntity = class("GroundCreepEntity")
function GroundCreepEntity:SetRadius(r) self.r = r end

local roads = { list = {} }
E.roads = roads
local RoadManager = class("RoadManager")
function RoadManager:BeginRoad() roads.list[#roads.list + 1] = {} end
function RoadManager:AddControlPoint(x, z) local r = roads.list[#roads.list]; r[#r + 1] = { x, z } end
function RoadManager:IsOnRoad(x, y, z)
  for _, r in ipairs(roads.list) do
    for i = 1, #r - 1 do
      local ax, az, bx, bz = r[i][1], r[i][2], r[i + 1][1], r[i + 1][2]
      local dx, dz = bx - ax, bz - az
      local t = max(0, min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz + 0.001)))
      if (x - ax - dx * t) ^ 2 + (z - az - dz * t) ^ 2 < 4 then return true end
    end
  end
  return false
end
-- roads use one of two ground textures (cobbles or a dirt path)
function RoadManager:SetStripTextures(strip, base, noise)
  local r = roads.list[#roads.list]
  if r and noise then r.noise = tostring(noise):match("([%w_]+)%.tex$") end
end
quiet(RoadManager, "SetStripEffect GenerateVB GenerateQuadTree")

local Generic = class("Generic")   -- post processor, envelopes, splats, fonts, interiors...
function Generic:CreateRenderLayer(tile, atlas, image, noise) return { tile = tile, atlas = atlas, image = image, noise = noise } end
E.cube = { lerp = 0 }
function Generic:SetColourCubeData(slot, src, dst) if slot == 0 then E.cube.src, E.cube.dst = src, dst end end
function Generic:SetColourCubeLerp(slot, t) if slot == 0 then E.cube.lerp = t end end
quiet(Generic, "DisableStencil DisableLightMapComponent SetBloomEnabled SetDistortionEnabled GetBroadcastingEnabled SetBlurEnabled SetBlurParams SetBlurCenter SetEffectTime SetDistortionRadii SetDistortionFactor SetTexture AddColourEnvelope AddVector2Envelope AddFloatEnvelope")
local envelopes = {}
function Generic:AddColourEnvelope(name, keys) envelopes[name] = keys end
function Generic:AddVector2Envelope(name, keys) envelopes[name] = keys end

------------------------------------------------------------------ UI widgets
local UITransform = class("UITransform")
local function newUI(e) return setmetatable({ e = e, x = 0, y = 0, z = 0, sx = 1, sy = 1, rot = 0, va = nil, ha = nil, mode = 0 }, UITransform) end
function UITransform:SetPosition(x, y, z)
  if type(x) == "table" then x, y, z = x.x, x.y, x.z end
  self.x, self.y, self.z = x or 0, y or 0, z or 0
end
function UITransform:GetLocalPosition() return self.x, self.y, self.z end
UITransform.GetPosition = UITransform.GetLocalPosition
function UITransform:SetScale(x, y) self.sx, self.sy = x or 1, y or x or 1 end
function UITransform:GetScale() return self.sx, self.sy, 1 end
function UITransform:SetRotation(r) self.rot = r end
function UITransform:SetVAnchor(a) self.va = a end
function UITransform:SetHAnchor(a) self.ha = a end
function UITransform:SetScaleMode(m) self.mode = m end
function UITransform:SetMaxPropUpscale(m) self.maxup = m end
function UITransform:UpdateTransform() end
-- screen position (origin bottom left) and accumulated scale, walking up the widget tree
function UITransform:resolve()
  local W, H = E.screen.w, E.screen.h
  local p = self.e.parent
  local px, py, psx, psy, prot = 0, 0, 1, 1, 0
  if p and p.ui then px, py, psx, psy, prot = p.ui:resolve() end
  local ox, oy = self.x * psx, self.y * psy
  if prot ~= 0 then
    local c, s = cos(-prot * pi / 180), sin(-prot * pi / 180)
    ox, oy = ox * c - oy * s, ox * s + oy * c
  end
  local x, y = px + ox, py + oy
  -- an anchored widget is placed against the screen, wherever its parent is
  if self.ha == 0 then x = W / 2 + ox elseif self.ha == 2 then x = W + ox elseif self.ha == 1 then x = ox end
  if self.va == 0 then y = H / 2 + oy elseif self.va == 1 then y = H + oy elseif self.va == 2 then y = oy end
  local sx, sy = psx * self.sx, psy * self.sy
  local m = self.mode
  if m == 2 or m == 3 then
    local s = min(W / 1280, H / 720)
    if self.maxup then s = min(s, self.maxup) end
    sx, sy = sx * s, sy * s
  elseif m == 1 then
    self.fill = true
  elseif m == 4 then
    sx, sy = sx * W / 1280, sy * H / 720
  end
  return x, y, sx, sy, prot + self.rot
end
function UITransform:GetWorldPosition() local x, y = self:resolve(); return x, y, 0 end

local atlascache = {}
local function atlas(path)
  if not path then return nil end
  local a = atlascache[path]
  if a == nil then
    local rel = path:gsub("^%.%./", ""):gsub("^data/", "")
    local f = INDEX.atlases[rel]
    a = f and f() or false
    atlascache[path] = a
  end
  return a
end
E.atlas = atlas
local function elementSize(path, tex)
  local a = atlas(path)
  local el = a and a.e[tex]
  if not el then return 0, 0 end
  return (el[2] - el[1]) * a.w, (el[4] - el[3]) * a.h
end
E.elementSize = elementSize
local ImageWidget = class("ImageWidget")
local function newImage(e) return setmetatable({ e = e, va = 0, ha = 0, tint = nil }, ImageWidget) end
function ImageWidget:SetTexture(a, t) self.atlas, self.tex, self.handle = a, t, nil end
function ImageWidget:SetTextureHandle(h) self.handle = h end
function ImageWidget:SetSize(w, h) if type(w) == "table" then w, h = w[1], w[2] end self.w, self.h = w, h end
function ImageWidget:GetSize()
  if self.w then return self.w, self.h end
  return elementSize(self.atlas, self.tex)
end
function ImageWidget:SetTint(r, g, b, a) self.tint = { r, g, b, a } end
function ImageWidget:SetVAnchor(a) self.va = a end
function ImageWidget:SetHAnchor(a) self.ha = a end
function ImageWidget:SetBlendMode(m) self.blend = m end
function ImageWidget:SetUVScale(u, v) self.u, self.v = u, v end
quiet(ImageWidget, "SetEffect SetEffectParams EnableEffectParams SetAlphaRange")

-- widgets name fonts by the alias given to TheSim:LoadFont
local fontNames, fontmap = {}, {}
E.fontNames = fontNames
local function fontFile(name)
  local path = fontNames[name] or name or ""
  return (path:match("([^/]+)%.zip$") or path)
end
local function fontFor(name)
  local m = fontmap[name or ""]
  if not m then
    m = INDEX.fonts[fontFile(name)] or INDEX.fonts.buttonfont
    fontmap[name or ""] = m
  end
  return m
end
E.fontFile = fontFile
local function utf8each(s)
  return s:gmatch("[%z\1-\127\194-\244][\128-\191]*")
end
local function codepoint(c)
  local a, b, d, f = c:byte(1, 4)
  if a < 128 then return a elseif a < 224 then return (a - 192) * 64 + (b - 128)
  elseif a < 240 then return (a - 224) * 4096 + (b - 128) * 64 + (d - 128) end
  return (a - 240) * 262144 + (b - 128) * 4096 + (d - 128) * 64 + (f - 128)
end
local TextWidget = class("TextWidget")
local function newText(e) return setmetatable({ e = e, str = "", size = 30, va = 0, ha = 0, col = { 1, 1, 1, 1 }, squeeze = 1 }, TextWidget) end
function TextWidget:SetString(s) self.str = tostring(s or ""); self.layout = nil end
function TextWidget:GetString() return self.str end
function TextWidget:SetFont(f) self.font = f; self.layout = nil end
function TextWidget:SetSize(s) self.size = s; self.layout = nil end
function TextWidget:SetColour(r, g, b, a) if type(r) == "table" then r, g, b, a = unpack(r) end self.col = { r, g, b, a or 1 } end
function TextWidget:SetRegionSize(w, h) self.rw, self.rh = w, h; self.layout = nil end
function TextWidget:EnableWordWrap(v) self.wrap = v; self.layout = nil end
function TextWidget:SetVAnchor(a) self.va = a end
function TextWidget:SetHAnchor(a) self.ha = a end
function TextWidget:SetHorizontalSqueeze(s) self.squeeze = s end
function TextWidget:ShowEditCursor() end
function TextWidget:lines()
  if self.layout then return self.layout end
  local f = fontFor(self.font)
  local k = self.size / f.size
  local function width(s)
    local w = 0
    for c in utf8each(s) do w = w + (f.adv[codepoint(c)] or f.size * 0.4) * k end
    return w
  end
  local out, maxw = {}, 0
  for raw in (self.str .. "\n"):gmatch("(.-)\n") do
    if self.wrap and self.rw and width(raw) > self.rw then
      local line = ""
      for word in raw:gmatch("%S+") do
        local t = line == "" and word or (line .. " " .. word)
        if line ~= "" and width(t) > self.rw then out[#out + 1] = { line, width(line) }; line = word else line = t end
      end
      out[#out + 1] = { line, width(line) }
    else
      out[#out + 1] = { raw, width(raw) }
    end
  end
  for _, l in ipairs(out) do maxw = max(maxw, l[2]) end
  self.layout = out
  self.tw, self.th = maxw, #out * self.size
  return out
end
function TextWidget:GetRegionSize()
  self:lines()
  return self.tw * self.squeeze, self.th
end
function TextWidget:GetSize() return self.size end

local VideoWidget = class("VideoWidget")
function VideoWidget:IsDone() return true end

------------------------------------------------------------------ Entity
local Entity = class("Entity")
defaults(Entity, { cansleep = true, hidden = false })
-- fields that are read constantly; false keeps the reads from falling through to the method stubber
for f in ("parent gone asleep tr anim phys ui image text children shadow follow label light noclick"):gmatch("%S+") do Entity[f] = false end
local tagsets = {}
local roots = {}           -- UI entities without a parent, in draw order
E.roots = roots
local pending = {}         -- new entities waiting for their first sleep check
local awake = {}

local function adder(field, key, ctor)
  return function(self)
    local c = self[key]
    if not c then
      c = ctor(self)
      self[key] = c
      local inst = Ents[self.guid]
      if inst then inst[field] = c end
      if key == "tr" then regrid(self); pending[#pending + 1] = self end
      if key == "ui" and not self.parent then roots[#roots + 1] = self end
    end
    return c
  end
end
local function plain(cls) return function(e) return setmetatable({ e = e }, cls) end end
Entity.AddTransform = adder("Transform", "tr", newTransform)
Entity.AddAnimState = adder("AnimState", "anim", newAnimState)
Entity.AddPhysics = adder("Physics", "phys", newPhysics)
Entity.AddSoundEmitter = adder("SoundEmitter", "snd", newSound)
Entity.AddLight = adder("Light", "light", newLight)
Entity.AddLightWatcher = adder("LightWatcher", "watcher", newWatcher)
Entity.AddMiniMapEntity = adder("MiniMapEntity", "mini", plain(MiniMapEntity))
Entity.AddDynamicShadow = adder("DynamicShadow", "shadow", plain(DynamicShadow))
Entity.AddFollower = adder("Follower", "follow", plain(Follower))
Entity.AddLabel = adder("Label", "label", newLabel)
Entity.AddUITransform = adder("UITransform", "ui", newUI)
Entity.AddImageWidget = adder("ImageWidget", "image", newImage)
Entity.AddTextWidget = adder("TextWidget", "text", newText)
Entity.AddTextEditWidget = adder("TextEditWidget", "text", newText)
Entity.AddVideoWidget = adder("VideoWidget", "video", plain(VideoWidget))
Entity.AddParticleEmitter = adder("ParticleEmitter", "particles", plain(ParticleEmitter))
Entity.AddGroundCreepEntity = adder("GroundCreepEntity", "creepent", plain(GroundCreepEntity))
Entity.AddMap = adder("Map", "map", function() return map end)
Entity.AddPathfinder = adder("Pathfinder", "pf", function() return pathfinder end)
Entity.AddMiniMap = adder("MiniMap", "minimap", function() E.minimap = setmetatable({}, MiniMap); return E.minimap end)
Entity.AddGroundCreep = adder("GroundCreep", "creep", plain(GroundCreep))
Entity.AddRoadManager = adder("RoadManager", "roadm", plain(RoadManager))
for _, n in ipairs({ "ShadowManager", "SplatManager", "EnvelopeManager", "PostProcessor", "FontManager", "MapLayerManager", "FloodingBlockerEntity", "DebugRender", "GraphicsOptions", "BroadcastingOptions" }) do
  Entity["Add" .. n] = adder(n, "g_" .. n, plain(Generic))
end

local newFlooding = assert(loadfile(ROOT .. "/flood.lua"))(E, class).new
Entity.AddFlooding = adder("Flooding", "flood", newFlooding)
local interior = assert(loadfile(ROOT .. "/interior.lua"))(E, class, map, Map, MiniMap)
E.interior = interior
Entity.AddWaveComponent = adder("WaveComponent", "wave", interior.newBand)
Entity.AddInteriorManager = adder("InteriorManager", "rooms", function() return interior.manager end)
Entity.AddCloudComponent = adder("CloudComponent", "wave", interior.newBand)

function Entity:GetGUID() return self.guid end
function Entity:IsValid() return not self.gone end
function Entity:AddTag(t)
  t = t:lower()
  self.tags[t] = true
  local s = tagsets[t]
  if not s then s = setmetatable({}, { __mode = "k" }); tagsets[t] = s end
  s[self] = true
end
function Entity:RemoveTag(t)
  t = t:lower()
  self.tags[t] = nil
  if tagsets[t] then tagsets[t][self] = nil end
end
function Entity:HasTag(t) return self.tags[t:lower()] == true end
function Entity:Hide() self.hidden = true end
function Entity:Show() self.hidden = false end
function Entity:IsVisible()
  local e = self
  while e do
    if e.hidden or e.gone then return false end
    e = e.parent
  end
  return true
end
local function unlink(e)
  local p = e.parent
  local list = p and p.children or (e.ui and roots)
  if list then for i = #list, 1, -1 do if list[i] == e then table.remove(list, i); break end end end
end
function Entity:SetParent(p)
  if p and p.entity then p = p.entity end
  unlink(self)
  self.parent = p or false
  if p then
    p.children = p.children or {}
    p.children[#p.children + 1] = self
  elseif self.ui then
    roots[#roots + 1] = self
  end
  if self.tr then regrid(self) end
end
function Entity:GetParent() local p = self.parent; if p then return Ents[p.guid] end end   -- the game expects the script object
function Entity:MoveToFront()
  local list = self.parent and self.parent.children or roots
  for i = #list, 1, -1 do if list[i] == self then table.remove(list, i); break end end
  list[#list + 1] = self
end
function Entity:MoveToBack()
  local list = self.parent and self.parent.children or roots
  for i = #list, 1, -1 do if list[i] == self then table.remove(list, i); break end end
  table.insert(list, 1, self)
end
function Entity:Retire()
  if self.gone then return end
  unlink(self)
  self.gone = true
  if self.children then
    local c = {}
    for i, v in ipairs(self.children) do c[i] = v end
    for _, v in ipairs(c) do
      local inst = Ents[v.guid]
      if inst then inst:Remove() else v:Retire() end
    end
  end
  ungrid(self)
  for t in pairs(self.tags) do if tagsets[t] then tagsets[t][self] = nil end end
  animating[self], moving[self], lights[self], watchers[self], awake[self] = nil, nil, nil, nil, nil
  ents[self.guid] = nil
end
function Entity:SetPrefabName(n) self.prefab = n end
function Entity:GetPrefabName() return self.prefab end
function Entity:SetName(n) self.name = n end
function Entity:GetName() return self.name end
function Entity:SetCanSleep(v) self.cansleep = v end
function Entity:IsAwake() return not self.asleep end
function Entity:SetClickable(v) self.noclick = not v end
function Entity:SetSelected() end
function Entity:SetAABB() end
function Entity:GetDebugString() return "" end
function Entity:CallPrefabConstructionComplete() end
function Entity:LocalToWorldSpace(x, y, z)
  if not self.tr then return x, y, z end
  local wx, wy, wz = self.tr:world()
  local r = self.tr.rot * pi / 180
  return wx + x * cos(r) + z * sin(r), wy + y, wz - x * sin(r) + z * cos(r)
end
function Entity:WorldToLocalSpace(x, y, z)
  if not self.tr then return x, y, z end
  local wx, wy, wz = self.tr:world()
  return x - wx, y - wy, z - wz
end
function Entity:LoadPostPass(newents, data)
  local inst = Ents[self.guid]
  if inst and inst.LoadPostPass then inst:LoadPostPass(newents, data) end
end

local function createEntity()
  nextguid = nextguid + 1
  local e = setmetatable({ guid = nextguid, tags = {} }, Entity)
  ents[nextguid] = e
  awake[e] = true
  return e
end

------------------------------------------------------------------ camera
local cam = { px = 0, py = 30, pz = -30, dx = 0, dy = -0.7, dz = 0.7, ux = 0, uy = 1, uz = 0, fov = 35 }
E.cam = cam
local function basis()
  local fx, fy, fz = cam.dx, cam.dy, cam.dz
  local l = sqrt(fx * fx + fy * fy + fz * fz); fx, fy, fz = fx / l, fy / l, fz / l
  local ux, uy, uz = cam.ux, cam.uy, cam.uz
  local d = ux * fx + uy * fy + uz * fz
  ux, uy, uz = ux - d * fx, uy - d * fy, uz - d * fz
  l = sqrt(ux * ux + uy * uy + uz * uz); ux, uy, uz = ux / l, uy / l, uz / l
  local rx, ry, rz = fy * uz - fz * uy, fz * ux - fx * uz, fx * uy - fy * ux
  -- "right" must point to screen right for the game's heading convention
  local hx, hz = cos(((E.heading or 45) + 90) * pi / 180), sin(((E.heading or 45) + 90) * pi / 180)
  if rx * hx + rz * hz < 0 then rx, ry, rz = -rx, -ry, -rz end
  return fx, fy, fz, rx, ry, rz, ux, uy, uz
end
E.basis = basis
-- returns screen x, y (origin bottom left), depth, and pixels per world unit
local function project(x, y, z)
  local fx, fy, fz, rx, ry, rz, ux, uy, uz = basis()
  local vx, vy, vz = x - cam.px, y - cam.py, z - cam.pz
  local d = vx * fx + vy * fy + vz * fz
  if d < 0.1 then return -1e5, -1e5, d, 0 end
  local k = (E.screen.h / 2) / tan(cam.fov * pi / 360) / d
  return E.screen.w / 2 + (vx * rx + vy * ry + vz * rz) * k, E.screen.h / 2 + (vx * ux + vy * uy + vz * uz) * k, d, k
end
E.project = project
local function unproject(sx, sy)
  local fx, fy, fz, rx, ry, rz, ux, uy, uz = basis()
  local k = tan(cam.fov * pi / 360) / (E.screen.h / 2)
  local a, b = (sx - E.screen.w / 2) * k, (sy - E.screen.h / 2) * k
  local dx, dy, dz = fx + rx * a + ux * b, fy + ry * a + uy * b, fz + rz * a + uz * b
  if dy > -1e-4 then return nil end
  local t = -cam.py / dy
  return cam.px + dx * t, 0, cam.pz + dz * t
end

------------------------------------------------------------------ picking
-- UI widgets (front to back), then world entities under the point
local function pickUI(e, x, y, out)
  if e.hidden or e.noclick and e.ui then return end   -- not clickable covers everything inside it too
  if e.children then for i = #e.children, 1, -1 do pickUI(e.children[i], x, y, out) end end
  local ui = e.ui
  if ui then
    local w, h = 0, 0
    local img = e.image
    if img and (img.tex or img.handle) then w, h = img:GetSize() end
    if w > 0 then
      local px, py, sx, sy = ui:resolve()
      w, h = w * abs(sx), h * abs(sy)
      local ha, va = img.ha, img.va
      local x0 = px - (ha == 1 and 0 or ha == 2 and w or w / 2)
      local y0 = py - (va == 2 and 0 or va == 1 and h or h / 2)
      if x >= x0 and x <= x0 + w and y >= y0 and y <= y0 + h then out[#out + 1] = Ents[e.guid] end
    elseif e.anim then
      -- some widgets (save slots among them) are drawn as animations
      local i = e.anim:info()
      if i and i[6] then
        local px, py, sx, sy = ui:resolve()
        if abs(x - (px + i[4] * sx)) <= i[6] * abs(sx) / 2 and abs(y - (py - i[5] * sy)) <= i[7] * abs(sy) / 2 then
          out[#out + 1] = Ents[e.guid]
        end
      end
    end
  end
end
local function entitiesAt(x, y)
  local out = {}
  for i = #roots, 1, -1 do pickUI(roots[i], x, y, out) end
  if #out == 0 then
    local wx, _, wz = unproject(x, y)
    if wx then
      local found = {}
      for _, e in ipairs(near(wx, wz, 14, {})) do
        if e.anim and not e.hidden and not e.noclick and not e.tags.noclick and not e.tags.fx and not e.tags.decor and not e.gone then
          local ex, ey, ez = e.tr:world()
          local sx, sy, d, k = project(ex, ey, ez)
          local i = e.anim:info()
          if i and d > 0 then
            -- animation bounds are in art pixels: 150 of them make one world unit
            local s = k / 150
            local cx, cy, w, h = i[4] * s * e.tr.sx, -i[5] * s * e.tr.sy, i[6] * s * abs(e.tr.sx) * 0.7, i[7] * s * abs(e.tr.sy) * 0.8
            if abs(x - (sx + cx)) <= w / 2 and abs(y - (sy + cy)) <= h / 2 then
              found[#found + 1] = { d, e }
            end
          end
        end
      end
      table.sort(found, function(a, b) return a[1] < b[1] end)
      for _, f in ipairs(found) do out[#out + 1] = Ents[f[2].guid] end
    end
  end
  return out
end

------------------------------------------------------------------ TheSim
local Sim = class("TheSim")
local sim = setmetatable({}, Sim)
E.center = { 0, 0, 0 }
E.input = { mx = 640, my = 360, digital = {}, analog = {}, mouse = {}, keys = {} }
function Sim:CreateEntity() return createEntity() end
function Sim:SpawnPrefab(name) return SpawnPrefabFromSim(name) end
interior.install(Sim)
function Sim:GetTick() return E.tick end
function Sim:GetStaticTick() return E.tick end
function Sim:GetTickTime() return E.dt end
function Sim:GetTime() return E.tick * E.dt end
function Sim:GetStaticTime() return E.tick * E.dt end
function Sim:GetRealTime() return host.time and host.time() or floor(os.clock() * 1000) end
function Sim:FindEntities(x, y, z, r, must, cant, oneof)
  -- some scripts pass a bare string here; like the original we only honour tag lists
  if type(must) ~= "table" then must = nil end
  if type(cant) ~= "table" then cant = nil end
  if type(oneof) ~= "table" then oneof = nil end
  local found = {}
  local list
  if r > 200 then list = {}; for _, e in pairs(ents) do if e.tr then list[#list + 1] = e end end
  else list = near(x, z, r, {}) end
  local r2 = r * r
  for _, e in ipairs(list) do
    local ex, _, ez = e.tr:world()
    local d = (ex - x) ^ 2 + (ez - z) ^ 2
    if d <= r2 and not e.gone then
      local ok = true
      local tags = e.tags
      if must then for _, t in ipairs(must) do if not tags[t:lower()] then ok = false; break end end end
      if ok and cant then for _, t in ipairs(cant) do if tags[t:lower()] then ok = false; break end end end
      if ok and oneof and #oneof > 0 then
        ok = false
        for _, t in ipairs(oneof) do if tags[t:lower()] then ok = true; break end end
      end
      if ok and Ents[e.guid] then found[#found + 1] = { d, e.guid } end
    end
  end
  table.sort(found, function(a, b) return a[1] < b[1] or (a[1] == b[1] and a[2] < b[2]) end)
  local out = {}
  for i, f in ipairs(found) do out[i] = Ents[f[2]] end
  return out
end
function Sim:FindFirstEntityWithTag(tag)
  local s = tagsets[tag:lower()]
  if s then for e in pairs(s) do if not e.gone then return Ents[e.guid] end end end
end
function Sim:SetActiveAreaCenterpoint(x, y, z) E.center = { x, y, z } end
-- settings.ini: one stored line per key
function Sim:GetSetting(section, key) return host.load("setting:" .. section .. ":" .. key) end
function Sim:SetSetting(section, key, value) host.save("setting:" .. section .. ":" .. key, tostring(value)) end
function Sim:SetAmbientColour(r, g, b) ambient[1], ambient[2], ambient[3] = r, g, b end
function Sim:GetLightAtPoint(x, y, z) return lightAt(x, z) end
function Sim:GetScreenSize() return E.screen.w, E.screen.h end
function Sim:GetScreenPos(x, y, z) local sx, sy = project(x, y, z); return sx, sy end
function Sim:ProjectScreenPos(x, y) local a, b, c = unproject(x, y); if a then return a, b, c end end
function Sim:GetPosition() return E.input.mx, E.input.my end
function Sim:GetEntitiesAtScreenPoint(x, y) return entitiesAt(x, y) end
function Sim:IsKeyDown(k) return E.input.keys[k] == true end
function Sim:GetMouseButtonState(b) return E.input.mouse[b] == true end
function Sim:GetDigitalControl(c) return E.input.digital[c] == true end
function Sim:GetAnalogControl(c) return E.input.analog[c] or (E.input.digital[c] and 1 or 0) end
function Sim:SetCameraPos(x, y, z) cam.px, cam.py, cam.pz = x, y, z end
function Sim:GetCameraPos() return cam.px, cam.py, cam.pz end
function Sim:SetCameraDir(x, y, z) cam.dx, cam.dy, cam.dz = x, y, z end
function Sim:SetCameraUp(x, y, z) cam.ux, cam.uy, cam.uz = x, y, z end
function Sim:SetCameraFOV(f) cam.fov = f end
function Sim:LuaPrint(...) if host.log then host.log(...) end end
local WORLDS = { survival = true, adventure = true, cave = true, shipwrecked = true, volcano = true, porkland = true }
local function isworld(name) return WORLDS[name:match("^(%a+)_%d") or ""] end
function Sim:GetPersistentString(name, cb)
  if E.scenery.hook then E.scenery.hook() end
  local s = host.load(name)
  if s and isworld(name) then E.explored = host.load("explored:" .. name) end
  if cb then cb(s ~= nil, s or "") end
end
function Sim:SetPersistentString(name, data, encode, cb)
  host.save(name, data)
  if isworld(name) and map.w > 0 then host.save("explored:" .. name, map:PackSeen()) end
  if cb then cb(true) end
end
function Sim:CheckPersistentStringExists(name, cb) cb(host.load(name) ~= nil) end
function Sim:ErasePersistentString(name, cb) host.save(name, nil); host.save("explored:" .. name, nil); if cb then cb(true) end end
function Sim:GenerateNewWorld(genparam, modparam, cb) E.gen = { genparam, modparam, cb } end   -- run between frames
function Sim:GetUserID() return "" end
function Sim:GetUsersName() return "Player" end
function Sim:GetSteamIDNumber() return 0 end
function Sim:GetModDirectoryNames() return {} end
function Sim:GetFileModificationTime() return 0 end
function Sim:IsDLCEnabled(i) return E.dlc.on[i] or false end
function Sim:IsDLCInstalled(i) return E.dlc.installed[i] or false end
function Sim:SetDLCEnabled(i, v)   -- takes effect on files at the next restart
  E.dlc.on[i] = E.dlc.installed[i] and v and true or false
  host.save("engine_dlc", E.dlc.list(E.dlc.on))
end
function Sim:GetUserHasLicenseForApp() return false end
function Sim:IsNetbookMode() return false end
function Sim:IsDebugPaused() return false end
function Sim:IsMoviePlaying() return false end
function Sim:IsBugReportRunning() return false end
function Sim:ShouldPlayIntroMovie() return false end
function Sim:ShouldWarnModsLoaded() return false end
function Sim:GetLanguageCode() return "english" end
function Sim:GetTimeScale() return E.timescale or 1 end
function Sim:SetTimeScale(s) E.timescale = s end
function Sim:GetDebugRenderEnabled() return false end
function Sim:GetDebugPhysicsRenderEnabled() return false end
function Sim:GetFPS() return 30 end
function Sim:GetSoundVolume() return 1 end
function Sim:GetWorkshopUpdateStatus() return false end
function Sim:GetWorkshopMods() return {} end
function Sim:GetSailorClue() return nil end
function Sim:GetMOTDImage() end
function Sim:WorldPointInPoly(x, z, poly)
  local inside, j = false, #poly
  for i = 1, #poly do
    local xi, zi, xj, zj = poly[i][1], poly[i][2], poly[j][1], poly[j][2]
    if ((zi > z) ~= (zj > z)) and (x < (xj - xi) * (z - zi) / (zj - zi) + xi) then inside = not inside end
    j = i
  end
  return inside
end
function Sim:Reset() E.reset = true end
function Sim:SetInstanceParameters(p) E.params = p end
function Sim:Quit() E.quit = true end
function Sim:RegisterPrefab() end
function Sim:SetSoundVolume(bus, v) sounds[#sounds + 1] = { "bus", bus, 0, "", v, 0 } end
function Sim:LoadFont(file, alias) E.fontNames[alias] = file end
function Sim:LoadPrefabs() end
quiet(Sim, "GetAgreementsSetting ProfilerPop ProfilerPush SendJSMessage UnloadPrefabs UnLoadPrefabs SetReverbPreset SendProfileStats SetDebugRenderEnabled SetNetbookMode SetLowPassFilter SetHighPassFilter QueryServer ToggleFrameProfiler UpdateDebugTexture UnregisterAllPrefabs UnloadAllPrefabs ToggleDebugPause ToggleDebugCamera SetUseUnicode SetMemoryTracking SetDebugPhysicsRenderEnabled SendUITrigger PrintTextureInfo PreloadFile OnAssetPathResolve LogBulkMetric UnloadFont SetupFontFallbacks SetUIRoot SetRenderPassDefaultEffect SetMemInfoTrackingInterval SetListener SetFilmScratchTexture SetErosionTexture SetDebugCameraTarget SetDebugCameraRotation SetAgreementsSetting SendHardwareStats SendGameStat RequestPlayerID RenderOneFrame RemapSoundEvent PurgeLuaFileCache Profile TogglePause ToggleDebugTexture StopMovie StopLuaMemTracking StartLuaMemTracking Step PlayMovie AdjustFontAdvance ForceAbort EnableUserDataCollection ClearDSP UpdateWorkshopMods UpdateDeviceCaps Hook FileBugReport DumpMemoryStats DebugPause DeleteSetting LoadKlumpFile SetDSP")
E.sim = sim

------------------------------------------------------------------ per-tick work
local SLEEP = 64
local sleepclock = 0
local function dist2(e)
  local x, _, z = e.tr:world()
  return (x - E.center[1]) ^ 2 + (z - E.center[3]) ^ 2
end
local function setSleep(e, v)
  if (e.asleep or false) == v then return end
  e.asleep = v
  if v then awake[e] = nil; moving[e] = nil; OnEntitySleep(e.guid)
  else
    awake[e] = true
    OnEntityWake(e.guid)
    if e.phys and (e.phys.motor or e.phys.over) then moving[e] = true end
    if e.anim and not e.anim.loop and not e.anim.done then animating[e] = true end
  end
end
local function sleeping(dt)
  local list = pending
  pending = {}
  for _, e in ipairs(list) do
    if not e.gone then
      if e.cansleep and dist2(e) > SLEEP * SLEEP then setSleep(e, true)
      elseif not e.asleep then OnEntityWake(e.guid) end   -- creatures get their brains from the first wake
    end
  end
  sleepclock = sleepclock + dt
  if sleepclock < 0.5 then return end
  sleepclock = 0
  local drop = {}
  for e in pairs(awake) do
    if e.tr and e.cansleep and dist2(e) > (SLEEP + 8) ^ 2 then drop[#drop + 1] = e end
  end
  for _, e in ipairs(drop) do if not e.gone then setSleep(e, true) end end
  local cx, cz = E.center[1], E.center[3]
  for _, e in ipairs(near(cx, cz, SLEEP, {})) do
    if e.asleep and not e.gone and dist2(e) <= SLEEP * SLEEP then setSleep(e, false) end
  end
end
E.wakeAll = sleeping

local function collide(e, p)
  local x, _, z = e.tr:world()
  if not p.collides then return end
  local around = near(x, z, 4, {})
  for o in pairs(wide) do
    if o.gone or not o.phys then wide[o] = nil
    elseif not o.asleep then around[#around + 1] = o end
  end
  for _, o in ipairs(around) do
    local q = o.phys
    if q and o ~= e and q.active and q.collides and not o.gone then
      local iHit = floor(p.mask / max(1, q.group)) % 2 == 1
      if iHit and q.group > 0 then
        local ox, _, oz = o.tr:world()
        local dx, dz = x - ox, z - oz
        local d = sqrt(dx * dx + dz * dz)
        local need = p.r + q.r
        if q.box and d < need then
          -- nearest point of the box, in the box's own axes
          local a = o.tr.rot * pi / 180
          local c, s = cos(a), sin(a)
          local u, v = dx * c - dz * s, dx * s + dz * c
          local bu, bv = max(-q.box[1], min(q.box[1], u)), max(-q.box[2], min(q.box[2], v))
          local du, dv = u - bu, v - bv
          d = sqrt(du * du + dv * dv)
          need = p.r
          if d < 0.001 then   -- inside: leave by the nearer side
            if q.box[1] - abs(u) < q.box[2] - abs(v) then du, dv, need = u < 0 and -1 or 1, 0, p.r + q.box[1] - abs(u)
            else du, dv, need = 0, v < 0 and -1 or 1, p.r + q.box[2] - abs(v) end
            dx, dz, need, d = du * c + dv * s, -du * s + dv * c, need + 1, 1
          else dx, dz = du * c + dv * s, -du * s + dv * c end
        end
        if d < need and abs(e.tr.y - o.tr.y) < 2 then
          if d < 0.001 then dx, dz, d = 1, 0, 1 end
          local push = need - d
          if q.mass > 0 then push = push * q.mass / (p.mass + q.mass) end
          e.tr.x, e.tr.z = e.tr.x + dx / d * push, e.tr.z + dz / d * push
          x, z = e.tr.x, e.tr.z
          if PhysicsCollisionCallbacks[e.guid] or PhysicsCollisionCallbacks[o.guid] then OnPhysicsCollision(e.guid, o.guid) end
          if e.gone then return end
        end
      end
    end
  end
end
local function physics(dt)
  local list = {}
  for e in pairs(moving) do list[#list + 1] = e end
  for _, e in ipairs(list) do
    local p, t = e.phys, e.tr
    if not p or not t or e.gone or not p.active then moving[e] = nil
    else
      local m = p.over or p.motor
      local vx, vy, vz = p.vx, p.vy, p.vz
      if m then
        local r = t.rot * pi / 180
        local c, s = cos(r), sin(r)
        vx = vx + m[1] * c + m[3] * s
        vz = vz - m[1] * s + m[3] * c
        vy = vy + m[2]
      end
      if t.y > 0.01 or p.vy ~= 0 then p.vy = p.vy - 20 * dt end
      local nx, ny, nz = t.x + vx * dt, t.y + vy * dt, t.z + vz * dt
      if ny <= 0 then
        ny = 0
        if p.vy < -1 and p.rest > 0 then p.vy = -p.vy * p.rest else p.vy = 0 end
        local f = max(0, 1 - (p.friction + 2) * dt * 4)
        p.vx, p.vz = p.vx * f, p.vz * f
      end
      -- walls: stop at the edge of the land
      local wet = nil
      if floor(p.mask / 64) % 2 == 1 then wet = side(t.x, t.z) end
      local function open(x, z) local tx, ty = map:GetTileCoordsAtPoint(x, 0, z); return walkable(tx, ty, wet) end
      if p.mass > 0 and map.w > 0 and not e.parent and open(t.x, t.z) then
        if not open(nx, nz) then
          if open(nx, t.z) then nz = t.z
          elseif open(t.x, nz) then nx = t.x
          else nx, nz = t.x, t.z end
        end
      end
      t.x, t.y, t.z = nx, ny, nz
      if p.mass > 0 and ny < 2 then collide(e, p) end
      if not e.gone then
        regrid(e)
        if not m and t.y == 0 and abs(p.vx) < 0.05 and abs(p.vz) < 0.05 and p.vy == 0 then
          p.vx, p.vz = 0, 0; moving[e] = nil
        end
      end
    end
  end
end

local function watch()
  for e, w in pairs(watchers) do
    if e.tr then
      local x, _, z = e.tr:world()
      local v = lightAt(x, z)
      local lit = w.inlight
      if lit and v < w.dark then lit = false elseif not lit and v > w.light then lit = true end
      if lit ~= w.inlight then
        w.inlight, w.since = lit, E.time
        local inst = Ents[e.guid]
        if inst then inst:PushEvent(lit and "enterlight" or "enterdark") end
      end
    end
  end
end

local scenery = assert(loadfile(ROOT .. "/scenery.lua"))(E, map)
E.scenery = scenery
-- one simulation step plus the per-frame updates
function E.step()
  local dt = E.dt
  if scenery.hook then scenery.hook() end
  if E.gen then
    local g = E.gen
    E.gen = nil
    g[3](host.generate(g[1], g[2]))
  end
  local paused = (E.timescale or 1) == 0
  if not paused then
    E.tick = E.tick + 1
    E.time = E.tick * dt
  end
  if TheCamera then E.heading = TheCamera.heading end
  WallUpdate(dt)
  if not paused and inGamePlay then
    scenery.tick()
    sleeping(dt)
    Update(dt)
    physics(dt)
    updateAnims(dt)
    watch()
    if E.flooding and not E.flooding.e.gone then E.flooding:Tick() end
    if E.tick % 15 == 0 and map.w > 0 and (E.center[1] ~= 0 or E.center[3] ~= 0) then
      map:Visit(E.center[1], E.center[3])
      map:Reveal(E.center[1], E.center[3], 9)
    end
    PostUpdate(dt)
  else
    if inGamePlay then sleeping(dt) end
    updateAnims(dt)
  end
end
E.entity = function(guid) return ents[guid] end
E.near, E.lights, E.UITransform, E.bankData = near, lights, UITransform, bankData
E.envelopes = envelopes
function E.takeParticles() local t = emitting; emitting = {}; return t end
return E
