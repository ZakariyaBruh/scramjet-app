local E = ...
local L = assert(loadfile_raw(PLAYDIR .. "/lib_play.lua"))(E)
L.run(3)
collectgarbage() collectgarbage()
local s, ks = heapstat(), {}
for k in pairs(s) do ks[#ks + 1] = k end table.sort(ks)
for _, k in ipairs(ks) do local v = s[k]; L.say(k, v > 1e6 and string.format("%.1fM", v / 1e6) or v) end
