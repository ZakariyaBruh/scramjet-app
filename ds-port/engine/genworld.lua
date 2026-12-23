-- Runs the game's world generator in its own Lua state, like the original engine does.
local br_host = br_host
local genparam, seed = ...
PLATFORM, BRANCH, CONFIGURATION, APP_REGION = "WIN32_STEAM", "release", "PRODUCTION", "SCEA"
APP_VERSION, APP_BUILD_DATE, APP_BUILD_TIME = "999999", "", ""
local W = assert(loadfile("/engine/worldsim.lua"))()
WorldSim = setmetatable({}, { __index = function(t, k) local f = W[k]; assert(f, "WorldSim missing: " .. tostring(k)); t[k] = f; return f end })
function getrealtime() return seed end
walltime = function() return 0 end
local DLC = assert(loadfile("/engine/dlc.lua"))()
do
  local flags, n = {}, 0
  for v in (genparam:match('"DLCEnabled":%[(.-)%]') or ""):gmatch("%a+") do n = n + 1; flags[n] = v == "true" end
  DLC.set(DLC.list(flags))
  DLC.hook()
  DLC.patch_worldgen()
end
W.islands = genparam:find('"level_type":"shipwrecked"', 1, true) ~= nil
perlin = W.perlin
local LF = loadfile
GEN_MODDATA = '{"index":{}}'
GEN_PARAMETERS = genparam
local res = assert(LF("scripts/worldgen_main.lua"))()
br_host("result", res or "")
