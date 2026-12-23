local E = ...
local L = assert(loadfile_raw(PLAYDIR .. "/lib_play.lua"))(E)
local run, say = L.run, L.say
run(5)
local p, map = GetPlayer(), GetWorld().Map
p.components.health:SetMaxHealth(1e7)
local hurt, hits = 0, {}
p:ListenForEvent("attacked", function(_, d) hurt = hurt + 1; hits[d and d.attacker and d.attacker.prefab or "?"] = true end)
local s = p:GetPosition()
local land = L.spot(s.x, s.z, function(t) return map:IsLand(t) end, 14)
local sea = L.spot(s.x, s.z, function(t) return map:IsWater(t) and not map:IsShore(t) end, 30)
local part = os.getenv("PART") or "land"
local lists = {
  land = { "tigershark", "twister", "treeguard", "bigfoot", "krampus", "dragoon", "crocodog", "watercrocodog", "poisoncrocodog", "snake", "snake_poison", "wildbore", "primeape", "ox", "doydoy", "mosquito_poison", "spider_warrior", "flup", "crab", "packim_fishbone", "knight", "deerclops" },
  sea = { "kraken", "tigershark", "twister", "whale_white", "whale_blue", "knightboat", "stungray", "swordfish", "ballphin", "jellyfish_planted", "lobster", "sharkitten", "seagull", "toucan", "mermfisher", "octopusking", "shark_fin", "watercrocodog" },
}
lists.base = { "hound", "firehound", "icehound", "deerclops", "leif", "krampus", "spiderqueen", "spider", "tallbird", "minotaur", "worm", "beefalo", "pigman", "bat", "merm", "tentacle", "koalefant_summer", "ghost", "killerbee", "frog", "knight", "bishop", "rook", "crawlinghorror", "slurtle", "monkey", "chester", "abigail" }
lists.rog = { "bearger", "moose", "dragonfly", "warg", "mossling", "catcoon", "lightninggoat", "glommer", "mole", "deciduousmonster", "bigfoot", "hound", "deerclops" }
lists.pk = { "ancient_herald", "ancient_hulk", "antqueen", "pugalisk", "antman", "antman_warrior", "vampirebat", "snake_amphibious", "scorpion", "thunderbird", "pangolden", "peagawk", "pog", "hippopotamoose", "spider_monkey", "grabbing_vine", "mean_flytrap", "adult_flytrap", "bill", "gnat", "weevole", "piko", "glowfly", "rabid_beetle", "frog_poison", "dungbeetle", "mandrakeman", "ro_bin", "pigman_royalguard", "pigman_royalguard_2", "pigbandit", "pigghost", "pigman_mayor", "pigman_banker", "ancient_robot_ribs", "ancient_robot_claw", "ancient_robot_leg", "ancient_robot_head", "roc", "hound", "krampus", "chicken", "parrot_blue", "kingfisher", "crocodog", "tigershark", "deerclops", "bearger", "warg", "shopkeep" }
local home = part == "sea" and sea or land
local n, of = tonumber(os.getenv("N") or 1), tonumber(os.getenv("OF") or 1)
local mine = {} for i, v in ipairs(lists[part]) do if i % of == n % of then mine[#mine + 1] = v end end
lists[part] = mine
if part ~= "sea" then p.Physics:Teleport(home.x, 0, home.z); run(1) end
if part == "sea" then
  local boat = SpawnPrefab("armouredboat"); boat.Transform:SetPosition(home.x + 2, 0, home.z)
  p.Physics:Teleport(home.x, 0, home.z); p.components.driver:OnMount(boat); run(2)
  boat.components.boathealth:SetInvincible(true)
  say("driving", p.components.driver:GetIsDriving())
end
for _, name in ipairs(lists[part]) do
  if PrefabExists(name) then
    local b = SpawnPrefab(name)
    if not b then say(name, "NO ENTITY") else
      if b.Physics then b.Physics:Teleport(home.x + 8, 0, home.z) else b.Transform:SetPosition(home.x + 8, 0, home.z) end
      if b.components.combat then b.components.combat:SetTarget(p) end
      hurt = 0
      local states = L.watch(b, b:HasTag("epic") and 20 or 7)
      states = states .. " | hits " .. hurt
      local hp = b:IsValid() and b.components.health and b.components.health.currenthealth
      local dead = ""
      if b:IsValid() and b.components.health and not b.components.health:IsDead() then
        if b.components.combat then b.components.combat:GetAttacked(p, 50) end
        run(0.5)
        if b:IsValid() and b.components.health then b.components.health:Kill() end
        dead = b:IsValid() and L.watch(b, b:HasTag("epic") and 6 or 3) or ""
      end
      local loot = {}
      for _, v in ipairs(TheSim:FindEntities(home.x, 0, home.z, 40)) do if v.components.inventoryitem and not v.components.inventoryitem.owner then loot[#loot + 1] = v.prefab end end
      say(name, "hp", hp, "|", states, "| dead:", dead, "| loot", table.concat(loot, " "):sub(1, 160))
      for _, v in ipairs(TheSim:FindEntities(home.x, 0, home.z, 40)) do
        if v ~= p and v ~= (p.components.driver and p.components.driver.vehicle) and (v.components.inventoryitem or v.components.combat or v.components.health) and not v.components.inventory and v:IsValid() and not (v.components.inventoryitem and v.components.inventoryitem.owner) then v:Remove() end
      end
      p.Physics:Teleport(home.x, 0, home.z)
      if p.components.health:IsDead() then say("PLAYER DEAD") end
      run(0.5)
    end
  else say(name, "no such prefab") end
end
