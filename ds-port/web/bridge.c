/* Lua 5.1 <-> browser glue. Strings cross as latin1 (one byte per char) so binary data survives. */
#include <emscripten.h>
#include <stdlib.h>
#include <string.h>
#include "lua.h"
#include "lauxlib.h"
#include "lualib.h"

#define MAXF (1 << 19)
static float frame[MAXF];
static int nframe = 0;

EM_JS(void, js_call, (int state, const char *name, const char *a, int alen, const char *b, int blen), {
  Module.hostCall(state, UTF8ToString(name), a, alen, b, blen);
});

static int l_push(lua_State *L) {
  int n = lua_gettop(L), i;
  if (nframe + n + 1 >= MAXF) return 0;
  for (i = 1; i <= n; i++) frame[nframe++] = (float)lua_tonumber(L, i);
  return 0;
}
static int l_begin(lua_State *L) { nframe = 0; return 0; }

/* host(name, a, b) -> whatever JS pushed back with br_return (or nothing) */
static int ret_state = 0;
static int l_host(lua_State *L) {
  size_t al = 0, bl = 0;
  const char *name = luaL_checkstring(L, 1);
  const char *a = luaL_optlstring(L, 2, "", &al);
  const char *b = luaL_optlstring(L, 3, "", &bl);
  int top = lua_gettop(L);
  js_call((int)L, name, a, (int)al, b, (int)bl);
  return lua_gettop(L) - top;
}

EMSCRIPTEN_KEEPALIVE float *br_frame(void) { return frame; }
EMSCRIPTEN_KEEPALIVE int br_nframe(void) { return nframe; }
EMSCRIPTEN_KEEPALIVE void br_return_string(lua_State *L, const char *s, int n) { lua_pushlstring(L, s, n); }
EMSCRIPTEN_KEEPALIVE void br_return_number(lua_State *L, double v) { lua_pushnumber(L, v); }

EMSCRIPTEN_KEEPALIVE lua_State *br_new(void) {
  lua_State *L = luaL_newstate();
  luaL_openlibs(L);
  lua_register(L, "br_push", l_push);
  lua_register(L, "br_begin", l_begin);
  lua_register(L, "br_host", l_host);
  return L;
}
EMSCRIPTEN_KEEPALIVE void br_close(lua_State *L) { lua_close(L); }

static char err[4096];
static int fail(lua_State *L) {
  const char *m = lua_tostring(L, -1);
  strncpy(err, m ? m : "?", sizeof(err) - 1);
  lua_pop(L, 1);
  return 1;
}
EMSCRIPTEN_KEEPALIVE const char *br_error(void) { return err; }

static int traceback(lua_State *L) {
  lua_getfield(L, LUA_GLOBALSINDEX, "debug");
  if (!lua_istable(L, -1)) { lua_pop(L, 1); return 1; }
  lua_getfield(L, -1, "traceback");
  lua_pushvalue(L, 1);
  lua_pushinteger(L, 2);
  lua_call(L, 2, 1);
  return 1;
}

EMSCRIPTEN_KEEPALIVE int br_run(lua_State *L, const char *src, const char *name) {
  int base = lua_gettop(L), r;
  lua_pushcfunction(L, traceback);
  if (luaL_loadbuffer(L, src, strlen(src), name)) { r = fail(L); lua_settop(L, base); return r; }
  r = lua_pcall(L, 0, 0, base + 1);
  if (r) r = fail(L);
  lua_settop(L, base);
  return r;
}

/* call a global function with up to four numbers */
EMSCRIPTEN_KEEPALIVE int br_call(lua_State *L, const char *fn, int n, double a, double b, double c, double d) {
  double v[4] = { a, b, c, d };
  int base = lua_gettop(L), i, r;
  lua_pushcfunction(L, traceback);
  lua_getfield(L, LUA_GLOBALSINDEX, fn);
  for (i = 0; i < n && i < 4; i++) lua_pushnumber(L, v[i]);
  r = lua_pcall(L, n, 0, base + 1);
  if (r) r = fail(L);
  lua_settop(L, base);
  return r;
}
EMSCRIPTEN_KEEPALIVE double br_memory(lua_State *L) { return lua_gc(L, LUA_GCCOUNT, 0) / 1024.0; }
