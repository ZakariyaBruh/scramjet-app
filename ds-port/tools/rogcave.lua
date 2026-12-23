local E, stamp = ...
io.stdout:setvbuf("line")
local function run(sec) for i = 1, math.floor(sec * 30) do E.step(); if E.reset then return end end end
run(12)
GetPlayer().components.health:SetInvincible(true)
io.write(table.concat({"cave", GetWorld().prefab, "rog", tostring(IsDLCEnabled(REIGN_OF_GIANTS)), "ents", NumEnts}, " "), "\n")
for k = 1, 10 do GetClock():NextPhase(); run(8) end
io.write(table.concat({"done ents", NumEnts}, " "), "\n")
