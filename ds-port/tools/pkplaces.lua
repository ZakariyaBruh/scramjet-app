-- Hamlet: the player's own house and a room built onto it, the snake fountain, the roc, the ant queen, the Iron Hulk
local E = ...
local L = assert(loadfile_raw(PLAYDIR .. "/lib_play.lua"))(E)
local run, say = L.run, L.say
run(3)
local p, w = GetPlayer(), GetWorld()
local sp = w.components.interiorspawner
p.components.health:SetMaxHealth(1e7)
local part = os.getenv("PART")
local function where() local c = sp.current_interior; return c and (c.unique_name .. "/" .. tostring(c.dungeon_name)) or "outside" end
local function use(door) p.Physics:Teleport(door:GetPosition():Get()); local ok, why = ACTIONS.USEDOOR.fn({ doer = p, target = door }); if ok then run(3) end return ok, why end
local function find(name) for _, v in pairs(Ents) do if v.prefab == name and not v:HasTag("INLIMBO") then return v end end end
local function near(fn, r) local q = p:GetPosition() for _, v in ipairs(TheSim:FindEntities(q.x, 0, q.z, r or 40)) do if fn(v) then return v end end end
if part == "house" then
  local h = find("playerhouse_city") say("house", h, "locked", h.components.door.disabled)
  local deed = SpawnPrefab("deed") if deed.OnBought then deed.OnBought(deed) elseif deed.components.shopdispenser then end w:PushEvent("deedbought") p.homeowner = true run(1)
  say("after the deed: locked", h.components.door.disabled, "enter", use(h)) say("in", where())
  local pre = near(function(v) return v:HasTag("predoor") end)
  if not pre then
    -- a door kit goes on a wall first
    local r = sp.current_interior
    local o = sp:getSpawnOrigin() local d = SpawnPrefab("wood_door") say("door kit", d) d.Transform:SetPosition(o.x, 0, o.z + r.width / 2) if d.components.fixable then end
    pre = near(function(v) return v:HasTag("predoor") end)
  end
  say("wall door", pre)
  if pre then
    local kit = SpawnPrefab("construction_permit") p.components.inventory:GiveItem(kit)
    say("build room", ACTIONS.BUILD_ROOM.fn({ doer = p, target = pre, invobject = kit })) run(1)
    say("through it", use(pre)) say("in", where())
    local back = near(function(v) return v.components.door and not v.components.door.disabled end) say("back", back, back and use(back)) say("in", where())
  end
  local out = near(function(v) return v.prefab == "prop_door" and v.components.door and v:HasTag("guard_entrance") end) say("leave", out, out and use(out)) say("in", where())
elseif part == "fountain" then
  local f = find("pugalisk_fountain") say("fountain", f, "trap", TheSim:FindFirstEntityWithTag("pugalisk_trap_door"))
  p.Physics:Teleport((f:GetPosition() + Vector3(3, 0, 0)):Get()) run(3)
  say("drink", ACTIONS.ACTIVATE.fn({ doer = p, target = f })) run(12)
  local s = near(function(v) return v.prefab == "pugalisk" end, 60) say("pugalisk", s, s and s.sg and s.sg.currentstate.name, "drop", p.components.inventory:Has("waterdrop", 1))
  if s then local h0 = p.components.health.currenthealth run(20) say("hurt me by", h0 - p.components.health.currenthealth, "pieces", L.count("pugalisk_body")) 
    local n = 0 while s:IsValid() and not s.components.health:IsDead() and n < 60 do s.components.health:DoDelta(-300) n = n + 1 run(0.5) end run(15) say("dead", not s:IsValid() or s.components.health:IsDead(), "skull", find("pugalisk_skull"), "corpse") end
elseif part == "roc" then
  while GetClock():IsNight() do run(5) end
  w.components.rocmanager.nexttime = 0 w.components.rocmanager:Spawn()
  local r = w.components.rocmanager.roc say("roc", r)
  local t = 0 repeat run(2) t = t + 2 if t % 20 == 0 then say(t, "roc", r:IsValid() and r.components.roccontroller and r.components.roccontroller.stage, r:IsValid() and math.floor(r:GetDistanceSqToInst(p) ^ .5), p.sg.currentstate.name, p:GetPosition()) end until t > 160 or not r:IsValid()
  local n = near(function(v) return v.prefab == "roc_nest" or v.prefab == "roc_robin_egg" end, 40) say("at the nest", n, p:GetPosition())
elseif part == "queen" then
  local a = find("anthill") say("anthill", a, use(a)) say("in", where())
  local seen, q = {}, nil
  for i = 1, 60 do
    seen[sp.current_interior.unique_name] = (seen[sp.current_interior.unique_name] or 0) + 1
    q = near(function(v) return v.prefab == "antqueen" end) if q then break end
    local best local q0 = p:GetPosition()
    for _, v in ipairs(TheSim:FindEntities(q0.x, 0, q0.z, 40)) do local d = v.components.door if d and not d.disabled and d.target_interior and d.target_interior ~= "EXTERIOR" then local s = (seen[d.target_interior] or 0) + math.random() if not best or s < best[1] then best = { s, v } end end end
    if not best then say("no door on") break end
    if sp.current_interior == nil or not use(best[2]) then break end
    if not sp.current_interior then break end
  end
  local n = 0 for _ in pairs(seen) do n = n + 1 end say("rooms seen", n, "queen", q)
  if q then local h0 = p.components.health.currenthealth p.Physics:Teleport((q:GetPosition() + Vector3(4, 0, 0)):Get()) q.components.combat:GetAttacked(p, 10) run(25) say("state", q.sg.currentstate.name, "hurt me by", h0 - p.components.health.currenthealth, "helpers", L.count("antman_warrior"))
    q.components.health:Kill() run(12) say("throne", find("throne_wall_large") or find("throne_wall"), "crown", find("antmanhat") or find("antman_warrior_egg"), "loot", find("bundled_structure") or find("pigcrownhat")) end
elseif part == "hulk" then
  local kinds = { "ancient_robot_ribs", "ancient_robot_claw", "ancient_robot_claw", "ancient_robot_leg", "ancient_robot_leg", "ancient_robot_head" }
  local q, bits = p:GetPosition(), {}
  for i, k in ipairs(kinds) do local b = SpawnPrefab(k) b.Transform:SetPosition(q.x + 6 + i % 3 * 4, 0, q.z + math.floor(i / 3) * 4) bits[i] = b end run(1)
  for _, b in ipairs(bits) do b:AddTag("dormant") b.sg:GoToState("idle_dormant") end run(1)
  local t = 0 repeat   -- an awake part walks to a sleeping one: wake one, wait
    for _, b in ipairs(bits) do if b:IsValid() and b:HasTag("dormant") then GetSeasonManager():DoLightningStrike(b:GetPosition()) break end end
    run(20) t = t + 20
    local a = find("ancient_robots_assembly") say(t, "s: assembly", a, a and (a.head .. " head " .. a.spine .. " spine " .. a.arms .. " arms " .. a.legs .. " legs"))
  until find("ancient_hulk") or t > 260
  local h = find("ancient_hulk") say("hulk after", t, "s", h, "assembly", find("ancient_robots_assembly"))
  if h then local h0 = p.components.health.currenthealth h.components.combat:SetTarget(p) run(30) say("state", h.sg.currentstate.name, "hurt me by", h0 - p.components.health.currenthealth) h.components.health:Kill() run(15) say("loot", find("living_artifact_blueprint") or find("living_artifact"), "gone", not h:IsValid()) end
end
say("errors", E.errors and #E.errors or 0)
