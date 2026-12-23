-- Hamlet's jungle floor is covered by some fifty thousand ferns that nothing in the game
-- ever touches. Only the ones near the player are kept as real objects; the others are a
-- list of positions, written to the save as one string.
local E, map = ...
local floor = math.floor
local KINDS = { deep_jungle_fern_noise_plant = true }
local CELL, NEAR, FAR = 16, 72, 104
local M = { cells = {}, live = {}, total = 0 }
local function key(x, z) return floor(x / CELL) * 4096 + floor(z / CELL) end
local function put(kind, x, z)
  local k = key(x, z)
  local c = M.cells[k]
  if not c then c = {}; M.cells[k] = c end
  local list = c[kind]
  if not list then list = {}; c[kind] = list end
  list[#list + 1], list[#list + 2] = x, z
  M.total = M.total + 1
end

local lastk
function M.tick()
  if next(M.cells) == nil and next(M.live) == nil then return end
  local cx, cz = E.center[1], E.center[3]
  if map.room or math.abs(cx) > 1500 then return end
  local k = key(cx, cz)
  if k == lastk then return end
  lastk = k
  local r = math.ceil(NEAR / CELL)
  local gx, gz = floor(cx / CELL), floor(cz / CELL)
  for i = gx - r, gx + r do
    for j = gz - r, gz + r do
      local id = i * 4096 + j
      local c = M.cells[id]
      if c then
        M.cells[id] = nil
        local live = M.live[id] or {}
        M.live[id] = live
        for kind, list in pairs(c) do
          for n = 1, #list, 2 do
            local inst = SpawnPrefab(kind)
            if inst then inst.Transform:SetPosition(list[n], 0, list[n + 1]); live[#live + 1] = inst end
          end
          M.total = M.total - #list / 2
        end
      end
    end
  end
  local far = FAR * FAR
  for id, live in pairs(M.live) do
    local j = (id + 2048) % 4096 - 2048
    local i = (id - j) / 4096
    local dx, dz = (i + 0.5) * CELL - cx, (j + 0.5) * CELL - cz
    if dx * dx + dz * dz > far then
      M.live[id] = nil
      for _, inst in ipairs(live) do
        if inst:IsValid() then
          local x, _, z = inst.Transform:GetWorldPosition()
          put(inst.prefab, x, z)
          inst:Remove()
        end
      end
    end
  end
end

local function pack()
  local by = {}
  for _, c in pairs(M.cells) do
    for kind, list in pairs(c) do
      local out = by[kind] or {}
      by[kind] = out
      for n = 1, #list, 2 do out[#out + 1] = string.format("%.2f,%.2f", list[n], list[n + 1]) end
    end
  end
  for kind, out in pairs(by) do by[kind] = table.concat(out, ";") end
  return by
end

-- the game defines these while it starts, so this is asked every step until they exist
function M.hook()
  if not rawget(_G, "PopulateWorld") then return end
  M.hook = nil
  local load, spawn, run, dump = PopulateWorld, SpawnSaveRecord, RunInSandbox, DataDumper
  local loading = false
  PopulateWorld = function(savedata, ...)
    M.cells, M.live, M.total, lastk = {}, {}, 0, nil
    if savedata and savedata.scenery then
      for kind, s in pairs(savedata.scenery) do
        for x, z in s:gmatch("([^,;]+),([^,;]+)") do put(kind, tonumber(x), tonumber(z)) end
      end
      savedata.scenery = nil
    end
    loading = true
    local r = load(savedata, ...)
    loading = false
    return r
  end
  SpawnSaveRecord = function(saved, newents)
    if loading and KINDS[saved.prefab] and saved.x and saved.z and math.abs(saved.x) < 1500 then
      put(saved.prefab, saved.x, saved.z)
      return nil
    end
    return spawn(saved, newents)
  end
  DataDumper = function(value, ...)
    if type(value) == "table" and value.ents and value.map and M.total > 0 then value.scenery = pack() end
    return dump(value, ...)
  end
end
return M
