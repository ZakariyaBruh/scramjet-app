-- Shipwrecked's tides and monsoon puddles, following the rules of the original program.
--
-- The ground is covered by a grid of cells half a tile wide. Each cell has
--   kind   0 dry, 1 can't be flooded, 2 flooded, 4 spring
--   dist   steps to the nearest spring, 15 at most
--   depth  0..15; anything above 0 counts as flooded
-- Springs are topped up to the target depth and water levels out between neighbours, but
-- drains away wherever the nearest spring is further off than the target depth. During tides
-- the springs are the shore tiles and only beaches can flood; in monsoon season a few random
-- cells of dry land are springs and all land can flood.
local E, class = ...
local floor, abs, min = math.floor, math.abs, math.min

local C = 16                -- cells per chunk side
local C2 = C * C
local REACH = 40            -- cells kept up to date around the player, in each direction
local Flooding = class("Flooding")

local SPRING = { [58] = true, [60] = true, [61] = true, [63] = true, [64] = true }
local WET = { [48] = true, [52] = true, [55] = true, [56] = true, [57] = true, [59] = true, [62] = true,
  [58] = true, [60] = true, [61] = true, [63] = true, [64] = true }
local PAVED = { [2] = true, [10] = true, [11] = true, [12] = true, [35] = true }
local BEACH = 45

function Flooding.new(e)
  E.flooding = setmetatable({ e = e, mode = 1, want = 1, target = 0, freq = 0.005, seed = floor(math.random() * 1e6),
    chunks = {}, awake = {}, forced = {}, rev = 0, at = 0 }, Flooding)
  return E.flooding
end

local function ground(cx, cy)
  local m = E.map
  local tx, ty = floor(cx / 2), floor(cy / 2)
  if tx < 0 or ty < 0 or tx >= m.w or ty >= m.h then return 1 end
  return m.t[ty * m.w + tx + 1] or 1
end
local function width() return E.map.w * 2 end
local function cellAt(x, z) return floor((x + 2) / 2 + E.map.w), floor((z + 2) / 2 + E.map.h) end

-- the same cells are springs every time a world is loaded
local function chance(seed, i)
  local v = math.sin(i * 12.9898 + seed * 0.7233) * 43758.5453
  return v - floor(v)
end

function Flooding:seedCell(cx, cy, i)
  local f = self.forced[i]
  if f then return f, f == 0 and 15 or 0 end
  local g = ground(cx, cy)
  if self.mode == 1 then
    if SPRING[g] then return 4, 0 end
    if g == BEACH then return 0, 15 end
    return 1, 0
  end
  if g <= 1 or g >= 128 or WET[g] then return 1, 0 end
  if chance(self.seed, i) <= self.freq then return 4, 0 end
  return 0, 15
end

-- a chunk holds kind, dist and depth one after the other; false when nothing in it can flood
function Flooding:chunk(kx, ky)
  local w = width() / C
  if kx < 0 or ky < 0 or kx >= w or ky >= E.map.h * 2 / C then return false end
  local k = ky * 4096 + kx
  local c = self.chunks[k]
  if c == nil then
    c = {}
    local any = false
    local W = width()
    for y = 0, C - 1 do
      for x = 0, C - 1 do
        local cx, cy = kx * C + x, ky * C + y
        local kind, dist = self:seedCell(cx, cy, cy * W + cx)
        local n = y * C + x + 1
        c[n], c[n + C2], c[n + 2 * C2] = kind, dist, 0
        if kind ~= 1 then any = true end
      end
    end
    if not any then c = false end
    self.chunks[k] = c
    if c then self:wake(kx, ky) end
  end
  return c
end

function Flooding:wake(kx, ky)
  local a = self.awake
  local k = ky * 4096 + kx
  a[k], a[k - 1], a[k + 1], a[k - 4096], a[k + 4096] = true, true, true, true, true
end

function Flooding:reseed()
  self.mode, self.chunks, self.awake = self.want, {}, {}
  self.rev = self.rev + 1
end

-- change a cell's depth and keep its kind in step
local function pour(self, c, n, delta)
  local old = c[n + 2 * C2]
  local d = old + delta
  if d < 0 then d = 0 elseif d > 15 then d = 15 end
  if d ~= old then
    c[n + 2 * C2] = d
    self.changed = true
    if (d == 0) ~= (old == 0) then self.rev = self.rev + 1 end
  end
  local kind = c[n]
  if kind ~= 1 and kind ~= 4 then c[n] = d > 0 and 2 or 0 end
end

