-- Starts the game's own main.lua on our engine. Run with the game's data folder as the root.
-- Returns a function(host, enginedir, indexdir) -> engine
return function(host, enginedir, indexdir)
  local LF, assert = loadfile, assert
  local DLC = assert(LF(enginedir .. "/dlc.lua"))()
  DLC.set(host.load("engine_dlc"))
function anglediff(a, b) return (a - b + 180) % 360 - 180 end   -- degrees, signed, the short way round
  VisitURL = function(url) if host.visit then host.visit(tostring(url)) end end
  local active = DLC.active()
  if active ~= "" then indexdir = indexdir .. "/dlc" .. active end
  if host.dlc then host.dlc(active) end
  local INDEX = {
    anims = assert(LF(indexdir .. "/anims.lua"))(),
    atlases = assert(LF(indexdir .. "/atlases.lua"))(),
    fonts = assert(LF(indexdir .. "/fontmetrics.lua"))(),
    files = assert(LF(indexdir .. "/files.lua"))(),
  }
  local E = assert(LF(enginedir .. "/engine.lua"))(host, INDEX, enginedir)
  E.dlc = DLC
  E.index = INDEX

  PLATFORM, BRANCH, CONFIGURATION, APP_REGION = "WIN32_STEAM", "release", "PRODUCTION", "SCEA"
  APP_VERSION, APP_BUILD_DATE, APP_BUILD_TIME = "999999", "", ""
  RUN_GLOBAL_INIT, MAIN_LUA = true, true
  PRINT_TEXTURE_INFO, LOAD_UPFRONT_MODE, DEBUGGER_ENABLED, SOUNDDEBUG_ENABLED = false, false, false, false
  TheSim = E.sim
  Sim = getmetatable(E.sim)   -- the class table the engine also exposes
  WorldSim = E.map   -- a few creatures ask the generator about tiles while the game runs

  local function obj(t)
    return setmetatable(t, { __index = function(self, k)
      local key = "host:" .. tostring(k)
      local f = function() E.missing[key] = (E.missing[key] or 0) + 1 end
      rawset(self, k, f)
      return f
    end })
  end
  local no, yes = function() return false end, function() return true end
  TheSystemService = obj({
    SetStalling = function() end, IsStorageAvailable = yes, IsStorageEnabled = yes, IsAutosaveEnabled = yes,
    EnableStorage = function() end, EnableAutosave = function() end, PrepareStorage = function() end,
    ClearLastOperation = function() end, GetLastOperation = function() return 0, true, 0 end,
    HasFocus = yes, GetLanguage = function() return 0 end, IsDisplaySafeAreaAdjusted = no,
  })
  TheInputProxy = obj({
    GetInputDeviceCount = function() return 1 end, IsInputDeviceConnected = no, IsInputDeviceEnabled = no,
    IsAnyInputDeviceConnected = no, GetInputDeviceType = function() return 0 end,
    SetCursorVisible = function() end, FlushInput = function() end, EnableInputDevice = function() end,
    LoadDefaultControlMapping = function() end, LoadCurrentControlMapping = function() end,
    LoadControls = no, SaveControls = function() return nil end, ApplyControlMapping = function() end,
    HasMappingChanged = no, AddVibration = function() end, RemoveVibration = function() end,
    EnableVibration = function() end,
    -- device, number of inputs, input: our own names sit past the real keys in the game's own table
    GetLocalizedControl = function(_, dev, control)
      local names = STRINGS.UI.CONTROLSSCREEN.INPUTS[1]
      names[5000 + control] = E.controlName and E.controlName(control) or ""
      return 1, 1, 5000 + control
    end,
  })
  TheGameService = obj({})
  TheConfig = obj({ IsEnabled = no })
  walltime = function() return TheSim:GetRealTime() end
  kleifileexists = function(path)
    local rel = path:gsub("^%.%./", ""):gsub("^data/", "")
    return INDEX.files[rel] == true
  end
  DLC.hook()

  do -- smooth value noise in [0,1], which the game uses for wind and temperature wobble
    local floor = math.floor
    local function r(x, y, z) local n = math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return n - floor(n) end
    local function f(t) return t * t * (3 - 2 * t) end
    local function l(a, b, t) return a + (b - a) * t end
    perlin = function(x, y, z)
      x, y, z = x or 0, y or 0, z or 0
      local ix, iy, iz = floor(x), floor(y), floor(z)
      local fx, fy, fz = f(x - ix), f(y - iy), f(z - iz)
      return l(l(l(r(ix, iy, iz), r(ix + 1, iy, iz), fx), l(r(ix, iy + 1, iz), r(ix + 1, iy + 1, iz), fx), fy),
        l(l(r(ix, iy, iz + 1), r(ix + 1, iy, iz + 1), fx), l(r(ix, iy + 1, iz + 1), r(ix + 1, iy + 1, iz + 1), fx), fy), fz)
    end
  end

  -- the engine-side string buffer the save serialiser writes into
  local sb, sn = {}, 0
  InitSaveString = function() sb, sn = {}, 0 end
  AppendSaveString = function(s) sn = sn + 1; sb[sn] = s end
  RemoveLastCommaSaveString = function()
    local last = sb[sn]
    if last and last:sub(-1) == "," then sb[sn] = last:sub(1, -2) end
  end
  GetSaveString = function() local s = table.concat(sb); sb, sn = {}, 0; return s end

  assert(LF("scripts/main.lua"))()
  SetPurchases('["GAME"]')   -- what the store client reports for an owned copy
  return E
end
