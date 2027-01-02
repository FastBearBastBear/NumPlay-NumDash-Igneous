#include "platform.h"
#include <eadk.h>
#include <string.h>
#include "../../common/epsilon_app.h"
#ifdef __EMSCRIPTEN__
#include <emscripten.h>
EM_JS(int, web_runport_best, (const char *id), {
  try {
    const p = window.parent;
    if (!p || !p.numdashRunPortSave || !p.numdashRunPortSave.load) return 0;
    const data = p.numdashRunPortSave.load();
    const levels = data && data.publishedLevels;
    const entry = levels && levels[UTF8ToString(id)];
    const best = entry ? Number(entry.bestPercent) : 0;
    return Number.isFinite(best) ? Math.max(0, Math.min(100, Math.floor(best))) : 0;
  } catch (_) { return 0; }
});
EM_JS(void, web_runport_attempt, (const char *id), {
  if (window.parent && window.parent.numdashRunPortOnGameAttempt)
    window.parent.numdashRunPortOnGameAttempt(UTF8ToString(id));
});
EM_JS(void, web_runport_result, (const char *id, int percent, int coins), {
  if (window.parent && window.parent.numdashRunPortOnGameResult)
    window.parent.numdashRunPortOnGameResult(UTF8ToString(id), percent, coins);
});
unsigned platform_runport_best(const char *id) { return (unsigned)web_runport_best(id); }
void platform_runport_attempt(const char *id) { web_runport_attempt(id); }
void platform_runport_result(const char *id, unsigned percent, unsigned coins) {
  web_runport_result(id, (int)percent, (int)coins);
}
#else
unsigned platform_runport_best(const char *id) { (void)id; return 0; }
void platform_runport_attempt(const char *id) { (void)id; }
void platform_runport_result(const char *id, unsigned percent, unsigned coins) {
  (void)id; (void)percent; (void)coins;
}
#endif
#pragma GCC diagnostic push
#pragma GCC diagnostic ignored "-Wunused-function"
#include "../../common/epsilon_files.h"
#include "../../common/np_file.h"
#pragma GCC diagnostic pop

int32_t platform_save_read(const char *name, uint8_t *out, uint32_t cap) { return np_file_read(name, out, cap); }
bool platform_save_write(const char *name, const uint8_t *data, uint32_t len) { return np_file_write(name, data, len); }
bool platform_save_remove(const char *name) { return np_file_remove(name); }

bool platform_begin(void) {
  np_app_begin();
  return true;
}
int platform_end(void) { return np_app_end(); }

bool platform_init(void) { return true; }
void platform_close(void) {}
uint32_t platform_millis(void) { return (uint32_t)eadk_timing_millis(); }
void platform_sleep(unsigned ms) { eadk_timing_msleep(ms); }
uint32_t platform_random(void) { return eadk_random(); }

static uint32_t scan_keys(void) {
  eadk_keyboard_state_t k = eadk_keyboard_scan();
  uint32_t out = 0;
  static const struct { uint8_t key; uint32_t bit; } map[] = {
    {eadk_key_left, K_LEFT}, {eadk_key_right, K_RIGHT}, {eadk_key_up, K_UP}, {eadk_key_down, K_DOWN},
    {eadk_key_ok, K_OK}, {eadk_key_exe, K_EXE}, {eadk_key_back, K_BACK}, {eadk_key_home, K_HOME},
    {eadk_key_toolbox, K_TOOL}, {eadk_key_shift, K_SHIFT},
    {eadk_key_backspace, K_ERASE}, {eadk_key_var, K_SAVE}, {eadk_key_alpha, K_UNDO}, {eadk_key_comma, K_REDO},

    {eadk_key_zero, K_CHECK}, {eadk_key_dot, K_CHECKPOINT_DELETE}, {eadk_key_plus, K_PLUS}, {eadk_key_minus, K_MINUS},
    {eadk_key_xnt, K_COPY}, {eadk_key_ln, K_PROPS}, {eadk_key_power, K_HITBOXES},
 #ifdef __EMSCRIPTEN__
    {eadk_key_on_off, K_NOCLIP}, {eadk_key_division, K_PROPS},
#endif
    {eadk_key_one, K_PAGE1}, {eadk_key_two, K_PAGE2}, {eadk_key_three, K_PAGE3},
     {eadk_key_four, K_PAGE4}, {eadk_key_five, K_PAGE5}, {eadk_key_six, K_PAGE6},
     {eadk_key_seven, K_PAGE7}, {eadk_key_eight, K_PAGE8}, {eadk_key_nine, K_PAGE9}};
  for (unsigned i = 0; i < sizeof(map) / sizeof(map[0]); i++)
    if (eadk_keyboard_key_down(k, (eadk_key_t)map[i].key)) out |= map[i].bit;
  return out;
}

/* Keys are also sampled between strip transfers so that a quick tap made
 * while a frame is being sent is not lost. */
static uint32_t last_scan, captured;
static void capture_keys(void) {
  uint32_t now = scan_keys();
  captured |= now & ~last_scan;
  last_scan = now;
}
uint32_t platform_keys(void) {
  capture_keys();
  uint32_t out = last_scan | captured;
  captured = 0;
  return out;
}
uint32_t platform_pointer(int *x, int *y) {
#if defined(NP_PORT) && defined(__EMSCRIPTEN__)
  return np_pointer(x, y);
#else
  if (x) *x = 0;
  if (y) *y = 0;
  return 0;
#endif
}


/* Strips whose pixels did not change since the last frame are skipped. */
static uint32_t strip_hash[32];
void platform_frame_begin(bool vsync) {
  capture_keys();
  if (vsync) eadk_display_wait_for_vblank();
}
void platform_strip(int y, int h, const uint16_t *pixels) {
#ifdef NP_PORT
  /* (the other targets copy a strip to memory: quicker than its hash, a twentieth of a TI-Nspire's frame) */
  (void)strip_hash;
  eadk_display_push_rect((eadk_rect_t){0, (uint16_t)y, 320, (uint16_t)h}, pixels);
#else
  const uint32_t *w = (const uint32_t *)pixels;
  uint32_t hash = 2166136261u;
  for (int i = 0, n = 320 * h / 2; i < n; i++) hash = (hash ^ w[i]) * 16777619u;
  int slot = (y / 8) & 31;
  if (strip_hash[slot] != hash) {
    strip_hash[slot] = hash;
    eadk_display_push_rect((eadk_rect_t){0, (uint16_t)y, 320, (uint16_t)h}, pixels);
  }
#endif
  capture_keys();
}
void platform_frame_end(void) {
  capture_keys();
#ifdef NP_PORT
  eadk_timing_msleep(0); /* the frame is whole: shown now (the TI-Nspire shows a frame where the game waits, not where
                            it reads the keys between strips) */
#endif
}

/* Epsilon's record buffer, found through the userland header of the
 * software running this app (see games/common/epsilon_app.h). */
uint8_t *platform_storage(size_t *size) {
  uint32_t n = 0;
  uint8_t *a = epsilon_storage(&n);
  if (a) *size = n;
  return a;
}
void platform_storage_commit(void) {}
bool platform_storage_unpin(void) {
  ef_fs_t fs;
  int end = ef_open(&fs) ? ef_end(&fs) : -1;
  uint32_t *cache = end >= 0 ? ef_cache(&fs, end) : NULL;
  if (!cache) return false;
  cache[1] = cache[2] = 0;
  return true;
}
