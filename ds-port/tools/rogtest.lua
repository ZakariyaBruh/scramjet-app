local E, stamp = ...
io.stdout:setvbuf("line")
local function say(...) local t = { ... } for i = 1, select("#", ...) do t[i] = tostring(t[i]) end io.write(table.concat(t, " "), "\n") end
local function run(sec) for i = 1, math.floor(sec * 30) do E.step(); if E.reset then return end end end
run(12)
local n = {}
for _, v in pairs(Ents) do if v.prefab then n[v.prefab] = (n[v.prefab] or 0) + 1 end end
for _, p in ipairs({ "cactus", "deciduoustree", "molehill", "catcoonden", "tumbleweedspawner", "buzzardspawner", "lava_pond", "lightninggoat", "statueglommer", "moose_nesting_ground", "dragonfly_spawner" }) do say("  ", p, n[p] or 0) end
GetPlayer().components.health:SetInvincible(true)
local sm = GetSeasonManager()
say("season", sm.current_season, "rog", IsDLCEnabled(REIGN_OF_GIANTS))
for _, s in ipairs({ "StartWinter", "StartSpring", "StartSummer", "StartAutumn" }) do
  if sm[s] then
    sm[s](sm)
    if sm.ForcePrecip then sm:ForcePrecip() end
    for k = 1, 8 do GetClock():NextPhase(); run(8) end
    say(s, "ok season=", sm.current_season, "temp=", math.floor(sm:GetCurrentTemperature()), "ents", NumEnts)
  end
end
for _, p in ipairs({ "bearger", "deerclops", "moose", "dragonfly", "catcoon", "buzzard", "mole", "lightninggoat", "glommer", "mossling", "birchnutdrake", "warg", "moonrocknugget", "cactus_meat", "icestaff", "firesuppressor", "icebox", "siestahut", "minifan", "watermelonhat" }) do
  local ok, err = pcall(function()
    local e = SpawnPrefab(p)
    if e then
      local x, y, z = GetPlayer().Transform:GetWorldPosition()
      e.Transform:SetPosition(x + 6, 0, z + 6)
      run(4)
      if e:IsValid() then e:Remove() end
    end
  end)
  if not ok then say("FAIL", p, tostring(err):sub(1, 300)) end
end
say("done ents", NumEnts)
