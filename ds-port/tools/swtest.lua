local E, stamp = ...
io.stdout:setvbuf("line")
local function run(sec) for i = 1, math.floor(sec * 30) do E.step(); if E.reset then return end end end
local function say(...) local t = { ... } for i = 1, select("#", ...) do t[#t + 1] = tostring((select(i, ...))) end io.write(table.concat(t, " ", select("#", ...) + 1), "\n") end
run(12)
local p = GetPlayer()
say("world", GetWorld().prefab, "ents", NumEnts, "tile", GetWorld().Map:GetTileAtPoint(p.Transform:GetWorldPosition()))
p.components.health:SetInvincible(true)
for k = 1, 10 do GetClock():NextPhase(); run(8) end
say("done ents", NumEnts, "state", p.sg.currentstate.name)

-- find a stretch of shore, stand on it, launch a raft next to it, board, sail, get off
local map = GetWorld().Map
local start = p:GetPosition()
local land, sea
for r = 2, 300 do
  for a = 0, 63 do
    local x, z = start.x + math.cos(a / 64 * 6.2832) * r, start.z + math.sin(a / 64 * 6.2832) * r
    if map:IsWater(map:GetTileAtPoint(x, 0, z)) then
      local dx, dz = (x - start.x) / r, (z - start.z) / r
      land, sea = Vector3(x - dx * 3, 0, z - dz * 3), Vector3(x + dx * 5, 0, z + dz * 5)
      if not map:IsWater(map:GetTileAtPoint(land.x, 0, land.z)) and map:IsWater(map:GetTileAtPoint(sea.x, 0, sea.z)) then break end
      land = nil
    end
  end
  if land then break end
end
p.Physics:Teleport(land.x, 0, land.z)
run(2)
-- walking at the sea must stop at the shore
local d = (sea - land):GetNormalized()
p.components.locomotor:RunInDirection(-math.atan2(d.z, d.x) / DEGREES)
run(4)
say("walk at sea: now on water =", map:IsWater(map:GetTileAtPoint(p.Transform:GetWorldPosition())))
p.components.locomotor:Stop()
p.Physics:Teleport(land.x, 0, land.z)
for _, boat in ipairs({ "raft", "rowboat", "cargoboat", "armouredboat" }) do
  local raft = SpawnPrefab(boat)
  raft.Transform:SetPosition(sea.x, 0, sea.z)
  run(1)
  p:PushBufferedAction(BufferedAction(p, raft, ACTIONS.MOUNT))
  run(5)
  local at = p:GetPosition()
  say(boat, "driving", p.components.driver:GetIsDriving(), "on water", map:IsWater(map:GetTileAtPoint(at.x, 0, at.z)), "state", p.sg.currentstate.name)
  p.components.locomotor:RunInDirection(-math.atan2(d.z, d.x) / DEGREES)
  run(3)
  p.components.locomotor:Stop()
  run(2)
  local now = p:GetPosition()
  say("  sailed", math.floor(math.sqrt((now.x - at.x) ^ 2 + (now.z - at.z) ^ 2)), "units, still driving", p.components.driver:GetIsDriving())
  p.Physics:Teleport(sea.x, 0, sea.z)
  run(1)
  p:PushBufferedAction(BufferedAction(p, nil, ACTIONS.DISMOUNT, nil, land))
  run(5)
  say("  dismounted: driving", p.components.driver:GetIsDriving(), "on water", map:IsWater(map:GetTileAtPoint(p.Transform:GetWorldPosition())))
  if p.components.driver:GetIsDriving() then p.components.driver:OnDismount() run(2) end
  if raft:IsValid() then raft:Remove() end
  p.Physics:Teleport(land.x, 0, land.z)
  run(1)
end
