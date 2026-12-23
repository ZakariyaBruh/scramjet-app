-- Which DLC is installed and switched on, and the file search order that follows:
-- a switched-on DLC's folder is searched first; a switched-off one is not searched.
local raw_loadfile, raw_open = loadfile, io.open
local M = { installed = {}, on = {} }

local function exists(f)
  local h = raw_open(f, "r")
  if h then h:close() return true end
  return false
end
local function folder(i) return string.format("DLC%04d/", i) end
for i = 1, 3 do M.installed[i] = exists(folder(i) .. "scripts/DLC" .. string.format("%04d", i) .. ".lua") end

-- list: the enabled DLC numbers as a string such as "1". nil, before anything has been
-- chosen, means the first installed one: the expansions cannot all share one world.
function M.set(list)
  if list == nil then
    for i = 3, 1, -1 do if M.installed[i] then list = tostring(i) end end
  end
  for i = 1, 3 do M.on[i] = M.installed[i] and list ~= nil and list:find(tostring(i), 1, true) ~= nil or false end
end
function M.list(flags)
  local s = ""
  for i = 1, 3 do if flags[i] then s = s .. i end end
  return s
end

-- One expansion's files at a time, the newest of those switched on: the new game
-- screen switches them all on for a moment, and each has its own index.
function M.active()
  for i = 3, 1, -1 do if M.on[i] then return tostring(i) end end
  return ""
end

-- the order is fixed when this Lua state starts: scripts already loaded do not change
function M.hook()
  local booted = {}
  if M.active() ~= "" then booted[tonumber(M.active())] = true end
  M.booted = booted
  local function resolve(f)
    if type(f) ~= "string" or f:sub(1, 1) == "/" then return f end
    f = f:gsub("\\", "/")
    for i = 3, 1, -1 do if booted[i] and exists(folder(i) .. f) then return folder(i) .. f end end
    return f
  end
  M.resolve = resolve
  loadfile = function(f) return raw_loadfile(resolve(f)) end
  kleiloadlua = function(f)
    f = resolve(f)
    local h = raw_open(f, "r")
    if not h then return nil end
    h:close()
    local c, e = raw_loadfile(f)
    if not c then return e end
    return c
  end
end

-- The DLC's rooms may list a group, {weight=, prefabs={...}}, where one prefab name
-- is expected. The game expands these for its main areas only; our generator also
-- fills the background areas, so expand them there too.
function M.patch_worldgen()
  local plain, done = require, false
  require = function(name)
    local r = plain(name)
    local G = rawget(_G, "Graph")
    if not done and name == "map/network" and G then
      done = true
      local get = G.GetBackgroundRoom
      local function expand(room)
        local c = type(room) == "table" and room.contents
        if not (c and c.distributeprefabs) then return room end
        local out, grouped = {}, false
        for k, v in pairs(c.distributeprefabs) do
          if type(v) == "table" then
            k, v, grouped = v.prefabs[math.random(#v.prefabs)], v.weight, true
          end
          out[k] = (out[k] or 0) + v
        end
        if not grouped then return room end
        local contents, copy = {}, {}
        for k, v in pairs(c) do contents[k] = v end
        contents.distributeprefabs = out
        for k, v in pairs(room) do copy[k] = v end
        copy.contents = contents
        return copy
      end
      G.GetBackgroundRoom = function(self, roomName)
        local room = get(self, roomName)
        if type(roomName) == "table" then
          local list = {}
          local first
          for k, v in pairs(room) do list[k] = expand(v); first = first or list[k] end
          -- a ground type the table has no entry for gets one of the others
          return setmetatable(list, { __index = function() return first end })
        end
        -- an island without background scenery still has the sites we made for it
        return expand(room) or { contents = {} }
      end
    end
    return r
  end
end

return M
