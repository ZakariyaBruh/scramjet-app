local E = ...
local L = assert(loadfile_raw(PLAYDIR .. "/lib_play.lua"))(E)
local run, say = L.run, L.say
run(5)
local p = GetPlayer()
p.components.health:SetInvincible(true)
say("world", GetWorld().prefab, "mode", SaveGameIndex:GetCurrentMode(), "ents", NumEnts, "at", p:GetPosition(), "driving", p.components.driver and p.components.driver:GetIsDriving())
if GetWorld().prefab == "shipwrecked" and not os.getenv("BACK") then
  local v = FindEntity(p, 100000, function(e) return e.prefab == "volcano" end)
  say("volcano", v, v and v:GetPosition())
  local q = v:GetPosition()
  p.Physics:Teleport(q.x + 14, 0, q.z)
  local boat = SpawnPrefab("cargoboat"); boat.Transform:SetPosition(q.x + 14, 0, q.z)
  p.components.driver:OnMount(boat); run(2)
  v.components.activatable:DoActivate(p); run(2)
  local s = TheFrontEnd:GetActiveScreen()
  say("screen", s and s.name)
  if s and s.menu then s.menu.items[1].onclick() end
  run(10)
  say("reset", E.reset)
elseif GetWorld().prefab == "volcanolevel" then
  local n = L.count(); local t = {}
  for k, v in pairs(n) do t[#t + 1] = k .. "=" .. v end table.sort(t) say(table.concat(t, " "):sub(1, 1500))
  for i = 1, 4 do GetClock():NextPhase(); run(5) end
  local altar = FindEntity(p, 1000, function(e) return e.prefab == "volcano_altar" end)
  say("altar", altar, altar and altar:GetPosition())
  if altar then
    local q = altar:GetPosition(); p.Physics:Teleport(q.x + 4, 0, q.z); run(3)
    say("altar states", altar.sg and altar.sg.currentstate.name, "appease", altar.components.appeasement ~= nil)
    if altar.components.appeasement then
      local it = SpawnPrefab("dragoonheart"); p.components.inventory:GiveItem(it)
      p:PushBufferedAction(BufferedAction(p, altar, ACTIONS.APPEASE, it)); say("appease", L.watch(altar, 8))
    end
  end
  local x = FindEntity(p, 1000, function(e) return e.prefab == "volcano_exit" end)
  say("exit", x, x and x:GetPosition())
  local q = x:GetPosition(); p.Physics:Teleport(q.x + 2, 0, q.z); run(1)
  x.components.activatable:DoActivate(p); run(2)
  local s = TheFrontEnd:GetActiveScreen()
  if s and s.menu then s.menu.items[1].onclick() end
  run(10)
  say("reset", E.reset)
else
  for i = 1, 2 do GetClock():NextPhase(); run(5) end
end
if E.reset then E.setparams(E.params) end
if E.saved_store then E.saved_store() end
