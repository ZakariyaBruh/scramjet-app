-- start a Shipwrecked save from a base-game state, as the new-game screen does
local E, stamp = ...
io.stdout:setvbuf("line")
local function run(sec) for i = 1, math.floor(sec * 30) do E.step(); if E.reset then return end end end
run(8)
DisableAllDLC(); EnableDLC(CAPY_DLC)
SaveGameIndex:StartSurvivalMode(1, "wilson", {}, function()
  StartNextInstance({ reset_action = RESET_ACTION.LOAD_SLOT, save_slot = 1 })
end, { REIGN_OF_GIANTS = false, CAPY_DLC = true, PORKLAND_DLC = false }, "shipwrecked")
run(8)
io.write("reset=", tostring(E.reset), " mode=", tostring(SaveGameIndex:GetCurrentMode()), "\n")
if E.reset then E.setparams(E.params) end
if E.saved_store then E.saved_store() end
