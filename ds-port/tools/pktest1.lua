local E = ...
local L = assert(loadfile_raw(PLAYDIR .. "/lib_play.lua"))(E)
local run, say = L.run, L.say
run(3)
local p = GetPlayer()
say("world", GetWorld().prefab, "at", p:GetPosition(), "ents", NumEnts, "mb", collectgarbage("count")/1024)
local n = L.count() local t = {} for k, v in pairs(n) do t[#t + 1] = { k, v } end table.sort(t, function(a, b) return a[2] > b[2] end)
for i = 1, 30 do io.write(t[i][1], "=", t[i][2], " ") end say("")
run(10)
if E.saved_store then E.setparams(E.params or "") end
