-- helpers shared by the play scripts
local E = ...
io.stdout:setvbuf("line")
local L = {}
function L.run(sec) for i = 1, math.floor(sec * 30) do E.step(); if E.reset then return end end end
function L.say(...) local t = { ... } for i = 1, select("#", ...) do t[#t + 1] = tostring((select(i, ...))) end io.write(table.concat(t, " ", select("#", ...) + 1), "\n") end
-- run for a while and list the states a creature went through
function L.watch(inst, sec)
  local seen, list = {}, {}
  for i = 1, math.floor(sec * 30) do
    E.step(); if E.reset then return "reset" end
    if not inst:IsValid() then list[#list + 1] = "(gone)"; break end
    local s = inst.sg and inst.sg.currentstate and inst.sg.currentstate.name
    if s and not seen[s] then seen[s] = true; list[#list + 1] = s end
  end
  return table.concat(list, ",")
end
-- nearest spot from (x,z) where test(tile) holds for a disc of radius `clear`
function L.spot(x, z, test, clear, from)
  local map = GetWorld().Map
  for r = from or 0, 900, 6 do for a = 0, 47 do
    local px, pz = x + math.cos(a / 48 * 6.2832) * r, z + math.sin(a / 48 * 6.2832) * r
    if test(map:GetTileAtPoint(px, 0, pz)) then
      local ok = true
      for i = 0, 11 do for _, c in ipairs({ clear / 2, clear }) do
        if ok and not test(map:GetTileAtPoint(px + math.cos(i / 12 * 6.2832) * c, 0, pz + math.sin(i / 12 * 6.2832) * c)) then ok = false end
      end end
      if ok then return Vector3(px, 0, pz) end
    end
  end end
end
function L.count(...) 
  local n = {}
  for _, v in pairs(Ents) do if v.prefab then n[v.prefab] = (n[v.prefab] or 0) + 1 end end
  return n
end
return L
