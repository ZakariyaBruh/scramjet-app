-- run the game's own worldgen_main.lua against our WorldSim; args: seed outfile
-- run from the game data folder; DSPORT is the ds-port folder
local T=(os.getenv("DSPORT") or ".").."/tools"
SEED=tonumber(arg[1]) or 1
local out=arg[2] or "world.lua"
PLATFORM,BRANCH,CONFIGURATION,APP_REGION="WIN32_STEAM","release","PRODUCTION","SCEA"
WORLDSIM=assert(loadfile(T.."/../engine/worldsim.lua"))()
WorldSim=setmetatable({},{__index=function(t,k) local f=WORLDSIM[k]; assert(f,"WorldSim missing: "..tostring(k)); t[k]=f; return f end})
function getrealtime() return SEED end
local LF=loadfile
kleiloadlua=function(f) local h=io.open(f,"r"); if not h then return nil end h:close(); local c,e=LF(f); if not c then return e end return c end
GEN_MODDATA='{"index":{}}'
GEN_PARAMETERS=arg[3] and io.open(arg[3],"rb"):read("*a") or '{"level_type":"survival","DLCEnabled":{},"world_gen_choices":{"preset":"SURVIVAL_DEFAULT"}}'
APP_VERSION,APP_BUILD_DATE,APP_BUILD_TIME="999999","",""
local quiet={"walltime"}
for _,n in ipairs(quiet) do rawset(_G,n,function() return 0 end) end
local DLC=assert(LF(T.."/../engine/dlc.lua"))()
do
  local flags,n={},0
  for v in (GEN_PARAMETERS:match('"DLCEnabled":%[(.-)%]') or ""):gmatch("%a+") do n=n+1; flags[n]=v=="true" end
  DLC.set(DLC.list(flags)); DLC.hook(); DLC.patch_worldgen()
  LF=loadfile
end
WORLDSIM.islands = GEN_PARAMETERS:find('"level_type":"shipwrecked"', 1, true) ~= nil
perlin = WORLDSIM.perlin
local f,e=LF("scripts/worldgen_main.lua"); assert(f,e)
local ok,res=xpcall(f,debug.traceback)
if not ok then io.stderr:write("FAILED "..tostring(res):sub(1,2500).."\n") os.exit(1) end
if not res then io.stderr:write("FAILED: generator gave up after retries\n") os.exit(1) end
local h=io.open(out,"wb"); h:write(res); h:close()
io.write("OK bytes "..#res.."\n")
