local E = ...
local p = GetPlayer()
local function run(sec) for i = 1, math.floor(sec * 30) do E.step() end end
local function pos(e) local x, _, z = e.Transform:GetWorldPosition(); return x, z end
local function tap(control) E.input.digital[control] = true; OnControl(control, true, 1); run(0.1); E.input.digital[control] = false; OnControl(control, false, 0); run(0.1) end
run(16)
for _, q in ipairs{{900,500},{400,300},{640,600},{800,250},{300,500}} do
  local x, z = pos(p)
  E.input.mx, E.input.my = q[1], q[2]; run(0.3)
  local l = p.components.playercontroller:GetLeftMouseAction()
  local under = TheInput:GetWorldEntityUnderMouse()
  tap(CONTROL_PRIMARY); run(2)
  local x2, z2 = pos(p)
  io.stdout:write(string.format("tap %d,%d moved %.1f action %s under %s state %s\n", q[1], q[2], math.sqrt((x2-x)^2+(z2-z)^2), l and l.action.id or "-", tostring(under), p.sg.currentstate.name))
end
