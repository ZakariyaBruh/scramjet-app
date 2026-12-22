-- Runs the game's world generator in its own Lua state, like the original engine does.
local br_host = br_host
local genparam, seed = ...
PLATFORM, BRANCH, CONFIGURATION, APP_REGION = "WIN32_STEAM", "release", "PRODUCTION", "SCEA"
APP_VERSION, APP_BUILD_DATE, APP_BUILD_TIME = "port", "", ""
local W = assert(loadfile("/engine/worldsim.lua"))()
WorldSim = setmetatable({}, { __index = function(t, k) local f = W[k]; assert(f, "WorldSim missing: " .. tostring(k)); t[k] = f; return f end })
function getrealtime() return seed end
walltime = function() return 0 end
local LF = loadfile
kleiloadlua = function(f)
  local h = io.open(f, "r")
  if not h then return nil end
  h:close()
  local c, e = LF(f)
  if not c then return e end
  return c
end
GEN_MODDATA = '{"index":{}}'
GEN_PARAMETERS = genparam
local res = assert(LF("scripts/worldgen_main.lua"))()
br_host("result", res or "")
