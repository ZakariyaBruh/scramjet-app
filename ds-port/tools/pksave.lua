local E = ...
local L = assert(loadfile_raw(PLAYDIR .. "/lib_play.lua"))(E)
local run, say = L.run, L.say
run(20)
local p, w = GetPlayer(), GetWorld()
local n = L.count()
say("loaded at", p:GetPosition(), "ents", NumEnts, "ferns kept", E.scenery.total, "live", n.deep_jungle_fern_noise_plant or 0, "inside", w.components.interiorspawner.current_interior ~= nil, "seen", E.map.seenrev > 0)
if os.getenv("INTO") then
  for _, v in pairs(Ents) do if v.prefab == "pig_shop_deli" then p.Physics:Teleport(v:GetPosition():Get()); ACTIONS.USEDOOR.fn({ doer = p, target = v }); break end end
  run(4); say("went in", w.components.interiorspawner.current_interior ~= nil, p:GetPosition())
end
local t = os.clock()
p.components.autosaver:DoSave()
run(3)
say("saved in", os.clock() - t, "s")
E.saved_store()
