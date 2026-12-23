-- go down a cave from the current save, then keep the state for a "load" run
local E, stamp = ...
io.stdout:setvbuf("line")
local function run(sec) for i = 1, math.floor(sec * 30) do E.step(); if E.reset then return end end end
run(14)
local done
SaveGameIndex:SaveCurrent(function()
  SaveGameIndex:EnterCave(function() done = true; StartNextInstance({ reset_action = RESET_ACTION.LOAD_SLOT, save_slot = SaveGameIndex:GetCurrentSaveSlot() }) end,
    SaveGameIndex:GetCurrentSaveSlot(), 1, 1)
end)
run(5)
io.write("entered=", tostring(done), " mode=", tostring(SaveGameIndex:GetCurrentMode()), " reset=", tostring(E.reset), " params=", tostring(E.params):sub(1,200), "\n")
if E.reset then E.setparams(E.params) end
if E.saved_store then E.saved_store() end
