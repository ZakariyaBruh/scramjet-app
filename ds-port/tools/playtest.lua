-- scripted smoke test, run inside headless.lua once gameplay has started
local E, stamp = ...
io.stdout:setvbuf("line")
local say = function(...) io.write(string.format(...), "\n") end
local p = GetPlayer()
local function run(sec) for i = 1, math.floor(sec * 30) do E.step() end end
local function pos(e) local x, _, z = e.Transform:GetWorldPosition(); return x, z end
local function tap(control) E.input.digital[control] = true; OnControl(control, true, 1); run(0.1); E.input.digital[control] = false; OnControl(control, false, 0); run(0.1) end
run(14); say("state after wakeup: %s", p.sg.currentstate.name)
-- walk with the keys
local x0, z0 = pos(p)
E.input.digital[CONTROL_MOVE_RIGHT] = true; run(2); E.input.digital[CONTROL_MOVE_RIGHT] = false; run(0.5)
local x1, z1 = pos(p)
say("walked %.1f units", math.sqrt((x1 - x0) ^ 2 + (z1 - z0) ^ 2))
-- click on the ground
E.input.mx, E.input.my = 900, 500
run(0.2); tap(CONTROL_PRIMARY); run(2)
local x2, z2 = pos(p)
say("click-walk moved %.1f units", math.sqrt((x2 - x1) ^ 2 + (z2 - z1) ^ 2))
-- space bar: gather whatever is nearby
local function nearest(prefab)
  local best, bd
  for _, v in pairs(Ents) do
    if v.prefab == prefab and v.Transform and not v:IsInLimbo() then
      local x, z = pos(v); local px, pz = pos(p)
      local d = (x - px) ^ 2 + (z - pz) ^ 2
      if not bd or d < bd then best, bd = v, d end
    end
  end
  return best
end
local function have(n) local _, c = p.components.inventory:Has(n, 1); return c end
for _, want in ipairs({ { "grass", "cutgrass" }, { "sapling", "twigs" }, { "flint", "flint" }, { "evergreen", "log" } }) do
  local t = nearest(want[1])
  if t then
    local tx, tz = pos(t)
    p.Transform:SetPosition(tx + 1.5, 0, tz); run(1)
    if want[1] == "evergreen" then
      local axe = SpawnPrefab("axe"); p.components.inventory:Equip(axe)
      for i = 1, 40 do tap(CONTROL_ACTION); run(0.6) end
      run(2); for i = 1, 8 do tap(CONTROL_ACTION); run(1.5) end
    else
      tap(CONTROL_ACTION); run(3)
    end
    say("%-10s -> %s %d", want[1], want[2], have(want[2]))
  else say("no %s found", want[1]) end
end
-- craft through the builder, the same call the crafting menu makes
for _, n in ipairs({ "cutgrass", "twigs", "log", "flint", "rocks", "goldnugget" }) do
  for i = 1, 20 do p.components.inventory:GiveItem(SpawnPrefab(n)) end
end
for _, r in ipairs({ "axe", "pickaxe", "torch", "campfire", "researchlab", "spear" }) do
  local rec = GetRecipe(r)
  say("craft %-12s can=%s", r, tostring(p.components.builder:CanBuild(r)))
end
p.components.builder:DoBuild("torch"); run(3)
p.components.builder:DoBuild("campfire", p:GetPosition() + Vector3(2, 0, 0)); run(3)
p.components.builder:DoBuild("researchlab", p:GetPosition() + Vector3(-4, 0, 0)); run(3)
say("campfire placed=%s science machine=%s", tostring(nearest("campfire") ~= nil), tostring(nearest("researchlab") ~= nil))
stamp("crafted")
-- night without light, then morning
for i = 1, 2 do GetClock():NextPhase(); run(5); say("phase=%s ambient=%.2f inlight=%s hp=%.0f", GetClock():GetPhase(), E.ambient[1], tostring(p.LightWatcher:IsInLight()), p.components.health.currenthealth) end
for _, v in pairs(Ents) do if v.prefab == "campfire" and v.components.burnable then v:Remove() break end end
p.Transform:SetPosition(pos(p)); local px, pz = pos(p); p.Transform:SetPosition(px + 30, 0, pz)
run(12); say("in the dark: hp=%.0f sanity=%.0f", p.components.health.currenthealth, p.components.sanity.current)
p.components.health:SetInvincible(true)
GetClock():NextPhase(); run(5); say("phase=%s day=%d", GetClock():GetPhase(), GetClock():GetNumCycles() + 1)
-- live through several days quickly, with monsters around
for _, m in ipairs({ "spider", "hound", "pigman", "beefalo", "rabbit", "frog", "bee", "butterfly", "tentacle", "merm", "walrus", "tallbird", "krampus", "deerclops" }) do
  local e = SpawnPrefab(m)
  if e then local x, z = pos(p); e.Transform:SetPosition(x + math.random(-12, 12), 0, z + math.random(-12, 12)) else say("cannot spawn %s", m) end
  run(4)
end
stamp("monsters")
local t = os.clock()
io.stdout:setvbuf("line")
for chunk = 1, tonumber(os.getenv("DAYS") or "1") * 24 do
  local hits, total = {}, 0
  if os.getenv("PROF") and chunk == 2 then
    debug.sethook(function()
      local a, b, c = debug.getinfo(2, "Sl"), debug.getinfo(3, "Sl"), debug.getinfo(4, "Sl")
      local function n(i) return i and (i.short_src:match("[^/]+$") .. ":" .. i.currentline) or "" end
      local k = n(a) .. " < " .. n(b) .. " < " .. n(c)
      hits[k] = (hits[k] or 0) + 1; total = total + 1
    end, "", 20000)
  end
  run(20)
  debug.sethook()
  if total > 0 then
    local l = {}
    for k, v in pairs(hits) do l[#l + 1] = { v, k } end
    table.sort(l, function(a, b) return a[1] > b[1] end)
    for i = 1, 25 do if l[i] then say("%4.1f%% %s", l[i][1] * 100 / total, l[i][2]) end end
    os.exit()
  end
  local n = { awake = 0, moving = 0 }
  for _, v in pairs(E.ents) do if v.tr and not v.asleep then n.awake = n.awake + 1 end end
  say("sim %ds: cpu %.1fs ents=%d awake=%d clock=%s hp=%.0f mem=%.0fMB", chunk * 20, os.clock() - t, NumEnts, n.awake, GetClock():GetPhase(), p.components.health.currenthealth, collectgarbage("count") / 1024)
end
say("ran %s days in %.1fs cpu, day=%d ents=%d", os.getenv("DAYS") or "1", os.clock() - t, GetClock():GetNumCycles() + 1, NumEnts)
stamp("days")
-- save and keep going
local saved
SaveGameIndex:SaveCurrent(function() saved = true end)
run(2); say("saved=%s", tostring(saved))
