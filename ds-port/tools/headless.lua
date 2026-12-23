-- headless run of the game on our engine. Run from the game's data folder.
-- args: world.lua seconds
-- DSPORT is the ds-port folder; DSPORT_BUILD holds the index made by build_index.py
local ROOT = os.getenv("DSPORT") or "."
local BUILD = os.getenv("DSPORT_BUILD") or (ROOT .. "/build")
local stage, worldfile, seconds = arg[1] or "new", arg[2], tonumber(arg[3]) or 10
local rawprint, rawos, rawio = print, os, io
local rawloadfile = loadfile
loadfile_raw, PLAYDIR = loadfile, ROOT .. "/tools"
local STATE = os.getenv("STATE") or BUILD .. "/headless_state.lua"
local TMP = os.getenv("STATE") and STATE .. ".gen" or BUILD .. "/genparam"
local store, params = {}, nil
if stage ~= "new" then
  local t = assert(rawloadfile(STATE))()
  store, params = t.store, t.params
end
local logs = {}
local host = {
  load = function(n) return store[n] end,
  save = function(n, d) store[n] = d end,
  log = function(...)
    local t = {}
    for i = 1, select("#", ...) do t[#t + 1] = tostring((select(i, ...))) end
    logs[#logs + 1] = table.concat(t, " ")
    if os.getenv("GAMELOG") then io.stderr:write(logs[#logs], "\n") end
  end,
  generate = function(genparam)
    if os.getenv("GEN") then   -- generate for real (caves, adventure), from the game data folder
      local pf, wf = TMP .. ".json", TMP .. "_out.lua"
      local h = assert(rawio.open(pf, "wb")); h:write(genparam); h:close()
      rawio.write("generating " .. genparam:sub(1, 200) .. "\n")
      for try = 1, 4 do
        if rawos.execute(string.format("lua5.1 %s/tools/gen.lua %d %s %s > %s.log 2>&1", ROOT, os.time() % 100000 + try, wf, pf, TMP)) == 0 then
          local h = assert(rawio.open(wf, "rb")); local w = h:read("*a"); h:close()
          return w
        end
      end
      error("world generation failed, see the .log beside the saved state")
    end
    local h = assert(rawio.open(worldfile, "rb"))
    local world = h:read("*a"); h:close()
    return world
  end,
}
local function dumpmissing(E)
  local m = {}
  for k, v in pairs(E.missing) do m[#m + 1] = k .. " x" .. v end
  table.sort(m)
  rawio.write("missing: " .. table.concat(m, ", ") .. "\n")
end
local E
local function fail(e)
  rawio.write("ERROR: " .. tostring(e) .. "\n" .. debug.traceback() .. "\n")
  for i = math.max(1, #logs - 12), #logs do rawio.write("  log| " .. logs[i]:sub(1, 300) .. "\n") end
  if E then dumpmissing(E) end
  rawos.exit(1)
end
local t0 = rawos.clock()
local function stamp(what)
  rawio.write(string.format("%-24s %6.2fs  %6.1f MB\n", what, rawos.clock() - t0, collectgarbage("count") / 1024))
end
xpcall(function()
  local boot = assert(loadfile(ROOT .. "/engine/boot.lua"))()
  E = boot(host, ROOT .. "/engine", BUILD)
  if params then SetInstanceParameters(params) end
  Start()
  stamp("started")
  if stage == "new" then
    for i = 1, 30 do E.step() end
    local done
    SaveGameIndex:StartSurvivalMode(1, "wilson", {}, function() done = true; StartNextInstance({ reset_action = RESET_ACTION.LOAD_SLOT, save_slot = 1 }) end)
    for i = 1, 90 do E.step(); if E.reset then break end end
    assert(E.reset, "no reset requested")
    local h = rawio.open(STATE, "wb")
    h:write("return {params=", string.format("%q", E.params), ",store={")
    for k, v in pairs(store) do h:write("[", string.format("%q", k), "]=", string.format("%q", v), ",") end
    h:write("}}")
    h:close()
    stamp("new game saved")
  else
    local steps = 0
    while not inGamePlay do
      E.step(); steps = steps + 1
      assert(steps < 2000, "never reached gameplay: " .. tostring(TheFrontEnd:GetActiveScreen() and TheFrontEnd:GetActiveScreen().name))
    end
    stamp("in gameplay")
    E.setparams = function(p) params = p end
    E.saved_store = function()   -- persist so a later "load" run continues this save
      local h = rawio.open(STATE, "wb")
      h:write("return {params=", string.format("%q", params), ",store={")
      for k, v in pairs(store) do h:write("[", string.format("%q", k), "]=", string.format("%q", v), ",") end
      h:write("}}")
      h:close()
      for k, v in pairs(store) do rawio.write("  stored ", k, " ", #v, " bytes\n") end
    end
    if os.getenv("PLAY") then assert(rawloadfile(ROOT .. "/tools/" .. os.getenv("PLAY") .. ".lua"))(E, stamp); seconds = 0 end
    for i = 1, seconds * 30 do
      E.step()
      if i % 300 == 0 then
        local p = GetPlayer()
        local x, y, z = p.Transform:GetWorldPosition()
        stamp(string.format("t=%ds", i / 30))
        rawio.write(string.format("   player %.0f,%.0f state=%s hp=%d hunger=%d screen=%s ents=%d\n", x, z, p.sg and p.sg.currentstate.name or "?",
          p.components.health.currenthealth, p.components.hunger.current, tostring(TheFrontEnd:GetActiveScreen().name), NumEnts))
      end
    end
  end
end, fail)
dumpmissing(E)
