local E, stamp = ...
io.stdout:setvbuf("line")
local function run(sec) for i = 1, math.floor(sec * 30) do E.step(); if E.reset then return end end end
local function say(...) local t = { ... } for i = 1, select("#", ...) do t[#t + 1] = tostring((select(i, ...))) end io.write(table.concat(t, " ", select("#", ...) + 1), "\n") end
run(6)
local p, w, map = GetPlayer(), GetWorld(), GetWorld().Map
local fl, comp, clock, sm = w.Flooding, w.components.flooding, GetClock(), GetSeasonManager()
p.components.health:SetInvincible(true)
local function count(x, z)
  local n, all = 0, 0
  for dx = -60, 60, 2 do for dz = -60, 60, 2 do
    local g = map:GetTileAtPoint(x + dx, 0, z + dz)
    if g ~= 1 and g ~= 255 and not map:IsWater(g) then all = all + 1; if fl:OnFlood(x + dx, 0, z + dz) then n = n + 1 end end
  end end
  return n .. "/" .. all
end
if os.getenv("AGAIN") then
  local a = p:GetPosition()
  say("reloaded: mode", comp.mode, fl:GetModeData()) say("depth", fl:GetTargetDepth(), "wet", count(a.x, a.z), "season", sm:GetSeason())
  local bag = GetClosestInstWithTag("floodblocker", p, 60)
  if bag then local b = bag:GetPosition(); say("sandbag there, wet under it:", fl:OnFlood(b.x, 0, b.z)) end
  return
end
-- a beach by the sea
local start, beach = p:GetPosition(), nil
for r = 2, 400, 2 do for a = 0, 63 do
  local x, z = start.x + math.cos(a / 64 * 6.2832) * r, start.z + math.sin(a / 64 * 6.2832) * r
  if map:GetTileAtPoint(x, 0, z) == GROUND.BEACH then
    for i = 0, 7 do if map:IsShore(map:GetTileAtPoint(x + math.cos(i * .785) * 5, 0, z + math.sin(i * .785) * 5)) then beach = Vector3(x, 0, z) end end
  end
  if beach then break end
end if beach then break end end
say("beach", beach)
p.Physics:Teleport(beach.x, 0, beach.z)
run(2)
say("day, mode", comp.mode, "wet", count(beach.x, beach.z))
clock.GetMoonPhase = function() return "full" end
clock:SetNormTime(0.80) 
clock.GetNormTime = function() return clock.fake end
for _, t in ipairs({ 0.8, 0.85, 0.9, 0.95, 0.999 }) do clock.fake = t; run(2); say("  tide at", t, "depth", fl:GetTargetDepth(), "wet", count(beach.x, beach.z), "player wet", p:GetIsFlooded()) end
local c = os.clock(); run(5); say("  5 s settled costs", os.clock() - c)
for _, t in ipairs({ 0.05, 0.1, 0.15, 0.25 }) do clock.fake = t; run(2); say("  ebb at", t, "depth", fl:GetTargetDepth(), "wet", count(beach.x, beach.z)) end
clock.fake = nil; clock.GetNormTime = nil; clock.GetMoonPhase = nil
-- monsoon
sm:StartGreen(); sm.percent_season = 0.9
say("season", sm:GetSeason(), "flood season", comp:GetIsFloodSeason())
run(3)
say("mode", comp.mode)
sm:ForcePrecip(); run(2)
comp.timeBetweenFloodIncreases = 1
for i = 1, 5 do run(3); say("  rain", sm:IsRaining(), "depth", fl:GetTargetDepth(), "wet", count(beach.x, beach.z)) end
c = os.clock(); run(5); say("  5 s costs", os.clock() - c)
-- a sandbag on flooded ground
local q = p:GetPosition()
local bag = SpawnPrefab("sandbagsmall_item")
bag.components.deployable:Deploy(Vector3(q.x + 3, 0, q.z), p)
run(1)
for i = 1, 6 do local b = SpawnPrefab("log"); b.Transform:SetPosition(q.x, 0, q.z) end
say("speed mult on flood", p:GetIsFlooded(), p.components.locomotor:GetRunSpeed(), "moisture", p.components.moisture and p.components.moisture:GetMoisture())
SaveGameIndex:SaveCurrent(function() say("saved") end); run(1)
say("string", #fl:GetAsString())
if E.saved_store then E.saved_store() end
-- dry season
sm:StartDry(); sm.percent_season = 0.0
for _, t in ipairs({ 0.05, 0.1, 0.16 }) do sm.percent_season = t; run(4); say("  dry", t, "depth", fl:GetTargetDepth(), "wet", count(q.x, q.z), comp.mode) end