local function level(self, a, i, b, j)
  local ka, kb = a[i], b[j]
  if kb == 1 or ka == 1 then return end
  local limit = self.target
  if (ka == 4 or kb == 4) and limit <= 1 then limit = 0 end
  local da, db = a[i + C2], b[j + C2]
  if da + 1 < db then db = da + 1; b[j + C2] = db; self.changed = true
  elseif db + 1 < da then da = db + 1; a[i + C2] = da; self.changed = true end
  local wa, wb = a[i + 2 * C2], b[j + 2 * C2]
  local ok = true
  if da > limit then
    if wa > 0 then pour(self, a, i, -wa) end
    ok = false
  end
  if db > limit then
    if wb > 0 then pour(self, b, j, -wb) end
    return
  end
  if not ok then return end
  local d = floor(abs(wa - wb) / 2)
  if d > 0 then
    if wa < wb then d = -d end
    pour(self, a, i, -d)
    pour(self, b, j, d)
  end
end

function Flooding:run(kx, ky)
  local c = self:chunk(kx, ky)
  if not c then return end
  local W, H = width(), E.map.h * 2
  local flooring = E.map.flooring or {}
  local left, right, down, up
  self.changed = false
  for x = 0, C - 1 do
    for y = 0, C - 1 do
      local n = y * C + x + 1
      local kind = c[n]
      if kind ~= 1 then
        local cx, cy = kx * C + x, ky * C + y
        if kind == 4 then
          local depth, target = c[n + 2 * C2], self.target
          local g = depth == 0 and target > 0 and ground(cx, cy)
          if g and (PAVED[g] or flooring[g]) then   -- laid floors never spring a leak
            c[n], c[n + C2] = 0, 15
            self.forced[cy * W + cx] = 0
          else
            local delta = target > 1 and target - depth or -depth
            if delta ~= 0 then pour(self, c, n, delta) end
          end
        end
        if self.mode == 1 and c[n + 2 * C2] == 0 then
          local g = ground(cx, cy)
          if not (g >= 55 and g <= 63 or g == BEACH) then c[n] = 1 end
        end
        if c[n] ~= 1 then
          if cx > 0 then
            if x > 0 then level(self, c, n, c, n - 1)
            else
              if left == nil then left = self:chunk(kx - 1, ky) end
              if left then level(self, c, n, left, n + C - 1) end
            end
          end
          if cx < W - 2 then
            if x < C - 1 then level(self, c, n, c, n + 1)
            else
              if right == nil then right = self:chunk(kx + 1, ky) end
              if right then level(self, c, n, right, n - C + 1) end
            end
          end
          if cy > 0 then
            if y > 0 then level(self, c, n, c, n - C)
            else
              if down == nil then down = self:chunk(kx, ky - 1) end
              if down then level(self, c, n, down, n + C2 - C) end
            end
          end
          if cy < H - 2 then
            if y < C - 1 then level(self, c, n, c, n + C)
            else
              if up == nil then up = self:chunk(kx, ky + 1) end
              if up then level(self, c, n, up, n - C2 + C) end
            end
          end
        end
      end
    end
  end
  if self.changed then self:wake(kx, ky) end
end

-- once per simulation step: whatever is still moving near the player, plus a little further off
function Flooding:Tick()
  if E.map.w == 0 then return end
  if self.want ~= self.mode then self.forced, self.seed = {}, floor(math.random() * 1e6); self:reseed() end
  local cx, cy = cellAt(E.center[1], E.center[3])
  local x1, x2 = floor((cx - REACH) / C), floor((cx + REACH) / C)
  local y1, y2 = floor((cy - REACH) / C), floor((cy + REACH) / C)
  local awake, spent = self.awake, 0
  -- a few chunks a step, in turn: the water still spreads faster than the tide rises
  local wide = x2 - x1 + 1
  local all = wide * (y2 - y1 + 1)
  for i = 1, all do
    local j = (self.at + i) % all
    local kx, ky = x1 + j % wide, y1 + floor(j / wide)
    local k = ky * 4096 + kx
    if awake[k] or self.chunks[k] == nil then
      awake[k] = nil
      self:run(kx, ky)
      spent = spent + 1
      if spent == 5 then self.at = j; break end
    end
  end
  if spent == 5 then return end
  for _ = 1, 4 do
    local k = next(awake)
    if not k then break end
    awake[k] = nil
    if self.chunks[k] then self:run(k % 4096, floor(k / 4096)) end
  end
end

function Flooding:find(x, z)
  local cx, cy = cellAt(x, z)
  local kx, ky = floor(cx / C), floor(cy / C)
  return self:chunk(kx, ky), (cy % C) * C + cx % C + 1, cx, cy, kx, ky
