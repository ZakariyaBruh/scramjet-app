-- one step of Adventure mode per run: enter it, or finish the current chapter.
-- Each run leaves the save ready for the next "load" run.
local E, stamp = ...
io.stdout:setvbuf("line")
local function say(...) local t = { ... } for i = 1, select("#", ...) do t[i] = tostring(t[i]) end io.write(table.concat(t, " "), "\n") end
local function run(sec) for i = 1, math.floor(sec * 30) do E.step(); if E.reset then return true end end end
local function screen() return TheFrontEnd:GetActiveScreen() end
local function press(n)
  local s = screen()
  local m = s.menu
  say("  screen", s.name, m and #m.items)
  if not (m and m.items[n]) then return end
  m.items[n].onclick()
end
local function state()
  local slot = SaveGameIndex.data.slots[SaveGameIndex.current_slot]
  local adv = slot.modes.adventure or {}
  return slot.current_mode, adv.world, adv.playlist
end
run(8)
local mode, world, playlist = state()
say("mode", mode, "chapter", world, playlist and table.concat(playlist, ","), "level", GetWorld().meta and GetWorld().meta.level_id, "ents", NumEnts, "screen", screen().name)
GetPlayer().components.health:SetInvincible(true)
if mode ~= "adventure" then
  SaveGameIndex:StartAdventure(function() StartNextInstance({ reset_action = RESET_ACTION.LOAD_SLOT, save_slot = SaveGameIndex:GetCurrentSaveSlot() }) end)
  run(8)
elseif os.getenv("LOOK") then
  -- just look
elseif TheSim:FindFirstEntityWithTag("maxwelllock") then
  local p = GetPlayer()
  local lock = TheSim:FindFirstEntityWithTag("maxwelllock")
  local x, y, z = lock.Transform:GetWorldPosition()
  p.Transform:SetPosition(x + 2, 0, z)
  say("  unlocking Maxwell's throne")
  lock.components.lock:Unlock(SpawnPrefab("diviningrod"), p)
  run(1)
  press(1)
  for i = 1, 30 do
    if run(4) then break end
    say("  t", i * 4, "screen", screen().name, "character", GetPlayer().prefab)
    if screen().name == "EndGameDialog" then
      say("  Maxwell is freed; taking the first button")
      screen().default_focus.onclick()
    end
  end
else
  local base = TheSim:FindFirstEntityWithTag("teleportato")
  for k, v in pairs(Ents) do if v.prefab == "teleportato_base" then base = v end end
  if not base then
    say("no teleportato_base here")
    local n = {}
    for k, v in pairs(Ents) do if v.prefab and (v.prefab:find("maxwell") or v.prefab:find("teleportato") or v.prefab:find("diviningrod")) then n[v.prefab] = (n[v.prefab] or 0) + 1 end end
    for k, v in pairs(n) do say("  has", k, v) end
  else
    local p = GetPlayer()
    local x, y, z = base.Transform:GetWorldPosition()
    p.Transform:SetPosition(x + 2, 0, z)
    for _, part in ipairs({ "teleportato_ring", "teleportato_box", "teleportato_crank", "teleportato_potato" }) do
      local found
      for k, v in pairs(Ents) do if v.prefab == part then found = true end end
      say("  part", part, found and "placed in world" or "NOT in world")
      base.components.trader:AcceptGift(p, SpawnPrefab(part))
      run(1)
    end
    local rodbase = TheSim:FindFirstEntityWithTag("rodbase")
    if rodbase and rodbase.components.lock:IsLocked() then
      say("  divining rod into its base")
      rodbase.components.lock:Unlock(SpawnPrefab("diviningrod"), p)
    end
    run(12)
    say("  state", base.components.inspectable.getstatus(base), "travel", base.travel_action_fn ~= nil)
    p:PushBufferedAction(BufferedAction(p, base, ACTIONS.ACTIVATE))
    run(6)
    if base.components.container and base.components.container:IsOpen() then base.components.container:Close() end
    if base.travel_action_fn then base.travel_action_fn(p) else say("not powered up") end
    run(2)
    press(1)
    run(20)
    say("  after travel screen", screen().name)
    if screen().name == "DeathScreen" then
      run(8)
      press(1)
    end
    run(6)
  end
end
say("end mode", (state()), "chapter", select(2, state()), "reset", E.reset)
if E.reset then E.setparams(E.params) end
if E.saved_store then E.saved_store() end
