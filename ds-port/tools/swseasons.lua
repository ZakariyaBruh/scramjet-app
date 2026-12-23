local E = ...
local L = assert(loadfile_raw(PLAYDIR .. "/lib_play.lua"))(E)
local run, say = L.run, L.say
run(6)
local p, sm = GetPlayer(), GetSeasonManager()
p.components.health:SetInvincible(true)
local function phases(n, sec) for i = 1, n do GetClock():NextPhase(); run(sec) end end
local function info(name) say(name, "season", sm:GetSeason(), "raining", sm:IsRaining(), "hail", sm:IsHailing(), "hurricane", sm:IsHurricaneStorm(), "wind", sm.GetHurricaneWindSpeed and string.format("%.2f", sm:GetHurricaneWindSpeed()), "temp", string.format("%.0f", sm:GetCurrentTemperature()), "ents", NumEnts, "state", p.sg.currentstate.name) end
sm:StartWet(); sm:SetPercentSeason(0.5); phases(3, 5); info("wet")
sm:StartHurricaneStorm(); run(8); info("storm")
for i = 1, 6 do run(6); info(" storm") end
sm:StartGreen(); sm:SetPercentSeason(0.8); sm:ForcePrecip(); phases(4, 6); info("green")
sm:StartDry(); sm:SetPercentSeason(0.6); phases(3, 6); info("dry")
local vm = GetWorld().components.volcanomanager
local before = L.count()
vm:DoWarnQuake(3, 0.02, 0.5); run(4)
vm:StartEruption(20, 20, 20, 1 / 4)
for i = 1, 5 do run(5); local n = L.count(); say(" eruption", vm.eruption_seg, "firerain", n.firerain or 0, "shadow", n.firerainshadow or 0, "ash", n.ashfx or 0, "lavapool", n.lavapool or 0, "ents", NumEnts) end
say(" erupting", vm:IsErupting())
sm:StartMild(); phases(3, 5); info("mild")
SaveGameIndex:SaveCurrent(function() say("saved") end); run(1)
