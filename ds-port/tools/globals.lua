-- lists globals the scripts read that neither the scripts nor the running engine define
local E = ...
local P = io.popen
local set, get = {}, {}
local function scan(root)
  for f in P("find " .. root .. " -name '*.lua' 2>/dev/null"):lines() do
    local h = P("luac5.1 -l -p '" .. f .. "' 2>/dev/null")
    for l in h:lines() do
      local ln, op, n = l:match("%[(%-?%d+)%]%s+([GS]ETGLOBAL).-; ([%w_]+)")
      if op == "SETGLOBAL" then set[n] = true elseif op then get[n] = get[n] or {} get[n][#get[n] + 1] = f:gsub("^scripts/", "") .. ":" .. ln end
    end h:close()
  end
end
scan("scripts") scan("DLC000" .. (os.getenv("N") or "3") .. "/scripts")
local out = {}
for n, w in pairs(get) do if rawget(_G, n) == nil and not set[n] then out[#out + 1] = n .. " x" .. #w .. "  " .. w[1] .. (w[2] and " " .. w[2] or "") end end
table.sort(out) for _, l in ipairs(out) do io.write("UNDEF ", l, "\n") end
