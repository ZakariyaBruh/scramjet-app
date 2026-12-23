-- Browser entry point: connects the engine to the JavaScript page.
local br_host, br_push, br_begin = br_host, br_push, br_begin
local LF = loadfile   -- main.lua replaces loadfile with its own
local params = rawget(_G, "WEB_PARAMS")
local concat, tostring, select, tonumber = table.concat, tostring, select, tonumber
local host = {
  load = function(n) return br_host("load", n) end,
  save = function(n, d) if d == nil then br_host("erase", n) else br_host("save", n, d) end end,
  log = function(...)
    local t = {}
    for i = 1, select("#", ...) do t[#t + 1] = tostring((select(i, ...))) end
    br_host("log", concat(t, " "))
  end,
  dlc = function(list) br_host("dlc", list) end,
  generate = function(genparam) return br_host("generate", genparam) end,
  time = function() return br_host("time") end,
  push = br_push,
  begin = br_begin,
  str = function(i, s) br_host("str", tostring(i), s) end,
  text = function(s) return br_host("text", s) end,
  flood = function(head, cells) br_host("flood", head, cells) end,
  mapfog = function(w, h, tiles) br_host("mapfog", w .. " " .. h, tiles) end,
  mapicons = function(list) br_host("mapicons", list) end,
  visit = function(url) br_host("visit", url) end,
  maplayers = function(t) br_host("maplayers", t) end,
  mapplan = function(t) br_host("mapplan", t) end,
  mapview = function(v) br_host("mapview", v) end,
  map = function(w, h, tiles, layers, roads) br_host("map", w .. " " .. h .. "\n" .. layers .. "\n" .. roads, tiles) end,
}
local E = assert(loadfile("/engine/boot.lua"))()(host, "/engine", "/index")
local names = { [0] = "Tap", [1] = "Hold", [2] = "Attack", [3] = "Look", [4] = "Act", [29] = "Tap", [30] = "Back" }
E.controlName = function(c) return names[c] or "" end
local render = assert(LF("/engine/render.lua"))(E, host)

local function flushsound()
  local s = E.sounds
  if #s > 0 then
    for i = 1, #s do
      local m = s[i]
      br_host("sound", concat(m, "\n"))
      s[i] = nil
    end
  end
end

local started, frames = false, 0
function web_resize(w, h) E.screen.w, E.screen.h = w, h end
function web_start()
  -- collect early: the page's memory only ever grows, and an iPad has little of it
  collectgarbage("setpause", 115)
  collectgarbage("setstepmul", 300)
  if params then SetInstanceParameters(params) end
  Start()
  started = true
end
function web_frame(steps)
  for i = 1, steps do
    E.step()
    if E.reset or E.gen then break end
  end
  render()
  frames = frames + 1
  if frames % 8 == 0 then E.soundDistances() end
  flushsound()
  if E.reset then E.reset = false; br_host("reset", E.params or "") end
end
function web_pointer(x, y)
  E.input.mx, E.input.my = x, y
  OnPosition(x, y)
  OnMouseMove(x, y)
end
function web_control(c, down)
  down = down == 1
  E.input.digital[c] = down or nil
  OnControl(c, down, down and 1 or 0)
end
function web_analog(c, v)
  E.input.analog[c] = v ~= 0 and v or nil
  E.input.digital[c] = v > 0.3 or nil
end
function web_button(b, down)
  down = down == 1
  E.input.mouse[b] = down or nil
  OnMouseButton(b, not down, E.input.mx, E.input.my)
end
function web_key(k, down)
  down = down == 1
  E.input.keys[k] = down or nil
  OnInputKey(k, not down)
end
function web_paused() return end
function web_save()
  if inGamePlay and SaveGameIndex and SaveGameIndex.current_slot then SaveGameIndex:SaveCurrent() end
end
function web_info()
  local p = inGamePlay and GetPlayer()
  local s = TheFrontEnd and TheFrontEnd:GetActiveScreen()
  local x, z = 0, 0
  if p then local a, _, b = p.Transform:GetWorldPosition(); x, z = a, b end
  br_host("info", concat({ s and s.name or "", p and 1 or 0, math.floor(x), math.floor(z), p and p.sg and p.sg.currentstate.name or "" }, "|"))
end
