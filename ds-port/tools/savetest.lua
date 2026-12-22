local E, stamp = ...
io.stdout:setvbuf("line")
local function run(sec) for i = 1, math.floor(sec * 30) do E.step() end end
run(14)
local p = GetPlayer()
for i = 1, 5 do p.components.inventory:GiveItem(SpawnPrefab("log")) end
p.components.health:SetInvincible(true)
p.Transform:SetPosition(100, 0, -560); run(1)
GetClock():NextPhase(); GetClock():NextPhase(); GetClock():NextPhase(); run(3)
local t = os.clock()
local saved
SaveGameIndex:SaveCurrent(function() saved = true end); run(1)
io.write("saved=", tostring(saved), " in ", os.clock() - t, "s day=", GetClock():GetNumCycles() + 1, "\n")
if E.saved_store then E.saved_store() end
