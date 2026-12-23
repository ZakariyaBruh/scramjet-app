local E = ...
local L = assert(loadfile_raw(PLAYDIR .. "/lib_play.lua"))(E)
local run, say = L.run, L.say
run(3)
local p, w = GetPlayer(), GetWorld()
p.components.health:SetMaxHealth(1e7); p.components.health:SetInvincible(true)
local sm, ap = w.components.seasonmanager, w.components.aporkalypse
local function rep(l) say(l, "day", GetClock().numcycles, "season", sm:GetSeason(), "temp", math.floor(sm:GetCurrentTemperature() or -99), "rain", sm:IsRaining(), "fog", sm.IsFoggy and sm:IsFoggy(), "aporkalypse", ap and ap:IsActive(), "ents", NumEnts) end
rep("start")
for _, s in ipairs({ "StartTemperate", "StartHumid", "StartLush", "StartAporkalypse" }) do
  if s == "StartAporkalypse" then if ap then ap:ScheduleAporkalypse(GetClock():GetTotalTime() + 5); run(8) else say("no aporkalypse component") end
  elseif sm[s] then sm[s](sm) else say("no", s) end
  run(4); rep(s)
  if sm.ForcePrecip then sm:ForcePrecip() end
  for i = 1, 5 do run(3); LongUpdate(TUNING.TOTAL_DAY_TIME / 2) end
  rep(s .. " later")
  for _, n in ipairs({ "ancient_herald", "vampirebat", "glowfly", "roc" }) do local c = L.count()[n]; if c then say("  ", n, c) end end
end
if ap then run(5); ap:EndAporkalypse(); run(5); rep("ended") end
