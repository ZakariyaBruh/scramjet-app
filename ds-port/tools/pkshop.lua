-- Hamlet: walk into buildings through their doors, buy, look around, walk out; ruins and caves room by room
local E = ...
local L = assert(loadfile_raw(PLAYDIR .. "/lib_play.lua"))(E)
local run, say = L.run, L.say
run(3)
local p, w = GetPlayer(), GetWorld()
local sp = w.components.interiorspawner
p.components.health:SetMaxHealth(1e7)
local part = os.getenv("PART") or "shops"
local function where() local c = sp.current_interior; return c and (c.unique_name .. "/" .. tostring(c.dungeon_name)) or "outside" end
local function use(door)
  p.Physics:Teleport(door:GetPosition():Get())
  local ok, why = ACTIONS.USEDOOR.fn({ doer = p, target = door })
  if ok then run(3) end
  return ok, why
end
local function byname(pat)
  local by = {}
  for _, v in pairs(Ents) do
    if v.prefab and v.prefab:match(pat) and v.components.door and not v:HasTag("INLIMBO") and not v.components.door.disabled then by[v.prefab] = by[v.prefab] or v end
  end
  local out = {} for k, v in pairs(by) do out[#out + 1] = v end
  table.sort(out, function(a, b) return a.prefab < b.prefab end)
  return out
end
if part == "shops" then
  for i = 1, 30 do p.components.inventory:GiveItem(SpawnPrefab("oinc100")) end
  while GetClock():IsNight() do run(5) end
  local list = byname("^pig_shop") ; for _, v in ipairs(byname("^pig_palace")) do list[#list + 1] = v end
  say("buildings", #list)
  for _, shop in ipairs(list) do
    local ok = use(shop)
    local inside = where()
    local keepers, stock, bought = {}, 0, nil
    for _, v in ipairs(TheSim:FindEntities(p:GetPosition().x, 0, p:GetPosition().z, 40)) do
      if v:HasTag("shopkeep") then keepers[#keepers + 1] = v.prefab end
      if v.components.shopdispenser and v.components.shopdispenser:GetItem() then
        stock = stock + 1
        if not bought then
          local item, m0 = v.components.shopdispenser:GetItem(), p.components.shopper:GetMoney(p.components.inventory)
          ACTIONS.SHOP.fn({ doer = p, target = v }); run(0.3)
          local m1 = p.components.shopper:GetMoney(p.components.inventory)
          if v.components.shopdispenser:GetItem() ~= item then bought = tostring(item) .. " for " .. (m0 - m1) end
        end
      end
    end
    local out
    for _, v in ipairs(TheSim:FindEntities(p:GetPosition().x, 0, p:GetPosition().z, 40)) do
      if not out and v.components.door and v ~= shop and v:HasTag("shop_music") == false and v.prefab:match("door") then local o = use(v); if where() == "outside" then out = v.prefab end end
    end
    say(shop.prefab, ok, "in", inside, "keeper", table.concat(keepers, ","), "stock", stock, "bought", bought, "| left by", out, where())
    if where() ~= "outside" then sp:PlayTransition(p, nil, nil, shop:GetPosition()); run(3); say("  forced out", where()) end
  end
else
  run(16)   -- the ruins are laid out one after another in the first seconds
  for _, v in pairs(Ents) do
    if v.components.door and v.components.door.disabled and v.components.hackable and v:GetPosition().x < 1500 then
      for i = 1, 60 do if v.components.door.disabled and v.components.hackable.canbehacked then v.components.hackable:Hack(p, 1) end end
      say("hacked", v.prefab, "still locked", v.components.door.disabled)
    end
  end
  local pats = { ruins = "^pig_ruins_entrance", caves = "" , ant = "^anthill", bats = "^vampirebatcave", house = "^playerhouse", roc = "^cave_entrance_roc" }
  local list = {}
  if part == "caves" then
    local seen = {}
    for _, v in pairs(Ents) do if v.components.door and not v:HasTag("INLIMBO") and v:GetPosition().x < 1500 then seen[v.prefab] = (seen[v.prefab] or 0) + 1 end end
    for k, n in pairs(seen) do io.write(k, "=", n, " ") end say("")
  end
  list = byname(pats[part]); do local n, of = tonumber(os.getenv("N") or 0), tonumber(os.getenv("OF") or 1); local m = {} for i, v in ipairs(list) do if i % of == n then m[#m + 1] = v end end list = m end
  say(part, "entrances", #list)
  for _, ent in ipairs(list) do
    say("enter", ent.prefab, use(ent)); say("  in", where())
    local here = sp.current_interior
    if here then
      local rooms = sp:GetInteriorsByDungeonName(here.dungeon_name)
      local seen, kinds, steps = {}, {}, 0
      -- wander from room to room by the doors
      for step = 1, tonumber(os.getenv("STEPS") or 25) do
        local c = sp.current_interior
        if not c then break end
        seen[c.unique_name] = true; steps = step
        for _, v in ipairs(TheSim:FindEntities(p:GetPosition().x, 0, p:GetPosition().z, 40)) do if v.prefab then kinds[v.prefab] = (kinds[v.prefab] or 0) + 1 end end
        local go
        for _, v in ipairs(TheSim:FindEntities(p:GetPosition().x, 0, p:GetPosition().z, 40)) do
          local d = v.components.door
          if d and not d.disabled and not d.hidden and d.target_interior and sp:GetInteriorByName(d.target_interior) then
            if not go or (seen[go.components.door.target_interior] and not seen[d.target_interior]) or (math.random() < 0.3 and seen[go.components.door.target_interior]) then go = v end
          end
        end
        if not go then break end
        use(go)
      end
      local nseen = 0 for _ in pairs(seen) do nseen = nseen + 1 end
      say("  dungeon rooms", #rooms, "visited", nseen, "steps", steps, "now", where())
      local k = {} for n, c in pairs(kinds) do k[#k + 1] = n .. "=" .. c end table.sort(k) say("  saw", table.concat(k, " "):sub(1, 700))
      if where() ~= "outside" then sp:PlayTransition(p, nil, nil, ent:GetPosition()); run(3); say("  out", where()) end
    end
  end
end
