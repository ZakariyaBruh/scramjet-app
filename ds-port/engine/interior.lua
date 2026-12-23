-- Hamlet: rooms behind doors, the clouds round its islands, the jungle canopy and the waterfalls.
--
-- A room is not on the map. The game keeps the occupied one far out at one fixed point and
-- parks the rest at another, and the engine puts a small square of floor under both.
local E, class, map, Map, MiniMap = ...
local floor, abs, max = math.floor, math.abs, math.max
local M = {}
local quiet = function(cls, names) for n in names:gmatch("%S+") do cls[n] = function() end end end

------------------------------------------------------------------ rooms
local Manager = class("InteriorManager")
local rooms, count = {}, 0
local centres = { {}, {} }       -- where the occupied room is, where the others wait
local floorTile = 34
local REACH = 10                 -- tiles either side of the centre: 21 by 21 in all
function Manager:CreateInterior(width, height, depth, walls, ground)
  count = count + 1
  rooms[count] = { width = width, height = height, depth = depth, walls = walls, floor = ground }
  return count
end
function Manager:SetCurrentCenterPos2d(x, z) centres[1] = { x, z } end
function Manager:SetDormantCenterPos2d(x, z) centres[2] = { x, z } end
function Manager:SetInteriorTile(t) floorTile = t end
M.manager = setmetatable({}, Manager)

function Map:AddInterior() end
function Map:SetInterior(h) self.room = rooms[h] end
function Map:SetInteriorFloorTexture(h, tex) if rooms[h] and tex then rooms[h].floor = tex end end
function Map:SetInteriorWallsTexture(h, tex) if rooms[h] and tex then rooms[h].walls = tex end end
function Map:SetOneWayEdgeCollision(v) self.oneway = v end
local inside = Map.GetTile
function Map:GetTile(x, y)
  if x >= 0 and y >= 0 and x < self.w and y < self.h then return inside(self, x, y) end
  local wx, wz = (x - self.w / 2) * 4, (y - self.h / 2) * 4
  for i = 1, 2 do
    local c = centres[i]
    if c[1] and abs(wx - c[1]) <= REACH * 4 + 2 and abs(wz - c[2]) <= REACH * 4 + 2 then return floorTile end
  end
  return 255
end
-- the room to draw, and where it stands
function M.room() local c = centres[1]; if map.room and c[1] then return map.room, c[1], c[2] end end