end
function Flooding:OnFlood(x, _, z)
  if E.map.w == 0 or not (x and z) then return false end
  local c, n = self:find(x, z)
  return c and c[n + 2 * C2] > 0 or false
end
function Flooding:GetTargetDepth() return self.target end
function Flooding:SetTargetDepth(d)
  d = floor(d)
  if d < 0 then d = 0 end
  if d == self.target then return end
  self.target = d
  for k, c in pairs(self.chunks) do if c then self.awake[k] = true end end
end
function Flooding:ChangeToTideMode() self.want = 1 end
function Flooding:ChangeToFloodMode() self.want = 0 end
function Flooding:GetModeData() return self.want, self.mode end
function Flooding:SetModeData(want, mode)
  self.want = want ~= 0 and 1 or 0
  mode = mode ~= 0 and 1 or 0
  if mode ~= self.mode then self.mode, self.chunks, self.awake = mode, {}, {} end
end
function Flooding:SetSpawnerFrequency(f) self.freq = f end
function Flooding:GetSpawnerFrequency() return self.freq end
function Flooding:SetUpdateInterval() end
function Flooding:GetTileData() end
function Flooding:GetTileCenterPoint(x, _, z)
  local cx, cy = cellAt(x, z)
  if cx < 0 or cy < 0 or cx >= width() or cy >= E.map.h * 2 then return nil end
  return (cx - E.map.w) * 2 - 1, 0, (cy - E.map.h) * 2 - 1
end

-- a few cells are changed by hand (sandbags, dug-up turf, crocodogs); those are remembered and
-- everything else can be worked out again, so a save only needs this much
local function put(self, x, z, kind, dist, depth)
  local c, n, cx, cy, kx, ky = self:find(x, z)
  self.forced[cy * width() + cx] = kind
  if c == false then
    local k = ky * 4096 + kx
    if self.chunks[k] == nil then return end
    self.chunks[k] = nil   -- was all unfloodable; build it again with this cell in it
    self:chunk(kx, ky)
    return
  end
  local was = c[n + 2 * C2]
  c[n], c[n + C2] = kind, dist or c[n + C2]
  if depth then c[n + 2 * C2] = depth end
  if (was > 0) ~= (c[n + 2 * C2] > 0) then self.rev = self.rev + 1 end
  self:wake(kx, ky)
end
function Flooding:SetIsPositionBlocked(x, _, z, blocked, sure)
  local c, n = self:find(x, z)
  local kind = c and c[n] or 1
  if blocked then
    if sure and kind ~= 1 then put(self, x, z, 1) end
  elseif kind == 1 then put(self, x, z, 0, 15) end
end
function Flooding:SetIsPositionFlooded(x, _, z, wet) put(self, x, z, wet and 2 or 0, nil, 0) end
function Flooding:SetPositionPuddleSource(x, _, z)
  local c, n = self:find(x, z)
  if c and c[n] ~= 1 then put(self, x, z, 4, 0, 0) end
end

function Flooding:GetAsString()
  local out = { "1", self.seed, self.mode, self.freq }
  for i, kind in pairs(self.forced) do out[#out + 1] = i .. "=" .. kind end
  return table.concat(out, ";")
end
function Flooding:SetFromString(s)
  local seed, mode, freq, rest = tostring(s):match("^1;(%d+);(%d);([%d%.e%-]+)(.*)$")
  if not seed then return end
  self.seed, self.mode, self.want, self.freq = tonumber(seed), tonumber(mode), tonumber(mode), tonumber(freq)
  self.forced = {}
  for i, kind in rest:gmatch(";(%d+)=(%d+)") do self.forced[tonumber(i)] = tonumber(kind) end
  self:reseed()
end

function Flooding:AddRenderLayer(h) self.layer = h end

-- flooded cells around a point, one byte each, for drawing
function Flooding:Window(x, z, size)
  local cx, cy = cellAt(x, z)
  local x0, y0 = floor(cx / C) * C - size, floor(cy / C) * C - size
  local n = size * 2 + C
  local out, any = {}, false
  for y = 0, n - 1 do
    local wy = y0 + y
    local ky, row = floor(wy / C), wy % C * C + 1 + 2 * C2
    for kx = x0 / C, x0 / C + n / C - 1 do
      local c = self.chunks[ky * 4096 + kx]
      for i = row, row + C - 1 do
        local wet = c and c[i] > 0
        if wet then any = true end
        out[#out + 1] = wet and "\1" or "\0"
      end
    end
  end
  return x0, y0, n, any and table.concat(out) or ""
end
return Flooding