------------------------------------------------------------------ the room plan on the map screen
quiet(MiniMap, "SetRevealRadiusMultiplier RebuildLayer SetPlayerRoomDimensions")
function MiniMap:ForceInteriorMinimap(v) self.forced = v end
function MiniMap:SetInteriorMapRoomScale(s) self.roomscale = s end
function MiniMap:SetPlayerWorldPrevPos(x, y, z) self.outside = { x, z } end
function MiniMap:DestroyInteriorMapRooms() self.plan = nil end
function MiniMap:AddInteriorMapRoom(name, tex, depth, width, fd, fw, visited, here, x, y)
  self.plan = self.plan or { rooms = {}, order = {}, links = {}, rev = (self.planrev or 0) + 1 }
  self.planrev = self.plan.rev
  local r = { name = name, tex = tex, depth = depth, width = width, fd = fd, fw = fw, visited = visited, here = here, x = x, y = y, icons = {} }
  self.plan.rooms[name] = r
  self.plan.order[#self.plan.order + 1] = r
end
function MiniMap:AddPrefabMapSymbol(name, guid)
  local r = self.plan and self.plan.rooms[name]
  if r then r.icons[#r.icons + 1] = guid end
end
local function link(self, a, b, dx, dy, locked, hidden, unknown)
  if hidden or not self.plan then return end
  local key = a .. ">" .. b .. ">" .. dx
  if self.plan.links[key] then return end
  local l = { a = a, b = b, dx = dx, dy = dy, look = unknown and 2 or locked and 1 or 0 }
  self.plan.links[key] = l
  self.plan.links[#self.plan.links + 1] = l
end
-- the first room named lies north (or east) of the second
function MiniMap:ConnectInteriorsNorthToSouth(n, s, ...) link(self, s, n, 0, 1, ...) end
function MiniMap:ConnectInteriorsEastToWest(e, w, ...) link(self, w, e, 1, 0, ...) end
function MiniMap:PositionPrefabMapSymbols()
  local plan = self.plan
  if not plan then return end
  local here
  for _, r in ipairs(plan.order) do if r.here then here = r end end
  here = here or plan.order[1]
  here.x, here.y = here.x or 0, here.y or 0
  -- walk the doors outward from the occupied room
  local queue, i = { here }, 1
  while queue[i] do
    local r = queue[i]
    for _, l in ipairs(plan.links) do
      local o, sx = nil, 1
      if l.a == r.name then o = plan.rooms[l.b] elseif l.b == r.name then o, sx = plan.rooms[l.a], -1 end
      if o and not o.x then
        o.x, o.y = r.x + l.dx * sx, r.y + l.dy * sx
        queue[#queue + 1] = o
      end
    end
    i = i + 1
  end
end
-- one line per room, link and icon, in units of a room's own width and depth
function MiniMap:PlanText()
  local out = { "S " .. (self.roomscale or 2.5) }
  local plan = self.plan
  for _, r in ipairs(plan.order) do
    if r.x and r.visited then
      out[#out + 1] = string.format("R %g %g %g %g %g %g %d %s", r.x, r.y, r.width, r.depth, r.fw, r.fd, r.here and 1 or 0, r.tex or "levels/textures/map_interior/mini_ruins_slab.tex")
    end
  end
  for _, l in ipairs(plan.links) do
    local a, b = plan.rooms[l.a], plan.rooms[l.b]
    if a and b and a.x and b.x and (a.visited or b.visited) then
      out[#out + 1] = string.format("L %g %g %d %d %d %g %g", a.x, a.y, l.dx, l.dy, l.look, a.width, a.depth)
    end
  end
  for _, r in ipairs(plan.order) do
    if r.x and r.visited then
      local c = r.here and centres[1] or centres[2]
      for _, guid in ipairs(r.icons) do
        local e = E.ents[guid]
        local me = e and e.mini
        if me and me.icon and not me.off and e.tr and not e.gone then
          local x, _, z = e.tr:world()
          -- rooms are seen from the south: north is towards smaller x, east towards larger z
          out[#out + 1] = string.format("I %g %g %g %g %d %s", r.x, r.y, (z - (c[2] or 0)) / r.width, -(x - (c[1] or 0)) / r.depth, me.pri or 0, me.icon)
        end
      end
    end
  end
  return table.concat(out, "\n")
end

------------------------------------------------------------------ waves and clouds
local Band = class("WaveComponent")
function Band:SetRegionSize(u, step) self.u, self.step = u, step end
function Band:SetWaveSize(w, h) self.w, self.h = w, h end
function Band:SetWaveTexture(t) self.tex = t end
Band.SetCloudSize, Band.SetCloudTexture = Band.SetWaveSize, Band.SetWaveTexture
quiet(Band, "SetWaveEffect SetCloudEffect")
function Band:SetMultColour(r, g, b, a) self.mult = { r, g, b, a } end
function M.newBand(e) M.band = setmetatable({ e = e }, Band); return M.band end

------------------------------------------------------------------ canopy
-- Clumps of leaves on a loose grid; each sways on its own.
local canopy = { tiles = {}, scale = 6, radius = 7, step = 7, cull = 40, strength = 0.6, rot = 20, trans = 1, rotspeed = 0.66, transspeed = 0.5 }
M.canopy = canopy
function M.install(Sim)
  function Sim:SetCanopyTexture(t) canopy.tex = t end
  function Sim:SetCanopyEnabled(v) canopy.on = v end
  function Sim:SetCanopyTileTypes(list) canopy.tiles = {}; for _, t in ipairs(list) do canopy.tiles[t] = true end end
  function Sim:SetCanopyStrength(v) canopy.strength = v end
  function Sim:SetCanopyScale(v) canopy.scale = v end
  function Sim:SetCanopyTileGridRadius(v) canopy.radius = v end
  function Sim:SetCanopyTileDistance(v) canopy.step = v end
  function Sim:SetCanopyCullTileDistance(v) canopy.cull = v end
  function Sim:SetCanopyMaxRotation(v) canopy.rot = v end
  function Sim:SetCanopyMaxTranslation(v) canopy.trans = v end
  function Sim:SetCanopyRotSpeed(v) canopy.rotspeed = v end
  function Sim:SetCanopyTransSpeed(v) canopy.transspeed = v end
  function Sim:UpdateCanopyRenderer() canopy.seen = E.time end
  function Sim:GetAmbientColour() return E.ambient[1] * 255, E.ambient[2] * 255, E.ambient[3] * 255 end
  function Sim:GetBirdsong() return "" end
  function Sim:AtlasContains(atlas, tex) return E.elementSize(atlas, tex) > 0 end
  function Sim:ResetErrorShown() end
  function Sim:FirstTimePlayingAfterInstall() return false end
  function Sim:AgreementsSettingsExistedOnStartup() return true end
  function Sim:GetBuildDate() return 0 end
  local started = 0
  function Sim:StartTimer() started = os.clock() end
  function Sim:StopTimer() return os.clock() - started end
end
local function hash(a, b) local v = math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - floor(v) end
function M.leaves(push, cx, cz)
  local c = canopy
  if not (c.on and c.tex and c.seen and E.time - c.seen < 0.5) or map.room then return end
  local gx, gz = floor(cx / c.step + 0.5), floor(cz / c.step + 0.5)
  for j = -c.radius, c.radius do
    for i = -c.radius, c.radius do
      local ix, iz = gx + i, gz + j
      local x, z = ix * c.step, iz * c.step
      local dx, dz = x - cx, z - cz
      if dx * dx + dz * dz < c.cull * c.cull and c.tiles[map:GetTile(map:GetTileCoordsAtPoint(x, 0, z))] then
        local h, k = hash(ix, iz), hash(iz, ix + 7)
        local sway = math.sin(E.time * c.rotspeed + h * 6.283)
        local a = E.time * c.transspeed + k * 6.283
        push(x + math.cos(a) * c.trans * h, z + math.sin(a) * c.trans * k, h * 360 + sway * c.rot, c.scale, c.strength)
      end
    end
  end
end

------------------------------------------------------------------ waterfalls: where the lily ponds meet the edge
local falls, fallsrev
function M.waterfalls()
  if fallsrev == map.rev then return falls end
  fallsrev, falls = map.rev, {}
  if map.w == 0 or E.waterfalls == false then return falls end
  local t, w = map.t, map.w
  for k = 1, w * map.h do
    if t[k] == 64 then
      local x, y = (k - 1) % w, floor((k - 1) / w)
      for _, d in ipairs({ { 1, 0 }, { -1, 0 }, { 0, 1 }, { 0, -1 } }) do
        if (map:GetTile(x + d[1], y + d[2])) == 1 then
          falls[#falls + 1] = { (x - w / 2) * 4 + d[1] * 2, 0, (y - map.h / 2) * 4 + d[2] * 2, d[1], d[2] }
        end
      end
    end
  end
  return falls
end
function Map:GetNumWaterfalls() return #M.waterfalls() end
function Map:GetWaterfallPosition(i) local f = M.waterfalls()[i + 1]; if f then return f[1], f[2], f[3] end end

return M
